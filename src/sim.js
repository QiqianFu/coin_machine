// 推币机物理模拟。不依赖渲染，可以在 Node 里无头运行（见 scripts/sim-test.mjs）。
import { buildLayout } from './layout.js';
import { Roulette } from './roulette.js';
import { Vault } from './machines/common/vault.js';

const TAU = Math.PI * 2;
const QX90 = { x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 }; // 圆柱轴从 y 转到 z

// 硬币的静止状态（见 Sim._restUpdate）
export const REST_ACTIVE = 0; // 正常模拟
export const REST_FADING = 1; // 原地晃动被判定为「该停了」，速度正在按包络衰减
export const REST_LATCHED = 2; // 已经静止：临时改成固定刚体，速度严格为 0，直到被唤醒

// 静止锁存的默认参数（关卡里 physics.rest 可以覆盖）。速度单位：长度/秒，角速度按「边缘线速度 = ω·半径」折算
const REST_DEFAULTS = {
  enabled: true,
  calmSpeed: 0.02, // 低于这个速度算「没在动」（硬币直径 0.8，相当于每秒挪不到直径的 1/40）
  calmTime: 0.15, // 连续这么久没在动就直接锁定
  window: 0.3, // 判定「原地晃动」的观察窗口（要盖住一个晃动周期，实测约 0.23s）
  netRatio: 0.5, // 窗口内 净位移 / 走过的路程 低于它就算原地晃动（真正在走的硬币接近 1）
  netMin: 0.004, // 净位移低于它时不管比例，一律算没走
  fadeTime: 0.35, // 判定为原地晃动后，用这么久把速度平滑压到 0 再锁定
  wakeSpeed: 0.1, // 速度超过它的活动硬币才会去唤醒旁边静止的硬币（要高于币堆里的求解噪声 0.02~0.05；推板只在折返前后 ±0.05s 内比它慢）
  travelDist: 0.1, // 中心离开锚点这么远就是确凿地被推走了（实测原地晃动的中心偏移 p90 0.04、最大 0.06）
  fastSpeed: 1.5, // 线速度超过它（下落、被砸飞）的硬币一律当作强唤醒源；推板最快 1.37，所以被推着走的不算
  hotTime: 0.3, // 「强唤醒源」的效力沿接触链往外传，过了这么久就失效，晃动的硬币之间不会互相无限唤醒
  reach: 0.03, // 两枚硬币的包围球相距不超过它就算挨着
};

// 唤醒用的邻域网格：俯视（x-z）均匀格子，边长要不小于「最大的硬币直径 + 高速硬币一两步的位移」
const GRID_CELL = 1.5;
const GRID_NX = 10;
const GRID_NZ = 12;
const GRID_X0 = -7.5;
const GRID_Z0 = -7.5;
function gridIx(x) {
  const i = Math.floor((x - GRID_X0) / GRID_CELL);
  return i < 0 ? 0 : i >= GRID_NX ? GRID_NX - 1 : i;
}
function gridIz(z) {
  const i = Math.floor((z - GRID_Z0) / GRID_CELL);
  return i < 0 ? 0 : i >= GRID_NZ ? GRID_NZ - 1 : i;
}

function quatX(a) {
  return { x: Math.sin(a / 2), y: 0, z: 0, w: Math.cos(a / 2) };
}
function quatY(a) {
  return { x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) };
}
function quatZ(a) {
  return { x: 0, y: 0, z: Math.sin(a / 2), w: Math.cos(a / 2) };
}

export class Sim {
  constructor(RAPIER, cfg, rng = Math.random) {
    this.R = RAPIER;
    this.cfg = cfg;
    this.rng = rng;
    this.layout = buildLayout(cfg);
    const p = cfg.physics;

    this.dt = 1 / p.hz;
    this.gravity = p.gravity;
    this.restitution = p.restitution;
    this.friction = p.friction;
    this.pusherSpeed = 1;

    this.world = new RAPIER.World({ x: 0, y: -p.gravity, z: 0 });
    this.world.timestep = this.dt;
    this.world.numSolverIterations = p.solverIterations;

    this.time = 0;
    this.pusherPhase = -Math.PI / 2; // 从缩回状态开始
    this.pusherZ = 0;
    this.basketX = 0;
    // 顶部两根雨刷（0 左 1 右）：各自绕自己的轴心摆的实体摆臂。angle 是相对「竖直向下」的偏角，朝 +x 为正，每步更新
    // 没有钉板的机器（geo.board === false）没有雨刷、篮筐和出币口：wipers 是空的，inlet / basketBody 是 null
    const wp = this.layout.hasBoard ? cfg.geo.wipers : null;
    this.wipers = wp ? wp.pivots.map((pv) => ({ x: pv.x, y: pv.y, len: wp.len, angle: 0, body: null })) : [];
    // 出币口：顶罩里、两个轴心正中间那条暗槽的顶上。硬币在这里出现，往下掉到摆臂上
    this.inlet = wp
      ? {
          x: wp.pivots.reduce((a, pv) => a + pv.x, 0) / wp.pivots.length,
          y: this.layout.ceilY - cfg.coin.radius - 0.02,
        }
      : null;
    this.guardsOn = false;
    this.guardLift = 0; // 护栏升起程度：0 完全降下，1 完全升起（每步更新，渲染直接用它定高度）
    this._guardT = 0; // 升降进度（线性，0..1）；guardLift 是它缓动后的值
    this._guardMoving = false;
    // 静止锁存（见 _restUpdate）
    this.rest = { ...REST_DEFAULTS, ...(p.rest || {}) };
    this.restCount = 0; // 当前处于「锁定」状态的硬币数（调试 / 测试用）
    this._cells = Array.from({ length: GRID_NX * GRID_NZ }, () => []); // 唤醒用的邻域网格（俯视，每步重建）
    this._usedCells = [];
    this._front = []; // 临时列表：推板正顶着的硬币
    this._stack = [];
    this._stamp = 0;
    this._tw = { x: 0, y: 0, z: 0 }; // 读角速度用的临时对象
    this._prevPusherZ = 0;
    this._pusherMoved = false;
    this.nudges = 0; // 「卡住轻推」兜底触发的次数（只用于测试统计，正常应该接近 0）
    this.lastNudge = null; // 最近一次轻推的位置（调试用）
    this.nudgeEnabled = true; // 测试时可以关掉兜底，验证排布本身不卡币

    this.coins = [];
    this.events = [];
    this.nextId = 1;
    this._frictionColliders = [];
    this._guardColliders = [];
    this.movers = []; // 关卡扩展加的会动的部件（见 addMover）

    this._buildStatic();
    this._buildMovers();
    this._updateMovers(0);
    this._prevPusherZ = this.pusherZ;

    // 第二关起：机器旁边的转盘塔。它有自己独立的物理世界（见 roulette.js），这里只负责带着它一起步进
    this.roulette = cfg.roulette ? new Roulette(RAPIER, cfg.roulette, rng) : null;

    // 关卡自己的机关（第三关起）：cfg.simExt 是一个工厂函数 (sim) => ext，在核心结构建好之后调用。
    // 接口说明见 src/machines/README.md。ext 可以有这些成员（都是可选的）：
    //   dropCoin()            出币口 / 投币口：sim.dropCoin() 转给它。返回新硬币，放不出来返回 null
    //   beforeStep(dt)        每步 world.step 之前：推进自己的运动学部件
    //   afterStep(dt)         每步结算之后：读硬币位置、往 sim.events 里加事件（比如 'basket'）
    //   createLottery(wheelCfg, rng)  返回这一关的抽奖机（接口同 wheel.js 的 Wheel，见 lotteryBase.js）
    //   setInput(input)       每帧收到玩家的指针 / 方向键状态（见 ui.js 的 input）
    //   afterLoad()           loadSnapshot 之后：把自己的运动学部件传送到位
    this.ext = cfg.simExt ? cfg.simExt(this) : null;

    // 终极大奖的玻璃金库（五关共用，见 machines/common/vault.js）：独立的物理世界，收两侧漏掉的硬币，开闸时把硬币倒回台面。
    // 配置在关卡的 finale 段；没有就是 null
    this.vault = cfg.finale && cfg.finale.vault ? new Vault(this, cfg.finale) : null;
  }

