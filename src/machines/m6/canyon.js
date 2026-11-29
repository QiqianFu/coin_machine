// 第六关（淘金峡谷）的峡谷沟：后挡板后面那道从矿洞口一路斜下到第一层的谷底。不依赖 three（Node 里能跑）。
//
// 坐标：s = 离后挡板正面（z = geo.backWallZ）往山里量的水平距离，z = backWallZ − s。
//
// 剖面（侧面看）：沟口（s = 0，y = lipY）坡度 lipAngle，往上平滑地变陡到 mainAngle（bend 是过渡的 s 范围），
//   沟头（s = len）是淘金炮站的平台，后面一堵挡墙（往回溅的币翻不过去）。
// 横截面：|x| < floorW(s) 是谷底（平），往外是越来越陡的砂岩坡（bank），到 x = ±XW 抬高 bankRise(s)；
//   再往外一小段 70° 的崖脚（wall，到 XW + WALL_W），崖脚以上是画面上的平顶山（没有碰撞体，有一道看不见的围墙挡着）。
//   谷底在沟口最宽（floorW0，和推板一样宽），往上收窄（floorW1）：像一道真的峡谷。
// 高度 y(x, s) = S(s) + B(x, s) + 起伏（坡面打磨轮：岩阶、冲沟 / 石脊、大卵石、细碎起伏，见 makeRelief），再逐列从沟口往上扫一遍，
//   保证沿沟往下每一格都至少有 minAngle 的坡（同第五关的雪道：坡上没有任何能把币兜住的坑）。
// 物理：表面一张三角网格（FIX_INTERNAL_EDGES）+ 每 2 × 2 格一块下沉 SINK 的实心凸包（防止快币穿过薄网格）。
//   画面（m6/view 的 canyonView）直接用这张网格，看到的就是碰到的。
//
// 核心的后挡板（layout 的 'backWall'，从推板顶面一直到 topY）会把沟口堵死：拿掉它的碰撞体，换成只到 lipY 的一块崖壁，
// 推板上的币照样被它挡住、刮到前面去（同第五关）。
//
// 栈桥：横跨峡谷的那一段（s = bridge.s 附近），两边的崖脚压低到桥面以下（`notch`），火车从两边的隧道口出来过桥，
// 桥和车的碰撞体在 train.js。
//
// 速度控制（同第五关）：硬币贴着坡面时，每步只把「顺坡往下」的速度分量乘 exp(−drag·dt)，横向速度留着
// （往左右打出去的币会斜着滑到两边的坡上再滑回谷底）。所以顺坡的速度有上限、但永远不会停。
// 静止锁存：坡上的币打上 coin.feed（核心的 _restUpdate 看到它就不锁，同第一、二关的地形），这里另加「卡住 0.8 秒轻推」兜底。

const DEG = Math.PI / 180;
const SINK = 0.06;
export const WALL_W = 0.7; // 崖脚（70° 的那一段）的宽度
const WALL_TAN = Math.tan(70 * DEG);

export const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const lerp = (a, b, t) => a + (b - a) * t;

