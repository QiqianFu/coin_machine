// 「转盘塔」的物理：第二关机器左边那座两层的实体转盘。不依赖渲染，可以在 Node 里无头运行（见 scripts/roulette-test.mjs）。
//
// 结构，从上到下：
//   进球螺旋管  球在管里排队，闸门放行后顺着螺旋滚下来，从第一层盘的盘沿切向甩出去
//   第一层盘    外圈是固定的斜面（碗），中间是会转的平盘，盘上一圈洞；球滚进哪个洞就是哪个奖
//               其中一个洞是「通洞」：球不停留，直接掉下去，经漏斗 → 下行螺旋管 → 第二层盘
//   第二层盘    结构一样，洞更多，全是大奖
// 每层盘下面有个漏斗，把掉下去的球收到中心的管子里：第一层的通洞球去第二层，其余的回收。
//
// 哪些是真算的、哪些是摆的：
//   两段螺旋管里的球是「摆」的（沿固定路径按速度走，不会卡管）；出管时带着切向速度交给物理引擎。
//   盘上的滚动、碰撞、落洞全部是 Rapier 真算的，所以落进哪个洞由物理决定，不是先定结果再配动画。
//   落进普通洞的球会被「接住」：改成运动学刚体跟着洞转，停留 hold 秒让人看清，再放开让它掉进漏斗。
//
// 用独立的 Rapier world：和硬币那边互不影响（静止锁存、邻域网格都不用管它），步长跟着主模拟走。
//
// 角度约定：盘转过的角度 angle 就是刚体绕 +y 的转角（和 three.js 的 rotation.y 一致）：
//   盘上局部坐标 (lx, lz) 的点在世界里是 (lx·cos a + lz·sin a, −lx·sin a + lz·cos a)。
//   第 k 个洞在盘的局部坐标里位于角度 2πk/n、半径 ringR 处。
//
// 事件（外部读完后清空 events）：
//   { type: 'feed', id }                        一个球进了螺旋管（排队）
//   { type: 'release', id }                     闸门放行
//   { type: 'enter', tier, id, x, y, z }        球甩进第 tier 层盘（0 = 第一层，1 = 第二层）
//   { type: 'result', tier, index, pass, id, x, y, z }  球落进第 index 个洞；pass = 这是通洞
//   { type: 'nudge', id }                       球停在盘上不动，机器抖了它一下（兜底，正常很少）
//   { type: 'forced', id, tier, t, x, y, z, r } 球滚了太久或者跑出了盘，被强制放到最近的洞上（兜底，应该是 0 次）

const TAU = Math.PI * 2;

function quatY(a) {
  return { x: 0, y: Math.sin(a / 2), z: 0, w: Math.cos(a / 2) };
}

// 把一条 [半径, 高度] 的剖面线绕竖直轴转一圈成三角网格。剖面要按「往外 / 往上」的顺序给，
// 这样三角形的法线朝上 / 朝轴心（球所在的那一侧）
function lathe(profile, segs, cx, cz) {
  const vertices = [];
  const indices = [];
  for (const [r, y] of profile) {
    for (let j = 0; j < segs; j++) {
      const a = (j / segs) * TAU;
      vertices.push(cx + r * Math.cos(a), y, cz + r * Math.sin(a));
    }
  }
  for (let i = 0; i + 1 < profile.length; i++) {
    for (let j = 0; j < segs; j++) {
      const a = i * segs + j;
      const b = i * segs + ((j + 1) % segs);
      const c = (i + 1) * segs + j;
      const d = (i + 1) * segs + ((j + 1) % segs);
      indices.push(a, b, c, b, d, c);
    }
  }
  return { vertices, indices };
}

