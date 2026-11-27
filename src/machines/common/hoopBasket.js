// 出币槽里的实体小篮子（第三、四关共用）：几何描述 + Rapier 碰撞体 + 进筐判定。不 import three，能在 Node 里无头跑。
// 画面在各关自己的 view.js 里画，几何（篮圈的一圈点、网兜的收口比例和深度）全部从这里的 geo 读，看到的就是算的。
//
// 结构（篮子的局部坐标：原点在篮圈管心那一圈的中心，y 向上；x / z 和世界同向）：
//   篮圈  圆角矩形的一圈金属管：管心是一圈点 loop（半宽 A、半深 B；前面两个角圆角半径 r，
//         贴着台面那两个后角只有 rb，近乎直角），管子半径 tube。
//         碰撞体 = 沿着这圈点一段一段的胶囊体（半径 = tube），接头处是球面，整圈是光滑的圆管：
//         硬币砸在圈上会弹开，搭在圈上会滚下去（圈顶是圆的，没有平台可以停）
//   网兜  从篮圈往下收的一圈斜面：上沿就是篮圈的管心，下沿是同一圈点按 taper 缩小、往下 depth。
//         碰撞体 = 每一小段一块薄的凸包（厚 NET_T，往外长），底下再盖一块薄底板
//   摆放  篮圈的后边贴着台面的前端面（出币口下面那堵面），管心埋进面里 embed：
//         实测从前沿掉下去的硬币，穿过篮圈高度时 z 都在 5.55 ~ 6.3（贴着前端面往下掉），
//         所以篮子挂在前端面上，前后方向基本都罩得住，难度主要看左右开口。
//         篮子前沿离出币槽的前挡板（z = trayZ）要留一条比硬币直径还宽的缝（关卡里把槽加深，geo.trayDepth）：
//         缝只比硬币厚一点的话，平躺的硬币会一头搭在篮圈上、一头顶着挡板卡住（实测过）；
//         后边埋进台面前端面，圆管露出来的那一半是朝篮子里斜下去的，贴着前端面掉下来的硬币只会被拨进篮子
//         后角做成近乎直角：后角要是大圆角，圆管从前端面上弯出去，圆管和前端面之间会夹出一道上宽下窄的缝，
//         贴着前端面立着掉下来的硬币会被夹在这道缝里（实测过）；直角的话侧边圆管是垂直顶在面上的，硬币搭上去只会往两边滚
//         篮圈两侧（x 方向）是敞开的，砸在侧边上的硬币往里或往外滚下去
//
// 进筐判定：硬币（或小球）的中心沉到篮圈管心以下 enterDepth，而且水平位置在这一高度的网兜以内 → 进筐。
//   只有硬币发 'basket'（每枚一次，c.basketed）；小球进了篮子只是被收走（它掉出出币口时核心已经结算过了）。
//   篮圈在核心的结算线（y = −0.6）以下，碰到篮子的硬币都已经算过 win，不会被静止锁存锁住。
// 收走：进筐后 holdTime 秒（让人看见它落进网兜里），把刚体从世界里删掉。
// 兜底：篮子附近（圈上、圈和墙之间）慢到几乎不动超过 stuckTime 的硬币，叫醒并轻推一下（nudges 计数，正常应该是 0）。

const NET_T = 0.035; // 网兜碰撞体的厚度（往外长，里面那一面就是画出来的网面）
const BOTTOM_T = 0.04;

// 圆角矩形的一圈点（y = 0），从 +x 边的 +z 角开始逆时针（俯视从 +y 往下看）。r：前面（+z）两个角的圆角半径，
// rb：后面（−z）两个角的（默认同 r）。和画面共用
export function roundRectLoop(A, B, r, rb = r, n = 6) {
  const pts = [];
  const corners = [
    [A - r, B - r, 0, r],
    [-(A - r), B - r, Math.PI / 2, r],
    [-(A - rb), -(B - rb), Math.PI, rb],
    [A - rb, -(B - rb), Math.PI * 1.5, rb],
  ];
  for (const [cx, cz, a0, rr] of corners) {
    for (let i = 0; i <= n; i++) {
      const t = a0 + (i / n) * (Math.PI / 2);
      pts.push({ x: cx + Math.cos(t) * rr, z: cz + Math.sin(t) * rr });
    }
  }
  return pts;
}

// 由关卡配置算出篮子的几何。bk 见 level3.js 的 m3.basket / level4.js 的 basket
export function basketGeometry(cfg, geo) {
  const bk = { ...BASKET_DEFAULTS, ...cfg };
  const tube = bk.tube;
  const A = bk.halfW + tube; // 管心的半宽：内侧净宽 = 2 × halfW
  const B = bk.halfD + tube;
  const r = Math.min(bk.corner, A - 0.02, B - 0.02);
  const rb = Math.min(bk.backCorner, r);
  // 后边的管心埋进台面前端面 embed
  const z = geo.bedFrontZ - bk.embed + B;
  const loop = roundRectLoop(A, B, r, rb, 6);
  return {
    x: bk.x,
    y: bk.y,
    z,
    A,
    B,
    r,
    rb,
    tube,
    depth: bk.depth,
    taper: bk.taper,
    loop,
    bedFrontZ: geo.bedFrontZ,
    halfW: bk.halfW,
    halfD: bk.halfD,
    // 前沿（管子外皮）的 z，和前挡板之间那条缝
    frontZ: z + B + tube,
    frontGap: geo.bedFrontZ + (geo.trayDepth ?? 1.5) - (z + B + tube),
  };
}

