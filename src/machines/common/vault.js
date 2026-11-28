// 共用零件：玻璃金库（物理侧，不依赖 three）。画面在 vaultView.js。五关都用它，位置和管路写在 levelN.js 的 finale 段。
//
// 金库是一个看得见的累积奖池，里面是**真的硬币刚体**：
//   · 它有自己独立的 Rapier world（和第二关的转盘塔一样）：和台面上的硬币互不影响，核心的静止锁存、输赢判定、
//     出币口的 maxCoins、渲染上限都不管它。坐标直接用世界坐标（柜子是轴对齐的盒子）。
//   · 进金库：台面两侧漏掉的硬币（核心的 'lost' 事件）当场从核心的物理世界里取走，变成提升管里的「乘客」
//     （沿路径摆的，和 coinRail 的做法一样）：先在漏币槽里落到底，从机身下面（看不见）走到提升管的脚下，
//     再顺着看得见的提升管升到金库顶上的入口，从入口掉进柜子里变回真刚体。金库满了（柜里 + 管里 ≥ capacity）就不收，
//     漏掉的硬币照旧掉下去消失。
//   · 开闸倒币：open(n) 打开柜底漏斗口下面的闸门（运动学滑板），硬币靠重力从漏斗口落下去；
//     落过闸门以下 0.45 就从金库的世界里取走，变成出币管里的乘客，沿出币管滑到台面上方的出口，
//     出口没被占着就变成核心世界里的真硬币（coin.src = 'vault'）掉到台面上。放出去够 n 枚就关闸
//     （关闸时正在漏斗口里往下掉的几枚照样放出去，所以实际放出的可能比 n 多一两枚，以 released 为准）。
//   · 开闸期间 0.8 秒没有硬币落下就「震一下」：给漏斗附近的硬币一点随机冲量（真机也会震动），次数记在 shakes。
//   · 柜子里的硬币平时不步进（没有新币进来、闸门关着的时候整个世界冻住），所以静止的币堆没有抖动、也几乎不花 CPU。
//
// 数量守恒（脚本核对用）：stats.prefill + stats.taken === coins.length + lift.length + pour.length + stats.spawned
//
// 对外：
//   coins          柜里的硬币 [{ body, value }]（画面读 body.translation / rotation）
//   lift / pour    管里的乘客 [{ path, s, v, x, y, z, tx, ty, tz, spin }]（画面读位置和切向）
//   value          柜里硬币的面值之和（金库上的数字）
//   count          柜里的硬币数；full：满了不再收
//   gateOpen 0..1  闸门打开的程度（画面摆闸门）；gateX 闸门此刻在 x 上的偏移
//   pouring        正在开闸 / 关闸；busy：开闸中或者出币管里还有币
//   open(n)        开闸放 n 枚（不够就全放），返回实际要放的数
//   released / spawned   这次开闸已经落出柜子的 / 已经变成台面上真硬币的（stats 里是累计）
//   events         [{ type: 'vaultIn' | 'vaultOut' | 'vaultSpawn' | 'gate', ... }]（规则层每步读完清空）
import { Path, smoothPoints } from './path.js';

export const VAULT_DEFAULTS = {
  w: 2.6, // 柜子内宽（x）
  d: 1.3, // 柜子内深（z）
  h: 3.3, // 漏斗以上直壁的高度（装满 capacity 枚之后上面还要留出半米，掉进来的硬币才不会弹出去）
  holeW: 1.5, // 漏斗口的宽（x）；深度方向和柜子一样
  slope: 42, // 漏斗斜面的角度（度）
  throat: 0.5, // 漏斗口到闸门的那一小段竖直喉管
  wallT: 0.12,
  capacity: 100,
  prefill: 40,
  friction: 0.3,
  shakeAfter: 0.5, // 开闸后这么久没有硬币落下就震一下
  awake: 2.5, // 新币进来之后柜子里的物理再走这么久（之后冻住）
  seed: 7,
};

