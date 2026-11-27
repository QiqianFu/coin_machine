// 第五关的进币轨：在三关共用的 CoinRail（machines/common/coinRail.js）外面包一层，不改共用文件。不依赖 three。
//
// 包这一层是为了两件事：
//   1. 关卡配置里不直接写 from / to，而是写「轨口在哪 + 多长 + 俯仰角 + 水平朝向」（见 level5.js 的 rail 段），
//      这里用 railEnds() 换算成共用进币轨要的 from / to。画面（view.js 的进币盒、支撑）读的是换算后的 rail.from / to / dir，
//      所以改参数之后画面和物理自动对得上
//   2. 共用的 drop() 给「乘客」垫的 body 只在轨上有效。滚出轨口变成真硬币之后，脚本（scripts/sim-test.mjs）还会接着读
//      它的位置 / 状态，这里让乘客在那之后把这些全部转给那枚真硬币（在轨上的时候位置报轨口，见 drop()）
import { CoinRail } from '../common/coinRail.js';

const DEG = Math.PI / 180;

// 由关卡配置算出轨道两端（硬币中心走的线）：
//   方向 d = (cos pitch · cos yaw, −sin pitch, cos pitch · sin yaw)，to = exit，from = exit − d · length
export function railEnds(rc) {
  const p = rc.pitch * DEG;
  const y = rc.yaw * DEG;
  const d = { x: Math.cos(p) * Math.cos(y), y: -Math.sin(p), z: Math.cos(p) * Math.sin(y) };
  const e = rc.exit;
  return {
    from: { x: e.x - d.x * rc.length, y: e.y - d.y * rc.length, z: e.z - d.z * rc.length },
    to: { x: e.x, y: e.y, z: e.z },
  };
}

export class M5Rail extends CoinRail {
  constructor(sim, opt) {
    super(sim, { ...opt, ...railEnds(opt) });
    this.kick = 0; // 刚放进一枚硬币时 = 1，之后衰减（画面上进币盒的灯闪一下）
    this._snap = [];
  }

  drop() {
    const r = super.drop();
    if (!r) return null;
    this.kick = 1;
    r.coin = null; // 滚出轨口之后对应的真硬币
    r.type = 'gold';
    // 共用的 drop() 已经垫了一个只读的 body（报的是轨上的位置）。这里换成「滚出轨口之后转给真硬币」的版本；
    // 还在轨上的时候位置报轨口（和第三关一样）：真硬币就是在那里出现的。轨的上端藏在墙顶上的进币盒里、在推板通道外面，
    // 报上端的话 sim-test 的「出生点出界」检查会把每一枚都算成出界
    const onRail = r.body;
    r.body = {
      translation: () => (r.coin ? r.coin.body.translation() : this.exitPos()),
      rotation: () => (r.coin ? r.coin.body.rotation() : onRail.rotation()),
      linvel: () => (r.coin ? r.coin.body.linvel() : onRail.linvel()),
      isSleeping: () => (r.coin ? r.coin.body.isSleeping() : false),
    };
    Object.defineProperty(r, 'state', { get: () => (r.coin ? r.coin.state : 'live'), configurable: true });
    Object.defineProperty(r, 'rest', { get: () => (r.coin ? r.coin.rest : 0), configurable: true });
    return r;
  }

  step(dt) {
    const sim = this.sim;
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