// 带一圈圆洞的环（盘的局部坐标，法线朝上）。盘面不是平的：height(r) 给出半径 r 处的高度（V 形的谷，谷底在洞心那一圈）。
// 每个洞占一个扇区；扇区边界和洞的圆周都按「绕洞心的角度」排序，再像拉链一样一左一右连成三角形。
// 相邻两个洞之间的那条扇区分界线至少抬高 ridge：洞与洞之间是一道脊，球停不住，只会滚进左右某一个洞
function holedRing(r0, r1, ringR, holeR, n, height, ridge) {
  const verts = [];
  const index = new Map();
  const vid = (p) => {
    const key = Math.round(p.x * 1e5) + ',' + Math.round(p.z * 1e5);
    let i = index.get(key);
    if (i === undefined) {
      i = verts.length / 3;
      verts.push(p.x, p.y, p.z);
      index.set(key, i);
    }
    return i;
  };
  const indices = [];
  const tri = (a, b, c) => {
    // 保证法线朝 +y
    const ny = (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z);
    if (Math.abs(ny) < 1e-9) return;
    const ia = vid(a);
    const ib = vid(b);
    const ic = vid(c);
    if (ia === ib || ib === ic || ia === ic) return;
    if (ny > 0) indices.push(ia, ib, ic);
    else indices.push(ia, ic, ib);
  };
  const half = Math.PI / n;
  const ARC = Math.max(6, Math.round(96 / n)); // 每个扇区的弧分几段
  const HOLE = 28; // 洞的圆周分几段
  // 扇区分界线（径向）上的取样半径：两端、谷底，中间再各插两个点
  const radii = [r0, r0 + (ringR - r0) / 3, r0 + ((ringR - r0) * 2) / 3, ringR, ringR + (r1 - ringR) / 3, ringR + ((r1 - ringR) * 2) / 3, r1];
  for (let k = 0; k < n; k++) {
    const phi = (k / n) * TAU;
    const hx = ringR * Math.cos(phi);
    const hz = ringR * Math.sin(phi);
    const outer = [];
    const add = (r, a, y) => {
      const x = r * Math.cos(a);
      const z = r * Math.sin(a);
      outer.push({ x, y, z, ang: Math.atan2(z - hz, x - hx) });
    };
    for (let i = 1; i < ARC; i++) {
      const a = phi - half + (i / ARC) * half * 2;
      add(r0, a, height(r0));
      add(r1, a, height(r1));
    }
    for (const a of [phi - half, phi + half]) {
      for (const r of radii) add(r, a, Math.max(height(r), ridge));
    }
    outer.sort((p, q) => p.ang - q.ang);
    const inner = [];
    for (let j = 0; j < HOLE; j++) {
      const b = -Math.PI + ((j + 0.5) / HOLE) * TAU;
      const x = hx + holeR * Math.cos(b);
      const z = hz + holeR * Math.sin(b);
      inner.push({ x, y: height(Math.hypot(x, z)), z, ang: b });
    }
    const na = outer.length;
    const nb = inner.length;
    const angA = (i) => outer[i % na].ang + (i >= na ? TAU : 0);
    const angB = (j) => inner[j % nb].ang + (j >= nb ? TAU : 0);
    let i = 0;
    let j = 0;
    while (i < na || j < nb) {
      const nextA = i < na ? angA(i + 1) : Infinity;
      const nextB = j < nb ? angB(j + 1) : Infinity;
      if (nextA <= nextB) {
        tri(outer[i % na], outer[(i + 1) % na], inner[j % nb]);
        i++;
      } else {
        tri(inner[j % nb], outer[i % na], inner[(j + 1) % nb]);
        j++;
      }
    }
  }
  return { vertices: verts, indices };
}

