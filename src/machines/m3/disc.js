// 第三关的抽奖装置「星轮」：立在推板上方、背板前面的一面竖直大圆盘。不依赖渲染，可以在 Node 里无头运行（scripts/m3-test.mjs）。
//
// 结构（正对玩家看，盘面是一个竖直平面）：
//   钉阵      盘面中间布满钉子，球从正上方落进来，在钉子之间弹跳下落
//   两个小转盘 钉阵正中的上方 / 下方各一个，盘沿有 3 个 V 形凹口，球正好卡进去，被带着转一段再甩出去
//   外圈      一整圈「坑」（pockets 个，等宽），每个坑一种奖励；这一圈整体在转。
//             球最后被重力带到下半圈，落进哪个坑发哪个奖
//   进球管    储球斗在机顶右边，管子一路往下斜到盘顶正上方，再拐下来朝后扎进盘面的玻璃里（全程往下，球靠重力滚）
//             左边还有一根镜像的「奖励球管」（bonusPath）：只是画面，分裂球 / 流星球物理上直接在管口出现
//
// 哪些是真算的、哪些是摆的：
//   进球管里的球是「摆」的（沿固定路径按速度走，管子不会卡球），到管口才交给物理引擎。
//   盘面里的下落、和钉子 / 小转盘 / 外圈坑壁的碰撞、落进哪个坑，全部是 Rapier 真算的。
//   球锁在盘面这个竖直平面内运动（只有 x / y 平移，不转），和第一关钉板里的硬币一样，最稳。
//   球心进到外圈坑带里足够深、而且在下半圈，就算落进了那个坑（按球心相对外圈的角度算是第几个坑）：
//   改成运动学刚体，滑到坑底，跟着外圈转 hold 秒让人看清，再从坑底漏掉。
//
// 用独立的 Rapier world：和硬币那边互不影响，步长跟着主模拟走（sim.js 的 afterStep 里带着它一起步进）。
// 坐标：物理在盘的局部坐标里算（盘心是原点，z = 0 是球所在的平面）；对外给的位置都换算成世界坐标（加上 center）。
//
// 角度约定：外圈转过的角度 ringAngle 是刚体绕 +z 的转角（正 = 正对玩家看逆时针）。
//   第 k 道坑壁在外圈局部角度 k·step 处，第 k 个坑占 [k·step, (k+1)·step]。
//
// 事件（外部读完后清空 events）：
//   { type: 'feed', id }                      一个球进了储球斗 / 进球管排队
//   { type: 'release', id }                   闸门放行
//   { type: 'enter', id, kind, x, y, z }      球从管口落进盘面（kind: 'silver' 普通球 | 'gold' 流星球）
//   { type: 'result', id, kind, index, table, forced, x, y, z }  球落进第 index 个坑；table 是落坑那一刻外圈的模式
//   { type: 'nudge', id }                     球停在盘里不动，机器抖了它一下（兜底，正常很少）
//   { type: 'forced', id, why }               球滚了太久或者跑出了盘，被强制放进最下面的坑（兜底，应该是 0 次）

const TAU = Math.PI * 2;

function quatZ(a) {
  return { x: 0, y: 0, z: Math.sin(a / 2), w: Math.cos(a / 2) };
}
const QX90 = { x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 }; // 圆柱轴从 y 转到 z
const wrap = (a) => ((a % TAU) + TAU) % TAU;

// 沿折线按弧长取点
export class Path {
  constructor(points) {
    this.points = points;
    this.cum = [0];
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      this.cum.push(this.cum[i - 1] + Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z));
    }
    this.len = this.cum[this.cum.length - 1];
  }

  at(s, out = {}) {
    const cum = this.cum;
    s = s < 0 ? 0 : s > this.len ? this.len : s;
    let lo = 0;
    let hi = cum.length - 2;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (cum[mid] <= s) lo = mid;
      else hi = mid - 1;
    }
    const a = this.points[lo];
    const b = this.points[lo + 1];
    const seg = cum[lo + 1] - cum[lo] || 1;
    const u = (s - cum[lo]) / seg;
    out.x = a.x + (b.x - a.x) * u;
    out.y = a.y + (b.y - a.y) * u;
    out.z = a.z + (b.z - a.z) * u;
    out.tx = (b.x - a.x) / seg;
    out.ty = (b.y - a.y) / seg;
    out.tz = (b.z - a.z) / seg;
    return out;
  }
}

