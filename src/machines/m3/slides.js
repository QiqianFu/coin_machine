// 第三关「游乐园」：两座游乐设施上的滑梯（物理侧，不依赖 three）。画面在 slidesView.js。
//
// 硬币（和奖励小球）从设施顶上的售票亭里出来，落在一条开放的 U 形滑道上，**真的刚体**顺着滑道滑 / 滚下来，
// 从滑道末端的出口甩出去落到第一层（推板顶面）上：
//   · 左边：高塔上的螺旋滑梯（helter-skelter），绕塔转两圈，再顺着一段长滑道冲向中间
//   · 右边：矮一点的波浪滑梯，在设施前面拐一个 U 形弯，坡度一陡一缓地往下，越过右侧墙送到中间
//
// 滑道在一个**独立的 Rapier world** 里（和第二关的转盘塔、金库一样）：
//   · 滑道上的硬币不在核心的 sim.coins 里，核心的静止锁存、输赢判定、sim-test 的出界检查都不管它；
//   · 硬币滑过出口边沿（中心越过出口一个半径）的那一步，按当时的位置 / 姿态 / 速度 / 角速度在核心世界里生成真硬币，
//     从滑道世界里删掉。出口悬在第一层上方 1.8 左右、推板上的币堆够不着，两个世界在交接处没有重叠的东西。
//   · 滑道世界里的硬币有一点线性阻尼（相当于空气 + 滑道的阻力），速度稳定在 5 左右，到出口不会飞太远。
//   · 卡住兜底：速度低于 stuckSpeed 超过 stuckTime 就顺着滑道推一下（nudges 计数，正常是 0）；
//     飞出滑道（离开滑道截面）的放回售票亭重新滑（escapes 计数，正常是 0）。
//
// 售票亭（每条滑梯顶上一个）：硬币在亭子里出现（看不见），从亭子的门口滑出来。滑道起点被上一枚占着时排队，
// 排着的东西有：金库倒出来的币（金库出币管的出口就在右边亭子里）、金币雨、奖励小球。玩家投币只在亭子空着时投得出去。
//
// 滑道的几何（中心线采样 + 每个采样点的切向 / 左右 / 法向 + 三角网格）由 buildSlide() 算，物理和画面共用同一份。

const UP = { x: 0, y: 1, z: 0 };
// 滑道上的硬币用圆角圆柱（外形尺寸和硬币一样，棱边倒圆 EDGE）：Rapier 里直角圆柱碰三角网格时，
// 棱边擦过三角形会给出朝后的接触法线，硬币在 30° 的坡上都会被「绊停」（摩擦设成 0 也一样）；
// 倒圆之后接触法线是连续的，一路顺滑。交给核心世界时换回核心的直角圆柱（核心的台面是平的，没有这个问题）
const EDGE = 0.045;

function norm(v) {
  const l = Math.hypot(v.x, v.y, v.z) || 1;
  return { x: v.x / l, y: v.y / l, z: v.z / l };
}
function cross(a, b) {
  return { x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x };
}
function dot(a, b) {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

// Catmull-Rom：每段按长度取点，采样间距约 step
function catmull(ctrl, step) {
  const out = [];
  for (let i = 0; i + 1 < ctrl.length; i++) {
    const p0 = ctrl[Math.max(0, i - 1)];
    const p1 = ctrl[i];
    const p2 = ctrl[i + 1];
    const p3 = ctrl[Math.min(ctrl.length - 1, i + 2)];
    const n = Math.max(2, Math.ceil(Math.hypot(p2.x - p1.x, p2.y - p1.y, p2.z - p1.z) / step));
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: f(p0.x, p1.x, p2.x, p3.x), y: f(p0.y, p1.y, p2.y, p3.y), z: f(p0.z, p1.z, p2.z, p3.z) });
    }
  }
  out.push({ ...ctrl[ctrl.length - 1] });
  return out;
}

