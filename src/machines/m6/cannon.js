// 第六关的淘金炮：峡谷顶上矿洞口平台上的一门硬币炮，玩家瞄准、投币打靶。不依赖 three。
//
// 硬币先在矿洞里的暗管里「摆」一段（看不见，同第五关雪炮的做法：feedLen / feedSpeed / gap），到炮口变成真硬币，
// 平躺着（轴对着预计落点处坡面的法线）沿炮管方向以 speed 打出去，在空中受重力和风，落到峡谷里顺着谷底滑到第一层。
// 奖励的小球（红 / 蓝 / 金）、靶子「全中」奖的小球也从这门炮打出来（m6/sim.js 接管 sim.spawnBall(color, 'shelf')）。
//
// 瞄准（玩家）：← → / A D 转方向（yaw，往右为正），↑ ↓ / W S 抬高 / 压低（pitch 是俯角，往下为正：
//   ↑ = pitch 变小 = 炮口抬高、打得远；↓ = 压低、打得近）。按住连续转，turnSpeed 度 / 秒。
//   触屏：指针（手指）在画面上的左右位置直接定方向（aimTouch），俯仰不变。
// 脚本 / 控制台：cannon.setAim(俯仰, 朝向)。
// predict(out)：不计风时这一发的弹道（画面上画瞄准虚线，玩家自己按风向袋修正），返回落点。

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
    this.turnSpeed = opt.turnSpeed ?? 25;
    this.gravity = sim.gravity;
    this.riders = [];
    this.serial = 0;
    this.steering = 0;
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
    return this._set(pitch, yaw);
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

  // 每步（beforeStep）：dp > 0 = 压低，dy > 0 = 往右
  steer(dp, dy, dt) {
    if (!dp && !dy) return;
    const w = this.turnSpeed * dt;
    this.steering = 1;
    this._set(this.pitch + dp * w, this.yaw + dy * w);
  }

  // 触屏：u 是指针在画面上的横向位置（−1 左 ~ 1 右），炮口朝向跟过去（每秒最多转 turnSpeed × 2）
  aimTouch(u, dt) {
    const t = this.yawRange[0] + ((clamp(u, -0.8, 0.8) + 0.8) / 1.6) * (this.yawRange[1] - this.yawRange[0]);
    const d = clamp(t - this.yaw, -this.turnSpeed * 2 * dt, this.turnSpeed * 2 * dt);
    if (Math.abs(d) > 1e-4) {
      this.steering = 1;
      this._set(this.pitch, this.yaw + d);
    }
  }

  // 不计风的弹道：从炮口沿炮管方向、速度 speed，每 dt 一个点，直到落到坡面以下。out 是 [{x,y,z}] 的缓冲（可以不给）
  predict(out = null, dt = 0.02) {
    const L = this.canyon.L;
    const e = this.exitPos();
    const d = this._dir;
    const v = this.cfg.speed;
    let x = e.x;
    let y = e.y;
    let z = e.z;
    let vy = d.y * v;
    let n = 0;
    for (let i = 0; i < 200; i++) {
      if (out) {
        if (!out[n]) out[n] = { x: 0, y: 0, z: 0 };
        Object.assign(out[n], { x, y, z });
        n++;
      }
      x += d.x * v * dt;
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
    this.steering = Math.max(0, this.steering - dt * 4);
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
