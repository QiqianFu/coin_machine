// 第六关的打靶场（第三轮重写）：传统射击摊那样的「移动靶」——靶子挂在架空轨道下面的滑车上，沿轨道走。不依赖 three。
//
// 轨道（cfg.tracks，每条一个折线 path：[[x, y], ...]，在峡谷 s 处的竖直平面里，z = 后挡板 − s）：
//   loop      循环链：轨道两头钻进崖顶上的木棚（sheds），靶子从一头的棚里出来、走过峡谷、进另一头的棚，
//             在棚里（看不见）传回出发的棚，一圈 = 轨道长 + gap。轨道中间一段平、两头往上爬进棚子（峡谷两侧的坡比中间高，
//             靶牌要一直离坡面 1 以上）
//   shuttle   往返：一条短轨（两头用斜拉杆吊在崖顶上），几块靶牌一起在上面匀速来回
// 所有东西都悬在坡面 1 以上（轨道、拉杆、靶牌、棚底；构造时检查），坡上没有桩（NOTES 22.6）。
// 靶牌（TARGET_SHAPES）挂在滑车下面的吊杆头上，**竖直、正对镜头（+z）**；碰撞形状和画面共用。
//
// 打中（「命中体积」，第三轮）：弹道落下来很陡（60° ~ 70°），竖直的牌会先被硬币的边砸到上沿。所以不等它真撞上：
//   每步对每个立着的靶，看附近的硬币按现在的速度（加重力）在接下来 lookahead 秒里会不会穿过牌面所在的平面、
//   穿过的那一点离靶心（滑车也在走，按那一刻的位置）在 hitR 以内 —— 是的话这一下就算打中：靶牌马上被「打飞」
//   （碰撞体先关掉，硬币从它原来的位置穿过去），往镜头这边翻起来（kickAngle，fallTime 秒），再荡回来、转成侧面（edgeTime 秒）
//   =「灭掉」（侧着的薄牌，碰撞体打开，灯灭），然后跟着轨道继续走。只擦到牌边的币照常撞上去、弹开，靶不倒。
// 倒下的靶不会自己立起来；这一组全部打倒 =「全中」（events 里 { type: 'sweep' }），resetDelay 秒后一起转回正面（riseTime 秒）。
// 打倒一个：events 里放 { type: 'knock', i, points, x, y, z }，分数是这条轨道 / 这块靶自己的 points。
// 静止锁存：靶子附近的币都在峡谷里（coin.feed），核心不会锁它们；靶子都在坡面 1 以上，不会推到坡上的币。

const DEG = Math.PI / 180;

// 四元数小工具
const qMul = (a, b) => ({
  w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
  y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
  z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
});
const qAxis = (x, y, z, a) => {
  const s = Math.sin(a / 2);
  return { x: x * s, y: y * s, z: z * s, w: Math.cos(a / 2) };
};
const rot = (q, v) => {
  const { x, y, z, w } = q;
  const ix = w * v.x + y * v.z - z * v.y;
  const iy = w * v.y + z * v.x - x * v.z;
  const iz = w * v.z + x * v.y - y * v.x;
  const iw = -x * v.x - y * v.y - z * v.z;
  return { x: ix * w + iw * -x + iy * -z - iz * -y, y: iy * w + iw * -y + iz * -x - ix * -z, z: iz * w + iw * -z + ix * -y - iy * -x };
};

// 每种靶牌的形状（局部坐标：牌的上沿在 y = 0、往下垂到 −h，牌面法线 +z），和画面共用。r：牌的大小
export const TARGET_SHAPES = {
  disc: { h: 1.5, r: 0.75, parts: [{ type: 'cyl', r: 0.75, ht: 0.05, c: [0, -0.75, 0] }] },
  pan: { h: 1.4, r: 0.7, parts: [{ type: 'cyl', r: 0.7, ht: 0.06, c: [0, -0.7, 0] }] }, // 淘金盘（画面上是带沿的浅盘）
  cactus: {
    h: 1.45,
    r: 0.65,
    parts: [
      { type: 'box', h: [0.21, 0.71, 0.06], c: [0, -0.73, 0] },
      { type: 'box', h: [0.14, 0.28, 0.06], c: [-0.43, -0.56, 0] },
      { type: 'box', h: [0.14, 0.23, 0.06], c: [0.43, -0.64, 0] },
      { type: 'box', h: [0.16, 0.08, 0.06], c: [-0.29, -0.92, 0] },
      { type: 'box', h: [0.16, 0.08, 0.06], c: [0.29, -0.96, 0] },
    ],
  },
};