// 一条折线路径：按弧长取位置和切向
class Path {
  constructor(points) {
    this.points = points;
    this.cum = [0];
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      this.cum.push(this.cum[i - 1] + Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z));
    }
    this.len = this.cum[this.cum.length - 1];
    this._i = 0;
  }

  // 弧长 s 处的位置写进 out（x, y, z），切向写进 out.tx / ty / tz
  at(s, out) {
    const cum = this.cum;
    const n = cum.length;
    s = s < 0 ? 0 : s > this.len ? this.len : s;
    let lo = 0;
    let hi = n - 2;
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

// 由配置（关卡里的 roulette 段）生成转盘塔的几何描述。物理和渲染共用同一份
export function buildRouletteLayout(cfg) {
  const cx = cfg.center.x;
  const cz = cfg.center.z;
  const br = cfg.ball.radius;
  const SEGS = 64;

  const tiers = cfg.tiers.map((t) => {
    // 盘面是一道 V 形的谷：从碗沿一路斜下来，谷底在洞心那一圈（ringR），再往里朝轴帽斜上去。
    // 外圈固定的碗和内圈会转的盘是同一个坡面，球滚到坡脚正好在洞上
    const slope = Math.tan(t.bowlAngle);
    const height = (r) => slope * Math.abs(r - t.ringR); // 相对盘面基准高度 t.y
    const rimY = t.y + height(t.rimR);
    const gap = 0.015; // 转盘和固定的碗之间的缝
    const bowlR0 = t.bandR1 + gap;
    // 碗：斜面 + 一圈直壁。剖面按往外 / 往上的顺序
    const bowlProfile = [
      [bowlR0, t.y + height(bowlR0)],
      [t.rimR, rimY],
      [t.rimR, rimY + t.wallH],
    ];
    // 盘下面的漏斗：直筒裙边 → 锥面 → 中心的落球管
    const f = t.funnel;
    const funnelProfile = [
      [f.pipeR, t.y - f.depth - f.pipeLen],
      [f.pipeR, t.y - f.depth],
      [bowlR0, t.y - f.skirt],
      [bowlR0, t.y + height(bowlR0) - 0.01],
    ];
    const holes = [];
    for (let k = 0; k < t.holes; k++) {
      const a = (k / t.holes) * TAU;
      holes.push({ angle: a, x: t.ringR * Math.cos(a), z: t.ringR * Math.sin(a) });
    }
    return {
      y: t.y,
      rimR: t.rimR,
      rimY,
      wallTopY: rimY + t.wallH,
      slope,
      height, // 盘面 / 碗面在半径 r 处比 y 高多少
      band: { r0: t.bandR0, r1: t.bandR1 },
      ringR: t.ringR,
      holeR: t.holeR,
      holes,
      pass: t.passHole ?? -1,
      // 轴帽：圆锥，底面在盘面内沿的高度
      hub: { r: t.bandR0 + 0.03, h: t.hubH, baseY: height(t.bandR0) - 0.02 },
      omega: t.omega,
      bowlR0,
      bowlProfile,
      funnelProfile,
      funnelBottomY: t.y - f.depth - f.pipeLen,
      pipeR: f.pipeR,
      disc: holedRing(t.bandR0, t.bandR1, t.ringR, t.holeR, t.holes, height, t.ridge ?? 0.05), // 盘的局部坐标
      bowl: lathe(bowlProfile, SEGS, cx, cz),
      funnelMesh: lathe(funnelProfile, SEGS, cx, cz),
    };
  });

  // 盘沿内侧、球心贴着斜面时的位置
  const rimPoint = (t) => {
    const r = t.rimR - br - 0.04;
    const y = t.y + t.height(r) + br * Math.sqrt(1 + t.slope * t.slope) + 0.02;
    return { r, y };
  };

  // 进球螺旋管：从塔顶绕着塔轴转下来，末端在第一层盘沿内侧，沿切向出去。
  // dir = 绕行方向（+1 / −1），和盘的转向相反，球是逆着盘甩进去的
  const fd = cfg.feed;
  const feedPts = [];
  {
    const end = rimPoint(tiers[0]);
    const n = Math.round(fd.turns * 48);
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const a = fd.endAngle - fd.dir * TAU * fd.turns * (1 - u);
      feedPts.push({
        x: cx + end.r * Math.cos(a),
        y: end.y + (fd.topY - end.y) * (1 - u),
        z: cz + end.r * Math.sin(a),
      });
    }
  }
  const feed = new Path(feedPts);

  // 下行螺旋管：从第一层漏斗的落球管口出发，一边往下一边往外绕，末端在第二层盘沿内侧
  const ch = cfg.chute;
  const chutePts = [];
  if (tiers.length > 1) {
    const end = rimPoint(tiers[1]);
    const y0 = tiers[0].funnelBottomY;
    const n = Math.round(ch.turns * 48) + 8;
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const w = u * u * (3 - 2 * u); // 半径平滑地从 0 长到盘沿，末端正好没有径向分量
      const a = ch.endAngle - ch.dir * TAU * ch.turns * (1 - u);
      chutePts.push({
        x: cx + end.r * w * Math.cos(a),
        y: end.y + (y0 - end.y) * (1 - u),
        z: cz + end.r * w * Math.sin(a),
      });
    }
  }
  const chute = chutePts.length ? new Path(chutePts) : null;

  return {
    center: { x: cx, z: cz },
    ballR: br,
    tiers,
    feed, // Path：points / len / at(s, out)
    feedGateS: feed.len * fd.gateAt, // 闸门的位置（弧长）
    chute,
    topY: fd.topY + br + 0.3,
    bottomY: tiers[tiers.length - 1].funnelBottomY,
    outerR: Math.max(...tiers.map((t) => t.rimR)),
  };
}

