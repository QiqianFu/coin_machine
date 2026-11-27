// 第五关的进币轨：在三关共用的 CoinRail（machines/common/coinRail.js）外面包一层，不改共用文件。不依赖 three。
//
// 包这一层是为了两件事：
//   1. 共用的 drop() 返回的是轨上的「乘客」（还不是真硬币，没有刚体）。核心的 scripts/sim-test.mjs 拿到 dropCoin() 的返回值之后
//      会直接读 coin.body.translation() / coin.radius / coin.state / coin.planar 来追踪它，乘客上没有这些就会报错。
//      这里给乘客补上一套只读的「硬币样子」：在轨上时位置是乘客的位置；滚出轨口变成真硬币之后，全部转给那枚真硬币
//   2. 整条轨沿横梁左右正弦摆动（落点才铺得开）：每步改 rail.offset.x
import { CoinRail } from '../common/coinRail.js';

export class M5Rail extends CoinRail {
  constructor(sim, opt) {
    super(sim, opt);
    this.sway = opt.sway ?? 0;
    this.period = opt.period ?? 4;
    this.kick = 0; // 刚放进一枚硬币时 = 1，之后衰减（画面上进币盒的灯闪一下）
    this._snap = [];
  }

  // 整条轨此刻的横向偏移
  swayAt(t) {
    return this.sway * Math.sin((t * 2 * Math.PI) / this.period);
  }

  drop() {
    const r = super.drop();
    if (!r) return null;
    this.kick = 1;
    r.coin = null; // 滚出轨口之后对应的真硬币
    r.radius = this.sim.cfg.coin.radius;
    r.planar = false;
    r.type = 'gold';
    const pos = { x: 0, y: 0, z: 0 };
    r.body = {
      translation: () => {
        if (r.coin) return r.coin.body.translation();
        pos.x = r.x;
        pos.y = r.y;
        pos.z = r.z;
        return pos;
      },
      rotation: () => (r.coin ? r.coin.body.rotation() : this.rot),
      linvel: () => (r.coin ? r.coin.body.linvel() : { x: this.dir.x * r.v, y: this.dir.y * r.v, z: this.dir.z * r.v }),
      isSleeping: () => (r.coin ? r.coin.body.isSleeping() : false),
    };
    Object.defineProperty(r, 'state', { get: () => (r.coin ? r.coin.state : 'live') });
    Object.defineProperty(r, 'rest', { get: () => (r.coin ? r.coin.rest : 0) });
    return r;
  }

  step(dt) {
    const sim = this.sim;
    this.offset.x = this.swayAt(sim.time);
    this.kick = Math.max(0, this.kick - dt * 5);
    // 这一步滚出轨口的乘客（列表最前面的几个）依次对应 sim.coins 末尾新加的那几枚真硬币
    const snap = this._snap;
    snap.length = 0;
    for (const r of this.riders) snap.push(r);
    const n0 = sim.coins.length;
    super.step(dt);
    const made = sim.coins.length - n0;
    for (let i = 0; i < made && i < snap.length; i++) snap[i].coin = sim.coins[n0 + i];
  }
}
