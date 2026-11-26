// 第四关「横推轮盘机」的物理扩展（cfg.simExt）。不 import three，能在 Node 里无头跑。
// 接口说明见 src/machines/README.md；尺寸都在 src/levels/level4.js。
//
// 这一关在推币机本体上加了：
//   投币滑道  机器里右上方一条从左往右斜下去的滑道（静态碰撞体，两边有矮挡板）。硬币平躺着在顶端出现，
//             滑到底撞上右墙，落到侧台上
//   侧台      运动学刚体，压在推板上方（顶面 y = deck.topY），左边沿在 [xc − amp, xc + amp] 之间正弦往复，
//             右半截一直伸在右墙里面。侧台往右缩时，靠着右墙的硬币被墙挡住、台面从它们下面抽走，
//             台上的硬币就这样一点点被挤向左边沿，从左边沿掉到下面的推板 / 台面上（前边有一道固定的矮玻璃栏挡着）。
//             它会推硬币，所以用 sim.addMover() 登记（见 README）
//   小篮子    出币口外面左右来回的小篮子：afterStep 里看这一步新出的 'win' 事件，硬币中心在篮子范围里就补一个 'basket'
//   轮盘      src/machines/m4/wheel.js 的 CasinoWheel（独立的 Rapier world），在 afterStep 里跟着步进；
//             抽奖流程（送球管、押注、超级阶段）在 lottery.js
import { CasinoWheel } from './wheel.js';
import { CasinoLottery } from './lottery.js';
import { makeFrame, Path, smoothPoints } from './geom.js';

const TAU = Math.PI * 2;

function quatZ(a) {
  return { x: 0, y: 0, z: Math.sin(a / 2), w: Math.cos(a / 2) };
}

export class M4Ext {
  constructor(sim) {
    this.sim = sim;
    const cfg = sim.cfg;
    this.cfg = cfg;
    const R = sim.R;
    const d = cfg.deck;

    // ---------- 侧台 ----------
    this.deckLen = d.wallX - (d.xc - d.amp) + 0.35; // 左边沿缩到最左时，右端还要伸进墙里 0.35
    this.deckX = this._deckEdge(sim.time); // 左边沿此刻的 x
    this.deckPrevX = this.deckX;
    const zc = (d.z0 + d.z1) / 2;
    this.deckBody = sim.world.createRigidBody(
      R.RigidBodyDesc.kinematicPositionBased().setTranslation(this.deckX, d.topY - d.thick / 2, zc),
    );
    this.deckCollider = sim.world.createCollider(
      R.ColliderDesc.cuboid(this.deckLen / 2, d.thick / 2, (d.z1 - d.z0) / 2)
        .setTranslation(this.deckLen / 2, 0, 0)
        .setFriction(d.friction)
        .setRestitution(0),
      this.deckBody,
    );
    // 前边的矮玻璃栏：固定不动，下沿离台面 railGap。左端到侧台伸得最左的地方
    const railX0 = d.xc - d.amp - 0.1;
    this.rail = { x0: railX0, x1: d.wallX, y0: d.topY + d.railGap, y1: d.topY + d.railGap + d.railH, z0: d.z1, z1: d.z1 + 0.08 };
    const rl = this.rail;
    sim.world.createCollider(
      R.ColliderDesc.cuboid((rl.x1 - rl.x0) / 2, (rl.y1 - rl.y0) / 2, (rl.z1 - rl.z0) / 2)
        .setTranslation((rl.x0 + rl.x1) / 2, (rl.y0 + rl.y1) / 2, (rl.z0 + rl.z1) / 2)
        .setFriction(0.05)
        .setFrictionCombineRule(R.CoefficientCombineRule.Min)
        .setRestitution(0),
    );
    // 侧台会推硬币：登记给静止锁存，锁定的硬币在它碰到之前被叫醒
    sim.addMover({ near: (c) => this._nearDeck(c) });

    // ---------- 投币滑道 ----------
    const rp = cfg.ramp;
    const ang = Math.atan2(rp.y1 - rp.y0, rp.x1 - rp.x0); // 负数：往右下斜
    const len = Math.hypot(rp.x1 - rp.x0, rp.y1 - rp.y0);
    const th = 0.08;
    const nx = -Math.sin(ang); // 滑道面的法线（朝上）
    const ny = Math.cos(ang);
    const mx = (rp.x0 + rp.x1) / 2;
    const my = (rp.y0 + rp.y1) / 2;
    this.rampInfo = { ang, len, th, nx, ny, ux: Math.cos(ang), uy: Math.sin(ang) };
    sim.world.createCollider(
      R.ColliderDesc.cuboid(len / 2, th / 2, rp.halfW)
        .setTranslation(mx - (nx * th) / 2, my - (ny * th) / 2, rp.z)
        .setRotation(quatZ(ang))
        .setFriction(rp.friction)
        .setFrictionCombineRule(R.CoefficientCombineRule.Min)
        .setRestitution(0),
    );
    for (const s of [-1, 1]) {
      const h = 0.3;
      sim.world.createCollider(
        R.ColliderDesc.cuboid(len / 2, h / 2, 0.03)
          .setTranslation(mx + (nx * h) / 2, my + (ny * h) / 2, rp.z + s * (rp.halfW + 0.03))
          .setRotation(quatZ(ang))
          .setFriction(0.05)
          .setFrictionCombineRule(R.CoefficientCombineRule.Min)
          .setRestitution(0),
      );
    }
    // 滑道顶端的挡板（硬币出现的地方后面）
    sim.world.createCollider(
      R.ColliderDesc.cuboid(0.04, 0.3, rp.halfW)
        .setTranslation(rp.x0 - 0.04, rp.y0 + 0.25, rp.z)
        .setFriction(0.05)
        .setFrictionCombineRule(R.CoefficientCombineRule.Min),
    );
    // 硬币出现的位置：顶端往下 0.5、贴着滑道面
    const r = cfg.coin.radius;
    const t = cfg.coin.thickness;
    const along = 0.5;
    this.spawn = {
      x: rp.x0 + this.rampInfo.ux * along + nx * (t / 2 + 0.02),
      y: rp.y0 + this.rampInfo.uy * along + ny * (t / 2 + 0.02),
      z: rp.z,
    };
    this._spawnClear = r * 2 + 0.1;

    // ---------- 小篮子 ----------
    this.basketX = this._basketAt(sim.time);
    this._evStart = 0;
    this.baskets = 0;

    // ---------- 轮盘 ----------
    const wc = cfg.wheel;
    this.frame = makeFrame(wc.frame);
    this.wheel = new CasinoWheel(R, wc, sim.rng);
    this.wheel.setHz(Math.round(1 / sim.dt));
    this.tube = this._buildTube();
    this.lottery = null;
    this.input = null;
  }