const TROLLEY = 0.14; // 滑车：铰链（吊杆顶）在轨道下面这么多

// 折线（[[x, y], ...]）上按弧长取点：返回 { x, y, dx, dy }（dx / dy 是这一段的单位切向）
function pathAt(P, u) {
  let acc = 0;
  for (let i = 0; i + 1 < P.length; i++) {
    const [x0, y0] = P[i];
    const [x1, y1] = P[i + 1];
    const l = Math.hypot(x1 - x0, y1 - y0);
    if (u <= acc + l || i + 2 === P.length) {
      const k = Math.min(1, Math.max(0, (u - acc) / l));
      return { x: x0 + (x1 - x0) * k, y: y0 + (y1 - y0) * k, dx: (x1 - x0) / l, dy: (y1 - y0) / l };
    }
    acc += l;
  }
  return { x: P[0][0], y: P[0][1], dx: 1, dy: 0 };
}
const pathLen = (P) => {
  let l = 0;
  for (let i = 0; i + 1 < P.length; i++) l += Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]);
  return l;
};

export class Targets {
  constructor(sim, cfg, canyon) {
    const R = sim.R;
    this.R = R;
    this.sim = sim;
    this.cfg = cfg;
    const L = canyon.L;
    this.L = L;
    this.list = [];
    this.tracks = [];
    this.events = [];
    this.round = 0;
    this.knocks = 0;
    this.sweeps = 0;
    this.resetT = 0; // 全中之后倒计时，到 0 一起立起来
    this.time = 0;
    this.warnings = [];
    this.minClear = {};
    const fixed = sim.world.createRigidBody(R.RigidBodyDesc.fixed());
    const slick = (d) => d.setFriction(0.05).setFrictionCombineRule(R.CoefficientCombineRule.Min).setRestitution(0.2);
    // 两点之间一根胶囊体（静态）
    const bar = (a, b, r) => {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dz = b.z - a.z;
      const len = Math.hypot(dx, dy, dz);
      // 胶囊沿 y；转到 a→b（这里的杆都在 x-y 平面里）
      const ang = Math.atan2(dy, dx) - Math.PI / 2;
      sim.world.createCollider(slick(R.ColliderDesc.capsule(len / 2, r).setTranslation((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2).setRotation(qAxis(0, 0, 1, ang))), fixed);
    };
    // 离坡面（峡谷里）的最小距离检查
    const clearance = (x, y, z, need, what) => {
      if (Math.abs(x) > L.outerW - 0.05) return;
      const g = L.heightAt(x, z);
      const key = what.split(' ')[0];
      this.minClear[key] = Math.min(this.minClear[key] ?? 1e9, y - g); // 各类东西离坡面最近多少（m6-slope-probe 打印）
      if (y - g < need)this.warnings.push(`${what} 在 x=${x.toFixed(2)} 离坡面只有 ${(y - g).toFixed(2)}`);
    };
    let gi = 0;
    cfg.tracks.forEach((tc, ti) => {
      const z = L.wallZ - tc.s;
      const P = tc.path;
      const len = pathLen(P);
      const tr = { i: ti, cfg: tc, z, path: P, len, mode: tc.mode, items: [], sheds: [], stays: [], time: 0 };
      this.tracks.push(tr);
      // 轨道本身：每段一根胶囊（工字钢的样子在画面里）
      for (let i = 0; i + 1 < P.length; i++) {
        const a = { x: P[i][0], y: P[i][1], z };
        const b = { x: P[i + 1][0], y: P[i + 1][1], z };
        bar(a, b, 0.07);
        for (let k = 0; k <= 10; k++) clearance(a.x + (b.x - a.x) * (k / 10), a.y + (b.y - a.y) * (k / 10) - 0.07, z, 1.0, `轨道 ${ti}`);
      }
      // 循环链：两头的木棚（坐在崖顶上，峡谷外面）
      if (tc.mode === 'loop' && tc.shed) {
        for (const side of [-1, 1]) {
          const S = tc.shed;
          const x0 = side * S.x0;
          const x1 = side * S.x1;
          const xa = Math.min(x0, x1);
          const xb = Math.max(x0, x1);
          // 棚底：两头地面里低的那个往下埋一点
          const g = Math.min(L.rimY ? L.rimY(side, tc.s) : 9, L.heightAt(side * (L.outerW - 0.01), z));
          const y0 = g - 0.6;
          const y1 = S.top;
          const shed = { side, x0: xa, x1: xb, y0, y1, z0: z - S.d / 2, z1: z + S.d / 2 };
          tr.sheds.push(shed);
          sim.world.createCollider(R.ColliderDesc.cuboid((xb - xa) / 2, (y1 - y0) / 2, S.d / 2).setTranslation((xa + xb) / 2, (y0 + y1) / 2, z).setFriction(0.3), fixed);
        }
      }
      // 往返：两头各一根斜拉杆吊到崖顶外沿
      if (tc.stays) {
        for (const side of [-1, 1]) {
          const e = side < 0 ? P[0] : P[P.length - 1];
          const a = { x: e[0], y: e[1], z };
          const ax = side * (L.outerW + 0.35);
          const b = { x: ax, y: L.heightAt(side * (L.outerW - 0.01), z) + tc.stays.rise, z };
          tr.stays.push({ a, b });
          bar(a, b, 0.05);
          for (let k = 1; k < 20; k++) clearance(a.x + (b.x - a.x) * (k / 20), a.y + (b.y - a.y) * (k / 20) - 0.05, z, 1.0, `拉杆 ${ti}`);
        }
      }
      // 靶子
      const n = tc.items.length;
      tc.items.forEach((it, k) => {
        const shape = TARGET_SHAPES[it.kind];
        const drop = it.drop ?? tc.drop;
        const body = sim.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(0, P[0][1], z));
        const colliders = [];
        for (const p of shape.parts) {
          let d;
          if (p.type === 'cyl') d = R.ColliderDesc.cylinder(p.ht, p.r).setRotation(qAxis(1, 0, 0, Math.PI / 2));
          else d = R.ColliderDesc.cuboid(p.h[0], p.h[1], p.h[2]);
          d.setTranslation(p.c[0], p.c[1] - drop, p.c[2]).setFriction(0.05).setFrictionCombineRule(R.CoefficientCombineRule.Min).setRestitution(0.3);
          colliders.push(sim.world.createCollider(d, body));
        }
        if (drop > 0) colliders.push(sim.world.createCollider(slick(R.ColliderDesc.capsule(drop / 2, 0.035).setTranslation(0, -drop / 2, 0)), body));
        const t = {
          i: gi++,
          track: tr,
          slot: k,
          kind: it.kind,
          it,
          points: it.points ?? tc.points ?? cfg.points.knock,
          drop,
          shape,
          body,
          colliders,
          ghost: false, // 碰撞体关着（刚被打中、正在翻）
          hinge: { x: 0, y: 0, z },
          vx: 0, // 滑车这一刻的速度（x / y）
          vy: 0,
          hidden: false, // 在棚子里（看不见）
          angle: 0, // 往镜头这边翻起来多少（弧度）
          turn: 0, // 转成侧面的角度（0 = 正对镜头，π/2 = 侧着 =「灭掉」）
          state: 'up', // up | fall | down | rise
          t: 0,
          hit: false,
          flash: 0,
          f: { x: 0, y: 0, z: 1 }, // 牌面法线（立着时）
          center: { x: 0, y: 0, z },
        };
        // 循环链：沿一圈均匀分开；往返：一组，间隔 spacing
        t.phase = tc.mode === 'loop' ? (k / n) * (len + tc.gap) : (k - (n - 1) / 2) * tc.spacing;
        tr.items.push(t);
        this._place(t, 0, true);
        this.list.push(t);
        // 牌底离坡面：沿整条轨道查（循环链在棚里的那段不查）
        for (let u = 0; u <= len; u += 0.25) {
          const q = pathAt(P, u);
          const inShed = tr.sheds.some((s) => q.x > s.x0 + shape.r && q.x < s.x1 - shape.r);
          if (!inShed) clearance(q.x, q.y - TROLLEY - drop - shape.h, z, 0.9, `靶牌 ${t.i}`);
        }
      });
    });
    if (this.warnings.length && typeof console !== 'undefined') for (const w of this.warnings) console.warn(`[m6] ${w}`);
    this._pre = null;
  }