export const LIFT_DEFAULTS = { speed: 7, gap: 0.95 };
// spread：出口处给每枚硬币一点随机的横向速度（x 方向 ±spread、z 方向 ±spread/2），落点散开，不会在出口下面堆成一座山
export const POUR_DEFAULTS = { accel: 16, vmax: 7, gap: 0.86, exitSpeed: 6, spread: 2.2 };

// 自带一个小随机数（不动 sim.rng，免得改变开局快照和别的随机序列）
function mulberry32(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const GATE_T = 0.3;
const quatZ = (a) => ({ x: 0, y: 0, z: Math.sin(a / 2), w: Math.cos(a / 2) });

export class Vault {
  // fin：关卡配置的 finale 段（vault / lift / pour）
  constructor(sim, fin) {
    this.sim = sim;
    this.R = sim.R;
    const c = { ...VAULT_DEFAULTS, ...fin.vault };
    this.c = c;
    this.liftCfg = { ...LIFT_DEFAULTS, ...(fin.lift || {}) };
    this.pourCfg = { ...POUR_DEFAULTS, ...(fin.pour || {}) };
    this.rng = mulberry32(c.seed);
    this.coinSpec = sim.cfg.coin;

    // 几何（画面也读这一份）
    const run = c.w / 2 - c.holeW / 2;
    this.funnelH = run * Math.tan((c.slope * Math.PI) / 180);
    this.geo = {
      x: c.x,
      z: c.z,
      w: c.w,
      d: c.d,
      holeW: c.holeW,
      holeY: c.y, // 漏斗口
      funnelTop: c.y + this.funnelH, // 漏斗和直壁的交界
      top: c.y + this.funnelH + c.h, // 柜顶
      gateY: c.y - c.throat, // 闸门顶面
      wallT: c.wallT,
    };
    this.captureY = this.geo.gateY - GATE_T - 0.3;

    // 提升管：看得见的那一段（riser）+ 每枚硬币自己从漏币槽到管脚的那一截（看不见，在机身下面）
    const riser = (fin.lift && fin.lift.riser) || [];
    if (riser.length < 2) throw new Error('finale.lift.riser 至少要两个点');
    this.riserPts = smoothPoints(riser, 8);
    // 出币管：从闸门下面到台面上方的出口，全程不能往上走
    const route = [{ x: c.x, y: this.captureY, z: c.z }, ...((fin.pour && fin.pour.route) || [])];
    if (route.length < 2) throw new Error('finale.pour.route 至少要一个点');
    this.pourPts = smoothPoints(route, 10);
    for (let i = 1; i < this.pourPts.length; i++) {
      if (this.pourPts[i].y > this.pourPts[i - 1].y + 1e-6) throw new Error(`金库出币管第 ${i} 个点往上走了`);
    }
    this.pourPath = new Path(this.pourPts);
    this.dropPos = { ...this.pourPts[this.pourPts.length - 1] };

    this.world = new this.R.World({ x: 0, y: -sim.gravity, z: 0 });
    this.world.timestep = sim.dt;
    this.world.numSolverIterations = 6;
    this._build();

    this.coins = [];
    this.lift = [];
    this.pour = [];
    this.events = [];
    this.target = 0; // 这次开闸还要放几枚
    this.released = 0;
    this.spawned = 0;
    this.gateOpen = 0;
    this.gateX = 0;
    this._gateWant = 0;
    this._awakeT = 0;
    this._quietT = 0;
    this.shakes = 0;
    this.leaks = [];
    this.stats = { prefill: 0, taken: 0, arrived: 0, released: 0, spawned: 0, refused: 0, opens: 0 };
    this._prefill(Math.min(c.prefill, c.capacity));
  }

  // ---------- 搭建 ----------

  _build() {
    const R = this.R;
    const g = this.geo;
    const c = this.c;
    const t = c.wallT;
    const w = this.world;
    const fix = (hx, hy, hz, x, y, z, rot) => {
      const d = R.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setFriction(c.friction).setRestitution(0.05);
      if (rot) d.setRotation(rot);
      w.createCollider(d);
    };
    const yBot = g.gateY - 0.02;
    // 前后两面玻璃：从闸门一直到柜顶，盖住漏斗的两头
    for (const s of [-1, 1]) fix(c.w / 2 + t, (g.top - yBot) / 2, t / 2, g.x, (g.top + yBot) / 2, g.z + s * (c.d / 2 + t / 2));
    // 左右两面：直壁部分
    for (const s of [-1, 1]) fix(t / 2, c.h / 2 + 0.05, c.d / 2, g.x + s * (c.w / 2 + t / 2), g.funnelTop + c.h / 2 - 0.05, g.z);
    // 漏斗的两块斜板：上表面从漏斗口边（±holeW/2, holeY）到直壁脚（±w/2, funnelTop）
    const run = c.w / 2 - c.holeW / 2;
    const L = Math.hypot(run, this.funnelH);
    const th = Math.atan2(this.funnelH, run);
    for (const s of [-1, 1]) {
      const a = s * th;
      const mx = g.x + s * (c.holeW / 2 + run / 2);
      const my = g.holeY + this.funnelH / 2;
      // 法线 (−sin a, cos a)，把板往表面下面挪半个厚度
      fix(L / 2 + 0.04, t / 2, c.d / 2, mx + Math.sin(a) * (t / 2), my - Math.cos(a) * (t / 2), g.z, quatZ(a));
    }
    // 顶盖：一块玻璃板，只在提升管的入口下面开一个方口（入口 = riser 的最后一个点），硬币进得来、弹不出去
    {
      const inlet = this.riserPts[this.riserPts.length - 1];
      const ox = Math.max(g.x - c.w / 2 + 0.5, Math.min(g.x + c.w / 2 - 0.5, inlet.x));
      const oz = Math.max(g.z - c.d / 2 + 0.5, Math.min(g.z + c.d / 2 - 0.5, inlet.z));
      const o = 0.55; // 方口的半宽
      const ly = g.top + t / 2;
      const X0 = g.x - c.w / 2 - t;
      const X1 = g.x + c.w / 2 + t;
      const Z0 = g.z - c.d / 2 - t;
      const Z1 = g.z + c.d / 2 + t;
      const slab = (x0, x1, z0, z1) => {
        if (x1 - x0 > 0.01 && z1 - z0 > 0.01) fix((x1 - x0) / 2, t / 2, (z1 - z0) / 2, (x0 + x1) / 2, ly, (z0 + z1) / 2);
      };
      slab(X0, ox - o, Z0, Z1);
      slab(ox + o, X1, Z0, Z1);
      slab(ox - o, ox + o, Z0, oz - o);
      slab(ox - o, ox + o, oz + o, Z1);
      this.geo.lidHole = { x: ox, z: oz, r: o };
    }
    // 喉管两侧
    for (const s of [-1, 1]) fix(t / 2, c.throat / 2 + 0.03, c.d / 2, g.x + s * (c.holeW / 2 + t / 2), g.gateY + c.throat / 2, g.z);
    // 闸门：运动学滑板，关着时托住喉管，打开时往 +x 滑开
    // 闸门板厚 GATE_T（比墙厚，掉得快的硬币不会穿过去）
    this.gateBody = w.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(g.x, g.gateY - GATE_T / 2, g.z));
    w.createCollider(R.ColliderDesc.cuboid(c.holeW / 2 + 0.15, GATE_T / 2, c.d / 2).setFriction(c.friction), this.gateBody);
    this.gateTravel = c.holeW + 0.4;
  }

  _spawnBody(x, y, z, vel, rot) {
    const R = this.R;
    const sp = this.coinSpec;
    const bd = R.RigidBodyDesc.dynamic().setTranslation(x, y, z).setCcdEnabled(true).setLinearDamping(0.05).setAngularDamping(0.4);
    if (rot) bd.setRotation(rot);
    if (vel) bd.setLinvel(vel.x, vel.y, vel.z);
    const body = this.world.createRigidBody(bd);
    this.world.createCollider(R.ColliderDesc.cylinder(sp.thickness / 2, sp.radius).setFriction(this.c.friction).setRestitution(0.1), body);
    const coin = { body, value: 1 };
    this.coins.push(coin);
    return coin;
  }

  // 开局预置：从柜子上半截随机位置、随机姿态撒下去，落成一堆（看起来是倒进去的，不是码整齐的）
  _prefill(n) {
    const g = this.geo;
    const r = this.coinSpec.radius;
    const rx = g.w / 2 - r - 0.05;
    const rz = Math.max(0, g.d / 2 - r - 0.05);
    for (let k = 0; k < n; k++) {
      const x = g.x + (this.rng() * 2 - 1) * rx;
      const z = g.z + (this.rng() * 2 - 1) * rz;
      const y = g.funnelTop + 0.4 + (k % 12) * 0.22;
      const ax = (this.rng() - 0.5) * 2.4;
      const az = (this.rng() - 0.5) * 2.4;
      const h = Math.hypot(ax, az) || 1;
      const a = Math.hypot(ax, az);
      const rot = { x: (ax / h) * Math.sin(a / 2), y: 0, z: (az / h) * Math.sin(a / 2), w: Math.cos(a / 2) };
      this._spawnBody(x, y, z, { x: 0, y: -1, z: 0 }, rot);
      // 每 12 枚走一会儿，让它们落下去腾出地方
      if (k % 12 === 11) for (let i = 0; i < 40; i++) this.world.step();
    }
    this.stats.prefill = n;
    for (let i = 0; i < 360; i++) this.world.step();
  }

  // ---------- 状态 ----------

  get count() {
    return this.coins.length;
  }

  get value() {
    let v = 0;
    for (const c of this.coins) v += c.value;
    return v;
  }

  get full() {
    return this.coins.length + this.lift.length >= this.c.capacity;
  }

  get pouring() {
    return this.target > 0 || this.gateOpen > 0;
  }

  get busy() {
    return this.pouring || this.pour.length > 0;
  }

  // ---------- 进金库 ----------

  // 收一枚漏掉的硬币：从核心世界里取走，变成提升管里的乘客。满了返回 false
  take(coin) {
    const sim = this.sim;
    if (coin.kind !== 'coin' || coin.vaulted) return false;
    if (this.full) {
      this.stats.refused++;
      return false;
    }
    const p = coin.body.translation();
    const r0 = this.riserPts[0];
    const ly = r0.y;
    const pts = [
      { x: p.x, y: p.y, z: p.z },
      { x: p.x, y: ly, z: p.z }, // 在漏币槽里落到底，再往下进机身
      { x: r0.x, y: ly, z: r0.z }, // 机身下面走到提升管脚下（看不见）
      ...this.riserPts,
    ];
    const path = new Path(pts);
    const rider = { path, s: 0, v: this.liftCfg.speed, x: p.x, y: p.y, z: p.z, tx: 0, ty: -1, tz: 0, spin: 0, value: coin.value || 1 };
    this.lift.push(rider);
    // 从核心里拿掉（核心对这枚硬币的 'lost' 已经结算过了）
    coin.vaulted = true;
    sim.removeCoin(coin);
    this.stats.taken++;
    this.events.push({ type: 'vaultIn', x: p.x, y: p.y, z: p.z });
    return true;
  }

  // ---------- 开闸 ----------

  open(n) {
    const k = Math.max(0, Math.min(Math.round(n), this.coins.length));
    this.target = k;
    this.released = 0;
    this.spawned = 0;
    this._quietT = 0;
    if (k > 0) {
      this._gateWant = 1;
      this.stats.opens++;
      this.events.push({ type: 'gate', open: true, n: k });
    }
    return k;
  }

  // ---------- 每步 ----------

  step(dt) {
    this._stepLift(dt);
    // 闸门
    const was = this.gateOpen;
    // 这次要放的够了就关闸：已经落出去的 + 正在喉管里往下掉的（关闸也拦不住了）
    if (this.target > 0 && this.released + this._inThroat() >= this.target) {
      this.target = 0;
      this._gateWant = 0;
      this.events.push({ type: 'gate', open: false });
    }
    const gs = dt / (this._gateWant ? 0.35 : 0.18);
    this.gateOpen = this._gateWant > this.gateOpen ? Math.min(1, this.gateOpen + gs) : Math.max(0, this.gateOpen - gs);
    const e = this.gateOpen * this.gateOpen * (3 - 2 * this.gateOpen);
    this.gateX = e * this.gateTravel;
    const g = this.geo;
    this.gateBody.setNextKinematicTranslation({ x: g.x + this.gateX, y: g.gateY - GATE_T / 2, z: g.z });

    const active = this._awakeT > 0 || this.gateOpen > 0 || was > 0;
    if (active) {
      this._awakeT = Math.max(0, this._awakeT - dt);
      this.world.timestep = dt;
      this.world.step();
      this._capture(dt);
    }
    this._stepPour(dt);
  }

  _inThroat() {
    if (this.gateOpen === 0) return 0;
    let n = 0;
    const y = this.geo.gateY - 0.05;
    for (const c of this.coins) if (c.body.translation().y < y) n++;
    return n;
  }

  // 提升管：匀速往上送；到顶从入口掉进柜子
  _stepLift(dt) {
    const L = this.lift;
    if (!L.length) return;
    const gap = this.liftCfg.gap;
    L.sort((a, b) => a.path.len - a.s - (b.path.len - b.s));
    let lead = -Infinity; // 前一枚离终点的距离
    for (let i = 0; i < L.length; i++) {
      const r = L[i];
      let s = r.s + r.v * dt;
      const minRemain = lead + gap;
      if (r.path.len - s < minRemain) s = Math.max(r.s, r.path.len - minRemain);
      r.spin += (s - r.s) / this.coinSpec.radius;
      r.s = s;
      r.path.at(s, r);
      lead = r.path.len - s;
    }
    while (L.length && L[0].s >= L[0].path.len - 1e-6) {
      // 入口下面还压着一枚（柜子快满了）：等它落下去再放，免得两枚叠在一起生成、把对方弹穿玻璃
      if (!this._inletFree(L[0])) break;
      const r = L.shift();
      const j = 0.15;
      const rot = { x: Math.sin(0.4), y: 0, z: 0, w: Math.cos(0.4) };
      this._spawnBody(r.x + (this.rng() - 0.5) * j, r.y, r.z + (this.rng() - 0.5) * j, { x: r.tx * 2, y: -2, z: r.tz * 2 }, rot).value = r.value;
      this._awakeT = this.c.awake;
      this.stats.arrived++;
      this.events.push({ type: 'vaultArrive', x: r.x, y: r.y, z: r.z });
    }
  }

  _inletFree(r) {
    const lim = this.coinSpec.radius * 2 + 0.1;
    for (const c of this.coins) {
      const p = c.body.translation();
      if (Math.abs(p.x - r.x) < lim && Math.abs(p.y - r.y) < 0.4 && Math.abs(p.z - r.z) < lim) return false;
    }
    return true;
  }

  // 落出闸门的硬币：取走，变成出币管里的乘客。开闸期间久不出币就震一下
  _capture(dt) {
    const g = this.geo;
    let got = false;
    for (let i = this.coins.length - 1; i >= 0; i--) {
      const c = this.coins[i];
      const p = c.body.translation();
      if (p.y > this.captureY) continue;
      const pts = [{ x: p.x, y: p.y, z: p.z }, ...this.pourPts.slice(1)];
      if (pts[1] && pts[1].y > p.y) pts[0].y = pts[1].y; // 别往上走
      const v = c.body.linvel();
      if (this.gateOpen === 0) this.leaks.push({ x: p.x, y: p.y, z: p.z, t: this.sim.time }); // 闸门关着却掉出来了（不该发生，测试看它）
      this.pour.push({ path: new Path(pts), s: 0, v: Math.max(1, -v.y), x: p.x, y: p.y, z: p.z, tx: 0, ty: -1, tz: 0, spin: 0, value: c.value });
      this.world.removeRigidBody(c.body);
      this.coins.splice(i, 1);
      this.released++;
      this.stats.released++;
      got = true;
      this.events.push({ type: 'vaultOut', x: p.x, y: p.y, z: p.z });
    }
    // 防丢：飞出柜子范围的（不该发生）直接按落出处理
    if (this.gateOpen > 0.9 && this.target > 0) {
      this._quietT = got ? 0 : this._quietT + dt;
      if (this._quietT > this.c.shakeAfter) {
        this._quietT = 0;
        this.shakes++;
        for (const c of this.coins) {
          const p = c.body.translation();
          if (p.y > g.funnelTop + 1.0) continue;
          const m = c.body.mass();
          c.body.applyImpulse({ x: (this.rng() - 0.5) * 4 * m, y: 3.5 * m, z: (this.rng() - 0.5) * 2 * m }, true);
          c.body.applyTorqueImpulse({ x: (this.rng() - 0.5) * 0.05 * m, y: 0, z: (this.rng() - 0.5) * 0.05 * m }, true);
        }
      }
    }
  }

  // 出币管：顺坡加速；到出口、出口空着就变成核心世界里的真硬币
  _stepPour(dt) {
    const P = this.pour;
    if (!P.length) return;
    const pc = this.pourCfg;
    P.sort((a, b) => a.path.len - a.s - (b.path.len - b.s));
    let lead = -Infinity;
    for (let i = 0; i < P.length; i++) {
      const r = P[i];
      r.v = Math.min(pc.vmax, r.v + pc.accel * dt);
      let s = r.s + r.v * dt;
      const minRemain = lead + pc.gap;
      if (r.path.len - s < minRemain) {
        s = Math.max(r.s, r.path.len - minRemain);
        if (i > 0) r.v = Math.min(r.v, P[i - 1].v); // 顶到前一枚：跟着它的速度走
      }
      r.spin += (s - r.s) / this.coinSpec.radius;
      r.s = s;
      r.path.at(s, r);
      lead = r.path.len - s;
    }
    const sim = this.sim;
    while (P.length && P[0].s >= P[0].path.len - 1e-6) {
      const r = P[0];
      if (!this._mouthFree(r.x, r.y, r.z)) break;
      P.shift();
      const v = Math.max(r.v, pc.exitSpeed);
      const vx = (this.rng() * 2 - 1) * pc.spread;
      const vz = (this.rng() * 2 - 1) * pc.spread * 0.5;
      const coin = sim.spawnCoin({
        x: r.x,
        y: r.y,
        z: r.z,
        vel: { x: r.tx * v + vx, y: Math.min(0, r.ty * v), z: r.tz * v + vz },
        angvel: { x: (this.rng() - 0.5) * 4, y: 0, z: (this.rng() - 0.5) * 4 },
      });
      coin.src = 'vault';
      this.spawned++;
      this.stats.spawned++;
      this.events.push({ type: 'vaultSpawn', x: r.x, y: r.y, z: r.z });
    }
  }

  _mouthFree(x, y, z) {
    const lim = this.coinSpec.radius * 2 + 0.05;
    const lim2 = lim * lim;
    for (const c of this.sim.coins) {
      if (c.state !== 'live') continue;
      const p = c.body.translation();
      const dx = p.x - x;
      const dy = p.y - y;
      const dz = p.z - z;
      if (dx * dx + dy * dy + dz * dz < lim2) return false;
    }
    return true;
  }

  // 数量守恒核对（脚本用）：返回 { ok, lhs, rhs }
  audit() {
    const s = this.stats;
    const lhs = s.prefill + s.taken;
    const rhs = this.coins.length + this.lift.length + this.pour.length + s.spawned;
    return { ok: lhs === rhs, lhs, rhs };
  }
}
