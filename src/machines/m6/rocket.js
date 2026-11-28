// 第六关的实体抽奖装置：烟花火箭打奖品气球。不依赖 three。
//
// 奖品气球（BalloonRing）：峡谷上空一圈首尾相接、等大的气球（半径 r，圆心排在半径 R 的竖直圆上，平面 z = ring.z），
//   挂在一个大木轮（马车轮）的轮辋上，整圈以角速度 ω 匀速转。相邻两个气球正好相切，所以从圈外飞进来、进到圆心连成的
//   多边形里的东西一定先碰到某一个气球。每次发射前 ω 在 omega 范围里重新抽一个大小、方向随机（sim.rng），
//   一两秒里平滑地变过去：火箭飞到时气球圈转过的角度散得比一整圈还开，相邻两次结果不相关（同第二关转盘塔的 omegaJitter 的想法）。
//   超级阶段：换一套奖表（金色），转速 × superOmega。
// 烟花火箭（Rocket）：发射架上的真刚体（第三轮挪到左边台地、气球轮左下，配置整体平移 + 左右镜像）（独立的 Rapier world，火箭只在竖直平面 z = ring.z 里运动：
//   锁住 z 平移和绕 x / y 的转动）。点火前有一段随机长度的引信（fuse），然后推力 thrust 持续 burn 秒，之后是抛体；
//   受重力（gravity）、风（m6/wind.js 的 w × rocketK，沿 x）、尾翼的「风标」力矩（机身转向速度方向）。
//   火箭头碰到哪个气球（头到气球心 < r + 火箭半径）就是哪个：pop 事件带气球的编号。气球炸开、过 reinflate 秒原样充回来
//   （炸开期间那一格照样算：判定只看几何位置，所以「等大等概率」不受影响）。
//   兜底：飞了 maxFlight 秒还没碰到（正常不会）→ 按离火箭头最近的气球判定（stats.timeouts 计数）。
//
// 结果只由物理决定：发射角（launchAngle ± angleJitter）、引信长度、风、气球圈的相位一起决定撞上哪一个。
// 统计分布：scripts/m6-test.mjs rocket（几百发的卡方、相邻两次的相关）。
//
// 对外：ring { cx, cy, z, R, r, n, phase, omega, popped[] }、rockets [{ body, state, t, ... }]、events（pop / launch / ignite）。

const TAU = Math.PI * 2;
const quatZ = (a) => ({ x: 0, y: 0, z: Math.sin(a / 2), w: Math.cos(a / 2) });
const angleOfQ = (q) => 2 * Math.atan2(q.z, q.w);
const wrapPi = (a) => {
  a %= TAU;
  if (a > Math.PI) a -= TAU;
  if (a < -Math.PI) a += TAU;
  return a;
};

export class RocketRange {
  constructor(R, cfg, rng, wind) {
    this.R = R;
    this.cfg = cfg;
    this.rng = rng;
    this.wind = wind;
    const rc = cfg.ring;
    this.ring = {
      cx: rc.x,
      cy: rc.y,
      z: rc.z,
      R: rc.R,
      n: rc.n,
      r: Math.PI * rc.R / rc.n * (rc.overlap ?? 1.0), // 相邻相切：r = π R / n
      phase: 0,
      omega: rc.omega[0],
      target: rc.omega[0],
      popped: new Float32Array(rc.n), // 炸开后经过的时间（0 = 好好的；> 0 正在重新充气）
    };
    this.world = new R.World({ x: 0, y: -cfg.gravity, z: 0 });
    this.world.timestep = 1 / 120;
    this.rockets = [];
    this.events = [];
    this.superMode = false;
    this.stats = { launched: 0, hits: 0, timeouts: 0, maxFlight: 0, lowest: Infinity };
    this.serial = 0;
  }

  // 第 i 个气球的圆心（世界坐标）
  balloonPos(i, out = {}) {
    const g = this.ring;
    const a = g.phase + (i * TAU) / g.n;
    out.x = g.cx + g.R * Math.cos(a);
    out.y = g.cy + g.R * Math.sin(a);
    out.z = g.z;
    return out;
  }

  // 点 (x, y) 落在哪个气球的扇区（不管碰没碰到，用来兜底）
  slotAt(x, y) {
    const g = this.ring;
    const a = Math.atan2(y - g.cy, x - g.cx) - g.phase;
    const k = Math.round(((a % TAU) + TAU) / (TAU / g.n)) % g.n;
    return k;
  }

  get busy() {
    return this.rockets.length > 0;
  }

  // 换转速（每次发射前调）：在 omega 范围里抽一个大小、随机方向，一两秒里平滑过去
  _newOmega() {
    const rc = this.cfg.ring;
    const mag = (rc.omega[0] + (rc.omega[1] - rc.omega[0]) * this.rng()) * (this.superMode ? rc.superOmega : 1);
    this.ring.target = this.rng() < 0.5 ? -mag : mag;
  }

  setSuper(on) {
    this.superMode = on;
    this._newOmega();
  }

  // 第 i 根发射管空着没有（上一枚已经点火飞走了）
  tubeFree(i) {
    return !this.rockets.some((r) => r.tube === i && (r.state === 'fuse' || r.flight < 0.15));
  }