  // ---------- 侧台 ----------

  _deckEdge(t) {
    const d = this.cfg.deck;
    return d.xc + d.amp * Math.sin((t * TAU) / d.period);
  }

  _nearDeck(c) {
    const d = this.cfg.deck;
    const r = c.radius;
    // 左边沿正在往左伸（或者往右缩）：左边沿左侧一点、整个台面范围里的都算
    if (c.cx < Math.min(this.deckX, this.deckPrevX) - r - 0.2) return false;
    if (c.cz < d.z0 - r - 0.1 || c.cz > d.z1 + r + 0.1) return false;
    const top = d.topY;
    const bottom = d.topY - d.thick;
    if (c.cy > top - 0.15 && c.cy < top + 1.4) return true; // 台面上（含叠起来的）
    if (c.cy < bottom + 0.05 && c.cy + r > bottom - 0.15) return true; // 顶着台面底下
    return false;
  }

  // ---------- 小篮子 ----------

  _basketAt(t) {
    const b = this.cfg.basket;
    return b.amp * Math.sin((t * TAU) / b.period + 0.7);
  }

  // ---------- 送球管：篮子 → 轮盘的甩球口 ----------
  // 前半段是出币口下面的一条横轨（球从篮子当前的位置往右滚到头），后半段是悬空的透明管子，绕到轮盘上方再钻进盖板。
  // 这里只给出管子的固定部分；每个球的路径 = [篮子的位置] + 固定部分（见 tubePath）
  _buildTube() {
    const wc = this.cfg.wheel;
    const fr = this.frame;
    const W = this.wheel.layout;
    const bk = this.cfg.basket;
    const a = wc.launch.angle;
    const lr = W.track.r0 + (W.track.r1 - W.track.r0) * 0.55;
    const ly = W.apron.y1 + (lr - W.track.r0) * Math.tan(wc.track.angle) + W.ballR * 1.35;
    const end = fr.toWorld({ x: lr * Math.cos(a), y: ly, z: lr * Math.sin(a) });
    const dir = fr.dirToWorld({ x: -Math.sin(a), y: 0, z: Math.cos(a) });
    const railY = bk.y - 0.2;
    const railZ = bk.z + 0.35;
    const railEnd = { x: 7.8, y: railY, z: railZ };
    const ctrl = [
      railEnd,
      { x: 9.6, y: railY + 0.5, z: railZ + 0.4 },
      { x: 10.9, y: 1.4, z: 6.0 },
      { x: 10.4, y: 3.4, z: 5.0 },
      { x: 8.7, y: 5.0, z: 3.6 },
      { x: 7.2, y: 6.6, z: 1.7 },
      { x: end.x - dir.x * 2.4, y: end.y - dir.y * 2.4 + 0.5, z: end.z - dir.z * 2.4 },
      { x: end.x - dir.x * 1.0, y: end.y - dir.y * 1.0, z: end.z - dir.z * 1.0 },
      end,
    ];
    const fixed = smoothPoints(ctrl, 10);
    return { railY, railZ, railEnd, fixed, end, dir, fixedLen: new Path(fixed).len };
  }

