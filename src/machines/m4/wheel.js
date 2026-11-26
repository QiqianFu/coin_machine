// 第四关的「巨型赌场轮盘」物理。不依赖渲染（不 import three），可以在 Node 里无头运行（见 scripts/m4-test.mjs）。
//
// 结构（盘的局部坐标：原点在盘心，+y 是盘面法线，单位和硬币一样）：
//   外圈轨道  一圈 40° 的陡坡 + 外沿直壁：球被高速甩进来，靠离心力贴着外沿转圈
//   斜坡（apron）  轨道往里是一圈 16° 的缓坡，坡上有 8 个菱形挡块（像真轮盘的「钻石」），把减速的球磕得乱跳
//   转子      会转的盘（运动学刚体）：外圈 37 个格子（0 ~ 36，欧式排列），格子之间是薄薄的隔片（fret），
//             格子底是一道 V 形的谷（谷底在格子中间那一圈），中间是锥形的转塔
//   盖板      整个盘上面压一块玻璃（物理上是实心板）：几个球同时在盘里互相撞时不会被顶飞出去
//
// 哪些是真算的：球从甩进盘里开始，滚动、碰撞、磕挡块、跳格子、落格全部是 Rapier 真算的。
//   「落格」的判定：球心沉到格子谷底附近（低于 settleY），并且相对转子几乎不动了，持续 settleT 秒 → 接住。
//   所有格子用同一个判定，等大等概率（node scripts/m4-test.mjs 实测）。
//   接住后球改成运动学刚体，跟着格子转 hold 秒再消失（从格子底的暗孔漏下去）。
//
// 重力：盘在画面上斜立着（见 layout 的 frame.tilt，约 40°），但球「感觉到的」重力始终差不多垂直于盘面，
//   只带一点点朝玩家那边的倾斜（physTilt，几度）——就像真赌场里那张「有一点倾斜」的轮盘。
//   这是现实里做不到的：一张立起来 40° 的巨型轮盘，球照样像在平放的盘里一样转。
//   所以这里用独立的 Rapier world，重力方向按盘的局部坐标给。
//
// 兜底：
//   nudge   球停在不该停的地方（隔片顶上、挡块边上）超过 1 秒：机器抖它一下
//   forced  滚了 rollTimeout 秒还没落格、或者跑出了盘：直接判到离它最近的格子（应该是 0 次）
//
// 事件（外部读完后清空 events）：
//   { type: 'result', ball, index }     球落进第 index 格（index 是转子上的格号，0 号格是绿色的 0）
//   { type: 'nudge', ball } / { type: 'forced', ball }

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

function quatY(a) {
  return { x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) };
}

// 剖面线 [r, y] 绕 y 轴转一圈成三角网格。side(i) 给出第 i 段的「球那一侧」：
//   +1 = 朝上 / 朝外（离开轴心），-1 = 朝上 / 朝轴心。三角形的朝向按它摆正，FIX_INTERNAL_EDGES 才认得对
export function lathe(profile, segs, sides) {
  const vertices = [];
  const indices = [];
  for (const [r, y] of profile) {
    for (let j = 0; j < segs; j++) {
      const a = (j / segs) * TAU;
      vertices.push(r * Math.cos(a), y, r * Math.sin(a));
    }
  }
  const V = (k) => [vertices[k * 3], vertices[k * 3 + 1], vertices[k * 3 + 2]];
  for (let i = 0; i + 1 < profile.length; i++) {
    const [r0, y0] = profile[i];
    const [r1, y1] = profile[i + 1];
    // 剖面上这一段的法线（在 r-y 平面里）：两个候选里取「球那一侧」
    let nr = -(y1 - y0);
    let ny = r1 - r0;
    const s = sides[i];
    // 不是竖直的段：法线要朝上；竖直的段：按 side 决定朝外还是朝轴心
    if (Math.abs(ny) > 1e-9 ? ny < 0 : Math.sign(nr) !== s) {
      nr = -nr;
      ny = -ny;
    }
    for (let j = 0; j < segs; j++) {
      const a = i * segs + j;
      const b = i * segs + ((j + 1) % segs);
      const c = (i + 1) * segs + j;
      const d = (i + 1) * segs + ((j + 1) % segs);
      for (const [p, q, w] of [
        [a, b, c],
        [b, d, c],
      ]) {
        const P = V(p);
        const Q = V(q);
        const W = V(w);
        const ux = Q[0] - P[0];
        const uy = Q[1] - P[1];
        const uz = Q[2] - P[2];
        const vx = W[0] - P[0];
        const vy = W[1] - P[1];
        const vz = W[2] - P[2];
        const tx = uy * vz - uz * vy;
        const ty = uz * vx - ux * vz;
        const tz = ux * vy - uy * vx;
        const ang = ((j + 0.5) / segs) * TAU;
        const ex = nr * Math.cos(ang);
        const ez = nr * Math.sin(ang);
        if (tx * ex + ty * ny + tz * ez >= 0) indices.push(p, q, w);
        else indices.push(p, w, q);
      }
    }
  }
  return { vertices, indices };
}