  // 靶子在时刻 time 的位置（不动刚体）：返回 { x, y, vx, vy, hidden }
  _pos(t, time) {
    const tr = t.track;
    const tc = tr.cfg;
    if (tr.mode === 'loop') {
      const cyc = tr.len + tc.gap;
      let u = (t.phase + time * tc.speed) % cyc;
      if (u < 0) u += cyc;
      // 在轨道上（u ≤ len）；超出的那段在终点的棚里等着，然后传回起点的棚
      const hidden = u > tr.len;
      const uu = Math.min(u, tr.len);
      const q = pathAt(tr.path, tc.dir < 0 ? tr.len - uu : uu);
      const sp = hidden ? 0 : tc.speed * (tc.dir < 0 ? -1 : 1);
      // dir < 0：从 path 的末端往起点走
      return { x: q.x, y: q.y, vx: q.dx * sp, vy: q.dy * sp, hidden };
    }
    // 往返：一组的中心在 [a, b] 之间匀速来回（三角波）
    const n = tr.items.length || 1;
    const half = ((n - 1) / 2) * tc.spacing + tc.margin;
    const a = half;
    const b = tr.len - half;
    const span = b - a;
    const per = (2 * span) / tc.speed;
    let ph = ((time / per + (tc.dir < 0 ? 0.5 : 0)) % 1 + 1) % 1;
    const goingUp = ph < 0.5;
    const c = goingUp ? a + span * (ph * 2) : b - span * ((ph - 0.5) * 2);
    const q = pathAt(tr.path, c + t.phase);
    const sp = tc.speed * (goingUp ? 1 : -1);
    return { x: q.x, y: q.y, vx: q.dx * sp, vy: q.dy * sp, hidden: false };
  }