// 一条滑梯的控制点：螺旋段（可选）+ 后面的折线控制点
function controlPoints(sc) {
  const pts = [];
  if (sc.spiral) {
    const s = sc.spiral;
    const total = s.turns * Math.PI * 2;
    const nStep = Math.ceil(total / (Math.PI / 9)); // 每 20° 一个控制点
    const dy = Math.tan((s.slope * Math.PI) / 180) * s.r * (total / nStep);
    // 角度 φ 从 -total 走到 0：φ = 0 在塔的正前方（+z），那里的切向是 dir（+1 = 往 +x 走）
    for (let i = 0; i <= nStep; i++) {
      const phi = -total + (i / nStep) * total;
      pts.push({ x: s.cx + s.dir * s.r * Math.sin(phi), y: s.y0 - dy * i, z: s.cz + s.r * Math.cos(phi) });
    }
  }
  for (const [x, y, z] of sc.points) pts.push({ x, y, z });
  return pts;
}

// 由配置算出滑梯的几何。c = 公共参数（宽、墙高……），sc = 这一条的控制点
export function buildSlide(c, sc) {
  const ctrl = controlPoints(sc);
  const P = catmull(ctrl, c.sampleStep ?? 0.12);
  // 去掉挨得太近的点
  const pts = [P[0]];
  for (let i = 1; i < P.length; i++) {
    const a = pts[pts.length - 1];
    if (Math.hypot(P[i].x - a.x, P[i].y - a.y, P[i].z - a.z) > 0.03) pts.push(P[i]);
  }
  for (let i = 1; i < pts.length; i++) {
    if (pts[i].y > pts[i - 1].y - 1e-4) throw new Error(`滑梯 ${sc.name} 第 ${i} 个采样点没有往下走`);
  }
  const n = pts.length;
  // 每个点的切向（前后差分）
  const T = pts.map((p, i) => norm({ x: pts[Math.min(n - 1, i + 1)].x - pts[Math.max(0, i - 1)].x, y: pts[Math.min(n - 1, i + 1)].y - pts[Math.max(0, i - 1)].y, z: pts[Math.min(n - 1, i + 1)].z - pts[Math.max(0, i - 1)].z }));
  // 弧长
  const cum = [0];
  for (let i = 1; i < n; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y, pts[i].z - pts[i - 1].z));
  // 倾斜（bank）：按水平面里的曲率，往弯心那一侧低下去，设计速度下离心力和重力的合力差不多垂直于滑道底
  const maxBank = ((c.maxBank ?? 16) * Math.PI) / 180;
  const raw = [];
  for (let i = 0; i < n; i++) {
    const a = T[Math.max(0, i - 2)];
    const b = T[Math.min(n - 1, i + 2)];
    const ds = cum[Math.min(n - 1, i + 2)] - cum[Math.max(0, i - 2)] || 1;
    const k = { x: (b.x - a.x) / ds, y: 0, z: (b.z - a.z) / ds }; // 水平曲率矢量（指向弯心）
    const L = norm({ x: T[i].z, y: 0, z: -T[i].x }); // 左（up × T）
    const kl = dot(k, L);
    const ang = Math.min(maxBank, Math.atan((c.designSpeed * c.designSpeed * Math.abs(kl)) / c.gravity));
    raw.push(kl > 0 ? -ang : ang); // 弯心在左 → 左边低（负的 bank 让左边往下）
  }
  // 平滑一下，免得 bank 在直线和弯道交界处突变
  const bank = raw.map((_, i) => {
    let s = 0;
    let w = 0;
    for (let j = -6; j <= 6; j++) {
      const q = raw[Math.min(n - 1, Math.max(0, i + j))];
      s += q;
      w++;
    }
    return s / w;
  });
  // 两头留一小段不倾斜
  const frames = pts.map((p, i) => {
    const t = T[i];
    let L = norm({ x: t.z, y: 0, z: -t.x });
    let N = norm(cross(t, L));
    const b = bank[i] * Math.min(1, i / 6, (n - 1 - i) / 6);
    const cb = Math.cos(b);
    const sb = Math.sin(b);
    const L2 = { x: L.x * cb + N.x * sb, y: L.y * cb + N.y * sb, z: L.z * cb + N.z * sb };
    const N2 = { x: N.x * cb - L.x * sb, y: N.y * cb - L.y * sb, z: N.z * cb - L.z * sb };
    return { p, T: t, L: L2, N: N2, s: cum[i], bank: b };
  });

  // 截面：左墙顶 → 左底 → 右底 → 右墙顶（墙垂直于滑道底）。三角网格的法向朝里（朝着硬币）
  const hw = c.width / 2;
  const H = c.wall;
  const verts = [];
  for (const f of frames) {
    const { p, L, N } = f;
    const add = (u, v) => verts.push(p.x + L.x * u + N.x * v, p.y + L.y * u + N.y * v, p.z + L.z * u + N.z * v);
    add(hw, H);
    add(hw, 0);
    add(-hw, 0);
    add(-hw, H);
  }
  const idx = [];
  for (let i = 0; i + 1 < n; i++) {
    const a = i * 4;
    const b = (i + 1) * 4;
    for (let k = 0; k < 3; k++) {
      // 四边形 (a+k, a+k+1, b+k+1, b+k)
      idx.push(a + k, a + k + 1, b + k, a + k + 1, b + k + 1, b + k);
    }
  }
  // 起点的后挡板（两个三角形，堵住截面）
  idx.push(0, 2, 1, 0, 3, 2);

  return {
    name: sc.name,
    side: sc.side,
    frames,
    len: cum[n - 1],
    width: c.width,
    wall: H,
    vertices: new Float32Array(verts),
    indices: new Uint32Array(idx),
    start: frames[Math.min(n - 1, c.spawnAt ?? 3)],
    // 螺旋段在第几个采样点结束（之后是冲向中间的直滑道，可以换一个阻尼）
    runFrom: sc.spiral ? frames.findIndex((f) => f.s >= sc.spiral.turns * Math.PI * 2 * sc.spiral.r) : 0,
    end: frames[n - 1],
  };
}