// 由配置（level4.js 的 wheel 段）生成轮盘的几何描述。物理和渲染共用同一份
export function buildWheelLayout(cfg) {
  const N = cfg.pockets;
  const ro = cfg.rotor;
  const ap = cfg.apron;
  const tr = cfg.track;
  const pitch = TAU / N;

  // 转子剖面：转塔尖 → 转塔脚 → 内壁 → 格子底的 V 形谷 → 外沿 → 往下的裙边
  // 格子底高度：谷底（valleyR）为 0，往里 / 往外都斜上去
  const floor = (r) =>
    r < ro.valleyR
      ? ((ro.valleyR - r) / (ro.valleyR - ro.inR)) * ro.innerRise
      : ((r - ro.valleyR) / (ro.outR - ro.valleyR)) * ro.outerRise;
  const rotorProfile = [
    [0.0001, ro.turretH],
    [ro.inR, ro.turretBaseY],
    [ro.inR, floor(ro.inR)],
    [(ro.inR + ro.valleyR) / 2, floor((ro.inR + ro.valleyR) / 2)],
    [ro.valleyR, 0],
    [(ro.valleyR + ro.outR) / 2, floor((ro.valleyR + ro.outR) / 2)],
    [ro.outR, ro.outerRise],
    [ro.outR, ro.outerRise - 0.35],
  ];
  // 各段「球那一侧」：内壁朝外（+1），裙边朝外（+1），其余是朝上的面
  const rotorSides = [1, 1, 1, 1, 1, 1, 1];

  // 固定的碗：斜坡（apron）→ 外圈陡坡（track）→ 外沿直壁
  const apronR0 = ro.outR + 0.025;
  const apronY0 = ro.outerRise + ap.step;
  const apronY1 = apronY0 + (ap.outR - apronR0) * Math.tan(ap.angle);
  const trackY1 = apronY1 + (tr.wallR - ap.outR) * Math.tan(tr.angle);
  const bowlProfile = [
    [apronR0, apronY0 - 0.4], // 往下延伸一段，挡住转子外沿下面的缝
    [apronR0, apronY0],
    [ap.outR, apronY1],
    [tr.wallR, trackY1],
    [tr.wallR, cfg.lidY],
  ];
  const bowlSides = [-1, -1, -1, -1];

  // 斜坡高度（局部 y）随半径
  const apronAt = (r) => apronY0 + (r - apronR0) * Math.tan(ap.angle);
  // 菱形挡块：长轴沿切向，尖头前后各一个，球从哪边来都会被拨开
  const diamonds = [];
  for (let k = 0; k < ap.diamonds; k++) {
    const a = ((k + 0.5) / ap.diamonds) * TAU;
    const r = ap.diamondR;
    const L = ap.diamondLen / 2;
    const W = ap.diamondW / 2;
    const H = ap.diamondH;
    const cx = r * Math.cos(a);
    const cz = r * Math.sin(a);
    const tx = -Math.sin(a); // 切向
    const tz = Math.cos(a);
    const nx = Math.cos(a); // 径向
    const nz = Math.sin(a);
    const pts = [];
    // 四个角：切向 ±L，径向 ±W；底面埋进坡面下面一点
    const corners = [
      [cx + tx * L, cz + tz * L],
      [cx + nx * W, cz + nz * W],
      [cx - tx * L, cz - tz * L],
      [cx - nx * W, cz - nz * W],
    ];
    for (const [x, z] of corners) {
      const base = apronAt(Math.hypot(x, z));
      pts.push(x, base - 0.15, z, x, base + H * 0.35, z);
    }
    // 屋脊（顶上的一条棱），让球磕上去会从两边滑下来，不会停在上面
    for (const s of [-0.5, 0.5]) {
      const x = cx + tx * L * s;
      const z = cz + tz * L * s;
      pts.push(x, apronAt(Math.hypot(x, z)) + H, z);
    }
    diamonds.push({ angle: a, r, cx, cz, points: pts, h: H, len: ap.diamondLen, w: ap.diamondW });
  }

  // 隔片：侧面看是个梯形，内段（内壁 → 谷底）顶面平的，外段顶面一路斜下来，到转子外沿正好和格子底齐平。
  // 不能做成一直到外沿都一样高的板子：那样它的外端面会高出斜坡脚，像水车叶片一样把停在坡脚的球一直带着转，
  // 还会把球夹在叶片和坡脚之间挤飞（实测 5 球齐发时出现过 120 的速度）
  const fretPoints = [];
  {
    const h = ro.fretT / 2;
    const prof = [
      [ro.inR, -0.2],
      [ro.inR, ro.fretTopY],
      [ro.valleyR, ro.fretTopY],
      [ro.outR - 0.01, floor(ro.outR - 0.01) + 0.005],
      [ro.outR - 0.01, -0.2],
    ];
    for (const [r, y] of prof) fretPoints.push(r, y, -h, r, y, h);
  }

  return {
    N,
    pitch,
    ballR: cfg.ball.radius,
    floor, // 转子格子底的高度（局部 y）随半径
    rotor: {
      inR: ro.inR,
      outR: ro.outR,
      valleyR: ro.valleyR,
      turretH: ro.turretH,
      turretBaseY: ro.turretBaseY,
      fretTopY: ro.fretTopY,
      fretT: ro.fretT,
      fretPoints, // 一片隔片的凸包顶点（放在方位角 0 处，切向是 z），第 k 片绕 y 转 −(k + 0.5)·pitch
      profile: rotorProfile,
      mesh: lathe(rotorProfile, 148, rotorSides),
    },
    apron: { r0: apronR0, r1: ap.outR, y0: apronY0, y1: apronY1, at: apronAt },
    track: { r0: ap.outR, r1: tr.wallR, y1: trackY1 },
    bowlProfile,
    bowl: lathe(bowlProfile, 160, bowlSides),
    diamonds,
    lidY: cfg.lidY,
    outerR: tr.wallR,
    // 判定「落格」：球心低于这个高度（谷底上方一个半径多一点）
    settleY: cfg.ball.radius + ro.settleSlack,
  };
}