// Catmull-Rom 样条：把控制点加密成折线
function catmull(ctrl, per = 16) {
  const out = [];
  const n = ctrl.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = ctrl[Math.max(0, i - 1)];
    const p1 = ctrl[i];
    const p2 = ctrl[i + 1];
    const p3 = ctrl[Math.min(n - 1, i + 2)];
    for (let k = 0; k < per; k++) {
      const t = k / per;
      const t2 = t * t;
      const t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: f(p0.x, p1.x, p2.x, p3.x), y: f(p0.y, p1.y, p2.y, p3.y), z: f(p0.z, p1.z, p2.z, p3.z) });
    }
  }
  out.push({ ...ctrl[n - 1] });
  return out;
}

// 由配置（level3.js 的 m3.disc 段）生成盘的几何描述。物理和渲染共用同一份
export function buildDiscLayout(cfg) {
  const c = cfg.center;
  const ring = cfg.ring;
  const rb = cfg.ball.radius;
  const step = TAU / ring.pockets;

  // 小转盘：每个由 3 片扇形「叶片」组成，叶片之间的 V 形缺口就是凹口。
  // 缺口的两壁是径向的直线，张角 2·notch：球卡在缺口里时球心离转盘中心 rb / sin(notch)
  const spinners = cfg.spinners.map((s) => {
    const lobes = [];
    for (let j = 0; j < 3; j++) {
      const a0 = (j * TAU) / 3 + s.notch;
      const a1 = ((j + 1) * TAU) / 3 - s.notch;
      const pts = [[0, 0]];
      const segs = 10;
      for (let i = 0; i <= segs; i++) {
        const a = a0 + ((a1 - a0) * i) / segs;
        pts.push([s.R * Math.cos(a), s.R * Math.sin(a)]);
      }
      lobes.push(pts);
    }
    return { ...s, lobes, seatR: rb / Math.sin(s.notch) };
  });

  // 钉阵：交错的格子，只留在 maxR 以内、离小转盘足够远、不挡管口的那些
  const pg = cfg.pegs;
  const pegs = [];
  const rows = Math.ceil(pg.maxR / pg.pitchY) + 1;
  for (let row = -rows; row <= rows; row++) {
    const y = row * pg.pitchY + (pg.y0 || 0);
    const off = row & 1 ? pg.pitchX / 2 : 0;
    const cols = Math.ceil(pg.maxR / pg.pitchX) + 1;
    for (let col = -cols; col <= cols; col++) {
      const x = col * pg.pitchX + off;
      if (Math.hypot(x, y) > pg.maxR) continue;
      if (spinners.some((s) => Math.hypot(x - s.x, y - s.y) < s.R + pg.spinnerClear)) continue;
      pegs.push({ x, y, r: pg.r });
    }
  }

  // 进球管：机顶的储球斗 → 往下斜到盘顶正上方 → 拐下来朝后扎进盘面。控制点是世界坐标，必须一路往下
  const f = cfg.feed;
  const entry = { x: 0, y: ring.Rin - cfg.entryDrop }; // 管口（盘的局部坐标）
  const ctrl = f.points.map((p) => ({ x: p[0], y: p[1], z: p[2] }));
  ctrl.push({ x: c.x + entry.x, y: c.y + entry.y, z: c.z });
  const path = new Path(catmull(ctrl, 10));
  for (let i = 1; i < path.points.length; i++) {
    if (path.points[i].y > path.points[i - 1].y + 1e-9) throw new Error('进球管必须全程往下走：第 ' + i + ' 个采样点比前一个高');
  }
  // 奖励球管：进球管关于盘心的竖直线镜像（只给画面用）
  const bonusPath = new Path(path.points.map((p) => ({ x: 2 * c.x - p.x, y: p.y, z: p.z })));

  return {
    center: c,
    ballR: rb,
    Rin: ring.Rin,
    Rout: ring.Rout,
    pockets: ring.pockets,
    step,
    dividerT: ring.dividerT,
    depth: cfg.depth, // 碰撞体在 z 方向的半厚（只影响画面上盘有多厚）
    pegs,
    spinners,
    entry,
    path,
    bonusPath,
    gateS: path.len - f.gateBack,
    seatR: ring.Rout - rb - 0.02, // 坑底的球心半径
  };
}