export class Roulette {
  constructor(RAPIER, cfg, rng = Math.random) {
    this.R = RAPIER;
    this.cfg = cfg;
    this.rng = rng;
    this.layout = buildRouletteLayout(cfg);
    this.world = new RAPIER.World({ x: 0, y: -cfg.gravity, z: 0 });
    this.world.numSolverIterations = 6;
    this.time = 0;
    this.dt = 1 / 120;

    this.balls = []; // 所有在塔里的球：{ id, state, tier, x, y, z, ... }
    this.feedBalls = []; // 螺旋管里的球，从前到后
    this.waiting = 0; // 还没进管的（管里排满了）
    this.events = [];
    this.nextId = 1;
    this.nudges = 0; // 兜底抖动的次数
    this.forced = 0; // 超时强制判定的次数（应该是 0）
    this._lastRelease = -1e9;
    this._tmp = { x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0 };

    this.discs = [];
    this._build();
  }

  _build() {
    const R = this.R;
    const { center, tiers } = this.layout;
    const flags = R.TriMeshFlags.FIX_INTERNAL_EDGES;
    const c = this.cfg;
    tiers.forEach((t, i) => {
      // 固定的碗和漏斗。直壁不带摩擦：球贴着壁转的时候不该被壁搓停
      const bowl = R.ColliderDesc.trimesh(new Float32Array(t.bowl.vertices), new Uint32Array(t.bowl.indices), flags)
        .setFriction(c.surface.friction)
        .setRestitution(c.surface.restitution);
      this.world.createCollider(bowl);
      const funnel = R.ColliderDesc.trimesh(
        new Float32Array(t.funnelMesh.vertices),
        new Uint32Array(t.funnelMesh.indices),
        flags,
      )
        .setFriction(0.2)
        .setRestitution(0.1);
      this.world.createCollider(funnel);
      // 盖子：一块压在直壁顶上的玻璃板。几个球同时在盘上互相撞的时候，偶尔会有一个被顶飞，没有盖子就出去了
      this.world.createCollider(
        R.ColliderDesc.cuboid(t.rimR + 0.3, 0.1, t.rimR + 0.3)
          .setTranslation(center.x, t.wallTopY + 0.1, center.z)
          .setRestitution(0.1),
      );

      // 转盘：运动学刚体，带洞的平环 + 中心的锥形轴帽
      const body = this.world.createRigidBody(
        R.RigidBodyDesc.kinematicPositionBased().setTranslation(center.x, t.y, center.z),
      );
      this.world.createCollider(
        R.ColliderDesc.trimesh(new Float32Array(t.disc.vertices), new Uint32Array(t.disc.indices), flags)
          .setFriction(c.surface.friction)
          .setRestitution(c.surface.restitution),
        body,
      );
      this.world.createCollider(
        R.ColliderDesc.cone(t.hub.h / 2, t.hub.r)
          .setTranslation(0, t.hub.baseY + t.hub.h / 2, 0)
          .setFriction(c.surface.friction)
          .setRestitution(c.surface.restitution),
        body,
      );
      this.discs.push({ body, angle: this.rng() * TAU - Math.PI, omega: 0, on: false, boost: 1 });
    });
  }

