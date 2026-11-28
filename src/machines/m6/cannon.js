// 第六关的淘金炮：峡谷顶上矿洞口平台上的一门硬币炮，自己转、玩家只管什么时候开炮。不依赖 three。
//
// 硬币先在矿洞里的暗管里「摆」一段（看不见，同第五关雪炮的做法：feedLen / feedSpeed / gap），到炮口变成真硬币，
// 平躺着（轴对着预计落点处坡面的法线）沿炮管方向以 speed 打出去，在空中受重力和风，落到峡谷里顺着谷底滑到第一层。
// 奖励的小球（红 / 蓝 / 金）、靶子「全中」奖的小球也从这门炮打出来（m6/sim.js 接管 sim.spawnBall(color, 'shelf')）。
//
// 炮自己动（第二轮：用户试玩后说手动瞄准可以「调好一个角度一直打同一个靶」，所以玩家不能调炮）：
//   方向（yaw，往右为正）在 ±auto.yaw 之间匀速来回扫（三角波，auto.period 秒一个来回）；
//   俯角（pitch，往下为正）分几档（auto.tiers），每扫到一头换下一档（按 auto.order 的顺序循环），用 auto.ease 秒平滑过去。
//   所以一趟扫过去俯角是固定的：玩家看着金色瞄准线扫过靶子 / 矿斗的那一下按空格。
// 脚本 / 控制台：cannon.setAim(俯仰, 朝向) 固定角度并停止自动（测试用）；cannon.auto = true 恢复。
//   cannon.autoAt(t) 返回 t 秒（自动的时钟）时的 { pitch, yaw }（测试里「看准了再按」的脚本用它往前看）。
// predict(out, dt, wind)：这一发的弹道（画面上的瞄准虚线不计风；脚本可以给风的加速度），返回落点。

const DEG = Math.PI / 180;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// 把一个法线方向 n 转成「圆柱轴 (0,1,0) → n」的四元数
export function quatUpTo(n) {
  const d = n.y;
  if (d > 0.99999) return { x: 0, y: 0, z: 0, w: 1 };
  const ax = n.z;
  const az = -n.x;
  const al = Math.hypot(ax, az);
  const ang = Math.acos(Math.max(-1, Math.min(1, d)));
  const s = Math.sin(ang / 2) / al;
  return { x: ax * s, y: 0, z: az * s, w: Math.cos(ang / 2) };
}

export class GoldCannon {
  constructor(sim, opt, canyon) {
    this.sim = sim;
    this.cfg = opt;
    this.canyon = canyon;
    const L = canyon.L;
    const ps = L.len - opt.back;
    this.pivot = { x: opt.x ?? 0, y: L.floorY(ps) + opt.height, z: L.wallZ - ps };
    this.barrel = opt.barrel;
    this.pitch = opt.pitch;
    this.yaw = opt.yaw;
    this.pitchRange = opt.pitchRange;
    this.yawRange = opt.yawRange;
    this.gravity = sim.gravity;
    this.riders = [];
    this.serial = 0;
    this.auto = !!opt.auto; // 自动扫（游戏里一直开着；setAim 会关掉）
    this.autoT = 0; // 自动扫的时钟（秒）
    this.tier = 0; // 当前这一趟的俯角档（auto.order 里的第几个）
    this.kick = 0; // 刚打出去一枚：1，之后衰减（画面上炮口闪一下、炮身往后坐）
    this.ver = 0;
    this.shots = 0;
    this._dir = { x: 0, y: 0, z: 0 };
    this._aim();
    // 炮台的木平台（矿洞口伸出来的一块，炮管压到最低时炮口也在平台前沿以外、平台面以上）：一块实心的碰撞体，和画面一致
    const R = sim.R;
    if (R && sim.world) {
      const z0 = L.wallZ - L.len - 0.25;
      const z1 = this.pivot.z + 0.3;
      const y1 = this.pivot.y - 1.2;
      this.deck = { x0: -1.35, x1: 1.35, z0, z1, y0: y1 - 0.3, y1 };
      const body = sim.world.createRigidBody(R.RigidBodyDesc.fixed());
      sim.world.createCollider(R.ColliderDesc.cuboid(1.35, 0.15, (z1 - z0) / 2).setTranslation(0, y1 - 0.15, (z0 + z1) / 2).setFriction(0.3).setRestitution(0.1), body);
    }
  }

  _aim() {
    const p = this.pitch * DEG;
    const y = this.yaw * DEG;
    Object.assign(this._dir, { x: Math.cos(p) * Math.sin(y), y: -Math.sin(p), z: Math.cos(p) * Math.cos(y) });
    this.ver++;
  }

  get dir() {
    return this._dir;
  }

  exitPos() {
    const d = this._dir;
    return { x: this.pivot.x + d.x * this.barrel, y: this.pivot.y + d.y * this.barrel, z: this.pivot.z + d.z * this.barrel };
  }

  setAim(pitch, yaw) {
    if (!Number.isFinite(pitch) || !Number.isFinite(yaw)) return false;
    this.auto = false;
    return this._set(pitch, yaw);
  }