  // 把靶子摆到时刻 time 的位置（teleport：传送，不扫过中间）
  _place(t, time, teleport = false) {
    const p = this._pos(t, time);
    const wasHidden = t.hidden;
    t.hinge.x = p.x;
    t.hinge.y = p.y - TROLLEY;
    t.vx = p.vx;
    t.vy = p.vy;
    t.hidden = p.hidden;
    // 从终点的棚传回起点的棚：瞬移（藏在棚里，看不见）
    const jump = teleport || (wasHidden && !p.hidden) || Math.abs(t.body.translation().x - t.hinge.x) > 1;
    if (jump) t.body.setTranslation(t.hinge, true);
    t.body.setNextKinematicTranslation(t.hinge);
  }

  // 刚体（铰链）的朝向：先转 turn（绕竖直轴，侧过去），再往镜头这边翻起来 angle（绕牌自己的 x 轴）
  _q(t, angle = t.angle, turn = t.turn) {
    return qMul(qAxis(0, 1, 0, turn), qAxis(1, 0, 0, angle));
  }

  _local(t, p) {
    const v = rot(this._q(t), p);
    return { x: t.hinge.x + v.x, y: t.hinge.y + v.y, z: t.hinge.z + v.z };
  }

  _center(t) {
    return this._local(t, { x: 0, y: -t.drop - t.shape.h * 0.5, z: 0 });
  }

  _ghost(t, on) {
    if (t.ghost === on) return;
    t.ghost = on;
    for (const c of t.colliders) c.setSensor(on);
  }

  get allUp() {
    return this.list.every((t) => t.state === 'up');
  }

  get upCount() {
    let n = 0;
    for (const t of this.list) if (t.state === 'up') n++;
    return n;
  }

  // 这一刻立着、看得见的靶（测试 / 画面用）
  get live() {
    return this.list.filter((t) => t.state === 'up' && !t.hidden);
  }