  // ---------- 对外 ----------

  // 排一个球。tier = 1 是调试用：跳过第一层，直接从下行螺旋管进第二层
  enqueue({ tier = 0 } = {}) {
    if (tier === 1 && this.layout.chute) {
      this._toChute(this._newBall());
    } else {
      this.waiting++;
    }
    return this.pending;
  }

  // 还在等放行的球数（管里排着的 + 还没进管的）
  get pending() {
    let n = this.waiting;
    for (const b of this.feedBalls) if (!b.released) n++;
    return n;
  }

  get busy() {
    return this.waiting > 0 || this.balls.length > 0;
  }

  // 第 tier 层有没有球（在盘上滚、在洞里、正从管子里过来）
  active(tier) {
    for (const b of this.balls) {
      if (b.tier !== tier) continue;
      if (b.state === 'roll' || b.state === 'pocket' || b.state === 'chute') return true;
      if (b.state === 'feed' && b.released) return true;
    }
    return false;
  }

  // 第 tier 层第 k 个洞此刻的世界坐标（y 是盘面高度）
  holePos(tier, k, out = {}) {
    const t = this.layout.tiers[tier];
    const h = t.holes[k];
    const a = this.discs[tier].angle;
    const cs = Math.cos(a);
    const sn = Math.sin(a);
    out.x = this.layout.center.x + h.x * cs + h.z * sn;
    out.y = t.y;
    out.z = this.layout.center.z - h.x * sn + h.z * cs;
    return out;
  }

  setHz(hz) {
    this.dt = 1 / hz;
  }

  // ---------- 步进 ----------