// 圆角矩形的有向距离（< 0 在里面）。前后两头的圆角不一样：dz < 0 那一半用 rb
function rrDist(dx, dz, A, B, r, rb) {
  if (dz < 0) r = rb;
  const qx = Math.abs(dx) - (A - r);
  const qz = Math.abs(dz) - (B - r);
  const ox = qx > 0 ? qx : 0;
  const oz = qz > 0 ? qz : 0;
  return Math.hypot(ox, oz) + Math.min(Math.max(qx, qz), 0) - r;
}

// 物理参数的默认值（关卡配置里写了就用关卡的）
export const BASKET_DEFAULTS = {
  tube: 0.075, // 篮圈管子的半径
  corner: 0.3, // 前面两个角的圆角半径（管心）
  backCorner: 0.04, // 贴着台面前端面的两个后角的圆角半径
  embed: 0.02, // 后边的管心埋进台面前端面多少
  depth: 0.58, // 网兜的深度（管心往下）
  taper: 0.55, // 网兜下沿缩到篮圈的多少倍
  friction: 0.05, // 很滑（Min 规则合成）：硬币搭在圈上、靠在圈和墙之间都待不住
  rimRestitution: 0.3, // 砸在篮圈上弹一下
  netRestitution: 0.05,
  enterDepth: 0.04, // 中心沉到管心以下这么深、又在网兜里面，算进筐（斜靠在后沿上、叠在别的硬币上的，中心只沉到 0.1 左右）
  holdTime: 0.35, // 进筐后多久收走
  stuckTime: 0.5, // 兜底：在篮子附近几乎不动这么久就轻推
};

export class HoopBasket {
  constructor(sim, cfg) {
    const bk = { ...BASKET_DEFAULTS, ...cfg };
    this.sim = sim;
    this.cfg = bk;
    const G = basketGeometry(bk, sim.cfg.geo);
    this.geo = G;
    this.count = 0; // 进筐的硬币数
    this.removed = 0; // 收走的硬币 / 小球数
    this.nudges = 0; // 兜底轻推次数（正常应该是 0）
    this.lastNudge = null;
    this._build();
  }

