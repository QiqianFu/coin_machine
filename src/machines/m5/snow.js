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
const SINK = 0.03;

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// 地形的几何描述（物理和画面共用）
export function buildSlope(cfg) {
  const g = cfg.geo;
  const c = cfg.snow;
  const wallZ = g.backWallZ;
  // 沿沟的取样：沟口附近密一点
  const sN = [];
  for (let s = 0; s < c.len - 1e-6; s += s < 1.2 ? 0.2 : 0.4) sN.push(+s.toFixed(4));
  sN.push(c.len);
  // 剖面：坡度从 lipAngle 平滑过渡到 mainAngle，逐段积分出高度
  const angleAt = (s) => (c.lipAngle + (c.mainAngle - c.lipAngle) * smooth(c.bend[0], c.bend[1], s)) * DEG;
  const S = [c.lipY];
  for (let i = 1; i < sN.length; i++) {
    const a = angleAt((sN[i] + sN[i - 1]) / 2);
    S.push(S[i - 1] + (sN[i] - sN[i - 1]) * Math.tan(a));
  }
  // 横向：沟底平，两边的坡越来越陡
  const xN = [0, c.floorHalfW];
  for (const x of c.bankX) xN.push(x);
  const B = xN.map((x) => (x <= c.floorHalfW ? 0 : c.bankRise * ((x - c.floorHalfW) / (c.bankX[c.bankX.length - 1] - c.floorHalfW)) ** 1.6));
  const xs = [];
  const bs = [];
  for (let i = xN.length - 1; i > 0; i--) {
    xs.push(-xN[i]);
    bs.push(B[i]);
  }
  for (let i = 0; i < xN.length; i++) {
    if (xN[i] === 0) continue;
    xs.push(xN[i]);
    bs.push(B[i]);
  }
  // 沟底中间那一格是平的，不需要 x = 0 的取样（xs 里没有 0）
  const nx = xs.length;
  const ns = sN.length;
  const vertices = [];
  for (let j = 0; j < ns; j++) for (let i = 0; i < nx; i++) vertices.push(xs[i], S[j] + bs[i], wallZ - sN[j]);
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
  // 沟底中线的高度（插值）
  const floorY = (s) => {
    if (s <= 0) return S[0];
    for (let j = 1; j < ns; j++) {
      if (s <= sN[j]) return S[j - 1] + ((S[j] - S[j - 1]) * (s - sN[j - 1])) / (sN[j] - sN[j - 1]);
    }
    return S[ns - 1];
  };
  const bankY = (x) => {
    const ax = Math.abs(x);
    if (ax <= c.floorHalfW) return 0;
    for (let i = 1; i < xN.length; i++) {
      if (ax <= xN[i]) return B[i - 1] + ((B[i] - B[i - 1]) * (ax - xN[i - 1])) / (xN[i] - xN[i - 1]);
    }
    return B[B.length - 1];
  };
  // 某点的表面高度和朝上的法线
  const heightAt = (x, z) => floorY(sAt(z)) + bankY(x);
  const normalAt = (x, z) => {
    const e = 0.05;
    const dx = (heightAt(x + e, z) - heightAt(x - e, z)) / (2 * e);
    const dz = (heightAt(x, z + e) - heightAt(x, z - e)) / (2 * e);
    const l = Math.hypot(dx, 1, dz);
    return { x: -dx / l, y: 1 / l, z: -dz / l };
  };

  return { angleAt, wallZ, len: c.len, lipY: c.lipY, sN, S, xs, bs, nx, ns, mesh: { vertices, indices }, floorY, bankY, heightAt, normalAt, topY: S[ns - 1] };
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

    // ---- 冰面：一整张三角网格 + 每格垫一块实心凸包 ----
    const ice = (desc) =>
      desc.setFriction(c.friction).setFrictionCombineRule(R.CoefficientCombineRule.Min).setRestitution(0.05).setRestitutionCombineRule(R.CoefficientCombineRule.Min);
    sim.world.createCollider(ice(R.ColliderDesc.trimesh(new Float32Array(L.mesh.vertices), new Uint32Array(L.mesh.indices), R.TriMeshFlags.FIX_INTERNAL_EDGES)), fixed);
    const V = L.mesh.vertices;
    const P = (k) => [V[k * 3], V[k * 3 + 1], V[k * 3 + 2]];
    for (let j = 0; j + 1 < L.ns; j++) {
      for (let i = 0; i + 1 < L.nx; i++) {
        const ks = [j * L.nx + i, j * L.nx + i + 1, (j + 1) * L.nx + i, (j + 1) * L.nx + i + 1];
        const pts = [];
        for (const k of ks) {
          const [x, y, z] = P(k);
          pts.push(x, y - SINK, z, x, y - SINK - 1.4, z);
        }
        const d = R.ColliderDesc.convexHull(new Float32Array(pts));
        if (d) sim.world.createCollider(ice(d), fixed);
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
      if (on && s > 0) {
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

  setAim(pitch, yaw) {
    if (!Number.isFinite(pitch) || !Number.isFinite(yaw)) return false;
    const p = clamp(pitch, this.pitchRange[0], this.pitchRange[1]);
    const y = clamp(yaw, this.yawRange[0], this.yawRange[1]);
    if (p === this.pitch && y === this.yaw) return false;
    this.pitch = p;
    this.yaw = y;
    this._aim();
    return true;
  }

  // dp > 0 = 压低（打得近），dy > 0 = 往右（+x）
  steer(dp, dy, dt) {
    if (!dp && !dy) return;
    const w = this.turnSpeed * dt;
    if (this.setAim(this.pitch + dp * w, this.yaw + dy * w)) this.steering = 1;
  }

  // 往暗管里放一枚。暗管入口还被上一枚占着就返回 null
  drop(kind = 'coin', color = null) {
    const last = this.riders[this.riders.length - 1];
    if (last && last.s < this.cfg.gap) return null;
    const r = { id: ++this.serial, s: 0, kind: 'rider', what: kind, color, src: undefined, coin: null, radius: this.sim.cfg.coin.radius, planar: false };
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