export class CasinoWheel {
  constructor(RAPIER, cfg, rng = Math.random) {
    this.R = RAPIER;
    this.cfg = cfg;
    this.rng = rng;
    this.layout = buildWheelLayout(cfg);
    const g = cfg.gravity;
    const tilt = cfg.physTilt;
    // 重力：基本垂直于盘面，朝 +z（玩家那边，盘的低处）偏 physTilt
    this.world = new RAPIER.World({ x: 0, y: -g * Math.cos(tilt), z: g * Math.sin(tilt) });
    this.world.numSolverIterations = 8;
    this.time = 0;
    this.dt = 1 / 120;
    this.angle = rng() * TAU; // 转子转角（绕 +y，和 three.js 的 rotation.y 一致）
    this.omega = 0;
    this.targetOmega = cfg.rotor.omega;
    this.balls = [];
    this.events = [];
    this.nextId = 1;
    this.nudges = 0;
    this.forced = 0;
    this._build();
  }

  _build() {
    const R = this.R;
    const L = this.layout;
    const c = this.cfg;
    const flags = R.TriMeshFlags.FIX_INTERNAL_EDGES;
    const surf = c.surface;
    // 固定的碗（斜坡 + 外圈轨道 + 直壁）
    this.world.createCollider(
      R.ColliderDesc.trimesh(new Float32Array(L.bowl.vertices), new Uint32Array(L.bowl.indices), flags)
        .setFriction(surf.friction)
        .setRestitution(surf.restitution),
    );
    // 菱形挡块
    for (const d of L.diamonds) {
      const desc = R.ColliderDesc.convexHull(new Float32Array(d.points));
      this.world.createCollider(desc.setFriction(0.2).setRestitution(c.diamondRestitution));
    }
    // 盖板
    this.world.createCollider(
      R.ColliderDesc.cuboid(L.outerR + 0.5, 0.2, L.outerR + 0.5)
        .setTranslation(0, L.lidY + 0.2, 0)
        .setRestitution(0.2),
    );
    // 转子：格子底 + 转塔（一张网格）+ 37 片隔片
    this.rotor = this.world.createRigidBody(
      R.RigidBodyDesc.kinematicPositionBased().setRotation(quatY(this.angle)),
    );
    const rm = L.rotor.mesh;
    this.world.createCollider(
      R.ColliderDesc.trimesh(new Float32Array(rm.vertices), new Uint32Array(rm.indices), flags)
        .setFriction(surf.friction)
        .setRestitution(surf.restitution),
      this.rotor,
    );
    const ro = L.rotor;
    const fp = new Float32Array(ro.fretPoints);
    for (let k = 0; k < L.N; k++) {
      // 隔片在两个格子中间：第 k 格的中心在 k·pitch，隔片在 (k + 0.5)·pitch。
      // 凸包是放在方位角 0 处建的；绕 y 转 θ 会把方位角减去 θ，所以转 −a
      const a = (k + 0.5) * L.pitch;
      this.world.createCollider(
        R.ColliderDesc.convexHull(fp)
          .setRotation(quatY(-a))
          .setFriction(c.fretFriction)
          .setRestitution(c.fretRestitution),
        this.rotor,
      );
    }
  }