  // world.step 之前：推进轨道、翻转；预判「命中体积」
  beforeStep(dt) {
    const c = this.cfg;
    this.time += dt;
    if (this.resetT > 0) {
      this.resetT -= dt;
      if (this.resetT <= 0) {
        for (const t of this.list) {
          if (t.state === 'down') {
            t.state = 'rise';
            t.t = 0;
          }
        }
        this.events.push({ type: 'reset', round: this.round });
      }
    }
    const kick = c.kickAngle * DEG;
    for (const t of this.list) {
      t.flash = Math.max(0, t.flash - dt * 2);
      this._place(t, this.time);
      let a = t.angle;
      let tu = t.turn;
      if (t.state === 'fall') {
        // 先往镜头这边翻起来，再荡回来、同时转成侧面
        t.t += dt;
        const u1 = Math.min(1, t.t / c.fallTime);
        const u2 = Math.min(1, Math.max(0, (t.t - c.fallTime) / c.edgeTime));
        const s2 = u2 * u2 * (3 - 2 * u2);
        a = -kick * (u2 > 0 ? 1 - s2 : u1 * (2 - u1));
        tu = (Math.PI / 2) * s2;
        if (u2 >= 1) {
          t.state = 'down';
          t.t = 0;
          a = 0;
          tu = Math.PI / 2;
          this._ghost(t, false); // 侧着的薄牌：碰撞体打开
        }
      } else if (t.state === 'rise') {
        t.t += dt;
        const u = Math.min(1, t.t / c.riseTime);
        tu = (Math.PI / 2) * (1 - u * u * (3 - 2 * u));
        if (u >= 1) {
          t.state = 'up';
          tu = 0;
        }
      }
      if (a !== t.angle || tu !== t.turn) {
        t.angle = a;
        t.turn = tu;
        t.body.setNextKinematicRotation(this._q(t));
      }
      t.center = this._center(t);
    }
    // 命中体积：硬币按现在的速度 + 重力往前推 lookahead 秒，会不会穿过某块立着的牌的平面、穿过的点离靶心 hitR 以内
    const g = this.sim.gravity;
    const H = c.lookahead;
    for (const coin of this.sim.coins) {
      if (coin.state !== 'live' || !coin.feed) continue;
      const p = coin.body.translation();
      for (const t of this.list) {
        if (t.state !== 'up' || t.hidden) continue;
        const cc = t.center;
        if (Math.abs(p.x - cc.x) > 3.5 || Math.abs(p.z - cc.z) > 3 || p.y < cc.y - 2.5) continue;
        const v = coin.body.linvel();
        // 牌面法线 +z：硬币得往 +z 走、在牌后面（炮台那一侧）
        if (v.z < 0.5 || p.z > cc.z + 0.05) continue;
        const tc = (cc.z - p.z) / v.z;
        if (tc > H) continue;
        const x = p.x + v.x * tc - (cc.x + t.vx * tc);
        const y = p.y + v.y * tc - 0.5 * g * tc * tc - (cc.y + t.vy * tc);
        const hitR = t.shape.r * c.hitK;
        if (x * x + y * y > hitR * hitR) continue;
        // 速度够大才算（慢慢飘过去的不算）
        if (Math.hypot(v.x, v.y, v.z) < c.hitV) continue;
        this.knock(t, coin);
        break;
      }
    }
  }

  afterStep() {}

  knock(t, coin = null) {
    if (t.state !== 'up') return false;
    t.state = 'fall';
    t.t = 0;
    t.flash = 1;
    t.hit = true;
    this.knocks++;
    this._ghost(t, true); // 碰撞体先关掉：硬币从牌原来的位置穿过去（牌被打飞了）
    const cc = t.center;
    this.events.push({ type: 'knock', i: t.i, kind: t.kind, points: t.points, x: cc.x, y: cc.y, z: cc.z, coin });
    if (this.list.every((u) => u.hit)) {
      this.sweeps++;
      this.round++;
      for (const u of this.list) u.hit = false;
      this.resetT = this.cfg.resetDelay;
      this.events.push({ type: 'sweep', x: cc.x, y: cc.y, z: cc.z });
    }
    return true;
  }

  // 这一轮打倒了几个（灯）。全中之后、立起来之前算全亮
  get lit() {
    if (this.resetT > 0) return this.list.length;
    let n = 0;
    for (const t of this.list) if (t.hit) n++;
    return n;
  }
}