  // 把一枚硬币从核心世界里拿掉（金库收走漏掉的硬币用）。不在列表里（已经被删了）返回 false
  removeCoin(c) {
    const i = this.coins.indexOf(c);
    if (i < 0) return false;
    if (c.rest === REST_LATCHED) this.restCount--;
    this.world.removeRigidBody(c.body);
    this.coins[i] = this.coins[this.coins.length - 1];
    this.coins.pop();
    return true;
  }

  // 登记一个会动、会推硬币的部件（关卡扩展用），让静止锁存知道它：
  // 被它碰到的硬币是固定刚体的话不会被推动（固定刚体和运动学刚体不碰撞），所以必须在它碰到之前把硬币叫醒。
  // m.near(coin) → 这枚硬币此刻是不是挨着它（宁可多算）；只在它真的在动的那些步里返回 true。
  // coin 上能读的字段：cx / cy / cz（中心）、radius
  addMover(m) {
    this.movers.push(m);
    return m;
  }

  _nearMover(c) {
    const ms = this.movers;
    for (let i = 0; i < ms.length; i++) if (ms[i].near(c)) return true;
    return false;
  }

  // ---------- 搭建 ----------

  _buildStatic() {
    const R = this.R;
    for (const b of this.layout.boxes) {
      if (!b.solid) continue;
      if (b.group === 'guard') continue; // 护栏是会升降的运动学刚体，在 _buildMovers 里建
      const desc = R.ColliderDesc.cuboid(b.h[0], b.h[1], b.h[2])
        .setTranslation(b.c[0], b.c[1], b.c[2])
        .setRestitution(0);
      if (b.rx) desc.setRotation(quatX(b.rx));
      else if (b.ry) desc.setRotation(quatY(b.ry));
      else if (b.rz) desc.setRotation(quatZ(b.rz));
      if (b.friction !== undefined) {
        // 弹珠板通道里的面要很滑，硬币才不会贴在玻璃上
        desc.setFriction(b.friction).setFrictionCombineRule(R.CoefficientCombineRule.Min);
      } else {
        desc.setFriction(this.friction);
      }
      const col = this.world.createCollider(desc);
      if (b.friction === undefined) this._frictionColliders.push(col);
    }
    // 实心凸包（第二层台面的梯形段、出币口抬起坡的垫块）
    for (const hl of this.layout.hulls) {
      if (!hl.solid) continue;
      const desc = R.ColliderDesc.convexHull(new Float32Array(hl.points));
      if (!desc) throw new Error('凸包生成失败：' + hl.id);
      this._frictionColliders.push(
        this.world.createCollider(desc.setRestitution(0).setFriction(this.friction)),
      );
    }
    // 第二层台面的顶面：一整张三角网格。FIX_INTERNAL_EDGES 让硬币滑过三角形之间的内部棱时不会被绊
    {
      const bs = this.layout.bedSurface;
      const desc = R.ColliderDesc.trimesh(
        new Float32Array(bs.vertices),
        new Uint32Array(bs.indices),
        R.TriMeshFlags.FIX_INTERNAL_EDGES,
      );
      this._frictionColliders.push(
        this.world.createCollider(desc.setRestitution(0).setFriction(this.friction)),
      );
    }
    for (const peg of this.layout.pegs) {
      const desc = R.ColliderDesc.cylinder(this.cfg.geo.channelGap / 2, peg.r)
        .setTranslation(peg.x, peg.y, peg.z)
        .setRotation(QX90)
        .setFriction(0) // 钉子不带摩擦，原因见 spawnCoin 里关于「拱」的说明
        .setFrictionCombineRule(R.CoefficientCombineRule.Min)
        .setRestitution(0.35)
        .setRestitutionCombineRule(R.CoefficientCombineRule.Max);
      this.world.createCollider(desc);
    }
  }

  _buildMovers() {
    const R = this.R;
    const g = this.cfg.geo;
    const L = this.layout;

    // 推板（第一层）：运动学刚体，硬币靠摩擦被它带着走
    // 初始位置必须直接给对：否则第一步之前它停在原点，会把铺好的硬币顶飞
    const z0 = g.pusherCenterZ + g.pusherAmp * Math.sin(this.pusherPhase);
    this.pusherBody = this.world.createRigidBody(
      R.RigidBodyDesc.kinematicPositionBased().setTranslation(0, L.pusher.y, z0 - L.pusher.h[2]),
    );
    const pc = this.world.createCollider(
      R.ColliderDesc.cuboid(L.pusher.h[0], L.pusher.h[1], L.pusher.h[2])
        .setFriction(this.friction)
        .setRestitution(0),
      this.pusherBody,
    );
    this._frictionColliders.push(pc);

    // 雨刷：每根一个运动学刚体，原点在轴心，摆臂是一根从轴心往下伸的细长条。
    // 硬币在钉板里摩擦是 0、合成规则是 Max，所以硬币-摆臂的摩擦 = 摆臂自己的系数：硬币在摆臂上是滚的
    const wp = L.hasBoard ? g.wipers : null;
    for (const w of this.wipers) {
      w.body = this.world.createRigidBody(
        R.RigidBodyDesc.kinematicPositionBased().setTranslation(w.x, w.y, L.channelZ).setRotation(quatZ(w.angle)),
      );
      this.world.createCollider(
        R.ColliderDesc.cuboid(wp.thick / 2, w.len / 2, g.channelGap / 2)
          .setTranslation(0, -w.len / 2, 0)
          .setFriction(wp.friction)
          .setRestitution(0.1),
        w.body,
      );
    }

    // 篮筐：两个筐沿是实体，中间靠位置判定。
    // 沿水平滑轨做正弦往返（见 _updateMovers）；滑轨只是视觉件，这里不建碰撞体
    const bk = L.hasBoard ? g.basket : null;
    this.basketBody = bk
      ? this.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(0, bk.y, L.channelZ))
      : null;
    for (const s of bk ? [-1, 1] : []) {
      this.world.createCollider(
        R.ColliderDesc.cylinder(g.channelGap / 2, bk.rimR)
          .setTranslation(s * bk.halfOpen, 0, 0)
          .setRotation(QX90)
          .setFriction(0)
          .setFrictionCombineRule(R.CoefficientCombineRule.Min)
          .setRestitution(0.3)
          .setRestitutionCombineRule(R.CoefficientCombineRule.Max),
        this.basketBody,
      );
    }