// 值噪声（确定性，Node / 浏览器一样）
function hash2(i, j) {
  let h = (i * 374761393 + j * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, y) {
  const i = Math.floor(x);
  const j = Math.floor(y);
  let u = x - i;
  let v = y - j;
  u = u * u * (3 - 2 * u);
  v = v * v * (3 - 2 * v);
  return lerp(lerp(hash2(i, j), hash2(i + 1, j), u), lerp(hash2(i, j + 1), hash2(i + 1, j + 1), u), v);
}

// 坡面打磨轮：干河床 / 碎石坡的起伏（level6.js 的 canyon.relief）。四层叠加，全是连续的高度场：
//   step  岩阶 / 跌水坎：一道道斜着、弯弯曲曲的坎。每道坎只往下挖（≤ 0）：坎上面那一段台面挖得缓一点，
//         到坎口一下子陡下去（坎面朝下坡，币从坎口飞下去，不会被兜住）
//   ridge 冲沟和石脊：大致顺着坡往下、带一点斜的两组条纹（沟底圆、脊顶尖一点），幅度按低频噪声一片强一片弱
//   rock  圆滑的大卵石 / 岩包：沿坡拉长的椭圆穹顶，顶上一点疙瘩
//   fine  细碎的小起伏（两级值噪声）
// mask：沟口、沟头、坡的上沿淡掉；low：这些 s 范围里只许往下挖（靶牌下面，离坡面要留 0.9 以上）。
// 叠上去之后 buildCanyon 照旧逐列从沟口往上扫一遍，保证沿沟往下处处至少 minAngle（凹处都有下坡的出路）
function makeRelief(rf, { XW, len, floorW }) {
  const steps = (rf.steps || []).slice().sort((a, b) => a.s - b.s);
  const lowK = (s) => {
    let k = 1;
    for (const [a, b] of rf.low || []) k *= 1 - smooth(a - 0.45, a, s) * (1 - smooth(b, b + 0.45, s));
    return k;
  };
  const lip = rf.lip || [1.2, 2.2];
  const R = rf.ridge;
  const F = rf.fine;
  return (x, s) => {
    const ax = Math.abs(x);
    const mask = (1 - smooth(XW - 1.1, XW - 0.25, ax)) * smooth(lip[0], lip[1], s) * (1 - smooth(len - 1.8, len - 1.0, s));
    if (mask <= 0) return { step: 0, ridge: 0, rock: 0, fine: 0, total: 0, mask: 0 };
    // 岩阶
    let step = 0;
    let prev = lip[0];
    steps.forEach((st, i) => {
      const L = st.s - prev;
      prev = st.s;
      const w = st.w ?? 0.4;
      const sp = s - (st.skew ?? 0) * x - (st.wave ?? 0.1) * Math.sin(x * 1.4 + i * 2.3);
      if (sp < st.s - L || sp > st.s + 0.01) return;
      const hx = st.h * (0.75 + 0.5 * vnoise(x * 0.6 + i * 5.3, i * 1.7));
      const lin = Math.min(1, Math.max(0, (sp - (st.s - L)) / (L - w)));
      step += hx * (smooth(st.s - w, st.s, sp) - lin);
    });
    // 冲沟 / 石脊
    let ridge = 0;
    if (R) {
      const env = R.h * (0.35 + 0.65 * vnoise(x * 0.45 + 2, s * 0.35 + 7));
      const u1 = x + R.skew * s + 0.35 * Math.sin(0.6 * s + 1.1);
      const u2 = x - R.skew2 * s + 0.25 * Math.sin(0.8 * s + 3.0);
      const v1 = (Math.cos((2 * Math.PI * u1) / R.wave) + 1) / 2;
      const v2 = (Math.cos((2 * Math.PI * u2) / R.wave2) + 1) / 2;
      ridge = env * (2 * v1 ** 1.6 - 0.8 + R.mix * (2 * v2 ** 1.6 - 0.8));
      // 谷底中间那条被水冲出来的主沟（缓缓左右摆）
      if (R.main) {
        const cx = R.main.x * Math.sin(s * R.main.k + 0.7);
        const d = (x - cx) / (R.main.w * (0.8 + 0.4 * vnoise(s * 0.6, 3)));
        ridge -= R.main.h * Math.exp(-d * d) * smooth(0, 1, floorW(s) - ax + 0.5);
      }
    }
    // 大卵石 / 岩包
    let rock = 0;
    for (const [mx, ms, r, mh] of rf.rocks || []) {
      // 圆顶 + 圆肩（顶上比较平、边上收得快，像半埋的卵石，不是尖包）；上坡那一侧拖长一点（像被冲刷出来的「石头 + 尾巴」），
      // 这一侧本身就缓，扫「至少 minAngle」那一遍不会把它削成一道直的尖坡
      const rs = s > ms ? r * 2.1 : r * 1.1;
      const q = Math.sqrt(((x - mx) / r) ** 2 + ((s - ms) / rs) ** 2);
      if (q < 1) rock += mh * smooth(1, 0.3, q) * (1 - 0.25 * q * q) * (0.9 + 0.2 * vnoise(x * 3 + ms * 7, s * 3));
    }
    // 细碎的小起伏
    const fine = F ? F.h * ((vnoise(x * F.k, s * F.k) - 0.5) * 2 + 0.5 * (vnoise(x * F.k * 2 + 3, s * F.k * 2 + 1) - 0.5) * 2) : 0;
    let up = ridge + rock + fine;
    if (up > 0) up *= lowK(s);
    const total = mask * (step + up);
    return { step: step * mask, ridge: ridge * mask, rock: rock * mask, fine: fine * mask, total, mask };
  };
}

// 峡谷的几何描述（物理和画面共用）
export function buildCanyon(cfg) {
  const g = cfg.geo;
  const c = cfg.canyon;
  const wallZ = g.backWallZ;
  const STEP = c.step ?? 0.25;
  const XW = c.halfW; // 坡（bank）的外沿
  const XO = XW + WALL_W; // 崖脚的外沿（物理网格到这里为止）
  const ns = Math.round(c.len / STEP) + 1;
  const ds = c.len / (ns - 1);
  const sN = [];
  for (let j = 0; j < ns; j++) sN.push(+(j * ds).toFixed(5));
  const angleAt = (s) => (c.lipAngle + (c.mainAngle - c.lipAngle) * smooth(c.bend[0], c.bend[1], s)) * DEG;
  const S = [c.lipY];
  for (let j = 1; j < ns; j++) S.push(S[j - 1] + ds * Math.tan(angleAt((sN[j] + sN[j - 1]) / 2)));
  const floorY = (s) => {
    if (s <= 0) return S[0];
    if (s >= c.len) return S[ns - 1];
    const j = Math.min(ns - 2, Math.floor(s / ds));
    return S[j] + ((S[j + 1] - S[j]) * (s - sN[j])) / ds;
  };
  // 谷底半宽：沟口宽、往上收窄（中间带一点弯）
  const floorW = (s) => lerp(c.floorW0, c.floorW1, smooth(c.narrow[0], c.narrow[1], s)) + 0.25 * Math.sin(s * 0.9 + 0.6) * smooth(1, 3, s);
  // 两侧坡的高度：左右不一样、沿沟起伏（左边高、右边矮，和两座平顶山对上）
  const riseAt = (side, s) => (side < 0 ? c.bankRiseL : c.bankRiseR) * (1 + 0.12 * Math.sin(s * 1.3 + (side < 0 ? 0.4 : 2.1)));
  // 栈桥的豁口：桥两边的崖脚在这一段压到桥下
  const br = c.bridge;
  const notchK = (s) => (br ? smooth(br.notch + 0.6, br.notch, Math.abs(s - br.s)) : 0);

  const nx = Math.round((2 * XO) / STEP) + 1;
  const dx = (2 * XO) / (nx - 1);
  const xs = [];
  for (let i = 0; i < nx; i++) xs.push(+(-XO + i * dx).toFixed(5));

  const bankY = (x, s) => {
    const ax = Math.abs(x);
    const fw = floorW(s);
    if (ax <= fw) return 0;
    const rise = riseAt(Math.sign(x), s) * (1 - 0.45 * notchK(s));
    if (ax <= XW) return rise * ((ax - fw) / (XW - fw)) ** 1.7;
    // 崖脚：70° 往上，栈桥那一段压低到桥面以下
    let w = rise + (ax - XW) * WALL_TAN;
    if (br) {
      const cap = br.deckY - 0.35 - floorY(s);
      const k = notchK(s);
      if (k > 0) w = Math.min(w, lerp(w, Math.max(rise, cap), k));
    }
    return w;
  };

  // 起伏（坡面打磨轮，c.relief）：四层叠加，见 reliefParts；没有 relief 时用老的 bumps（碎石包 + 风蚀纹）
  const rf = c.relief;
  const reliefParts = rf ? makeRelief(rf, { XW, len: c.len, floorW, angleAt }) : null;
  // 老的起伏：碎石包（[x, s, 半径, 高]）+ 斜向的风蚀纹；靠沟沿、沟口、炮台附近淡掉
  const bp = c.bumps || {};
  const bump = (x, s) => {
    if (reliefParts) return reliefParts(x, s).total;
    const fadeX = 1 - smooth(XW - 1.4, XW - 0.3, Math.abs(x));
    const m = fadeX * smooth(0.8, 1.8, s) * (1 - smooth(c.len - 2.2, c.len - 1.4, s));
    if (m <= 0) return 0;
    let h = 0;
    for (const [mx, ms, r, mh] of bp.rocks || []) {
      const u = (x - mx) / r;
      const v = (s - ms) / (r * 0.85);
      const q = u * u + v * v;
      if (q < 9) h += mh * Math.exp(-q / 2);
    }
    if (bp.ripple) {
      const r = bp.ripple;
      h += r.h * (Math.sin(x * r.k + s * r.k * 0.5) * 0.6 + Math.sin(x * r.k * 0.4 - s * r.k * 1.2 + 1.3) * 0.4);
    }
    return h * m;
  };

  const Y = new Float64Array(nx * ns);
  const tMin = Math.tan((c.minAngle ?? 6) * DEG);
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ns; j++) {
      let y = S[j] + bankY(xs[i], sN[j]) + bump(xs[i], sN[j]);
      if (j > 0) y = Math.max(y, Y[(j - 1) * nx + i] + ds * tMin);
      Y[j * nx + i] = y;
    }
  }
  const vertices = [];
  for (let j = 0; j < ns; j++) for (let i = 0; i < nx; i++) vertices.push(xs[i], Y[j * nx + i], wallZ - sN[j]);
  const indices = [];
  for (let j = 0; j + 1 < ns; j++) {
    for (let i = 0; i + 1 < nx; i++) {
      const a = j * nx + i;
      const b = a + 1;
      const d = a + nx;
      const cc = d + 1;
      indices.push(a, b, cc, a, cc, d);
    }
  }

  const sAt = (z) => wallZ - z;
  const heightAt = (x, z) => {
    const s = Math.min(c.len, Math.max(0, sAt(z)));
    const fx = (Math.min(XO, Math.max(-XO, x)) + XO) / dx;
    const fs = s / ds;
    const i = Math.min(nx - 2, Math.floor(fx));
    const j = Math.min(ns - 2, Math.floor(fs));
    const u = fx - i;
    const w = fs - j;
    const ha = Y[j * nx + i];
    const hb = Y[j * nx + i + 1];
    const hd = Y[(j + 1) * nx + i];
    const hc = Y[(j + 1) * nx + i + 1];
    return u >= w ? ha + u * (hb - ha) + w * (hc - hb) : ha + w * (hd - ha) + u * (hc - hd);
  };
  const normalAt = (x, z) => {
    const e = 0.05;
    const ddx = (heightAt(x + e, z) - heightAt(x - e, z)) / (2 * e);
    const ddz = (heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e);
    const l = Math.hypot(ddx, 1, ddz);
    return { x: -ddx / l, y: 1 / l, z: -ddz / l };
  };
  // 起伏本身（画面上色用）
  const reliefAt = (x, z) => heightAt(x, z) - floorY(sAt(z)) - bankY(x, sAt(z));

  return {
    angleAt,
    wallZ,
    len: c.len,
    lipY: c.lipY,
    halfW: XW,
    outerW: XO,
    step: STEP,
    sN,
    S,
    xs,
    nx,
    ns,
    Y,
    mesh: { vertices, indices },
    floorY,
    floorW,
    bankY,
    riseAt,
    heightAt,
    normalAt,
    reliefAt,
    // 各层起伏（画面上色用；没有 relief 配置时是 null）：(x, s) → { step, ridge, rock, fine, total, mask }
    reliefParts,
    sAt,
    topY: S[ns - 1],
    // 崖脚外沿那一圈的高度（画面上的平顶山从这里往上接）
    rimY: (side, s) => floorY(s) + bankY(side * XO, s),
  };
}

