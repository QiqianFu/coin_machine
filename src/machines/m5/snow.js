// 第五关（雪山）的地形物理：背板后面那道从山顶一路下到第一层的「冰沟」，和山顶上玩家能调角度的雪炮。不依赖 three。
//
// 坐标：s = 离后挡板正面（z = geo.backWallZ）往山里量的水平距离，z = backWallZ − s。
//
// 冰沟（剖面，从侧面看）：
//
//   y                                    ┌─ 山顶的挡墙（防止往回溅的币翻到山后去）
//   │                         雪炮 ◣ ╱────┘
//   │                            ╱  ← 上半段：粉雪区（snowFrom 以上），硬币在这里被「雪」拖着走，速度有上限
//   │                         ╱
//   │                    ╱  ← 下半段：光冰，几乎没有摩擦，硬币顺坡加速
//   │  lipY ●─────────╱        坡度从 lipAngle（沟口）平滑地变到 mainAngle
//   │       │ 后挡板（冰崖，推板顶上的币被它挡住）
//   │ 1.0 ──┘ 推板顶面（第一层）
//   └──────────────────────────────── −z（往山里）
//
// 横截面：中间 |x| < floorHalfW 是平的沟底，两边是越来越陡的冰坡（bank），把币往中间收，挨不到两侧的墙。
//   高度 y(x, s) = S(s) + B(x)：S 是沿沟的剖面，B 是横向的坡。两个都是分段线性取样（同一张网格），
//   所以每个网格格子是一块平面：物理用一张三角网格当表面（FIX_INTERNAL_EDGES，NOTES 4.4），
//   下面每一格垫一块比表面低 SINK 的实心凸包（同核心的台面做法：防止快币穿过薄网格，也给沟口一个实心的前脸）。
//   画面（mountain.js）按同一份网格画，看到的就是算的。
//
// 核心的后挡板（layout 里的 'backWall'，从推板顶面一直到 topY）会把沟口整个堵住，这里把它的碰撞体拿掉，
// 换成一块只到 lipY 的「冰崖」：推板顶上的硬币照样被它挡住、刮到前面去；它上面就是沟口。
//
// 速度控制：冰面摩擦很小，光靠坡度硬币会越滑越快、冲过推板直接掉到第二层。所以上半段是「粉雪区」：
//   硬币中心在 s > snowFrom 时线性阻尼 = drag（相当于在雪里犁着走，速度 → 加速度 / drag，有上限、但永远不会停），
//   出了粉雪区恢复成核心的默认阻尼，在光冰上再加速一段，从沟口飞出去落在推板上。
//   雪炮打得近（落在粉雪里）→ 被雪拖慢，出沟口慢、落在推板靠后的地方；打得远（越过粉雪落在光冰上）→ 带着速度冲下来，落得靠前。
//
// 静止锁存：坡上的币总是在推板「后面」，核心的 _restNearPusher 会把它们算成挨着推板，不会锁成固定刚体；
//   这里另外每步清掉 calmT，并且加了「卡住轻推」兜底（stuck 计数，正常应该是 0）。
//
// 雪炮（SnowCannon）：山顶上一门能转的雪炮。硬币先在山体里的暗管里「摆」（看不见，同进币轨的做法），
//   到炮口变成真硬币，平躺着（轴和山坡的法线一致）沿炮管方向打出去，落到坡上滑下来。
//   玩家：↑ / W 炮口抬高（打得远），↓ / S 压低（打得近），Q / E 往左 / 右转。接口和原来的进币轨一样
//   （pitch / yaw / pitchRange / yawRange / setAim / steer / exitPos），pitch 是炮管的俯角（越大越朝下、打得越近）。
//   奖励的小球（红 / 蓝 / 金）也从雪炮里打出来（接管核心的 sim.spawnBall(color, 'shelf')）。