  // 发射一枚：tube 是发射架上的第几根管（超级阶段 5 连发用），返回火箭
  launch(tube = 0, opt = {}) {
    const c = this.cfg;
    const R = this.R;
    this._newOmega();
    const pad = c.pads[tube % c.pads.length];
    const ang = ((c.launchAngle + (pad.da || 0) + (this.rng() * 2 - 1) * c.angleJitter) * Math.PI) / 180;
    const fuse = c.fuse[0] + (c.fuse[1] - c.fuse[0]) * this.rng();
    // 机身轴（局部 +y）指向 ang（相对 +x，逆时针）
    const tilt = ang - Math.PI / 2;
    const body = this.world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setTranslation(pad.x, pad.y, this.ring.z)
        .setRotation(quatZ(tilt))
        .enabledTranslations(true, true, false)
        .enabledRotations(false, false, true)
        .setLinearDamping(c.drag)
        .setAngularDamping(2)
        .setCcdEnabled(true)
        .setGravityScale(0), // 点火前插在发射管里：不受重力
    );
    // 火箭之间不互相碰（同一根管里刚插上的下一枚不会把上一枚挤歪）：碰撞组里谁都不碰
    this.world.createCollider(R.ColliderDesc.capsule(c.len / 2, c.radius).setDensity(1).setCollisionGroups(0x00010000), body);
    const rk = { id: ++this.serial, body, tube, state: 'fuse', t: 0, fuse, flight: 0, tilt, x: pad.x, y: pad.y, angle: tilt, super: this.superMode, ...opt };
    this.rockets.push(rk);
    this.stats.launched++;
    this.events.push({ type: 'launch', id: rk.id, tube, super: rk.super, x: pad.x, y: pad.y, z: this.ring.z });
    return rk;
  }

  // 火箭头（局部 +y 方向 len/2 + radius）
  _nose(rk) {
    const p = rk.body.translation();
    const a = angleOfQ(rk.body.rotation()) + Math.PI / 2;
    const k = this.cfg.len / 2 + this.cfg.radius;
    return { x: p.x + Math.cos(a) * k, y: p.y + Math.sin(a) * k };
  }

  step(dt) {
    const c = this.cfg;
    const g = this.ring;
    // 气球圈转动（转速平滑地跟上目标）
    g.omega += (g.target - g.omega) * Math.min(1, dt * 2.2);
    g.phase = (g.phase + g.omega * dt) % TAU;
    for (let i = 0; i < g.n; i++) if (g.popped[i] > 0) g.popped[i] = g.popped[i] + dt > c.reinflate ? 0 : g.popped[i] + dt;
    if (!this.rockets.length) return;
    const w = this.wind ? this.wind.w * c.windK : 0;
    for (const rk of this.rockets) {
      const b = rk.body;
      rk.t += dt;
      if (rk.state === 'fuse') {
        if (rk.t >= rk.fuse) {
          rk.state = 'burn';
          rk.t = 0;
          b.setGravityScale(1, true);
          const a = rk.tilt + Math.PI / 2;
          b.setLinvel({ x: Math.cos(a) * c.v0, y: Math.sin(a) * c.v0, z: 0 }, true);
          this.events.push({ type: 'ignite', id: rk.id, tube: rk.tube, x: rk.x, y: rk.y, z: g.z });
        } else continue;
      }
      rk.flight += dt;
      const m = b.mass();
      b.resetForces(true);
      b.resetTorques(true);
      const a = angleOfQ(b.rotation()) + Math.PI / 2;
      if (rk.state === 'burn') {
        b.addForce({ x: Math.cos(a) * c.thrust * m, y: Math.sin(a) * c.thrust * m, z: 0 }, true);
        if (rk.t >= c.burn) rk.state = 'coast';
      }
      // 风（沿 x）
      b.addForce({ x: w * m, y: 0, z: 0 }, true);
      // 尾翼：机身往速度方向转（风标）
      const v = b.linvel();
      const sp = Math.hypot(v.x, v.y);
      if (sp > 0.5) {
        const err = wrapPi(Math.atan2(v.y, v.x) - a);
        const inertia = b.principalInertia ? b.principalInertia().z || m * 0.05 : m * 0.05;
        b.addTorque({ x: 0, y: 0, z: err * c.vane * inertia * Math.min(1, sp / 6) }, true);
      }
    }
    this.world.timestep = dt;
    this.world.step();
    // 撞气球
    const hitR = g.r + c.radius;
    const tmp = {};
    for (let k = this.rockets.length - 1; k >= 0; k--) {
      const rk = this.rockets[k];
      if (rk.state === 'fuse') continue;
      const p = rk.body.translation();
      rk.x = p.x;
      rk.y = p.y;
      rk.angle = angleOfQ(rk.body.rotation());
      if (p.y < this.stats.lowest) this.stats.lowest = p.y;
      const nose = this._nose(rk);
      let best = -1;
      let bd = Infinity;
      for (let i = 0; i < g.n; i++) {
        this.balloonPos(i, tmp);
        const d = Math.hypot(nose.x - tmp.x, nose.y - tmp.y);
        if (d < bd) {
          bd = d;
          best = i;
        }
      }
      const hit = bd < hitR;
      // 兜底：飞太久、或者掉到发射架以下 2（正常不会）→ 按最近的气球判定
      const timeout = !hit && (rk.flight > c.maxFlight || (rk.state === 'coast' && p.y < c.pads[0].y - 2));
      if (timeout) this.stats.timeouts++;
      if (!hit && !timeout) continue;
      if (rk.flight > this.stats.maxFlight) this.stats.maxFlight = rk.flight;
      this.balloonPos(best, tmp);
      g.popped[best] = 1e-3;
      this.stats.hits++;
      this.events.push({ type: 'pop', id: rk.id, slot: best, super: rk.super, gold: !!rk.gold, timeout, x: tmp.x, y: tmp.y, z: g.z, nx: nose.x, ny: nose.y, flight: rk.flight });
      this.world.removeRigidBody(rk.body);
      this.rockets.splice(k, 1);
    }
  }
}