// 两条滑梯 + 售票亭 + 滑道世界
export class Slides {
  constructor(sim, c) {
    this.sim = sim;
    this.R = sim.R;
    this.c = c;
    const R = sim.R;
    this.coinSpec = sim.cfg.coin;
    this.ballSpec = sim.cfg.ball;
    this.world = new R.World({ x: 0, y: -sim.gravity, z: 0 });
    this.world.timestep = sim.dt;
    this.world.numSolverIterations = 6;
    const cc = { ...c, gravity: sim.gravity };
    // [左, 右]
    this.lanes = [c.left, c.right].map((sc, k) => {
      const geo = buildSlide(cc, { ...sc, side: k ? 1 : -1, name: k ? '右' : '左' });
      const col = R.ColliderDesc.trimesh(geo.vertices, geo.indices, R.TriMeshFlags.FIX_INTERNAL_EDGES)
        .setFriction(c.friction)
        .setFrictionCombineRule(R.CoefficientCombineRule.Min)
        .setRestitution(0.05);
      this.world.createCollider(col);
      return { geo, queue: [], kick: 0, lastT: -1, damping: sc.damping ?? c.damping, runDamping: sc.runDamping ?? sc.damping ?? c.damping };
    });
    this.coins = []; // 滑道上的 { body, item, side, idx, slowT, ball, type }
    this.stats = { spawned: 0, handed: 0, nudges: 0, escapes: 0, maxQueue: 0 };
    this._tq = { x: 0, y: 0, z: 0, w: 1 };
  }

  lane(side) {
    return this.lanes[side < 0 ? 0 : 1];
  }

  // 起点附近空着没有（上一枚已经滑开了）
  startFree(side) {
    const st = this.lane(side).geo.start.p;
    const lim = this.c.spawnClear;
    for (const c of this.coins) {
      if (c.side !== side) continue;
      const p = c.body.translation();
      if (Math.hypot(p.x - st.x, p.y - st.y, p.z - st.z) < lim) return false;
    }
    return true;
  }