  setHz(hz) {
    this.dt = 1 / hz;
  }

  // 局部坐标 (x, z) 在转子上的格号（看角度，不管在不在格子里）
  pocketAt(x, z) {
    const a = this.angle;
    const cs = Math.cos(a);
    const sn = Math.sin(a);
    // 世界（盘的局部坐标）→ 转子坐标：反向旋转
    const lx = x * cs - z * sn;
    const lz = x * sn + z * cs;
    const n = this.layout.N;
    let k = Math.round((Math.atan2(lz, lx) / TAU) * n);
    return ((k % n) + n) % n;
  }

  // 第 k 格谷底此刻的位置（盘的局部坐标）
  pocketPos(k, out = {}) {
    const L = this.layout;
    const p = k * L.pitch;
    const r = L.rotor.valleyR;
    const hx = r * Math.cos(p);
    const hz = r * Math.sin(p);
    const a = this.angle;
    const cs = Math.cos(a);
    const sn = Math.sin(a);
    out.x = hx * cs + hz * sn;
    out.y = 0;
    out.z = -hx * sn + hz * cs;
    return out;
  }

  // 从外圈轨道上的方位角 ang（盘的局部坐标，从 +x 往 +z 量）甩进一个球。
  // 球顺着 +ang 方向跑，转子的 omega 是正的时候方向相反（真轮盘就是球和转子反着转）
  launch(ang, speed, tag = null) {
    const R = this.R;
    const L = this.layout;
    const bc = this.cfg.ball;
    const r = L.track.r0 + (L.track.r1 - L.track.r0) * 0.55;
    const y = L.apron.y1 + (r - L.track.r0) * Math.tan(this.cfg.track.angle) + bc.radius * 1.35;
    const x = r * Math.cos(ang);
    const z = r * Math.sin(ang);
    const body = this.world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setTranslation(x, y, z)
        .setLinvel(-Math.sin(ang) * speed, 0, Math.cos(ang) * speed)
        .setCcdEnabled(true)
        .setLinearDamping(bc.linearDamping)
        .setAngularDamping(bc.angularDamping),
    );
    this.world.createCollider(
      R.ColliderDesc.ball(bc.radius).setFriction(bc.friction).setRestitution(bc.restitution).setDensity(1),
      body,
    );
    const b = {
      id: this.nextId++,
      tag, // 外部挂的数据（抽奖机用它记这个球属于普通还是超级阶段）
      body,
      state: 'roll', // roll 在盘上 | pocket 被格子接住 | gone
      x,
      y,
      z,
      qx: 0,
      qy: 0,
      qz: 0,
      qw: 1,
      t: 0,
      calmT: 0, // 已经在格子里静下来多久
      stuckT: 0,
      index: -1,
      sink: 0, // 被接住之后往下沉的进度（给渲染用：0 → 1）
    };
    this.balls.push(b);
    return b;
  }

  get rolling() {
    let n = 0;
    for (const b of this.balls) if (b.state === 'roll') n++;
    return n;
  }

  step(dt = this.dt) {
    this.dt = dt;
    this.time += dt;
    this.world.timestep = dt;
    const c = this.cfg;

    // 转子：匀速转，转速慢慢追上目标（超级阶段会加速）
    const dv = c.rotor.spinAccel * dt;
    this.omega += Math.max(-dv, Math.min(dv, this.targetOmega - this.omega));
    this.angle += this.omega * dt;
    if (this.angle > Math.PI) this.angle -= TAU;
    else if (this.angle < -Math.PI) this.angle += TAU;
    this.rotor.setNextKinematicRotation(quatY(this.angle));

    for (const b of this.balls) if (b.state === 'pocket') this._stepPocket(b, dt);

    this.world.step();

    for (let i = this.balls.length - 1; i >= 0; i--) {
      const b = this.balls[i];
      if (b.body) {
        const p = b.body.translation();
        b.x = p.x;
        b.y = p.y;
        b.z = p.z;
        const q = b.body.rotation();
        b.qx = q.x;
        b.qy = q.y;
        b.qz = q.z;
        b.qw = q.w;
      }
      if (b.state === 'roll') this._afterRoll(b, dt);
      if (b.state === 'gone') {
        if (b.body) this.world.removeRigidBody(b.body);
        b.body = null;
        this.balls[i] = this.balls[this.balls.length - 1];
        this.balls.pop();
      }
    }
  }

  _afterRoll(b, dt) {
    const L = this.layout;
    const c = this.cfg;
    const ro = L.rotor;
    b.t += dt;
    const r = Math.hypot(b.x, b.z);
    const v = b.body.linvel();
    // 相对转子的速度：转子上一点的速度是 (ω z, 0, −ω x)
    const onRotor = r < ro.outR + 0.05;
    const rvx = onRotor ? v.x - this.omega * b.z : v.x;
    const rvz = onRotor ? v.z + this.omega * b.x : v.z;
    const rel2 = rvx * rvx + rvz * rvz + v.y * v.y;
    // 保险：速度高得离谱（被几个运动的东西夹住挤出来的）就压回去，免得穿过碗壁
    const sp2 = v.x * v.x + v.y * v.y + v.z * v.z;
    if (sp2 > c.maxSpeed * c.maxSpeed) {
      const k = c.maxSpeed / Math.sqrt(sp2);
      b.body.setLinvel({ x: v.x * k, y: v.y * k, z: v.z * k }, true);
      this.clamped = (this.clamped || 0) + 1;
    }

    // 落格：球心沉到谷底附近，并且相对转子静下来了
    if (r > ro.inR && r < ro.outR && b.y < L.settleY && rel2 < c.settleSpeed * c.settleSpeed) {
      b.calmT += dt;
      if (b.calmT >= c.settleT) {
        this._capture(b, this.pocketAt(b.x, b.z));
        return;
      }
    } else {
      b.calmT = 0;
    }

    // 兜底一：停在不该停的地方（隔片顶上、挡块边上）
    if (rel2 < 0.04 && !(r > ro.inR && r < ro.outR && b.y < L.settleY)) {
      b.stuckT += dt;
      if (b.stuckT > c.nudgeAfter) {
        b.stuckT = 0;
        this.nudges++;
        const m = b.body.mass();
        const a = this.rng() * TAU;
        b.body.applyImpulse({ x: Math.cos(a) * 1.2 * m, y: 1.0 * m, z: Math.sin(a) * 1.2 * m }, true);
        this.events.push({ type: 'nudge', ball: b });
      }
    } else {
      b.stuckT = 0;
    }

    // 兜底二：滚了太久，或者跑出了盘
    if (b.t > c.rollTimeout || r > L.outerR + 0.5 || b.y < -1.5 || b.y > L.lidY + 0.5) {
      this.forced++;
      this.events.push({ type: 'forced', ball: b, t: b.t, x: b.x, y: b.y, z: b.z });
      const k = this.pocketAt(b.x, b.z);
      const p = this.pocketPos(k);
      b.body.setTranslation({ x: p.x, y: L.settleY - 0.02, z: p.z }, true);
      b.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      b.x = p.x;
      b.y = L.settleY - 0.02;
      b.z = p.z;
      this._capture(b, k);
    }
  }

  // 接住：改成运动学刚体，跟着格子转
  _capture(b, k) {
    b.state = 'pocket';
    b.index = k;
    b.t = 0;
    b.cx = b.x;
    b.cy = b.y;
    b.cz = b.z;
    b.body.setBodyType(this.R.RigidBodyType.KinematicPositionBased, true);
    this.events.push({ type: 'result', ball: b, index: k });
  }

  _stepPocket(b, dt) {
    const c = this.cfg;
    b.t += dt;
    const hold = b.hold ?? c.hold;
    if (b.t >= hold + c.sinkTime) {
      b.state = 'gone';
      return;
    }
    // 先用 seat 秒滑到格子中心，停留 hold 秒，再用 sinkTime 秒沉下去（从格子底的暗孔漏走）
    const p = this.pocketPos(b.index, this._tmp || (this._tmp = {}));
    const u = Math.min(1, b.t / c.seat);
    const w = u * u * (3 - 2 * u);
    const restY = this.layout.ballR + 0.02;
    b.sink = b.t > hold ? Math.min(1, (b.t - hold) / c.sinkTime) : 0;
    const y = restY - b.sink * this.layout.ballR * 2.2;
    b.body.setNextKinematicTranslation({
      x: b.cx + (p.x - b.cx) * w,
      y: b.cy + (y - b.cy) * w,
      z: b.cz + (p.z - b.cz) * w,
    });
  }
}

export { TAU, DEG };