  step(dt = this.dt) {
    this.dt = dt;
    this.time += dt;
    this.world.timestep = dt;

    // 转盘：有球的时候转起来，没球的时候慢慢晃
    const tm = this.cfg.timing;
    this.discs.forEach((d, i) => {
      const t = this.layout.tiers[i];
      // 每次从待机转起来，转速在基准值上随机偏一点（omegaJitter）。球从放行到落洞要好几秒，
      // 这点偏差累积下来超过一个洞距，所以这一球落进哪个洞和上一球停在哪里无关
      // （不加的话相邻两球的结果是相关的：实测 500 球里通洞明显偏少、它后面那个洞偏多）
      const on = this.active(i);
      if (on && !d.on) d.boost = 1 + (this.rng() * 2 - 1) * tm.omegaJitter;
      d.on = on;
      const target = on ? t.omega * d.boost : Math.sign(t.omega) * tm.idleOmega;
      const dv = tm.spinAccel * dt;
      d.omega += Math.max(-dv, Math.min(dv, target - d.omega));
      d.angle += d.omega * dt;
      if (d.angle > Math.PI) d.angle -= TAU;
      else if (d.angle < -Math.PI) d.angle += TAU;
      d.body.setNextKinematicRotation(quatY(d.angle));
    });

    this._stepFeed(dt);
    for (const b of this.balls) {
      if (b.state === 'chute') this._stepChute(b, dt);
      else if (b.state === 'pocket') this._stepPocket(b, dt);
    }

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
      else if (b.state === 'fall') this._afterFall(b, dt);
      if (b.state === 'gone') {
        if (b.body) this.world.removeRigidBody(b.body);
        this.balls[i] = this.balls[this.balls.length - 1];
        this.balls.pop();
      }
    }
  }

  _newBall() {
    const b = {
      id: this.nextId++,
      state: 'feed', // feed 进球管 | roll 盘上滚 | pocket 在洞里 | fall 掉进漏斗 | chute 下行管 | gone
      tier: 0,
      x: 0,
      y: 0,
      z: 0,
      qx: 0,
      qy: 0,
      qz: 0,
      qw: 1,
      s: 0, // 管里的弧长位置
      v: 0,
      released: false,
      body: null,
      hole: -1,
      route: 'out', // 掉进漏斗后的去向：out 回收 | chute 去下一层
      t: 0, // 当前状态已经过的时间
      stuckT: 0,
      spin: 0, // 管里滚过的角度（给渲染用）
    };
    this.balls.push(b);
    return b;
  }

  // ---------- 进球螺旋管 ----------

  _stepFeed(dt) {
    const L = this.layout;
    const fd = this.cfg.feed;
    const tm = this.cfg.timing;
    const path = L.feed;
    const spacing = L.ballR * 2 + 0.04;
    const list = this.feedBalls;

    // 管口空出来了就补一个
    if (this.waiting > 0 && (list.length === 0 || list[list.length - 1].s >= spacing)) {
      this.waiting--;
      const b = this._newBall();
      b.v = fd.queueSpeed;
      path.at(0, this._tmp);
      b.x = this._tmp.x;
      b.y = this._tmp.y;
      b.z = this._tmp.z;
      list.push(b);
      this.events.push({ type: 'feed', id: b.id });
    }

    // 闸门：排得多就放得快
    const pend = this.pending;
    const u = Math.min(1, Math.max(0, (pend - tm.rushFrom) / Math.max(1, tm.rushFull - tm.rushFrom)));
    const gap = tm.releaseGap + (tm.rushGap - tm.releaseGap) * u;
    for (const b of list) {
      if (b.released) continue;
      if (b.s >= L.feedGateS - 1e-4 && this.time - this._lastRelease >= gap) {
        b.released = true;
        this._lastRelease = this.time;
        this.events.push({ type: 'release', id: b.id });
      }
      break; // 只看最前面那个没放行的
    }

    let limit = Infinity;
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      const lim = b.released ? limit : Math.min(limit, L.feedGateS);
      const vmax = b.released ? fd.runSpeed : fd.queueSpeed;
      b.v = Math.min(vmax, b.v + fd.accel * dt);
      let s = b.s + b.v * dt;
      if (s >= lim) {
        s = lim;
        b.v = 0;
      }
      b.spin += (s - b.s) / L.ballR;
      b.s = s;
      limit = s - spacing;
      path.at(s, this._tmp);
      b.x = this._tmp.x;
      b.y = this._tmp.y;
      b.z = this._tmp.z;
    }

    // 出管：交给物理引擎
    while (list.length && list[0].s >= path.len - 1e-6) {
      const b = list.shift();
      path.at(path.len, this._tmp);
      const speed = fd.exitSpeed * (1 + (this.rng() * 2 - 1) * fd.jitter);
      this._toRoll(b, 0, this._tmp, speed);
    }
  }

  // 球从管子末端甩进第 tier 层盘：建一个动力学刚体，速度沿管子末端的切向
  _toRoll(b, tier, at, speed) {
    const R = this.R;
    const bc = this.cfg.ball;
    // 切向只取水平分量：管子末端是斜着下来的，往下的那点速度砸在斜面上只会让球弹起来
    const h = Math.hypot(at.tx, at.tz) || 1;
    const body = this.world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setTranslation(at.x, at.y, at.z)
        .setLinvel((at.tx / h) * speed, 0, (at.tz / h) * speed)
        .setCcdEnabled(true)
        .setLinearDamping(bc.linearDamping)
        .setAngularDamping(bc.angularDamping),
    );
    this.world.createCollider(
      R.ColliderDesc.ball(bc.radius).setFriction(bc.friction).setRestitution(bc.restitution).setDensity(1),
      body,
    );
    b.body = body;
    b.state = 'roll';
    b.tier = tier;
    b.t = 0;
    b.stuckT = 0;
    b.x = at.x;
    b.y = at.y;
    b.z = at.z;
    this.events.push({ type: 'enter', tier, id: b.id, x: at.x, y: at.y, z: at.z });
  }

  // ---------- 盘上 ----------

  _afterRoll(b, dt) {
    const L = this.layout;
    const t = L.tiers[b.tier];
    const d = this.discs[b.tier];
    const br = L.ballR;
    b.t += dt;
    const dx = b.x - L.center.x;
    const dz = b.z - L.center.z;
    const r = Math.hypot(dx, dz);

    // 球心沉到盘面附近：它正在往某个洞里掉
    if (b.y < t.y + br * 0.4 && r > t.band.r0 - 0.05 && r < t.band.r1 + 0.05) {
      const k = this._holeAt(b.tier, dx, dz);
      if (k >= 0) {
        if (k === t.pass) {
          // 通洞：不接，让它直接掉下去。判定标准必须和普通洞完全一样（球心沉到同一个高度就算），
          // 并且当场把水平速度抹掉——否则球在通洞里还有机会磕到对面的洞沿弹出来，而普通洞一沾就被接住，
          // 通洞就比别的洞难进（实测 900 球里只有 12%，别的洞 16%~20%）
          b.state = 'fall';
          b.t = 0;
          b.hole = k;
          b.route = this.layout.chute && b.tier === 0 ? 'chute' : 'out';
          b.body.setLinvel({ x: 0, y: Math.min(-1.5, b.body.linvel().y), z: 0 }, true);
          this.events.push({ type: 'result', tier: b.tier, index: k, pass: true, id: b.id, x: b.x, y: t.y, z: b.z });
        } else {
          this._capture(b, k);
        }
        return;
      }
    }

    // 兜底一：停在盘上不动了（相对它脚下的面）。真机也会抖
    const v = b.body.linvel();
    let rvx = v.x;
    let rvz = v.z;
    if (r < t.band.r1) {
      // 脚下是转盘：减去盘在这一点的线速度（ω × r）
      rvx -= d.omega * dz;
      rvz -= -d.omega * dx;
    }
    if (rvx * rvx + rvz * rvz + v.y * v.y < 0.05) {
      b.stuckT += dt;
      if (b.stuckT > 0.8) {
        b.stuckT = 0;
        this.nudges++;
        const m = b.body.mass();
        const a = this.rng() * TAU;
        b.body.applyImpulse({ x: Math.cos(a) * 1.6 * m, y: 0.6 * m, z: Math.sin(a) * 1.6 * m }, true);
        this.events.push({ type: 'nudge', id: b.id });
      }
    } else {
      b.stuckT = 0;
    }

    // 兜底二：滚了太久，或者跑到了不该去的地方 → 就近判一个洞
    if (b.t > this.cfg.timing.rollTimeout || b.y < t.funnelBottomY - 1 || b.y > t.wallTopY + 1 || r > t.rimR + 0.5) {
      this.forced++;
      this.events.push({ type: 'forced', id: b.id, tier: b.tier, t: b.t, x: b.x, y: b.y, z: b.z, r });
      let best = 0;
      let bd = Infinity;
      const p = {};
      for (let k = 0; k < t.holes.length; k++) {
        this.holePos(b.tier, k, p);
        const dd = (p.x - b.x) ** 2 + (p.z - b.z) ** 2;
        if (dd < bd) {
          bd = dd;
          best = k;
        }
      }
      this.holePos(b.tier, best, p);
      b.body.setTranslation({ x: p.x, y: t.y + br * 0.3, z: p.z }, true);
      b.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      b.x = p.x;
      b.y = t.y + br * 0.3;
      b.z = p.z;
      b.t = 0;
    }
  }

  // 世界坐标偏移 (dx, dz)（相对塔轴）落在第 tier 层的哪个洞里；不在洞里返回 -1
  _holeAt(tier, dx, dz) {
    const t = this.layout.tiers[tier];
    const a = this.discs[tier].angle;
    const cs = Math.cos(a);
    const sn = Math.sin(a);
    // 世界 → 盘的局部坐标（反向旋转）
    const lx = dx * cs - dz * sn;
    const lz = dx * sn + dz * cs;
    const n = t.holes.length;
    let k = Math.round((Math.atan2(lz, lx) / TAU) * n);
    k = ((k % n) + n) % n;
    const h = t.holes[k];
    const lim = t.holeR - 0.02;
    return (lx - h.x) ** 2 + (lz - h.z) ** 2 < lim * lim ? k : -1;
  }

  // 接住：改成运动学刚体，跟着洞转
  _capture(b, k) {
    const t = this.layout.tiers[b.tier];
    b.state = 'pocket';
    b.hole = k;
    b.t = 0;
    b.cx = b.x;
    b.cy = b.y;
    b.cz = b.z;
    b.body.setBodyType(this.R.RigidBodyType.KinematicPositionBased, true);
    this.events.push({ type: 'result', tier: b.tier, index: k, pass: false, id: b.id, x: b.x, y: t.y, z: b.z });
  }

  _stepPocket(b, dt) {
    const tm = this.cfg.timing;
    const t = this.layout.tiers[b.tier];
    b.t += dt;
    if (b.t >= tm.hold) {
      // 放开：掉进漏斗回收
      b.body.setBodyType(this.R.RigidBodyType.Dynamic, true);
      b.body.setLinvel({ x: 0, y: -1, z: 0 }, true);
      b.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      b.state = 'fall';
      b.route = 'out';
      b.t = 0;
      return;
    }
    // 先用 seat 秒从接住的位置滑到洞心，然后跟着洞转
    const p = this.holePos(b.tier, b.hole, this._tmp);
    const u = Math.min(1, b.t / tm.seat);
    const w = u * u * (3 - 2 * u);
    const y = t.y - tm.seatDepth;
    b.body.setNextKinematicTranslation({
      x: b.cx + (p.x - b.cx) * w,
      y: b.cy + (y - b.cy) * w,
      z: b.cz + (p.z - b.cz) * w,
    });
  }

  // ---------- 漏斗 / 下行螺旋管 ----------

  _afterFall(b, dt) {
    const t = this.layout.tiers[b.tier];
    b.t += dt;
    // 从落球管里掉出来了；或者在漏斗里磨蹭太久（两个球互相卡住），直接放行
    if (b.y < t.funnelBottomY + this.layout.ballR * 0.5 || b.t > 4) {
      this.world.removeRigidBody(b.body);
      b.body = null;
      if (b.route === 'chute') this._toChute(b);
      else b.state = 'gone';
    }
  }

  _toChute(b) {
    b.state = 'chute';
    b.tier = 1;
    b.s = 0;
    b.v = this.cfg.chute.startSpeed;
    b.t = 0;
    this.layout.chute.at(0, this._tmp);
    b.x = this._tmp.x;
    b.y = this._tmp.y;
    b.z = this._tmp.z;
  }

  _stepChute(b, dt) {
    const ch = this.cfg.chute;
    const path = this.layout.chute;
    b.v = Math.min(ch.runSpeed, b.v + ch.accel * dt);
    const s = b.s + b.v * dt;
    b.spin += (s - b.s) / this.layout.ballR;
    b.s = s;
    path.at(s, this._tmp);
    b.x = this._tmp.x;
    b.y = this._tmp.y;
    b.z = this._tmp.z;
    if (s >= path.len) {
      const speed = ch.exitSpeed * (1 + (this.rng() * 2 - 1) * ch.jitter);
      this._toRoll(b, 1, this._tmp, speed);
    }
  }
}