  // 一个从篮子位置 x 出发的球的完整路径
  tubePath(x) {
    const t = this.tube;
    const pts = [{ x, y: t.railY, z: t.railZ }];
    if (x < t.railEnd.x - 0.05) pts.push(...t.fixed);
    else pts.push(...t.fixed.slice(1));
    return new Path(pts);
  }

  // ---------- 接口 ----------

  dropCoin() {
    const sim = this.sim;
    const sp = this.spawn;
    const clear = this._spawnClear;
    for (const c of sim.coins) {
      if (c.state !== 'live') continue;
      const p = c.body.translation();
      if ((p.x - sp.x) ** 2 + (p.y - sp.y) ** 2 + (p.z - sp.z) ** 2 < clear * clear) return null;
    }
    const rp = this.cfg.ramp;
    const ri = this.rampInfo;
    const v = rp.speed * (1 + (sim.rng() * 2 - 1) * 0.2);
    return sim.spawnCoin({
      x: sp.x,
      y: sp.y,
      z: sp.z + (sim.rng() * 2 - 1) * 0.08,
      vel: { x: ri.ux * v, y: ri.uy * v, z: 0 },
      rot: quatZ(ri.ang),
    });
  }

  beforeStep() {
    const sim = this.sim;
    this.deckPrevX = this.deckX;
    this.deckX = this._deckEdge(sim.time);
    const d = this.cfg.deck;
    this.deckBody.setNextKinematicTranslation({ x: this.deckX, y: d.topY - d.thick / 2, z: (d.z0 + d.z1) / 2 });
    this._evStart = sim.events.length;
  }

  afterStep(dt) {
    const sim = this.sim;
    // 小篮子：这一步新出的「赢」里，中心正好在篮子上方掉出去的硬币 → 进筐
    this.basketX = this._basketAt(sim.time);
    const bk = this.cfg.basket;
    const n = sim.events.length;
    for (let i = this._evStart; i < n; i++) {
      const e = sim.events[i];
      if (e.type !== 'win' || e.coin.kind !== 'coin') continue;
      if (Math.abs(e.x - this.basketX) < bk.halfW) {
        this.baskets++;
        sim.events.push({ type: 'basket', coin: e.coin, x: this.basketX, y: bk.y, z: bk.z });
      }
    }
    this._evStart = sim.events.length;
    this.wheel.step(dt);
  }

  afterLoad() {
    const sim = this.sim;
    const d = this.cfg.deck;
    this.deckX = this.deckPrevX = this._deckEdge(sim.time);
    this.deckBody.setTranslation({ x: this.deckX, y: d.topY - d.thick / 2, z: (d.z0 + d.z1) / 2 }, true);
    this.basketX = this._basketAt(sim.time);
  }

  createLottery(wheelCfg, rng) {
    this.lottery = new CasinoLottery(this, wheelCfg, rng);
    return this.lottery;
  }

  setInput(input) {
    this.input = input;
    if (this.lottery) this.lottery.setInput(input);
  }

  // 出币的火花喷在滑道顶端（硬币出现的地方）
  outletPos() {
    return { x: this.spawn.x, y: this.spawn.y + 0.3, z: this.spawn.z };
  }
}

export default function simExt(sim) {
  return new M4Ext(sim);
}