  // 排进售票亭（金库币、金币雨、奖励小球）：item = { kind: 'coin' | 'ball', type, src }
  enqueue(side, item) {
    const q = this.lane(side).queue;
    q.push(item);
    if (q.length > this.stats.maxQueue) this.stats.maxQueue = q.length;
  }

  get queued() {
    return this.lanes[0].queue.length + this.lanes[1].queue.length;
  }

  // 玩家投币：亭子里没在排队、起点空着才放。返回滑道上那枚硬币的记录（调用方给它包一层「乘客」）
  tryDrop(side, item) {
    const ln = this.lane(side);
    if (ln.queue.length || !this.startFree(side)) return null;
    return this._spawn(side, item);
  }

  _spawn(side, item) {
    const R = this.R;
    const ln = this.lane(side);
    const st = ln.geo.start;
    const ball = item.kind === 'ball';
    const spec = ball ? this.ballSpec : this.coinSpec;
    const lift = ball ? spec.radius + 0.02 : spec.thickness / 2 + 0.04;
    // 出现的位置左右随机一点、速度随机 ±spawnJitter，落点不会每枚都一样
    const rng = this.sim.rng;
    const off = (rng() * 2 - 1) * (this.c.width / 2 - spec.radius * 0.6) * 0.5;
    const p = { x: st.p.x + st.N.x * lift + st.L.x * off, y: st.p.y + st.N.y * lift + st.L.y * off, z: st.p.z + st.N.z * lift + st.L.z * off };
    // 硬币平躺在滑道底上：圆柱的轴 (0,1,0) 转到法向 N
    const q = quatFromTo(UP, st.N);
    const v = this.c.spawnSpeed * (1 + (rng() * 2 - 1) * (this.c.spawnJitter ?? 0.2));
    const bd = R.RigidBodyDesc.dynamic()
      .setTranslation(p.x, p.y, p.z)
      .setRotation(q)
      .setLinvel(st.T.x * v, st.T.y * v, st.T.z * v)
      .setCcdEnabled(true)
      .setLinearDamping(ln.damping)
      .setAngularDamping(ball ? 2 : this.c.angDamping);
    const body = this.world.createRigidBody(bd);
    const shape = ball ? R.ColliderDesc.ball(spec.radius).setDensity(spec.density ?? 1) : R.ColliderDesc.roundCylinder(spec.thickness / 2 - EDGE, spec.radius - EDGE, EDGE);
    this.world.createCollider(shape.setFriction(this.sim.friction).setRestitution(0.1), body);
    const rec = { body, item, side, idx: this.c.spawnAt ?? 3, slowT: 0, ball, type: item.type || 'gold', t0: this.sim.time };
    this.coins.push(rec);
    this.stats.spawned++;
    ln.kick = 1;
    ln.lastT = this.sim.time;
    return rec;
  }