  // 自动扫：时钟 t 秒时的角度。yaw 是三角波（从 −A 出发往右扫，半个周期扫到 +A，再扫回来）；
  // 第 k 趟（每半个周期一趟）的俯角是 tiers[order[k % order.length]]，每趟开头 ease 秒从上一档平滑地变过来
  autoAt(t, out = { pitch: 0, yaw: 0, pass: 0 }) {
    const a = this.cfg.auto;
    const half = a.period / 2;
    const k = Math.floor(t / half);
    const u = t / half - k; // 这一趟走了多少（0 ~ 1）
    const A = a.yaw;
    out.yaw = k % 2 === 0 ? -A + 2 * A * u : A - 2 * A * u;
    const n = a.order.length;
    const p1 = a.tiers[a.order[((k % n) + n) % n]];
    const p0 = a.tiers[a.order[(((k - 1) % n) + n) % n]];
    const e = Math.min(1, (u * half) / a.ease);
    const s = e * e * (3 - 2 * e);
    out.pitch = p0 + (p1 - p0) * s;
    out.pass = k;
    out.tier = a.order[((k % n) + n) % n];
    return out;
  }

  // 每步：推进自动扫
  move(dt) {
    if (!this.auto) return;
    this.autoT += dt;
    const r = this.autoAt(this.autoT, this._auto || (this._auto = {}));
    this.tier = r.tier;
    this._set(r.pitch, r.yaw);
  }

  _set(pitch, yaw) {
    const p = clamp(pitch, this.pitchRange[0], this.pitchRange[1]);
    const y = clamp(yaw, this.yawRange[0], this.yawRange[1]);
    if (p === this.pitch && y === this.yaw) return false;
    this.pitch = p;
    this.yaw = y;
    this._aim();
    return true;
  }

  // 弹道：从炮口沿炮管方向、速度 speed，每 dt 一个点，直到落到坡面以下。out 是 [{x,y,z,t}] 的缓冲（可以不给）。
  // wind 是横向的风加速度（画面上的瞄准虚线不计风，给 0）
  predict(out = null, dt = 0.02, wind = 0) {
    const L = this.canyon.L;
    const e = this.exitPos();
    const d = this._dir;
    const v = this.cfg.speed;
    let x = e.x;
    let y = e.y;
    let z = e.z;
    let vy = d.y * v;
    let vx = d.x * v;
    let n = 0;
    for (let i = 0; i < 200; i++) {
      if (out) {
        if (!out[n]) out[n] = { x: 0, y: 0, z: 0, t: 0 };
        const q = out[n];
        q.x = x;
        q.y = y;
        q.z = z;
        q.t = i * dt;
        n++;
      }
      vx += wind * dt;
      x += vx * dt;
      z += d.z * v * dt;
      vy -= this.gravity * dt;
      y += vy * dt;
      if (z > L.wallZ || y < L.heightAt(x, z) + 0.1) break;
    }
    if (out) out.length = n;
    return { x, y, z, n };
  }

  // 往暗管里放一枚。入口还被上一枚占着就返回 null
  drop(kind = 'coin', color = null, src = undefined) {
    const last = this.riders[this.riders.length - 1];
    if (last && last.s < this.cfg.gap) return null;
    const r = { id: ++this.serial, s: 0, kind: 'rider', what: kind, color, src, coin: null, radius: this.sim.cfg.coin.radius, planar: false };
    // 调用方（规则层、scripts/sim-test.mjs）会把返回值当硬币读：垫一个 body，打出去之前位置报炮口，之后转给真硬币
    r.body = {
      translation: () => (r.coin ? r.coin.body.translation() : this.exitPos()),
      rotation: () => (r.coin ? r.coin.body.rotation() : { x: 0, y: 0, z: 0, w: 1 }),
      linvel: () => (r.coin ? r.coin.body.linvel() : { x: 0, y: 0, z: 0 }),
      isSleeping: () => (r.coin ? r.coin.body.isSleeping() : false),
    };
    Object.defineProperty(r, 'state', { get: () => (r.coin ? r.coin.state : 'live'), configurable: true });
    Object.defineProperty(r, 'rest', { get: () => (r.coin ? r.coin.rest : 0), configurable: true });
    Object.defineProperty(r, 'feed', { get: () => (r.coin ? r.coin.feed : true), configurable: true });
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
    const vel = { x: d.x * v, y: d.y * v, z: d.z * v };
    let coin;
    if (r.what === 'ball') coin = sim.spawnCoin({ x: e.x, y: e.y, z: e.z, type: r.color, ball: true, vel });
    else {
      // 平躺着打出去：轴对着预计落点处坡面的法线，落上去是整个面贴着坡（不会砸上去乱翻）
      const land = this.predict(null, 0.02);
      const n = this.canyon.L.normalAt(land.x, Math.min(land.z, this.canyon.L.wallZ - 0.1));
      coin = sim.spawnCoin({ x: e.x, y: e.y, z: e.z, rot: quatUpTo(n), vel, angvel: { x: 0, y: 0, z: 0 } });
    }
    coin.src = r.src;
    coin.feed = true;
    r.coin = coin;
    this.kick = 1;
    this.shots++;
  }
}