export class Canyon {
  constructor(sim, cfg) {
    const R = sim.R;
    this.sim = sim;
    this.cfg = cfg.canyon;
    const g = cfg.geo;
    const L = (this.L = buildCanyon(cfg));
    const c = this.cfg;

    // ---- 拿掉核心的后挡板（换成只到 lipY 的崖壁）和弹珠板两侧的高墙 ----
    // 两侧高墙（channelSideL / R，x 在 halfW ~ halfW + sideT、从 sideH 到 topY、往后伸到后挡板后面 1.2）会和峡谷的崖脚
    // 夹出一道比硬币还窄的缝（沟口两边的币会卡在里面），这一关的两侧由峡谷的崖脚和看不见的围墙管
    this.removed = 0;
    for (const id of ['backWall', 'channelSideL', 'channelSideR']) {
      const lay = sim.layout.boxes.find((b) => b.id === id);
      if (!lay) continue;
      const victims = [];
      sim.world.forEachCollider((col) => {
        const t = col.translation();
        if (Math.abs(t.x - lay.c[0]) + Math.abs(t.y - lay.c[1]) + Math.abs(t.z - lay.c[2]) > 1e-3) return;
        const h = col.halfExtents && col.halfExtents();
        if (h && Math.abs(h.x - lay.h[0]) + Math.abs(h.y - lay.h[1]) + Math.abs(h.z - lay.h[2]) < 1e-3) victims.push(col);
      });
      for (const v of victims) sim.world.removeCollider(v, false);
      this.removed += victims.length;
    }
    const fixed = (this.body = sim.world.createRigidBody(R.RigidBodyDesc.fixed()));
    const W = g.halfW + g.sideT;
    sim.world.createCollider(
      R.ColliderDesc.cuboid(W, (c.lipY - g.shelfTopY) / 2, 0.6)
        .setTranslation(0, (c.lipY + g.shelfTopY) / 2, L.wallZ - 0.6)
        .setFriction(0.05)
        .setFrictionCombineRule(R.CoefficientCombineRule.Min)
        .setRestitution(0),
      fixed,
    );

    // ---- 谷底：一整张三角网格 + 下面垫实心凸包 ----
    const rock = (desc) =>
      desc.setFriction(c.friction).setFrictionCombineRule(R.CoefficientCombineRule.Min).setRestitution(c.restitution ?? 0.1).setRestitutionCombineRule(R.CoefficientCombineRule.Min);
    sim.world.createCollider(rock(R.ColliderDesc.trimesh(new Float32Array(L.mesh.vertices), new Uint32Array(L.mesh.indices), R.TriMeshFlags.FIX_INTERNAL_EDGES)), fixed);
    const V = L.mesh.vertices;
    const BLK = 2;
    this.hulls = 0;
    for (let j = 0; j + 1 < L.ns; j += BLK) {
      for (let i = 0; i + 1 < L.nx; i += BLK) {
        const pts = [];
        for (let jj = j; jj <= Math.min(L.ns - 1, j + BLK); jj++) {
          for (let ii = i; ii <= Math.min(L.nx - 1, i + BLK); ii++) {
            const k = jj * L.nx + ii;
            pts.push(V[k * 3], V[k * 3 + 1] - SINK, V[k * 3 + 2], V[k * 3], V[k * 3 + 1] - SINK - 1.4, V[k * 3 + 2]);
          }
        }
        const d = R.ColliderDesc.convexHull(new Float32Array(pts));
        if (d) {
          sim.world.createCollider(rock(d), fixed);
          this.hulls++;
        }
      }
    }
    // ---- 看不见的围挡 ----
    // 沟头后面一堵挡墙；两侧崖脚外面一道高墙（栈桥那一段在桥面和车顶之间留出火车的门洞）
    const top = L.topY;
    const lid = (d) => d.setFriction(0.05).setFrictionCombineRule(R.CoefficientCombineRule.Min).setRestitution(0.1);
    sim.world.createCollider(lid(R.ColliderDesc.cuboid(L.outerW + 1, 4, 0.3).setTranslation(0, top + 2.5, L.wallZ - L.len - 0.3)), fixed);
    const wallTop = top + 8;
    const br = c.bridge;
    for (const side of [-1, 1]) {
      const x = side * (L.outerW + 0.25);
      const z0 = L.wallZ - L.len - 0.3;
      const z1 = L.wallZ - 0.4;
      const yb = 0; // 墙脚往下埋进崖脚
      if (!br) {
        sim.world.createCollider(lid(R.ColliderDesc.cuboid(0.25, (wallTop - yb) / 2, (z1 - z0) / 2).setTranslation(x, (wallTop + yb) / 2, (z0 + z1) / 2)), fixed);
        continue;
      }
      // 门洞：z 在桥面那一带、y 在桥面下沿到车顶以上
      const zb = L.wallZ - br.s;
      const dz0 = zb - br.gap;
      const dz1 = zb + br.gap;
      const y0 = br.deckY - 0.4;
      const y1 = br.deckY + br.clear;
      const seg = (za, zc, ya, yc) => {
        if (zc - za < 1e-3 || yc - ya < 1e-3) return;
        sim.world.createCollider(lid(R.ColliderDesc.cuboid(0.25, (yc - ya) / 2, (zc - za) / 2).setTranslation(x, (yc + ya) / 2, (za + zc) / 2)), fixed);
      };
      seg(z0, dz0, yb, wallTop);
      seg(dz1, z1, yb, wallTop);
      seg(dz0, dz1, yb, y0);
      seg(dz0, dz1, y1, wallTop);
    }
    this.nudges = 0;
    this.capped = 0; // 兜底限速生效的步数
    this.hops = 0; // 坡上腾空次数（统计用）
    this.turns = 0; // 坡上横向速度换方向的次数（统计用）
    this.slopeSteps = 0; // 硬币在坡上的总步数（统计用）
    this.maxSpeed = 0;
  }