const DEG = Math.PI / 180;
const SINK = 0.06;

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// 确定性的值噪声（起伏的大尺度 swell 和小尺度 grit 用），返回约 -1 ~ 1
function hash2(i, j) {
  let h = (i * 374761393 + j * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, y) {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const fx = x - i;
  const fy = y - j;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash2(i, j);
  const b = hash2(i + 1, j);
  const c = hash2(i, j + 1);
  const d = hash2(i + 1, j + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function vfbm(x, y, oct) {
  let s = 0;
  let a = 0.5;
  let f = 1;
  let n = 0;
  for (let k = 0; k < oct; k++) {
    s += a * (vnoise(x * f, y * f) * 2 - 1);
    n += a;
    f *= 2.07;
    a *= 0.5;
  }
  return s / n;
}

// 岩石的形状：六条边的凸多边形「距离」（多边形范数），t = 1 − max_i (p·n_i / r_i)，0 = 岩脚，1 = 岩顶。
// 高度 = h·t 是一个每个面都是平面的矮棱锥。边的朝向和远近按 seed 错开，每块石头不一样。
// mountain.js 的冰沟材质（片元着色器）里有一份一模一样的，改这里要一起改
export const ROCK_EDGES = 6;
export function rockT(dx, dz, r, seed) {
  let m = 0;
  for (let i = 0; i < ROCK_EDGES; i++) {
    const a = seed * 1.7 + (i * 2 * Math.PI) / ROCK_EDGES + 0.35 * Math.sin(seed * 3.1 + i * 2.3);
    const ri = r * (0.8 + 0.35 * (0.5 + 0.5 * Math.sin(seed * 5.3 + i * 1.9)));
    m = Math.max(m, (dx * Math.cos(a) + dz * Math.sin(a)) / ri);
  }
  return 1 - m;
}

// 地形的几何描述（物理和画面共用）
export function buildSlope(cfg) {
  const g = cfg.geo;
  const c = cfg.snow;
  const bp = c.bumps || null;
  const wallZ = g.backWallZ;
  const STEP = c.step ?? 0.2; // 网格间距（x、s 一样）：雪包要画得圆，硬币 0.8，格子要比它小得多
  const XW = 5.2; // 冰沟的半宽（沟沿到这里为止，外面是山体）
  // 沿沟的取样：等距
  const ns = Math.round(c.len / STEP) + 1;
  const ds = c.len / (ns - 1);
  const sN = [];
  for (let j = 0; j < ns; j++) sN.push(+(j * ds).toFixed(5));
  // 剖面：坡度从 lipAngle 平滑过渡到 mainAngle，逐段积分出高度
  const angleAt = (s) => (c.lipAngle + (c.mainAngle - c.lipAngle) * smooth(c.bend[0], c.bend[1], s)) * DEG;
  const S = [c.lipY];
  for (let j = 1; j < ns; j++) S.push(S[j - 1] + ds * Math.tan(angleAt((sN[j] + sN[j - 1]) / 2)));
  // 横向：沟底平，两边的坡越来越陡（bankX 是折线的节点，中间线性插值）
  const xN = [0, c.floorHalfW, ...c.bankX];
  const B = xN.map((x) => (x <= c.floorHalfW ? 0 : c.bankRise * ((x - c.floorHalfW) / (c.bankX[c.bankX.length - 1] - c.floorHalfW)) ** 1.6));
  const bankY = (x) => {
    const ax = Math.abs(x);
    if (ax <= c.floorHalfW) return 0;
    for (let i = 1; i < xN.length; i++) {
      if (ax <= xN[i]) return B[i - 1] + ((B[i] - B[i - 1]) * (ax - xN[i - 1])) / (xN[i] - xN[i - 1]);
    }
    return B[B.length - 1];
  };
  const floorY = (s) => {
    if (s <= 0) return S[0];
    if (s >= c.len) return S[ns - 1];
    const j = Math.min(ns - 2, Math.floor(s / ds));
    return S[j] + ((S[j + 1] - S[j]) * (s - sN[j])) / ds;
  };
  const nx = Math.round((2 * XW) / STEP) + 1;
  const dx = (2 * XW) / (nx - 1);
  const xs = [];
  for (let i = 0; i < nx; i++) xs.push(+(-XW + i * dx).toFixed(5));

  // ---- 起伏（bumps 段，见 level5.js），叠在上面的平滑坡上。三个尺度：
  //   大：rolls（横贯坡面的几道大浪，沿沟方向一缓一急，经过下面的「填坑」之后变成一级级的台阶）+ swell（低频的左右起伏，把坡面拧歪）
  //   中：moguls 雪包、ridges 冰棱、troughs 浅槽
  //   小：rocks 露头的岩石（有棱角）、grit 碎冰（满坡的小疙瘩）、ripple 雪纹、tracks 被压出来的雪道痕迹（很浅）
  // 同时记下几张遮罩给画面上色用（岩石、冰面、雪道痕迹），见 masks
  const fadeAt = (x, s) => (bp ? (1 - smooth(bp.fadeX[0], bp.fadeX[1], Math.abs(x))) * smooth(bp.fadeS[0], bp.fadeS[1], s) * (1 - smooth(bp.fadeS[2], bp.fadeS[3], s)) : 0);
  const mask = { rock: 0, ice: 0, track: 0 };
  const layer = { big: 0, mid: 0, small: 0 };
  const bump = (x, s) => {
    mask.rock = mask.ice = mask.track = 0;
    layer.big = layer.mid = layer.small = 0;
    if (!bp) return 0;
    const m = fadeAt(x, s);
    if (m <= 0) return 0;
    // 大尺度在沟口那一段（光冰区，币快）收小一些，不然币在沟口前被抛起来、越过推板
    const mb = m * (bp.bigFrom ? smooth(bp.bigFrom[0], bp.bigFrom[1], s) : 1);
    let big = 0;
    if (bp.rolls) {
      // 大浪：一道道横贯坡面的波，波峰线是歪的、弯的（相位随 x 变），所以每道台阶的边缘斜着、左右高低不一样
      const r = bp.rolls;
      const ph = (2 * Math.PI * s) / r.wave + r.slant * x + r.wobble * Math.sin(x * 0.9 + 1.3) + (r.phase || 0);
      big += r.h * Math.sin(ph) * (0.75 + 0.25 * Math.sin(x * 0.6 - s * 0.4));
    }
    if (bp.swell) {
      // 低频的左右起伏：坡面一块块往左、往右歪，币被带着拐
      // 斜着的长波（顺坡往下，同一个 x 上左右的歪向一段一段地反过来 → 币走「之」字）+ 一点噪声打乱
      const w = bp.swell;
      const ph = (2 * Math.PI * x) / w.waveX + (2 * Math.PI * s) / w.waveS + (w.phase || 0);
      big += w.h * (Math.sin(ph) * (1 - (w.noise || 0)) + (w.noise || 0) * vfbm(x * 0.34 + 11.3, s * 0.28 + 4.1, 2) * 2);
    }
    let mid = 0;
    // 雪包：横向略宽的椭圆高斯包（滑雪道上的 mogul 是横着长的）。朝沟口那面（下坡面）收得更陡（front 倍），
    // 币翻过包顶会被抛起来一下；上坡那面反正会被「填坑」填成斜坡
    const front = bp.mogulFront ?? 0.8;
    for (const [mx, ms, r, mh] of bp.moguls || []) {
      const u = (x - mx) / r;
      const v = (s - ms) / (r * (s < ms ? front : 0.8));
      const q = u * u + v * v;
      if (q < 9) mid += mh * Math.exp(-q / 2);
    }
    // 冰棱：一段斜着的窄脊（到线段的距离的高斯），两头收尖。脊上是光冰
    for (const [x0, s0, x1, s1, w, rh] of bp.ridges || []) {
      const ex = x1 - x0;
      const es = s1 - s0;
      const t = Math.min(1, Math.max(0, ((x - x0) * ex + (s - s0) * es) / (ex * ex + es * es)));
      const d2 = (x - x0 - t * ex) ** 2 + (s - s0 - t * es) ** 2;
      if (d2 < 9 * w * w) {
        const e = Math.exp(-d2 / (2 * w * w)) * Math.sin(Math.PI * Math.min(1, Math.max(0.08, t)));
        mid += rh * e;
        mask.ice = Math.max(mask.ice, Math.min(1, e * 1.4));
      }
    }
    // 浅槽：顺着沟往下的一道浅沟（负的），两头渐变。槽底露出冰
    for (const [tx, s0, s1, w, d] of bp.troughs || []) {
      const u = (x - tx) / w;
      if (u * u > 9) continue;
      const k = smooth(s0, s0 + 0.6, s) * (1 - smooth(s1 - 0.6, s1, s));
      const e = Math.exp(-(u * u) / 2) * k;
      mid -= d * e;
      mask.ice = Math.max(mask.ice, e);
    }
    let small = 0;
    // 露头的岩石：一个六个面的不规则矮棱锥（每个面是平的，棱是直的，像一块碎岩），见 rockT。顶上是深色的岩石
    for (const [rx, rs, r, rh, seed = 0] of bp.rocks || []) {
      const dx = x - rx;
      const dz = s - rs;
      if (dx * dx + dz * dz > r * r * 2.6) continue;
      const t = rockT(dx, dz, r, seed);
      if (t <= 0) continue;
      small += rh * t;
      mask.rock = Math.max(mask.rock, Math.min(1, t * 3));
    }
    // 碎冰：满坡的小疙瘩（两层值噪声）
    if (bp.grit) {
      const r = bp.grit;
      small += r.h * vfbm(x * r.k + 3.7, s * r.k + 9.1, 2);
    }
    // 细碎的波纹（风吹出来的雪纹），斜着的两组正弦
    if (bp.ripple) {
      const r = bp.ripple;
      small += r.h * (Math.sin(x * r.k + s * r.k * 0.6) * 0.6 + Math.sin(x * r.k * 0.45 - s * r.k * 1.3 + 1.7) * 0.4);
    }
    // 雪道痕迹：几条弯来弯去的浅沟（一对板子压出来的两道），主要靠上色看出来
    for (const tr of bp.tracks || []) {
      if (s < tr.s0 || s > tr.s1) continue;
      const cx = tr.x + tr.amp * Math.sin((2 * Math.PI * s) / tr.wave + tr.phase);
      const k = smooth(tr.s0, tr.s0 + 0.5, s) * (1 - smooth(tr.s1 - 0.5, tr.s1, s));
      for (const off of [-0.16, 0.16]) {
        const u = (x - cx - off) / tr.w;
        if (u * u > 9) continue;
        const e = Math.exp(-(u * u) / 2) * k;
        small -= tr.d * e;
        mask.track = Math.max(mask.track, e);
      }
    }
    layer.big = big * mb;
    layer.mid = mid * m;
    layer.small = small * m;
    mask.rock *= m;
    mask.ice *= m;
    mask.track *= m;
    return layer.big + layer.mid + layer.small;
  };

  // 高度：剖面 + 横坡 + 起伏；再逐列（固定 x）从沟口往上扫一遍，保证沿沟往下每一格都至少有 minAngle 的坡：
  // 雪包上坡那一侧（背对沟口）原来会凹下去的地方被「雪」填平，坡上没有任何能把币兜住的坑（处处都有更低的邻居）
  const Y = new Float64Array(nx * ns);
  const N = nx * ns;
  // 给画面的遮罩（每个网格点一个数，0 ~ 1）：岩石、冰面、雪道痕迹、被「填坑」垫起来的雪的厚度
  const masks = { rock: new Float32Array(N), ice: new Float32Array(N), track: new Float32Array(N), fill: new Float32Array(N) };
  // 各尺度的起伏（统计 / 汇报用）
  const layers = { big: new Float32Array(N), mid: new Float32Array(N), small: new Float32Array(N) };
  const tMin = Math.tan(((bp && bp.minAngle) || 0) * DEG);
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < ns; j++) {
      const k = j * nx + i;
      const y0 = S[j] + bankY(xs[i]) + bump(xs[i], sN[j]);
      masks.rock[k] = mask.rock;
      masks.ice[k] = mask.ice;
      masks.track[k] = mask.track;
      layers.big[k] = layer.big;
      layers.mid[k] = layer.mid;
      layers.small[k] = layer.small;
      let y = y0;
      if (j > 0 && bp) y = Math.max(y, Y[(j - 1) * nx + i] + ds * tMin);
      masks.fill[k] = y - y0;
      Y[k] = y;
    }
  }
  // 往下压的包络：每个网格点取周围 lowR 以内的最低点。山体网格（0.42 一格）在沟里用它，
  // 插值出来的面一定在冰沟表面以下（不会从雪包之间顶出来）
  const lowR = Math.ceil(0.85 / STEP);
  const Ylow = new Float64Array(N);
  {
    const tmp = new Float64Array(N);
    for (let j = 0; j < ns; j++) {
      for (let i = 0; i < nx; i++) {
        let m = Infinity;
        for (let ii = Math.max(0, i - lowR); ii <= Math.min(nx - 1, i + lowR); ii++) m = Math.min(m, Y[j * nx + ii]);
        tmp[j * nx + i] = m;
      }
    }
    for (let j = 0; j < ns; j++) {
      for (let i = 0; i < nx; i++) {
        let m = Infinity;
        for (let jj = Math.max(0, j - lowR); jj <= Math.min(ns - 1, j + lowR); jj++) m = Math.min(m, tmp[jj * nx + i]);
        Ylow[j * nx + i] = m;
      }
    }
  }
  const vertices = [];
  for (let j = 0; j < ns; j++) for (let i = 0; i < nx; i++) vertices.push(xs[i], Y[j * nx + i], wallZ - sN[j]);
  const indices = [];
  // 法线朝上：(i, j) 格子的四个角 a(i,j) b(i+1,j) c(i+1,j+1) d(i,j+1)；j 增大 = 往 −z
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
  // 某点的表面高度：按网格的三角形精确插值（和碰撞的三角网格一致）
  const heightAt = (x, z) => {
    const s = Math.min(c.len, Math.max(0, sAt(z)));
    const fx = (Math.min(XW, Math.max(-XW, x)) + XW) / dx;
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
  // 起伏本身（画面上色用：雪包顶白、槽底蓝）
  const reliefAt = (x, z) => heightAt(x, z) - floorY(sAt(z)) - bankY(x);
  // 网格上的数组按 (x, z) 双线性取样
  const sample = (arr, x, z) => {
    const s = Math.min(c.len, Math.max(0, sAt(z)));
    const fx = (Math.min(XW, Math.max(-XW, x)) + XW) / dx;
    const fs = s / ds;
    const i = Math.min(nx - 2, Math.floor(fx));
    const j = Math.min(ns - 2, Math.floor(fs));
    const u = fx - i;
    const w = fs - j;
    const a = arr[j * nx + i] * (1 - u) + arr[j * nx + i + 1] * u;
    const b = arr[(j + 1) * nx + i] * (1 - u) + arr[(j + 1) * nx + i + 1] * u;
    return a * (1 - w) + b * w;
  };
  // 某点往下压的包络（山体在沟里用，见上面 Ylow）
  const lowAt = (x, z) => sample(Ylow, x, z);

  return { angleAt, wallZ, len: c.len, lipY: c.lipY, halfW: XW, step: STEP, sN, S, xs, nx, ns, Y, mesh: { vertices, indices }, floorY, bankY, heightAt, normalAt, reliefAt, lowAt, sample, masks, layers, topY: S[ns - 1] };
}

// 一组点 [x, y, z, ...] 偏离最小二乘平面 y = a + b·x + c·z 的程度（残差的最大 − 最小）
function blockBend(p) {
  const n = p.length / 3;
  let mx = 0;
  let mz = 0;
  let my = 0;
  for (let q = 0; q < p.length; q += 3) {
    mx += p[q];
    my += p[q + 1];
    mz += p[q + 2];
  }
  mx /= n;
  my /= n;
  mz /= n;
  let sxx = 0;
  let szz = 0;
  let sxz = 0;
  let sxy = 0;
  let szy = 0;
  for (let q = 0; q < p.length; q += 3) {
    const x = p[q] - mx;
    const z = p[q + 2] - mz;
    const y = p[q + 1] - my;
    sxx += x * x;
    szz += z * z;
    sxz += x * z;
    sxy += x * y;
    szy += z * y;
  }
  const det = sxx * szz - sxz * sxz;
  const b = det > 1e-12 ? (sxy * szz - szy * sxz) / det : 0;
  const c = det > 1e-12 ? (szy * sxx - sxy * sxz) / det : 0;
  let lo = Infinity;
  let hi = -Infinity;
  for (let q = 0; q < p.length; q += 3) {
    const r = p[q + 1] - my - b * (p[q] - mx) - c * (p[q + 2] - mz);
    lo = Math.min(lo, r);
    hi = Math.max(hi, r);
  }
  return hi - lo;
}

// 把一个法线方向 n 转成「圆柱轴 (0,1,0) → n」的四元数
function quatUpTo(n) {
  const d = n.y;
  if (d > 0.99999) return { x: 0, y: 0, z: 0, w: 1 };
  // 轴 = (0,1,0) × n = (n.z, 0, −n.x)
  const ax = n.z;
  const az = -n.x;
  const al = Math.hypot(ax, az);
  const ang = Math.acos(Math.max(-1, Math.min(1, d)));
  const s = Math.sin(ang / 2) / al;
  return { x: ax * s, y: 0, z: az * s, w: Math.cos(ang / 2) };
}

export class SnowSlope {
  constructor(sim, cfg) {
    const R = sim.R;
    this.sim = sim;
    this.cfg = cfg.snow;
    const g = cfg.geo;
    const L = (this.L = buildSlope(cfg));
    const c = this.cfg;

    // ---- 拿掉核心的后挡板（它一直到 topY，会把沟口堵死），换成只到 lipY 的冰崖 ----
    const lay = sim.layout.boxes.find((b) => b.id === 'backWall');
    if (lay) {
      const victims = [];
      sim.world.forEachCollider((col) => {
        const t = col.translation();
        if (Math.abs(t.x - lay.c[0]) + Math.abs(t.y - lay.c[1]) + Math.abs(t.z - lay.c[2]) > 1e-3) return;
        const h = col.halfExtents && col.halfExtents();
        if (h && Math.abs(h.x - lay.h[0]) + Math.abs(h.y - lay.h[1]) + Math.abs(h.z - lay.h[2]) < 1e-3) victims.push(col);
      });
      for (const v of victims) sim.world.removeCollider(v, false);
      this.removedBackWall = victims.length;
    }
    const fixed = sim.world.createRigidBody(R.RigidBodyDesc.fixed());
    const W = g.halfW + g.sideT;
    sim.world.createCollider(
      R.ColliderDesc.cuboid(W, (c.lipY - g.shelfTopY) / 2, 0.6)
        .setTranslation(0, (c.lipY + g.shelfTopY) / 2, L.wallZ - 0.6)
        .setFriction(0.05)
        .setFrictionCombineRule(R.CoefficientCombineRule.Min)
        .setRestitution(0),
      fixed,
    );

    // ---- 冰面：一整张三角网格 + 下面垫实心凸包 ----
    // 凸包每块管 BLK × BLK 格：顶面是这些网格点往下 SINK 的上包络。雪包之间的凹处，上包络会比真实表面高出
    // 「这一块里表面的弯曲量」，雪包的曲率下 2 × 2 格（0.4）最多约 0.02，SINK 取 0.06 就一定在表面下面
    const ice = (desc) =>
      desc.setFriction(c.friction).setFrictionCombineRule(R.CoefficientCombineRule.Min).setRestitution(0.05).setRestitutionCombineRule(R.CoefficientCombineRule.Min);
    sim.world.createCollider(ice(R.ColliderDesc.trimesh(new Float32Array(L.mesh.vertices), new Uint32Array(L.mesh.indices), R.TriMeshFlags.FIX_INTERNAL_EDGES)), fixed);
    const V = L.mesh.vertices;
    const BLK = 2;
    this.hulls = 0;
    for (let j = 0; j + 1 < L.ns; j += BLK) {
      for (let i = 0; i + 1 < L.nx; i += BLK) {
        const raw = [];
        for (let jj = j; jj <= Math.min(L.ns - 1, j + BLK); jj++) {
          for (let ii = i; ii <= Math.min(L.nx - 1, i + BLK); ii++) {
            const k = jj * L.nx + ii;
            raw.push(V[k * 3], V[k * 3 + 1], V[k * 3 + 2]);
          }
        }
        // 起伏大了以后，这一块里表面的弯曲量可能超过 SINK（岩石脚下、雪包之间的凹处）：
        // 用最小二乘平面拟合这几个点，凸包的上包络最多比表面高「残差的最大 − 最小」，就多往下压这么多
        const sink = SINK + blockBend(raw);
        const pts = [];
        for (let q = 0; q < raw.length; q += 3) pts.push(raw[q], raw[q + 1] - sink, raw[q + 2], raw[q], raw[q + 1] - sink - 1.4, raw[q + 2]);
        const d = R.ColliderDesc.convexHull(new Float32Array(pts));
        if (d) {
          sim.world.createCollider(ice(d), fixed);
          this.hulls++;
        }
      }
    }
    // 山顶的挡墙：沟的最上端立一堵，往回溅的币不会翻到山后面去
    const top = L.topY;
    sim.world.createCollider(
      R.ColliderDesc.cuboid(W + 1, 1.5, 0.3).setTranslation(0, top + 1.2, L.wallZ - L.len - 0.3).setFriction(0.05).setRestitution(0),
      fixed,
    );

    this.nudges = 0;
    this.maxSpeed = 0;
  }

  // 这枚硬币此刻在冰沟上（后挡板正面以后、沟口高度附近以上）
  onSlope(p) {
    return p.z < this.L.wallZ + 0.02 && p.y > this.cfg.lipY - 0.6;
  }

  // 每步（afterStep）：粉雪区的阻尼、清 calmT、卡住轻推
  afterStep(dt) {
    const sim = this.sim;
    const c = this.cfg;
    const L = this.L;
    for (const coin of sim.coins) {
      if (coin.state !== 'live' || coin.rest === 2) continue;
      const p = coin.body.translation();
      if (globalThis.M5DEBUG && !Number.isFinite(p.x)) {
        console.log('[NaN]', coin.id, coin.kind, coin.src, sim.time.toFixed(3), JSON.stringify(coin._dbg));
        globalThis.M5DEBUG = 0;
      }
      if (globalThis.M5DEBUG) coin._dbg = { p: { ...p }, v: { ...coin.body.linvel() }, w: { ...coin.body.angvel() }, rest: coin.rest, type: coin.body.bodyType() };
      const on = this.onSlope(p);
      const s = L.wallZ - p.z;
      // 只拖贴着雪面的币（中心离表面不到一个半径多一点）：雪炮打出去还在空中的、被雪包弹起来的不拖，
      // 否则抬高炮口也飞不远（以前就是这样，俯仰几乎不改变落点）
      const above = on && s > 0 ? p.y - L.heightAt(p.x, p.z) : Infinity;
      // 限速：起伏大了以后，币从陡坎上冲下来、在包顶上腾空（腾空时不受雪的阻力）会带着很大的速度进光冰区，
      // 冲过推板直接掉到第二层。光冰区（s < snowFrom）里顺坡速度超过 capV 的，多加一道 capDrag 的阻力（贴地或离地 1 以内都算）
      if (c.capV && above < 1.0 && s < c.snowFrom) {
        const a = L.angleAt(s);
        const tz = Math.cos(a);
        const ty = -Math.sin(a);
        const v = coin.body.linvel();
        const vd = v.y * ty + v.z * tz;
        if (vd > c.capV) {
          const f = (vd - c.capV) * (1 - Math.exp(-c.capDrag * dt));
          coin.body.setLinvel({ x: v.x, y: v.y - f * ty, z: v.z - f * tz }, true);
        }
      }
      if (above < 0.5) {
        // 顺坡方向的阻力（粉雪 / 冰面上犁出来的阻力）：只拖慢「顺着沟往下」的那个分量，横向的速度留着
        // （雪炮往左右打出去的币才能斜着滑到沟的两边）。下坡方向 t = (0, −sin a, cos a)，a 是这一段沟的坡度
        const k = s > c.snowFrom ? c.drag : c.iceDrag;
        const a = L.angleAt(s);
        const tz = Math.cos(a);
        const ty = -Math.sin(a);
        const v = coin.body.linvel();
        const vd = v.y * ty + v.z * tz;
        if (vd > 0) {
          const f = vd * (1 - Math.exp(-k * dt));
          coin.body.setLinvel({ x: v.x, y: v.y - f * ty, z: v.z - f * tz }, true);
        }
      }
      if (!on) {
        coin.slopeT = 0;
        continue;
      }
      coin.calmT = 0;
      const v = coin.body.linvel();
      const sp = Math.hypot(v.x, v.y, v.z);
      if (sp > this.maxSpeed) this.maxSpeed = sp;
      if (sp < 0.15) {
        coin.slopeT = (coin.slopeT || 0) + dt;
        if (coin.slopeT > 0.8) {
          coin.slopeT = 0;
          this.nudges++;
          if (globalThis.M5DEBUG) console.log(`[坡上卡住] t=${sim.time.toFixed(2)} (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`);
          const m = coin.body.mass();
          coin.body.applyImpulse({ x: -Math.sign(p.x) * 0.5 * m, y: 0.6 * m, z: 2.0 * m }, true);
        }
      } else coin.slopeT = 0;
    }
  }
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export class SnowCannon {
  constructor(sim, opt, slope) {
    this.sim = sim;
    this.cfg = opt;
    this.slope = slope;
    // 转轴：沟顶往下 opt.back、离坡面 opt.height 的地方（沟的中线上）
    const L = slope.L;
    const ps = L.len - opt.back;
    this.pivot = { x: opt.x ?? 0, y: L.floorY(ps) + opt.height, z: L.wallZ - ps };
    this.barrel = opt.barrel;
    this.pitch = opt.pitch;
    this.yaw = opt.yaw;
    this.pitchRange = opt.pitchRange;
    this.yawRange = opt.yawRange;
    this.turnSpeed = opt.turnSpeed ?? 20;
    // 自动左右摆（像第四关山顶的木滑槽）：yaw = center + amp·k·sin(2π·t / period)。
    // 按住 Q / E：接管方向（那一刻把中心设成炮口当前的朝向、摆动停下），炮口跟着按键转；
    // 松开后以新的朝向为中心重新摆起来（摆幅在 fadeIn 秒里从 0 长回来，不会跳）。
    // 中心离转角范围的边不到 amp 时摆幅跟着收小（炮口不会顶在头上停一下）
    const sw = opt.swing || {};
    this.swing = { amp: sw.amp ?? 0, period: sw.period ?? 5, fadeIn: sw.fadeIn ?? 1.2, t: 0, k: 1 };
    this.center = opt.yaw;
    this.holding = false;
    this.riders = []; // 山体暗管里的硬币 / 小球 { s, kind, color, src }
    this.serial = 0;
    this.steering = 0;
    this.kick = 0; // 刚打出去一枚：1，之后衰减（画面上炮口闪一下、炮管往后坐一下）
    this.ver = 0;
    this.shots = 0;
    this._dir = { x: 0, y: 0, z: 0 };
    this._aim();
  }

  // 炮管方向（单位向量）：yaw 往 +x 偏为正，pitch 是俯角（往下为正）
  _aim() {
    const p = this.pitch * DEG;
    const y = this.yaw * DEG;
    Object.assign(this._dir, { x: Math.cos(p) * Math.sin(y), y: -Math.sin(p), z: Math.cos(p) * Math.cos(y) });
    this.ver++;
  }

  get dir() {
    return this._dir;
  }

  // 炮口（硬币变成真刚体的地方）
  exitPos() {
    const d = this._dir;
    return { x: this.pivot.x + d.x * this.barrel, y: this.pivot.y + d.y * this.barrel, z: this.pivot.z + d.z * this.barrel };
  }

  // 兼容原来进币轨的字段（scripts/m5-test.mjs 打印「轨口」）
  get to() {
    return this.exitPos();
  }

  // 直接定角度（脚本 / 控制台用）：yaw 同时是摆动的中心。要固定朝向不摆，先把 swing.amp 设成 0
  setAim(pitch, yaw) {
    if (!Number.isFinite(pitch) || !Number.isFinite(yaw)) return false;
    this.center = clamp(yaw, this.yawRange[0], this.yawRange[1]);
    this.swing.t = 0;
    return this._set(pitch, this.center);
  }

  _set(pitch, yaw) {
    const p = clamp(pitch, this.pitchRange[0], this.pitchRange[1]);
    const y = clamp(yaw, this.yawRange[0], this.yawRange[1]);
    if (p === this.pitch && y === this.yaw) return false;
    this.pitch = p;
    this.yaw = y;
    this._aim();
    return true;
  }

  // 每步调一次（beforeStep）。dp > 0 = 压低（打得近），dy > 0 = 往右（+x）；dy ≠ 0 = 按着 Q / E
  steer(dp, dy, dt) {
    const w = this.turnSpeed * dt;
    const sw = this.swing;
    if (dy) {
      if (!this.holding) {
        this.holding = true;
        this.center = this.yaw; // 从炮口此刻的朝向接着转，不跳
      }
      this.center = clamp(this.center + dy * w, this.yawRange[0], this.yawRange[1]);
      sw.k = 0;
      sw.t = 0;
      this.steering = 1;
    } else {
      this.holding = false;
      sw.t += dt;
      sw.k = Math.min(1, sw.k + dt / sw.fadeIn);
    }
    if (dp) this.steering = 1;
    const room = Math.min(this.center - this.yawRange[0], this.yawRange[1] - this.center);
    const amp = Math.min(sw.amp, Math.max(0, room)) * sw.k;
    const yaw = this.center + amp * Math.sin((2 * Math.PI * sw.t) / sw.period);
    this._set(this.pitch + dp * w, yaw);
  }

  // 往暗管里放一枚。暗管入口还被上一枚占着就返回 null
  drop(kind = 'coin', color = null, src = undefined) {
    const last = this.riders[this.riders.length - 1];
    if (last && last.s < this.cfg.gap) return null;
    const r = { id: ++this.serial, s: 0, kind: 'rider', what: kind, color, src, coin: null, radius: this.sim.cfg.coin.radius, planar: false };
    // 调用方（规则层、scripts/sim-test.mjs）会把返回值当硬币读：垫一个 body，打出去之前位置报炮口，之后转给真硬币
    r.body = {
      translation: () => (r.coin ? r.coin.body.translation() : this.exitPos()),
      rotation: () => (r.coin ? r.coin.body.rotation() : { x: 0, y: 0, z: 0, w: 1 }),
      linvel: () => (r.coin ? r.coin.body.linvel() : { x: 0, y: 0, z: 0 }),
      isSleeping: () => (r.coin ? r.coin.body.isSleeping() : false),
    };
    Object.defineProperty(r, 'state', { get: () => (r.coin ? r.coin.state : 'live'), configurable: true });
    Object.defineProperty(r, 'rest', { get: () => (r.coin ? r.coin.rest : 0), configurable: true });
    this.riders.push(r);
    return r;
  }

  _muzzleFree(e) {
    const lim = 0.95;
    for (const c of this.sim.coins) {
      const p = c.body.translation();
      if ((p.x - e.x) ** 2 + (p.y - e.y) ** 2 + (p.z - e.z) ** 2 < lim * lim) return false;
    }
    return true;
  }

  step(dt) {
    const sim = this.sim;
    const o = this.cfg;
    this.kick = Math.max(0, this.kick - dt * 4);
    this.steering = Math.max(0, this.steering - dt * 4);
    let limit = Infinity;
    for (const r of this.riders) {
      r.s = Math.min(r.s + o.feedSpeed * dt, limit, o.feedLen);
      limit = r.s - o.gap;
    }
    const r = this.riders[0];
    if (!r || r.s < o.feedLen) return;
    const e = this.exitPos();
    if (!this._muzzleFree(e)) return;
    this.riders.shift();
    const d = this._dir;
    const v = o.speed * (1 + (sim.rng() * 2 - 1) * o.jitter);
    // 平躺着打出去：硬币的轴对着落点附近山坡的法线，落上去是整个面贴着坡，直接滑
    const n = this.slope.L.normalAt(e.x, e.z + 2.5);
    const vel = { x: d.x * v, y: d.y * v, z: d.z * v };
    let coin;
    if (r.what === 'ball') coin = sim.spawnCoin({ x: e.x, y: e.y, z: e.z, type: r.color, ball: true, vel });
    else coin = sim.spawnCoin({ x: e.x, y: e.y, z: e.z, rot: quatUpTo(n), vel, angvel: { x: 0, y: 0, z: 0 } });
    coin.src = r.src;
    r.coin = coin;
    this.kick = 1;
    this.shots++;
  }
}