export class Disc {
  constructor(R, cfg, rng = Math.random) {
    this.R = R;
    this.cfg = cfg;
    this.rng = rng;
    this.layout = buildDiscLayout(cfg);
    this.world = new R.World({ x: 0, y: -cfg.gravity, z: 0 });
    this.dt = 1 / 120;
    this.world.timestep = this.dt;
    this.world.numSolverIterations = 6;
    this.time = 0;

    const ring = cfg.ring;
    this.table = 'normal'; // 外圈现在是哪张奖励表（normal / super），落坑那一刻按它发奖
    this.ringAngle = 0;
    this.ringOmega = ring.omega;
    this.ringTarget = ring.omega;
    this.spinAngles = this.layout.spinners.map(() => 0);
    this.holdGate = false; // 闸门暂停放行（超级阶段时用）

    this.balls = [];
    this.events = [];
    this.nextId = 1;
    this._sinceRelease = 1e9;
    this.express = []; // 不走进球管、直接从管口落进盘里的球 { at, kind }
    this.occupied = new Array(this.layout.pockets).fill(0); // 每个坑里正停着几个球
    this.nudges = 0;
    this.forced = 0;
    this._build();
  }

  _build() {
    const R = this.R;
    const L = this.layout;
    const cfg = this.cfg;
    const w = this.world;
    const dz = L.depth;
    const Max = R.CoefficientCombineRule.Max;

    // 钉子：沿 z 的细圆柱，不带摩擦
    for (const p of L.pegs) {
      w.createCollider(
        R.ColliderDesc.cylinder(dz, p.r)
          .setTranslation(p.x, p.y, 0)
          .setRotation(QX90)
          .setFriction(0)
          .setRestitution(cfg.pegs.restitution)
          .setRestitutionCombineRule(Max),
      );
    }

    // 外圈：一个运动学刚体，挂着坑壁和坑底
    const ring = cfg.ring;
    this.ringBody = w.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setRotation(quatZ(this.ringAngle)));
    const n = L.pockets;
    const rm = (L.Rin + L.Rout) / 2;
    const T = L.dividerT;
    const fr = (d) => d.setFriction(ring.friction).setRestitution(ring.restitution);
    for (let k = 0; k < n; k++) {
      const a = k * L.step;
      // 坑壁：沿径向的薄板，内端加一个圆头（球落在壁尖上不会被平顶托住）
      w.createCollider(
        fr(R.ColliderDesc.cuboid((L.Rout - L.Rin) / 2 + 0.1, T / 2, dz))
          .setTranslation(rm * Math.cos(a), rm * Math.sin(a), 0)
          .setRotation(quatZ(a)),
        this.ringBody,
      );
      w.createCollider(
        fr(R.ColliderDesc.cylinder(dz, T / 2))
          .setTranslation(L.Rin * Math.cos(a), L.Rin * Math.sin(a), 0)
          .setRotation(QX90),
        this.ringBody,
      );
    }
    // 坑底：一圈切向的短板（每个坑 3 块），首尾略有重叠
    const m = n * 3;
    const ft = 0.3;
    const half = L.Rout * Math.tan(Math.PI / m) + 0.03;
    for (let j = 0; j < m; j++) {
      const a = ((j + 0.5) * TAU) / m;
      const r = L.Rout + ft / 2;
      w.createCollider(
        fr(R.ColliderDesc.cuboid(ft / 2, half, dz))
          .setTranslation(r * Math.cos(a), r * Math.sin(a), 0)
          .setRotation(quatZ(a)),
        this.ringBody,
      );
    }