    // 护栏：两块挡板挂在同一个运动学刚体上，从台面下方升上来（见 _updateGuards）。
    // layout 里的盒子描述的是完全升起的姿态（底边贴着台面）；刚体的 y 偏移 = (guardLift - 1) * guardH，
    // 也就是挡板顶面的高度 = guardLift * guardH，和渲染一致。完全降下时碰撞体关掉，不挡漏币槽
    this.guardBody = this.world.createRigidBody(
      R.RigidBodyDesc.kinematicPositionBased().setTranslation(0, -g.guardH, 0),
    );
    for (const b of L.boxes) {
      if (b.group !== 'guard') continue;
      const col = this.world.createCollider(
        R.ColliderDesc.cuboid(b.h[0], b.h[1], b.h[2])
          .setTranslation(b.c[0], b.c[1], b.c[2])
          .setRotation(quatY(b.ry))
          .setFriction(this.friction)
          .setRestitution(0),
        this.guardBody,
      );
      col.setEnabled(false);
      this._frictionColliders.push(col);
      this._guardColliders.push(col);
    }
  }

  _updateMovers(dt) {
    const g = this.cfg.geo;
    const L = this.layout;
    this._prevPusherZ = this.pusherZ;
    this.pusherPhase += (dt * TAU * this.pusherSpeed) / g.pusherPeriod;
    this.pusherZ = g.pusherCenterZ + g.pusherAmp * Math.sin(this.pusherPhase);
    this._pusherMoved = this.pusherZ !== this._prevPusherZ;
    this.pusherBody.setNextKinematicTranslation({
      x: 0,
      y: L.pusher.y,
      z: this.pusherZ - L.pusher.h[2],
    });

    // 雨刷：各自绕自己的轴心来回摆（偏角相同，所以两根始终平行）
    const wp = g.wipers;
    for (let i = 0; i < this.wipers.length; i++) {
      const w = this.wipers[i];
      w.angle = wp.dirs[i] * wp.swing * Math.sin((this.time * TAU) / wp.period + wp.phases[i]);
      if (w.body) w.body.setNextKinematicRotation(quatZ(w.angle));
    }

    // 篮筐：x = amp * sin(ωt)，速度 ∝ cos(ωt) —— 在两端最慢（瞬时为 0）、经过中间时最快
    if (this.basketBody) {
      this.basketX = g.basket.amp * Math.sin((this.time * TAU) / g.basket.period + 1.3);
      this.basketBody.setNextKinematicTranslation({ x: this.basketX, y: g.basket.y, z: L.channelZ });
    }

    this._updateGuards(dt);
  }

  // 升降进度（0..1，匀速）→ 升起程度。梯形速度曲线：两头各用 15% 的时间加速 / 减速，中间匀速。
  // 压在腰上的硬币是被挡板顶面撬起来的，撬起的速度 ≈ 挡板上升的速度，所以峰值速度越低越温和：
  // 同样的总时间，梯形的峰值是平均速度的 1.18 倍（smoothstep 是 1.5 倍，实测上抛速度也跟着高出三成）。
  // 末段的减速度（约 35）小于重力（45），顶面上的硬币不会被抛离
  _guardEase(t) {
    const a = 0.15;
    if (t < a) return (t * t) / (2 * a * (1 - a));
    if (t > 1 - a) return 1 - ((1 - t) * (1 - t)) / (2 * a * (1 - a));
    return (t - a / 2) / (1 - a);
  }

  // 护栏升降：guardTime 秒走完全程，硬币是被慢慢顶起来 / 放下去的，不会被弹开
  _updateGuards(dt) {
    const g = this.cfg.geo;
    const target = this.guardsOn ? 1 : 0;
    this._guardMoving = false;
    if (this._guardT === target) return;
    const step = dt / (g.guardTime ?? 0.45);
    this._guardT = target > this._guardT ? Math.min(1, this._guardT + step) : Math.max(0, this._guardT - step);
    const lift = this._guardEase(this._guardT);
    const was = this.guardLift;
    this.guardLift = lift;
    this._guardMoving = true;
    // 刚开始升：刚体此刻停在「完全降下」的位置（顶面和台面齐平），启用碰撞体后才开始往上走
    if (was === 0 && lift > 0) for (const c of this._guardColliders) c.setEnabled(true);
    this.guardBody.setNextKinematicTranslation({ x: 0, y: (lift - 1) * g.guardH, z: 0 });
    if (lift === 0) for (const c of this._guardColliders) c.setEnabled(false);
  }

  // ---------- 硬币 ----------

  // ball：是不是小球。不写时 red / blue 是小球；金球（type 'gold'）和普通硬币同名，必须写 ball: true（spawnBall 会写）
  spawnCoin({ x, y, z, upright = false, type = 'gold', ball, vel, angvel, rot }) {
    const R = this.R;
    // 小球（red / blue / 金球）和硬币走同一套流程，只是碰撞体是球，放在同一个 coins 列表里
    const isBall = ball ?? (type === 'red' || type === 'blue');
    const spec = isBall ? this.cfg.ball : this.cfg.coin;
    const bd = R.RigidBodyDesc.dynamic()
      .setTranslation(x, y, z)
      .setCcdEnabled(true)
      .setLinearDamping(isBall ? 0.1 : 0.02)
      // 球的角阻尼大一些，相当于滚动阻力：被推着走，但不会自己滚个不停
      .setAngularDamping(isBall ? 4 : 0.35);
    if (upright) {
      // 在弹珠板里硬币被玻璃和背板夹着，只能在板面内运动：
      // 直接锁成平面运动（x/y 平移 + 绕 z 旋转），比让它在窄缝里靠碰撞约束稳定得多
      bd.setRotation(QX90).enabledTranslations(true, true, false).enabledRotations(false, false, true);
    }
    if (rot) bd.setRotation(rot);
    if (vel) bd.setLinvel(vel.x, vel.y, vel.z);
    if (angvel) bd.setAngvel(angvel);
    const body = this.world.createRigidBody(bd);
    const shape = isBall
      ? R.ColliderDesc.ball(spec.radius).setDensity(spec.density ?? 1)
      : R.ColliderDesc.cylinder(spec.thickness / 2, spec.radius);
    const collider = this.world.createCollider(
      shape
        .setFriction(this.friction)
        .setRestitution(this.restitution)
        .setRestitutionCombineRule(R.CoefficientCombineRule.Max),
      body,
    );
    if (upright) {
      // 钉板里不要摩擦：两枚硬币各靠着一颗钉子、互相顶住的「拱」在没有摩擦时是不稳定平衡，
      // 自己就会塌；但接触点一有摩擦就可能被锁死（改之前连投时约每 5000 枚出现一次，
      // 专门摆拱的测试里：有摩擦 ~3% 能撑过 1 秒，全无摩擦 0.4% 且没有一个能一直撑住）。
      // 硬币自己的摩擦设成 0 并用 Max 规则合成：币-币 = 0，币-钉 = 钉子的 0，币-墙取墙面的系数。
      // 离开钉板时再恢复（见 step 里解除平面约束的地方）。
      collider.setFriction(0);
      collider.setFrictionCombineRule(R.CoefficientCombineRule.Max);
    }
    const coin = {
      id: this.nextId++,
      body,
      collider,
      kind: isBall ? 'ball' : 'coin',
      type, // 硬币：gold；小球：red | blue | gold（金球，kind === 'ball' 才是球）
      value: isBall ? 0 : 1, // 小球不算币，掉出出币口时由规则层计数
      radius: spec.radius,
      thickness: isBall ? spec.radius * 2 : spec.thickness,
      state: 'live', // live | won | lost
      impact: 0,
      pvx: vel ? vel.x : 0,
      pvy: vel ? vel.y : 0,
      pvz: vel ? vel.z : 0,
      py: y,
      basketed: false,
      planar: upright,
      stuckT: 0,
      squash: 0,
      squashV: 0,
      // ---- 静止锁存（见 _restUpdate）----
      rest: REST_ACTIVE,
      cx: x, // 上一步结束时的中心位置（锁定后就是锁定时的位置）
      cy: y,
      cz: z,
      spd: 0, // 上一步结束时的速度（线速度和边缘线速度里大的那个）
      vlin: 0,
      vx: 0, // 上一步结束时的水平速度
      vz: 0,
      seen: 0,
      calmT: 0, // 已经连续「没在动」多久
      winT: 0, // 当前观察窗口已经过了多久
      ax: x, // 观察窗口起点（锚点）的位置
      ay: y,
      az: z,
      path: 0, // 窗口内走过的路程
      rx: 0, // 窗口内累计的净转角（矢量）
      ry: 0,
      rz: 0,
      fadeT: 0,
      hotT: -1e9, // 最近一次被「强唤醒源」波及的时刻
      mass: body.mass(),
    };
    this.coins.push(coin);
    return coin;
  }

  // 出生点 (x, y) 周围有没有别的硬币（只看还在弹珠板里的）
  _spawnFree(x, y, radius) {
    for (const c of this.coins) {
      if (!c.planar) continue;
      const p = c.body.translation();
      const d = radius + c.radius + 0.02;
      if ((p.x - x) * (p.x - x) + (p.y - y) * (p.y - y) < d * d) return false;
    }
    return true;
  }

  // 从出币口放一枚硬币：出现在机器最顶上、两根雨刷的轴心之间，带一点往下的初速度（±speedJitter 随机），
  // 之后落在倾斜的摆臂上、顺着它滚下去，全是物理引擎算的。
  // 返回新硬币；出币口还被上一枚占着就不放，返回 null（调用方下一步再试）
  dropCoin() {
    if (this.ext && this.ext.dropCoin) return this.ext.dropCoin(); // 这一关有自己的投币口
    if (!this.inlet) return null;
    const wp = this.cfg.geo.wipers;
    const r = this.cfg.coin.radius;
    const { x, y } = this.inlet;
    if (!this._spawnFree(x, y, r)) return null;
    const speed = wp.inletSpeed * (1 + (this.rng() * 2 - 1) * wp.speedJitter);
    return this.spawnCoin({
      x,
      y,
      z: this.layout.channelZ,
      upright: true,
      vel: { x: 0, y: -speed, z: 0 }, // 初速度在板面内
      angvel: { x: 0, y: 0, z: (this.rng() - 0.5) * 4 },
    });
  }

  // 放一个小球（color: red | blue | gold）。where: 'shelf' 落到第一层上方（奖励用）；'bed' 落到第二层中间一带的随机位置（开局用）
  spawnBall(color = 'red', where = 'shelf') {
    const g = this.cfg.geo;
    const r = this.cfg.ball.radius;
    if (where === 'bed') {
      return this.spawnCoin({
        x: (this.rng() * 2 - 1) * (g.halfW - r - 0.6),
        y: 1.4,
        z: g.flareZ0 + 0.6 + this.rng() * (g.bedFrontZ - g.flareZ0 - 2.4),
        type: color,
        ball: true,
      });
    }
    return this.spawnCoin({
      x: (this.rng() * 2 - 1) * (g.halfW - r - 0.4),
      y: g.shelfTopY + 3.2 + this.rng() * 1.2,
      z: g.backWallZ + 1.1 + this.rng() * 0.9,
      type: color,
      ball: true,
    });
  }

  // 直接落到第一层上方（特殊效果用）
  rainCoin(type = 'gold') {
    if (type === 'red' || type === 'blue') return this.spawnBall(type, 'shelf');
    const g = this.cfg.geo;
    const spec = this.cfg.coin;
    const margin = spec.radius + 0.2;
    type = 'gold';
    return this.spawnCoin({
      x: (this.rng() * 2 - 1) * (g.halfW - margin),
      y: g.shelfTopY + 3.2 + this.rng() * 1.5,
      z: g.backWallZ + 1.1 + this.rng() * 0.9,
      type,
      angvel: { x: (this.rng() - 0.5) * 3, y: 0, z: (this.rng() - 0.5) * 3 },
    });
  }

  // 开局时在两层台面上铺好硬币（蜂窝排列：相邻两排错开半个间距）
  prefill() {
    const g = this.cfg.geo;
    const L = this.layout;
    const r = this.cfg.coin.radius;
    const t = this.cfg.coin.thickness;
    const pitch = r * 2 + 0.03;
    const rowPitch = pitch * 0.88;
    const jitter = () => (this.rng() - 0.5) * 0.02;

    // halfWAt(z)：这一排可用的半宽（第二层是梯形，越靠前越宽）
    const fill = (z0, z1, y, skip, halfWAt) => {
      let row = 0;
      for (let z = z0; z <= z1 + 1e-6; z += rowPitch, row++) {
        const off = row % 2 ? pitch / 2 : 0;
        const span = halfWAt(z) - r - 0.03; // 硬币中心允许的最大 |x|
        const k = Math.floor((span - off) / pitch);
        for (let x = -(k * pitch + off); x <= span + 1e-6; x += pitch) {
          if (skip && this.rng() < skip) continue;
          this.spawnCoin({ x: x + jitter(), y, z: z + jitter() });
        }
      }
    };

    // 第一层：推板缩回时露出的部分
    const shelfW = () => g.halfW;
    const shelfZ0 = g.backWallZ + r + 0.05;
    const shelfZ1 = g.pusherCenterZ - g.pusherAmp - r - 0.1;
    fill(shelfZ0, shelfZ1, g.shelfTopY + t / 2 + 0.01, 0, shelfW);
    fill(shelfZ0 + 0.3, shelfZ1 - 0.3, g.shelfTopY + t * 1.5 + 0.05, 0.55, shelfW);

    // 第二层：推板最前位置到抬起坡之间（上层往里收一点，别一开局就从腰上滑下去）
    const bedZ0 = g.pusherCenterZ + g.pusherAmp + r + 0.1;
    const bedZ1 = L.lipZ0 - r + 0.2;
    fill(bedZ0, bedZ1, t / 2 + 0.01, 0, L.bedHalfWAt);
    fill(bedZ0 + 0.3, bedZ1 - 0.4, t * 1.5 + 0.05, 0.5, (z) => L.bedHalfWAt(z) - 0.3);
  }

  // 导出当前台面状态（只含已经落到台面上的硬币），用来生成「玩了一阵子」的开局
  snapshot() {
    const r4 = (v) => Math.round(v * 1e4) / 1e4;
    const coins = [];
    for (const c of this.coins) {
      if (c.state !== 'live' || c.planar) continue;
      const p = c.body.translation();
      const q = c.body.rotation();
      // 最后一项：存盘时是不是已经静止（锁定）。加载时直接恢复成锁定状态，开局第一帧就是纹丝不动的
      // 第一项是种类：0 金币，2 红球，3 蓝球，4 金球（1 是已经取消的大币，读到按金币处理）
      const code = c.kind !== 'ball' ? 0 : c.type === 'red' ? 2 : c.type === 'blue' ? 3 : 4;
      const row = [code, r4(p.x), r4(p.y), r4(p.z), r4(q.x), r4(q.y), r4(q.z), r4(q.w)];
      if (c.rest === REST_LATCHED) row.push(1);
      coins.push(row);
    }
    return { time: r4(this.time), pusherPhase: r4(this.pusherPhase), coins };
  }

  loadSnapshot(snap) {
    this.time = snap.time;
    this.pusherPhase = snap.pusherPhase;
    this._updateMovers(0);
    // 运动学刚体直接传送到快照里的位置
    this.pusherBody.setTranslation(
      { x: 0, y: this.layout.pusher.y, z: this.pusherZ - this.layout.pusher.h[2] },
      true,
    );
    if (this.basketBody) {
      this.basketBody.setTranslation({ x: this.basketX, y: this.cfg.geo.basket.y, z: this.layout.channelZ }, true);
    }
    for (const w of this.wipers) w.body.setRotation(quatZ(w.angle), true);
    // 关卡扩展的运动学部件在硬币放进来之前传送到位
    if (this.ext && this.ext.afterLoad) this.ext.afterLoad();
    for (const [code, x, y, z, qx, qy, qz, qw, resting] of snap.coins) {
      const type = code === 2 ? 'red' : code === 3 ? 'blue' : 'gold';
      const c = this.spawnCoin({ x, y, z, type, ball: code >= 2, rot: { x: qx, y: qy, z: qz, w: qw } });
      // 存盘时已经静止的硬币直接恢复成锁定状态（被推到 / 砸到时照常醒来）
      if (resting && this.rest.enabled) this._restLatch(c);
    }
  }

  warmup(seconds) {
    const n = Math.round(seconds / this.dt);
    for (let i = 0; i < n; i++) this.step();
    this.events.length = 0;
    for (const c of this.coins) c.impact = 0;
  }

  // ---------- 参数 ----------

  setRestitution(r) {
    this.restitution = r;
    for (const c of this.coins) c.collider.setRestitution(r);
  }

  setFriction(f) {
    this.friction = f;
    for (const c of this.coins) if (!c.planar) c.collider.setFriction(f); // 钉板里的硬币出来时再设
    for (const c of this._frictionColliders) c.setFriction(f);
  }

  // 改物理频率（每秒多少步）。默认 120；降到 60 能省一半物理计算，代价是碰撞略粗糙
  setHz(hz) {
    this.dt = 1 / hz;
    this.world.timestep = this.dt;
  }

  // 升起 / 降下护栏。只是设目标：实际的升降在 _updateGuards 里一步步走（约 0.4 秒），
  // 进度看 guardLift。升降过程中腰附近的硬币会被唤醒（见 _restNearGuard）
  setGuards(on) {
    this.guardsOn = !!on;
  }

  // ---------- 步进 ----------

  step() {
    const dt = this.dt;
    const g = this.cfg.geo;
    const L = this.layout;
    this.time += dt;
    const ev0 = this.events.length;
    this._updateMovers(dt);
    const ext = this.ext;
    if (ext && ext.beforeStep) ext.beforeStep(dt);
    const restOn = this.rest.enabled;
    if (restOn) this._restWake();
    else if (this.restCount > 0) this.wakeAll(); // 运行中途把锁存关掉：先把已经锁定的全放开
    this.world.step();
    if (this.roulette) this.roulette.step(dt);

    const hasBoard = L.hasBoard;
    const bk = hasBoard ? g.basket : null;
    const gravDv = this.gravity * dt * 1.6;
    const coins = this.coins;
    for (let i = coins.length - 1; i >= 0; i--) {
      const c = coins[i];
      if (c.rest === REST_LATCHED) continue; // 已锁定：是固定刚体，什么都不会变
      const body = c.body;
      if (!c.planar && body.isSleeping()) {
        if (restOn) this._restAsleep(c, dt);
        continue;
      }
      const p = body.translation();
      const v = body.linvel();

      // 撞击强度：一步内的速度突变（用于音效和果冻形变）
      const dv = Math.hypot(v.x - c.pvx, v.y - c.pvy, v.z - c.pvz) - gravDv;
      if (dv > c.impact) c.impact = dv;
      c.pvx = v.x;
      c.pvy = v.y;
      c.pvz = v.z;

      // 兜底：钉板里的硬币被别的硬币顶着蹿过了通道顶（极少见），按回顶端以内
      if (c.planar && p.y > L.ceilY - c.radius) {
        body.setTranslation({ x: p.x, y: L.ceilY - c.radius - 0.02, z: p.z }, true);
        if (v.y > 0) body.setLinvel({ x: v.x, y: 0, z: v.z }, true);
      }

      // 快到板底时（硬币下沿已经低过玻璃下沿一点）解除平面约束，让它在导出斜面上自由翻倒
      if (c.planar && p.y < g.glassBottomY + c.radius - 0.12) {
        c.planar = false;
        body.setEnabledTranslations(true, true, true, true);
        body.setEnabledRotations(true, true, true, true);
        c.collider.setFriction(this.friction);
        c.collider.setFrictionCombineRule(this.R.CoefficientCombineRule.Average);
      }

      if (c.state === 'live') {
        const inChannel = c.planar || (hasBoard && p.z < L.glassZ1 && p.y > g.glassBottomY - 0.6);

        // 穿过篮筐
        if (
          bk &&
          inChannel &&
          !c.basketed &&
          c.py > bk.y &&
          p.y <= bk.y &&
          Math.abs(p.x - this.basketX) < bk.halfOpen // 中心在两个筐沿之间（筐沿是实体，不会重叠）
        ) {
          c.basketed = true;
          this.events.push({ type: 'basket', coin: c, x: p.x, y: p.y, z: p.z });
        }

        // 卡在钉子间时轻轻抖一下（真机也会震动）
        if (inChannel) {
          if (v.x * v.x + v.y * v.y < 0.04) {
            c.stuckT += dt;
            // 已经出了钉板、卡在板底斜面上的（两枚面对面挤在缝里），等 0.4 秒就推；还在钉板里的等 1 秒
            if (c.stuckT > (c.planar ? 1.0 : 0.4) && this.nudgeEnabled) {
              c.stuckT = 0;
              this.nudges++;
              this.lastNudge = { time: this.time, coin: c, x: p.x, y: p.y, z: p.z, planar: c.planar };
              const m = body.mass();
              body.applyImpulse(
                { x: (this.rng() - 0.5) * 3 * m, y: 2.5 * m, z: c.planar ? 0 : 2.5 * m },
                true,
              );
            }
          } else {
            c.stuckT = 0;
          }
        }

        // 结算：中心掉到台面以下就算离开了第二层。
        // 台面是实心的，掉下去的硬币要么在出币口前方（z > bedFrontZ，赢），
        // 要么在两条腰外侧的漏币槽里（z < bedFrontZ，漏）。
        // 前角外侧（z > bedFrontZ 且 |x| > 出币口半宽）被实心块占满，两边不会串，所以只看 z 就够了
        if (p.y < -0.6) {
          if (p.z > g.bedFrontZ) {
            c.state = 'won';
            this.events.push({ type: 'win', coin: c, x: p.x, y: p.y, z: p.z });
          } else {
            c.state = 'lost';
            this.events.push({ type: 'lost', coin: c, x: p.x, y: p.y, z: p.z });
          }
        }
      }
      c.py = p.y;
      if (restOn && !c.planar) this._restUpdate(c, p, v, dt);

      if (p.y < -3.3) {
        this.world.removeRigidBody(body);
        coins[i] = coins[coins.length - 1];
        coins.pop();
      }
    }
    if (ext && ext.afterStep) ext.afterStep(dt);
    // 金库：这一步两侧漏掉的硬币送进提升管（满了就不收），再走金库自己的物理和管路
    const vault = this.vault;
    if (vault) {
      const ev = this.events;
      for (let i = ev0; i < ev.length; i++) if (ev[i].type === 'lost' && this.coins.includes(ev[i].coin)) vault.take(ev[i].coin);
      vault.step(dt);
    }
  }
  // ---------- 静止锁存 ----------
  //
  // 为什么需要：Rapier 给圆柱生成接触点时把端面近似成一个内接正方形（朝向跟着接触法线转），
  // 而且相对转动不到 5° 就沿用上一帧的接触点。平躺、对齐叠着的硬币没问题；但一枚硬币斜搭在另一枚的
  // 边上时，这样的接触点给不出稳定的支撑：它会绕着两个支点的连线来回摇（实测 ω 3~5 rad/s、约 4Hz，
  // 一堆 200 枚里常驻十几枚），停不下来，还通过接触链把整堆硬币一直吵醒。调求解器迭代、阻尼、弹性、
  // contact skin 都压不住（引擎眼里它每一步都是「一侧没有支撑」）。
  //
  // 做法（只管已经离开钉板的硬币）：
  //   1. 没在动（速度 < calmSpeed）持续 calmTime → 锁定。
  //   2. 有速度但只是原地晃：一个观察窗口内「净位移 / 路程」很小 → 用 fadeTime 把速度平滑压到 0 → 锁定。
  //      真正在走的硬币（被推、滑动、翻倒）净位移 ≈ 路程，不会被误判，哪怕走得很慢。
  //   3. 锁定 = 临时改成固定刚体：位置、速度严格不变，别的硬币照常和它碰撞、在它上面滑。
  //   4. 唤醒：锁定的硬币只要挨着一枚「真在动」的硬币（或者推板 / 升降中的护栏）就立刻变回普通刚体，
  //      之后怎么动完全由引擎算。被推到、被砸到、下面的支撑挪走，都满足这个条件；
  //      被叫醒却没受力的硬币速度一直是 0，calmTime 之后重新锁定。
  //      「真在动」= 速度 > wakeSpeed（或者自己被堵着动不了、但正用力顶着对方），
  //      并且它在 hotTime 之内被强唤醒源波及过。强唤醒源是推板、护栏、高速（下落 / 被砸飞）的硬币
  //      和确凿走了一段路的硬币；效力沿着挨在一起的活动硬币往外传（带着源头的时间戳，所以过了 hotTime 就失效）。
  //      这样推力传得过去，而两枚互相挨着、原地晃的硬币不会没完没了地互相叫醒。
  //      另外，被推板（或者被顶得动不了的硬币）顶着的一串硬币会顺着推力方向一次全部叫醒（_restWakeAhead），
  //      和真实的刚性接触链一样同时起步，不会一步只传一枚。

  _restResetWindow(c) {
    c.winT = 0;
    c.path = 0;
    c.rx = 0;
    c.ry = 0;
    c.rz = 0;
    c.ax = c.cx;
    c.ay = c.cy;
    c.az = c.cz;
  }

  _restLatch(c) {
    const body = c.body;
    body.setLinvel({ x: 0, y: 0, z: 0 }, false);
    body.setAngvel({ x: 0, y: 0, z: 0 }, false);
    body.setBodyType(this.R.RigidBodyType.Fixed, false);
    c.rest = REST_LATCHED;
    c.spd = 0;
    c.vlin = 0;
    c.vx = 0;
    c.vz = 0;
    c.pvx = 0;
    c.pvy = 0;
    c.pvz = 0;
    this.restCount++;
  }

  // 让一枚硬币回到正常模拟。hotT：把它叫醒的那个源头的时间戳
  _restActivate(c, hotT) {
    if (c.rest === REST_LATCHED) {
      c.body.setBodyType(this.R.RigidBodyType.Dynamic, true);
      this.restCount--;
    }
    c.rest = REST_ACTIVE;
    c.calmT = 0;
    this._restResetWindow(c);
    if (hotT > c.hotT) c.hotT = hotT;
  }

  // 全部叫醒（调试 / 测试用；正常流程用不着）
  wakeAll() {
    for (const c of this.coins) {
      if (c.rest !== REST_ACTIVE) this._restActivate(c, this.time);
      else c.body.wakeUp();
    }
  }

  // 硬币是不是静止的（已锁定，或者被引擎判为睡着）
  isAtRest(c) {
    return c.rest === REST_LATCHED || c.body.isSleeping();
  }

  // 挨着正在动的推板：在推板上面、靠着前脸，或者前脸这一两步就要碰到它。用包围球判断，宁可多算
  _restNearPusher(c) {
    if (!this._pusherMoved) return false;
    const zf = this.pusherZ > this._prevPusherZ ? this.pusherZ : this._prevPusherZ;
    const m = 0.06 + 2 * Math.abs(this.pusherZ - this._prevPusherZ);
    return c.cz - c.radius - m < zf;
  }

  // 在腰附近（护栏升降时会被顶到 / 失去依靠）
  _restNearGuard(c) {
    const g = this.cfg.geo;
    if (c.cz < g.flareZ0 - c.radius - 0.3) return false;
    return Math.abs(c.cx) > this.layout.bedHalfWAt(c.cz) - c.radius - 0.6;
  }

  // 每步在 world.step 之前：把该醒的硬币叫醒
  _restWake() {
    const rs = this.rest;
    const now = this.time;
    const coins = this.coins;
    const cells = this._cells;
    const used = this._usedCells;
    for (let i = 0; i < used.length; i++) cells[used[i]].length = 0;
    used.length = 0;

    // 推板 / 护栏：直接叫醒附近的；顺便把所有离开钉板的硬币放进网格
    const guardMoving = this._guardMoving;
    const advancing = this.pusherZ > this._prevPusherZ;
    const front = this._front;
    front.length = 0;
    let settled = 0; // 锁定 / 衰减中的硬币数
    for (let i = 0; i < coins.length; i++) {
      const c = coins[i];
      if (c.planar) continue;
      const nearPusher = this._restNearPusher(c);
      if (c.rest !== REST_ACTIVE) {
        if (nearPusher || (guardMoving && this._restNearGuard(c)) || this._nearMover(c)) this._restActivate(c, now);
        else settled++;
      }
      // 推板正往前推、马上要碰到（或者已经顶着）的硬币：贴着台面这一层才算，推板顶上的不算
      if (nearPusher && advancing && c.cy - c.radius < this.cfg.geo.shelfTopY && c.cz > this.pusherZ) front.push(c);
      const k = gridIx(c.cx) + gridIz(c.cz) * GRID_NX;
      const cell = cells[k];
      if (cell.length === 0) used.push(k);
      cell.push(c);
    }
    if (settled === 0) {
      // 没有静止的硬币可叫醒：只要把「强唤醒源」的时间戳往外传就行（下面的循环会做），不用找推板前面的硬币
      front.length = 0;
    }
    // 推板前面一枚挨一枚排着的硬币会被同时推动：顺着 +z 把这一串一次全叫醒，不等一步传一枚
    if (front.length) this._restWakeAhead(front, 0, 1, now);

    // 被强唤醒源波及过的活动硬币：自己真在动的话，把源头的时间戳传给挨着的活动硬币，并叫醒挨着的静止硬币；
    // 自己动不了（被堵着）但正用力顶着一枚静止硬币的话（见 _restPushing），也把它叫醒
    const dt2 = this.dt * 2;
    for (let i = 0; i < coins.length; i++) {
      const c = coins[i];
      if (c.planar || c.rest !== REST_ACTIVE || now - c.hotT > rs.hotTime) continue;
      const hot = c.hotT;
      const moving = c.spd > rs.wakeSpeed;
      // 高速的往前多看两步，赶在撞上之前把对方叫醒（封顶 0.4，保证不超出相邻格子的范围）
      const base = c.radius + rs.reach + Math.min(0.4, c.vlin * dt2);
      const ix = gridIx(c.cx);
      const iz = gridIz(c.cz);
      for (let jz = iz > 0 ? iz - 1 : 0; jz <= iz + 1 && jz < GRID_NZ; jz++) {
        for (let jx = ix > 0 ? ix - 1 : 0; jx <= ix + 1 && jx < GRID_NX; jx++) {
          const cell = cells[jx + jz * GRID_NX];
          for (let k = 0; k < cell.length; k++) {
            const m = cell[k];
            if (m === c || (m.rest === REST_ACTIVE && m.hotT >= hot)) continue;
            const dx = m.cx - c.cx;
            const dy = m.cy - c.cy;
            const dz = m.cz - c.cz;
            const r = base + m.radius;
            if (dx * dx + dy * dy + dz * dz > r * r) continue;
            if (m.rest === REST_ACTIVE) {
              if (moving) m.hotT = hot;
            } else {
              // 顶得很用力：m 后面一枚挨一枚排着的也会被一起推动，顺着推力方向一次全叫醒
              const pushing = this._restPushing(c, m);
              if (moving || pushing) this._restActivate(m, hot);
              if (pushing) {
                const dl = Math.hypot(dx, dz) || 1;
                front.length = 0;
                front.push(m);
                this._restWakeAhead(front, dx / dl, dz / dl, hot);
              }
            }
          }
        }
      }
    }
  }

  // 活动硬币 c 是不是正用力顶着静止的硬币 m：读上一步求解出来的接触冲量。
  // 被推板推着的一串硬币，最前面那枚顶在锁定的硬币上时自己动不了（速度几乎是 0），只能靠这个判断。
  // 阈值：水平方向的推力超过 12 倍自重，或者总压力超过 20 倍自重。
  // 实测：推链被锁定的硬币堵住的第一步，冲量就有 60 倍自重（运动学推板不让步，越堵越大）；
  // 而连投稳态下币堆里互相压着 / 卡着的硬币，水平冲量 p99 约 3 倍、p99.9 约 5 倍、最大 8~15 倍（刚被推完、还压得很紧的时候），
  // 所以静止的币堆基本不会误触发
  _restPushing(c, m) {
    let jh = 0;
    let jt = 0;
    this.world.contactPair(c.collider, m.collider, (mf) => {
      const n = mf.normal(this._tw);
      const k = Math.sqrt(Math.max(0, 1 - n.y * n.y));
      for (let i = mf.numContacts() - 1; i >= 0; i--) {
        const j = mf.contactImpulse(i);
        jt += j;
        jh += j * k;
      }
    });
    const w = c.mass * this.gravity * this.dt;
    return jh > 12 * w || jt > 20 * w;
  }

  // 从 list 里的硬币出发，顺着推力方向 (dx, dz) 把排在前面、一枚挨一枚的硬币都过一遍：
  // 静止的叫醒，活动的更新时间戳。刚性的一串硬币被推时本来就是同时动的；
  // 如果一步只往前传一枚，前面几枚会被暂时挤进去一点（实测 6 枚一串最深挤进 0.03）
  _restWakeAhead(list, dx, dz, hot) {
    const cells = this._cells;
    const reach = this.rest.reach;
    const stamp = ++this._stamp;
    const stack = this._stack;
    stack.length = 0;
    for (let i = 0; i < list.length; i++) {
      list[i].seen = stamp;
      stack.push(list[i]);
    }
    while (stack.length) {
      const q = stack.pop();
      const ix = gridIx(q.cx);
      const iz = gridIz(q.cz);
      for (let jz = iz > 0 ? iz - 1 : 0; jz <= iz + 1 && jz < GRID_NZ; jz++) {
        for (let jx = ix > 0 ? ix - 1 : 0; jx <= ix + 1 && jx < GRID_NX; jx++) {
          const cell = cells[jx + jz * GRID_NX];
          for (let k = 0; k < cell.length; k++) {
            const n = cell[k];
            if (n.seen === stamp) continue;
            const ex = n.cx - q.cx;
            const ey = n.cy - q.cy;
            const ez = n.cz - q.cz;
            const r = q.radius + n.radius + reach;
            const d2 = ex * ex + ey * ey + ez * ez;
            if (d2 > r * r) continue;
            if (ex * dx + ez * dz < 0.2 * Math.sqrt(d2)) continue; // 不在推力前方
            n.seen = stamp;
            if (n.rest !== REST_ACTIVE) this._restActivate(n, hot);
            else if (n.hotT < hot) n.hotT = hot;
            stack.push(n);
          }
        }
      }
    }
  }

  // 被引擎判为睡着的硬币（速度已经是 0）：按「没在动」计时，到点转成锁定，免得被旁边的噪声反复吵醒
  _restAsleep(c, dt) {
    c.spd = 0;
    c.vlin = 0;
    if (c.state !== 'live' || c.feed || this._restNearPusher(c) || this._nearMover(c)) return;
    if (this.layout.hasBoard && c.cz < this.layout.glassZ1 && c.cy > this.cfg.geo.glassBottomY - 0.6) return; // 还在板底斜面上
    c.calmT += dt;
    if (c.calmT >= this.rest.calmTime) this._restLatch(c);
  }

  // 每步在 world.step 之后，对每枚离开钉板、没锁定的硬币调用一次
  _restUpdate(c, p, v, dt) {
    const rs = this.rest;
    const g = this.cfg.geo;
    const body = c.body;
    const w = body.angvel(this._tw);
    const vlin = Math.hypot(v.x, v.y, v.z);
    const wr = Math.hypot(w.x, w.y, w.z) * c.radius;
    const spd = vlin > wr ? vlin : wr;
    c.cx = p.x;
    c.cy = p.y;
    c.cz = p.z;
    c.spd = spd;
    c.vlin = vlin;
    c.vx = v.x;
    c.vz = v.z;
    if (vlin > rs.fastSpeed) c.hotT = this.time;

    // 不参与锁存的：已经掉下台面的、还在板底斜面上的、挨着推板的、护栏升降时在腰附近的
    const nearMover = this._restNearPusher(c) || (this._guardMoving && this._restNearGuard(c)) || this._nearMover(c);
    if (nearMover) c.hotT = this.time;
    // c.feed：在主题地形的坡上（terrain/terrainSim.js），锁住就永远下不来了
    if (nearMover || c.state !== 'live' || c.feed || (this.layout.hasBoard && p.z < this.layout.glassZ1 && p.y > g.glassBottomY - 0.6)) {
      c.rest = REST_ACTIVE;
      c.calmT = 0;
      this._restResetWindow(c);
      return;
    }

    // 中心确凿地走远了：它是真的在被推 / 在滑
    let dc = Math.hypot(p.x - c.ax, p.y - c.ay, p.z - c.az);
    if (dc > rs.travelDist) {
      c.hotT = this.time;
      c.rest = REST_ACTIVE;
      this._restResetWindow(c);
      dc = 0;
    }

    // 没在动
    if (spd < rs.calmSpeed) {
      c.calmT += dt;
      if (c.calmT >= rs.calmTime) {
        this._restLatch(c);
        return;
      }
    } else {
      c.calmT = 0;
    }

    c.winT += dt;
    c.path += spd * dt;
    c.rx += w.x * dt;
    c.ry += w.y * dt;
    c.rz += w.z * dt;

    if (c.rest === REST_ACTIVE) {
      if (c.winT >= rs.window) {
        const net = dc + Math.hypot(c.rx, c.ry, c.rz) * c.radius;
        if (net > rs.netMin && net > rs.netRatio * c.path) {
          this._restResetWindow(c); // 在走（哪怕很慢）：开下一个窗口
        } else {
          c.rest = REST_FADING; // 原地晃：开始衰减
          c.fadeT = 0;
        }
      }
    } else {
      // 衰减：每步把速度乘上一个从 1 线性降到 0 的系数。引擎每步还会往回加一点速度，
      // 所以看起来是晃动幅度越来越小，而不是突然定住
      c.fadeT += dt;
      const f = 1 - c.fadeT / rs.fadeTime;
      if (f <= 0) {
        this._restLatch(c);
        return;
      }
      c.pvx = v.x * f;
      c.pvy = v.y * f;
      c.pvz = v.z * f;
      body.setLinvel({ x: c.pvx, y: c.pvy, z: c.pvz }, false);
      body.setAngvel({ x: w.x * f, y: w.y * f, z: w.z * f }, false);
    }
  }
}