  _build() {
    const R = this.sim.R;
    const world = this.sim.world;
    const G = this.geo;
    const c = this.cfg;
    const body = world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(G.x, G.y, G.z));
    this.body = body;
    const fr = R.CoefficientCombineRule.Min;
    const loop = G.loop;
    const n = loop.length;
    // 篮圈：一段一段的胶囊体（胶囊沿局部 y，转到这一段的方向上）
    for (let i = 0; i < n; i++) {
      const p = loop[i];
      const q = loop[(i + 1) % n];
      const dx = q.x - p.x;
      const dz = q.z - p.z;
      const len = Math.hypot(dx, dz);
      if (len < 1e-6) continue;
      // 把 (0,1,0) 转到 (dx,0,dz)/len：转轴 y × d = (dz, 0, −dx)/len，转 90°
      const s = Math.SQRT1_2 / len;
      const desc = R.ColliderDesc.capsule(len / 2, G.tube)
        .setTranslation((p.x + q.x) / 2, 0, (p.z + q.z) / 2)
        .setRotation({ x: dz * s, y: 0, z: -dx * s, w: Math.SQRT1_2 })
        .setFriction(c.friction)
        .setFrictionCombineRule(fr)
        .setRestitution(c.rimRestitution);
      world.createCollider(desc, body);
    }
    // 网兜：每一段一块薄凸包，上沿 = 篮圈管心，下沿 = 缩小 taper 倍、往下 depth；往外长 NET_T
    const k = G.taper;
    const yb = -G.depth;
    for (let i = 0; i < n; i++) {
      const p = loop[i];
      const q = loop[(i + 1) % n];
      const dx = q.x - p.x;
      const dz = q.z - p.z;
      const len = Math.hypot(dx, dz);
      if (len < 1e-6) continue;
      // 这一段朝外的水平法线
      let nx = dz / len;
      let nz = -dx / len;
      if (nx * (p.x + q.x) + nz * (p.z + q.z) < 0) {
        nx = -nx;
        nz = -nz;
      }
      const pts = [];
      for (const [a, y, sc] of [
        [p, 0, 1],
        [q, 0, 1],
        [q, yb, k],
        [p, yb, k],
      ]) {
        pts.push(a.x * sc, y, a.z * sc);
        pts.push(a.x * sc + nx * NET_T, y, a.z * sc + nz * NET_T);
      }
      const desc = R.ColliderDesc.convexHull(new Float32Array(pts));
      if (!desc) throw new Error('篮子网兜的凸包生成失败');
      world.createCollider(desc.setFriction(c.friction).setFrictionCombineRule(fr).setRestitution(c.netRestitution), body);
    }
    // 底板
    {
      const pts = [];
      for (const p of loop) {
        pts.push(p.x * k, yb, p.z * k);
        pts.push(p.x * k, yb - BOTTOM_T, p.z * k);
      }
      const desc = R.ColliderDesc.convexHull(new Float32Array(pts));
      world.createCollider(desc.setFriction(c.friction).setFrictionCombineRule(fr).setRestitution(c.netRestitution), body);
    }
  }

  // 篮子局部坐标 (dx, dz) 在管心以下 d 处是不是在网兜里面（按网兜的内面算，留 margin）
  inside(dx, dz, d, margin = 0) {
    const G = this.geo;
    const f = d <= 0 ? 0 : d >= G.depth ? 1 : d / G.depth;
    const s = 1 - (1 - G.taper) * f;
    return rrDist(dx, dz, G.A * s, G.B * s, G.r * s, G.rb * s) < -margin;
  }

  // 每步（核心结算之后）调一次：进筐判定、收走、兜底
  step(dt) {
    const sim = this.sim;
    const G = this.geo;
    const c = this.cfg;
    const coins = sim.coins;
    const now = sim.time;
    const x0 = G.A + G.tube + 1.0;
    for (let i = coins.length - 1; i >= 0; i--) {
      const co = coins[i];
      if (co.planar) continue;
      const p = co.body.translation();
      const dx = p.x - G.x;
      const dz = p.z - G.z;
      const d = G.y - p.y; // 在管心以下多深
      if (co.bkIn !== undefined) {
        // 已经进筐：落进网兜里停一下再收走
        if (now - co.bkIn >= c.holdTime) this._remove(i);
        continue;
      }
      // 只看篮子附近：圈上（立在圈上的硬币中心在管心以上约 0.48）、圈和墙之间、网兜里；台面上的不管
      if (Math.abs(dx) > x0 || p.z < G.bedFrontZ || dz > G.B + 1.0 || d < -0.55 || d > G.depth + 0.6) {
        co.bkStuck = 0;
        continue;
      }
      if (d > c.enterDepth && d < G.depth + 0.15 && this.inside(dx, dz, d)) {
        co.bkIn = now;
        co.bkStuck = 0;
        if (co.kind === 'coin' && !co.basketed) {
          co.basketed = true;
          this.count++;
          sim.events.push({ type: 'basket', coin: co, x: p.x, y: G.y, z: p.z });
        }
        continue;
      }
      // 篮子附近不让静止锁存把硬币锁住：立在篮圈上、贴着前端面的硬币（中心还高过结算线，算 'live'）
      // 只是暂时平衡，锁成固定刚体就永远掉不下去了。清掉它的「没在动」计时，让引擎接着算
      if (co.rest !== 2) {
        co.calmT = 0;
        if (co.rest === 1) co.rest = 0;
      }
      // 兜底：几乎不动（睡着 / 被锁住的速度是 0）持续 stuckTime → 叫醒、轻推一下
      const v = co.body.linvel();
      if (v.x * v.x + v.y * v.y + v.z * v.z < 0.25 * 0.25) {
        co.bkStuck = (co.bkStuck || 0) + dt;
        if (co.bkStuck > c.stuckTime) this._nudge(co, p, dx, dz, d);
      } else {
        co.bkStuck = 0;
      }
    }
  }

  // 卡在篮子上的硬币：在篮口正上方就往里推，否则往外推（离开篮子），再往上托一点
  _nudge(co, p, dx, dz, d) {
    const sim = this.sim;
    co.bkStuck = 0;
    this.nudges++;
    this.lastNudge = { time: sim.time, id: co.id, kind: co.kind, state: co.state, x: p.x, y: p.y, z: p.z, d };
    if (co.rest === 2) sim._restActivate(co, sim.time); // 被静止锁存锁成固定刚体了：先放开
    const b = co.body;
    b.wakeUp();
    const over = this.inside(dx, dz, 0, -0.05);
    let hx = over ? -dx : dx;
    let hz = over ? -dz : dz;
    const hl = Math.hypot(hx, hz) || 1;
    hx /= hl;
    hz /= hl;
    const m = b.mass();
    b.applyImpulse({ x: hx * 1.2 * m, y: 1.6 * m, z: hz * 1.2 * m }, true);
  }

  _remove(i) {
    const sim = this.sim;
    const coins = sim.coins;
    const co = coins[i];
    if (co.rest === 2) sim.restCount--;
    sim.world.removeRigidBody(co.body);
    coins[i] = coins[coins.length - 1];
    coins.pop();
    this.removed++;
  }
}