  // 这枚硬币此刻在峡谷里（后挡板正面以后、沟口高度附近以上）
  onSlope(p) {
    return p.z < this.L.wallZ + 0.02 && p.y > this.cfg.lipY - 0.6;
  }

  // 每步（afterStep）：顺坡阻力、坡上标 feed、卡住轻推。skip(coin) 为真的币（矿斗里的）只标 feed
  afterStep(dt, skip) {
    const sim = this.sim;
    const c = this.cfg;
    const L = this.L;
    for (const coin of sim.coins) {
      if (coin.state !== 'live') continue;
      const p = coin.body.translation();
      const on = this.onSlope(p);
      coin.feed = on; // 核心不锁坡上的币（见文件头）
      if (!on) {
        coin.slopeT = 0;
        continue;
      }
      if (skip && skip(coin)) {
        coin.slopeT = 0;
        continue;
      }
      const s = L.wallZ - p.z;
      const v = coin.body.linvel();
      const gap = p.y - L.heightAt(p.x, p.z);
      coin.ground = gap < 0.5; // 贴着坡面（风只吹得动一点点）
      // 统计（m6-test cannon 打印）：落地以后在坡上又腾空了几次（「颠、跳」）、横向速度换了几次方向（「拐」）
      if (s > 0.3 && s < L.len - 0.5) {
        if (coin.slopeAir === undefined) coin.slopeAir = gap > 0.3 ? 1 : 0;
        else if (coin.slopeAir && gap < 0.12) coin.slopeAir = 0;
        else if (!coin.slopeAir && gap > 0.3) {
          coin.slopeAir = 1;
          this.hops++;
        }
        const sx = v.x > 0.6 ? 1 : v.x < -0.6 ? -1 : 0;
        if (sx && coin.slopeSx && sx !== coin.slopeSx) this.turns++;
        if (sx) coin.slopeSx = sx;
        this.slopeSteps++;
      }
      // 翻涌（同第一、二关的地形，NOTES 21.3）：贴着坡面的币每步受一点左右摆的力（每枚相位不同），
      // 顶在靶子桩正上坡那个点（不稳定平衡）的币不会一直停在那里
      if (coin.ground && c.turb) {
        const ph = (coin.id * 2.399) % 6.283;
        const m = coin.body.mass();
        coin.body.applyImpulse({ x: c.turb * Math.sin(sim.time * 7.3 + ph) * m * dt, y: 0, z: 0 }, true);
      }
      if (s > 0 && gap < 0.5) {
        const a = L.angleAt(s);
        const tz = Math.cos(a);
        const ty = -Math.sin(a);
        const vd = v.y * ty + v.z * tz;
        if (vd > 0) {
          const k = s > c.slowFrom ? c.drag : c.lipDrag;
          const f = vd * (1 - Math.exp(-k * dt));
          coin.body.setLinvel({ x: v.x, y: v.y - f * ty, z: v.z - f * tz }, true);
        }
      }
      let sp = Math.hypot(v.x, v.y, v.z);
      // 兜底限速（见 level6.js 的 capS / capV）：沟口前一段比 capV 快的，超出的部分按 capK 衰减
      if (c.capS && s < c.capS && sp > c.capV) {
        const k = (c.capV + (sp - c.capV) * Math.exp(-c.capK * dt)) / sp;
        const nv = coin.body.linvel();
        coin.body.setLinvel({ x: nv.x * k, y: nv.y * k, z: nv.z * k }, true);
        this.capped++;
        sp *= k;
      }
      if (sp > this.maxSpeed) this.maxSpeed = sp;
      if (sp < 0.15) {
        coin.slopeT = (coin.slopeT || 0) + dt;
        if (coin.slopeT > 0.8) {
          coin.slopeT = 0;
          this.nudges++;
          if (globalThis.M6DEBUG) {
            const cs = [];
            sim.world.contactPairsWith(coin.collider, (o) => {
              sim.world.contactPair(coin.collider, o, (m) => {
                if (m.numContacts() > 0) {
                  const t = o.translation();
                  const n = m.normal();
                  cs.push(`${o.shape.type}@${t.x.toFixed(2)},${t.y.toFixed(2)},${t.z.toFixed(2)} n=${n.x.toFixed(2)},${n.y.toFixed(2)},${n.z.toFixed(2)}`);
                }
              });
            });
            const q = coin.body.rotation();
            console.log(`[坡上卡住] t=${sim.time.toFixed(2)} (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}) 轴y=${(1 - 2 * (q.x * q.x + q.z * q.z)).toFixed(2)} 接触 ${cs.join(' | ')}`);
          }
          const m = coin.body.mass();
          coin.body.applyImpulse({ x: -Math.sign(p.x) * 0.5 * m, y: 0.6 * m, z: 2.0 * m }, true);
        }
      } else coin.slopeT = 0;
    }
  }
}