  // 每个物理步（在核心 world.step 之前或之后都行，两边不相干）
  step(dt) {
    // 亭子里排着的：起点空了就放下一枚
    for (const side of [-1, 1]) {
      const ln = this.lane(side);
      if (ln.queue.length && this.startFree(side)) this._spawn(side, ln.queue.shift());
    }
    if (!this.coins.length) return;
    this.world.timestep = dt;
    this.world.step();
    const sim = this.sim;
    for (let i = this.coins.length - 1; i >= 0; i--) {
      const c = this.coins[i];
      const geo = this.lane(c.side).geo;
      const F = geo.frames;
      const p = c.body.translation();
      // 最近的采样点（从上一次的位置附近找）
      let best = c.idx;
      let bd = Infinity;
      for (let j = Math.max(0, c.idx - 6); j < Math.min(F.length, c.idx + 14); j++) {
        const q = F[j].p;
        const d = (p.x - q.x) ** 2 + (p.y - q.y) ** 2 + (p.z - q.z) ** 2;
        if (d < bd) {
          bd = d;
          best = j;
        }
      }
      c.idx = best;
      const f = F[best];
      const rel = { x: p.x - f.p.x, y: p.y - f.p.y, z: p.z - f.p.z };
      // 过了出口：交给核心世界
      const e = geo.end;
      const past = (p.x - e.p.x) * e.T.x + (p.y - e.p.y) * e.T.y + (p.z - e.p.z) * e.T.z;
      if (best >= F.length - 2 && past > (c.ball ? this.ballSpec.radius : this.coinSpec.radius) * 0.9) {
        this._handOff(c);
        this.coins.splice(i, 1);
        continue;
      }
      // 飞出滑道截面（不该发生）：放回亭子重新滑
      const lat = Math.abs(dot(rel, f.L));
      const up = dot(rel, f.N);
      if (lat > geo.width / 2 + 0.35 || up < -0.35 || up > geo.wall + 1.2) {
        this.stats.escapes++;
        this.lastEscape = { side: c.side, x: p.x, y: p.y, z: p.z, idx: best, t: sim.time };
        this.world.removeRigidBody(c.body);
        this.coins.splice(i, 1);
        this.lane(c.side).queue.unshift(c.item);
        continue;
      }
      // 螺旋段和后面的直滑道用不同的阻尼（直滑道陡，阻尼大一点，出口速度不至于太快）
      const ln = this.lane(c.side);
      const dmp = best >= geo.runFrom ? ln.runDamping : ln.damping;
      if (c.damping !== dmp) {
        c.damping = dmp;
        c.body.setLinearDamping(dmp);
      }
      // 卡住兜底：顺着滑道推一下
      const v = c.body.linvel();
      const sp = Math.hypot(v.x, v.y, v.z);
      if (sp < this.c.stuckSpeed) {
        c.slowT += dt;
        if (c.slowT > this.c.stuckTime) {
          c.slowT = 0;
          this.stats.nudges++;
          this.lastNudge = { side: c.side, x: p.x, y: p.y, z: p.z, idx: best, t: sim.time };
          const m = c.body.mass();
          c.body.applyImpulse({ x: (f.T.x * 2.5 + f.N.x * 1.5) * m, y: (f.T.y * 2.5 + f.N.y * 1.5) * m, z: (f.T.z * 2.5 + f.N.z * 1.5) * m }, true);
        }
      } else c.slowT = 0;
    }
  }

  _handOff(c) {
    const sim = this.sim;
    const b = c.body;
    const p = b.translation();
    const v = b.linvel();
    const w = b.angvel();
    const r = b.rotation();
    const coin = sim.spawnCoin({
      x: p.x,
      y: p.y,
      z: p.z,
      type: c.type,
      ball: c.ball,
      rot: { x: r.x, y: r.y, z: r.z, w: r.w },
      vel: { x: v.x, y: v.y, z: v.z },
      angvel: { x: w.x, y: w.y, z: w.z },
    });
    coin.src = c.item.src;
    coin.slid = true; // 从滑梯下来的（m3/sim.js 收金库币时认它，免得收第二次）
    c.item.coin = coin;
    this.world.removeRigidBody(b);
    this.stats.handed++;
    this.lane(c.side).outT = this.sim.time;
  }

  // 读档 / 重开：清空滑道和亭子
  clear() {
    for (const c of this.coins) this.world.removeRigidBody(c.body);
    this.coins.length = 0;
    for (const ln of this.lanes) ln.queue.length = 0;
  }
}

// 把单位向量 a 转到单位向量 b 的四元数
export function quatFromTo(a, b) {
  const d = dot(a, b);
  if (d < -0.9999) return { x: 1, y: 0, z: 0, w: 0 };
  const c = cross(a, b);
  const w = 1 + d;
  const l = Math.hypot(c.x, c.y, c.z, w);
  return { x: c.x / l, y: c.y / l, z: c.z / l, w: w / l };
}