    // 小转盘：每个一个运动学刚体，3 片扇形叶片（凸包棱柱）
    this.spinBodies = L.spinners.map((s, i) => {
      const body = w.createRigidBody(
        R.RigidBodyDesc.kinematicPositionBased().setTranslation(s.x, s.y, 0).setRotation(quatZ(this.spinAngles[i])),
      );
      for (const pts of s.lobes) {
        const arr = [];
        for (const [x, y] of pts) arr.push(x, y, -dz, x, y, dz);
        const d = R.ColliderDesc.convexHull(new Float32Array(arr));
        w.createCollider(d.setFriction(s.friction).setRestitution(s.restitution), body);
      }
      return body;
    });
  }

  setHz(hz) {
    this.dt = 1 / hz;
    this.world.timestep = this.dt;
  }

  // 还有没结算完的球（管里排队的、盘里滚的、坑里停着的、等着直接落进盘里的）
  get busy() {
    return this.balls.length > 0 || this.express.length > 0;
  }

  // 管里 / 储球斗里排着队、还没放行的球数
  get pending() {
    let n = 0;
    for (const b of this.balls) if (b.state === 'tube' && !b.released) n++;
    return n;
  }

  // 盘里正在滚的球数（含刚从管口落下的）
  get inPlay() {
    let n = 0;
    for (const b of this.balls) if (b.state === 'play') n++;
    return n;
  }

  _newBall(kind, state) {
    const b = {
      id: this.nextId++,
      kind, // silver | gold
      state, // tube | play | seat | drain
      s: 0,
      v: 0,
      released: false,
      body: null,
      x: 0, // 局部坐标（盘心为原点）
      y: 0,
      vx: 0,
      vy: 0,
      t: 0, // 当前状态已经过的时间
      stuckT: 0,
      pocket: -1,
      seatR0: 0,
      seatA0: 0,
      seatR1: 0,
      sink: 0,
      roll: 0, // 画面上球的滚动角（物理里球不转，按位移估一个）
    };
    this.balls.push(b);
    return b;
  }

  // 往进球管里放一个球（排一次抽奖）
  enqueue(kind = 'silver') {
    const L = this.layout;
    let last = null;
    for (const b of this.balls) if (b.state === 'tube') last = b;
    const b = this._newBall(kind, 'tube');
    const sp = L.ballR * 2 + 0.06;
    b.s = last ? Math.min(0, last.s - sp) : 0;
    this.events.push({ type: 'feed', id: b.id });
    return b;
  }

  // 不走进球管，delay 秒后直接从管口落进盘里（多球 / 流星雨用）
  addExpress(kind, delay = 0) {
    this.express.push({ at: this.time + delay, kind });
    this.express.sort((a, b) => a.at - b.at);
  }

  // 外圈的模式：super 时反转、转得更快
  setTable(table) {
    this.table = table;
    const r = this.cfg.ring;
    this.ringTarget = table === 'super' ? r.superOmega : r.omega * (1 + (this.rng() * 2 - 1) * r.omegaJitter);
  }

  // 第 k 个坑的中心此刻在世界里的位置（球坑底那一圈）
  pocketPos(k, out = {}) {
    const L = this.layout;
    const a = this.ringAngle + (k + 0.5) * L.step;
    out.x = L.center.x + L.seatR * Math.cos(a);
    out.y = L.center.y + L.seatR * Math.sin(a);
    out.z = L.center.z;
    return out;
  }

  // 第 k 个坑的中心此刻在盘上的角度
  pocketAngle(k) {
    return this.ringAngle + (k + 0.5) * this.layout.step;
  }

  step(dt = this.dt) {
    const cfg = this.cfg;
    const L = this.layout;
    this.time += dt;

    // 外圈 / 小转盘
    const acc = cfg.ring.accel * dt;
    const d = this.ringTarget - this.ringOmega;
    this.ringOmega += Math.abs(d) < acc ? d : Math.sign(d) * acc;
    this.ringAngle += this.ringOmega * dt;
    this.ringBody.setNextKinematicRotation(quatZ(this.ringAngle));
    L.spinners.forEach((s, i) => {
      this.spinAngles[i] += s.omega * dt;
      this.spinBodies[i].setNextKinematicRotation(quatZ(this.spinAngles[i]));
    });

    this._stepFeed(dt);
    this._stepExpress();

    // 坑里的球：运动学，跟着外圈转
    for (const b of this.balls) if (b.state === 'seat' || b.state === 'drain') this._stepSeat(b, dt);

    this.world.step();

    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i];
      if (b.state === 'play') this._afterPlay(b, dt);
      if (b.state === 'gone') this.balls.splice(i, 1); // 保持入队顺序（管里排队靠它）
    }
  }

  // ---------- 进球管 ----------

  _stepFeed(dt) {
    const f = this.cfg.feed;
    const L = this.layout;
    const sp = L.ballR * 2 + 0.06;
    this._sinceRelease += dt;
    let prev = null;
    let waiting = 0;
    for (const b of this.balls) if (b.state === 'tube' && !b.released) waiting++;
    // 闸门：排队多了放得快
    const tm = this.cfg.timing;
    const u = Math.min(1, Math.max(0, (waiting - tm.rushFrom) / Math.max(1, tm.rushFull - tm.rushFrom)));
    const gap = tm.releaseGap + (tm.rushGap - tm.releaseGap) * u;
    let gateFree = !this.holdGate && this._sinceRelease >= gap && this.inPlay < tm.maxInPlay;

    for (const b of this.balls) {
      if (b.state !== 'tube') continue;
      b.t += dt;
      // 到了闸门、闸门开着：放行
      if (!b.released && gateFree && b.s >= L.gateS - 1e-6) {
        b.released = true;
        gateFree = false;
        this._sinceRelease = 0;
        this.events.push({ type: 'release', id: b.id });
        // 每放一个球，外圈的转速随机偏一点（相邻两球的结果互不相关）
        if (this.table === 'normal') this.setTable('normal');
      }
      let limit = b.released ? L.path.len : L.gateS;
      if (prev) limit = Math.min(limit, prev.s - sp);
      const vmax = b.released ? f.runSpeed : f.queueSpeed;
      b.v = Math.min(vmax, b.v + f.accel * dt);
      const s = b.s + b.v * dt;
      if (s >= limit) {
        b.s = Math.max(b.s, limit);
        if (!b.released || limit < L.path.len) b.v = Math.min(b.v, prev ? prev.v : 0);
      } else {
        b.s = s;
      }
      b.roll += (b.v * dt) / L.ballR;
      if (b.released && b.s >= L.path.len - 1e-6) {
        this._toPlay(b, f.exitSpeed);
        continue;
      }
      prev = b;
    }
  }

  _stepExpress() {
    const L = this.layout;
    while (this.express.length && this.express[0].at <= this.time) {
      // 管口有球挡着就等一会儿
      let blocked = false;
      for (const b of this.balls) {
        if (b.state !== 'play') continue;
        if (Math.hypot(b.x - L.entry.x, b.y - L.entry.y) < L.ballR * 2.4) blocked = true;
      }
      if (blocked) {
        this.express[0].at = this.time + 0.05;
        break;
      }
      const e = this.express.shift();
      const b = this._newBall(e.kind, 'tube');
      this._toPlay(b, this.cfg.feed.exitSpeed);
    }
  }

  // 球交给物理：在管口出现，往下（带一点随机的横向速度）
  _toPlay(b, speed) {
    const R = this.R;
    const L = this.layout;
    const cfg = this.cfg;
    const jx = (this.rng() * 2 - 1) * cfg.entryJitter;
    const vx = (this.rng() * 2 - 1) * cfg.entryJitterV;
    b.state = 'play';
    b.t = 0;
    b.stuckT = 0;
    b.x = L.entry.x + jx;
    b.y = L.entry.y;
    const body = this.world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setTranslation(b.x, b.y, 0)
        .setLinvel(vx, -speed, 0)
        .enabledTranslations(true, true, false)
        .lockRotations()
        .setLinearDamping(cfg.ball.linearDamping)
        .setCcdEnabled(true),
    );
    this.world.createCollider(
      R.ColliderDesc.ball(L.ballR)
        .setFriction(0)
        .setFrictionCombineRule(R.CoefficientCombineRule.Max)
        .setRestitution(cfg.ball.restitution)
        .setRestitutionCombineRule(R.CoefficientCombineRule.Max),
      body,
    );
    b.body = body;
    const c = L.center;
    this.events.push({ type: 'enter', id: b.id, kind: b.kind, x: c.x + b.x, y: c.y + b.y, z: c.z });
  }

  // ---------- 盘里 ----------

  _afterPlay(b, dt) {
    const cfg = this.cfg;
    const L = this.layout;
    const tm = cfg.timing;
    const p = b.body.translation();
    const v = b.body.linvel();
    b.roll += (Math.hypot(p.x - b.x, p.y - b.y) / L.ballR) * Math.sign(v.x || 1);
    b.x = p.x;
    b.y = p.y;
    b.vx = v.x;
    b.vy = v.y;
    b.t += dt;
    const r = Math.hypot(p.x, p.y);

    // 跑出了盘 / 数值炸了：强制放进最下面的坑（兜底，应该是 0 次）
    if (!Number.isFinite(r) || r > L.Rout + 0.5) {
      this._force(b, 'escape');
      return;
    }
    // 落坑：球心进到坑带里足够深，而且在下半圈
    if (r > L.Rin + tm.captureDepth && p.y < tm.captureY) {
      const k = Math.floor(wrap(Math.atan2(p.y, p.x) - this.ringAngle) / L.step) % L.pockets;
      this._capture(b, k, false);
      return;
    }
    // 卡住了：抖一下（兜底）
    if (Math.hypot(v.x, v.y) < tm.stuckSpeed) {
      b.stuckT += dt;
      if (b.stuckT > tm.stuckTime) {
        b.stuckT = 0;
        this.nudges++;
        const m = b.body.mass();
        b.body.applyImpulse({ x: (this.rng() - 0.5) * 4 * m, y: 3 * m, z: 0 }, true);
        this.events.push({ type: 'nudge', id: b.id });
      }
    } else {
      b.stuckT = 0;
    }
    if (b.t > tm.rollTimeout) this._force(b, 'timeout');
  }

  _force(b, why) {
    this.forced++;
    this.events.push({ type: 'forced', id: b.id, why });
    // 最下面的那个坑
    const L = this.layout;
    const k = Math.floor(wrap(-Math.PI / 2 - this.ringAngle) / L.step) % L.pockets;
    this._capture(b, k, true);
  }

  // 落进第 k 个坑：改成运动学刚体，先滑到坑底，再跟着外圈转
  _capture(b, k, forced) {
    const L = this.layout;
    const R = this.R;
    b.state = 'seat';
    b.t = 0;
    b.pocket = k;
    const r = Math.hypot(b.x, b.y);
    b.seatR0 = Number.isFinite(r) ? Math.min(r, L.Rout) : L.seatR;
    b.seatA0 = Number.isFinite(r) ? Math.atan2(b.y, b.x) - this.ringAngle : (k + 0.5) * L.step;
    // 同一个坑里已经有球：叠在它上面（往里挪一个直径）
    b.seatR1 = L.seatR - this.occupied[k] * (L.ballR * 2 + 0.02);
    this.occupied[k]++;
    // 把局部角度挪到离坑中心最近的那一圈，免得插值时绕远路
    const ac = (k + 0.5) * L.step;
    b.seatA0 = ac + (((b.seatA0 - ac + Math.PI) % TAU) + TAU) % TAU - Math.PI;
    b.body.setBodyType(R.RigidBodyType.KinematicPositionBased, true);
    b.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
    const pos = this.pocketPos(k);
    this.events.push({
      type: 'result',
      id: b.id,
      kind: b.kind,
      index: k,
      table: this.table,
      forced,
      x: pos.x,
      y: pos.y,
      z: pos.z,
    });
  }

  _stepSeat(b, dt) {
    const L = this.layout;
    const tm = this.cfg.timing;
    b.t += dt;
    const u = Math.min(1, b.t / tm.seat);
    const e = u * u * (3 - 2 * u);
    const ac = (b.pocket + 0.5) * L.step;
    const r = b.seatR0 + (b.seatR1 - b.seatR0) * e;
    const a = this.ringAngle + b.seatA0 + (ac - b.seatA0) * e;
    const x = r * Math.cos(a);
    const y = r * Math.sin(a);
    b.roll += Math.hypot(x - b.x, y - b.y) / L.ballR;
    b.x = x;
    b.y = y;
    if (b.state === 'seat') {
      if (b.body) b.body.setNextKinematicTranslation({ x, y, z: 0 });
      if (b.t >= tm.hold) {
        // 从坑底漏掉：物理上直接拿走，画面上往后沉下去
        b.state = 'drain';
        b.t = 0;
        this.occupied[b.pocket]--;
        if (b.body) this.world.removeRigidBody(b.body);
        b.body = null;
        b.seatR0 = b.seatR1;
        b.seatA0 = ac;
      }
    } else {
      b.sink = Math.min(1, b.t / tm.drain);
      if (b.t >= tm.drain) b.state = 'gone';
    }
  }

  // 世界坐标（画面 / 事件用）
  worldPos(b, out = {}) {
    const c = this.layout.center;
    if (b.state === 'tube') {
      this.layout.path.at(b.s, out);
      return out;
    }
    out.x = c.x + b.x;
    out.y = c.y + b.y;
    out.z = c.z - (b.state === 'drain' ? b.sink * 0.9 : 0);
    return out;
  }
}
