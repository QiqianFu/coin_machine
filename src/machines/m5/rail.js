// 第五关的进币轨：在三关共用的 CoinRail（machines/common/coinRail.js）外面包一层。不依赖 three。
//
// 包这一层是为了三件事：
//   1. 关卡配置里不直接写 from / to，而是写「转轴在哪 + 转轴到轨口多长 + 总长 + 俯仰角 + 水平朝向」（见 level5.js 的 rail 段），
//      这里用 railEnds() 换算成共用进币轨要的 from / to。画面（inlet.js 的进币盒、万向节、斜撑）读的是换算后的
//      rail.from / to / dir，所以改参数之后画面和物理自动对得上
//   2. 玩家用键盘实时调俯仰 / 朝向（setAim / steer）：轨道绕进币盒朝里那一面上的球形万向节（rail.pivot）转，
//      轨口跟着扫，上端始终在进币盒里；轨道经过墙内沿的那一点就是转轴，所以怎么转轨底都不会扎进墙顶
//   3. 共用的 drop() 给「乘客」垫的 body 只在轨上有效。滚出轨口变成真硬币之后，脚本（scripts/sim-test.mjs）还会接着读
//      它的位置 / 状态，这里让乘客在那之后把这些全部转给那枚真硬币（在轨上的时候位置报轨口，见 drop()）
import { CoinRail } from '../common/coinRail.js';

const DEG = Math.PI / 180;

// 由关卡配置 + 角度（度）算出轨道两端（硬币中心走的线）：
//   方向 d = (cos pitch · cos yaw, −sin pitch, cos pitch · sin yaw)
//   to = pivot + d · reach（轨口），from = pivot − d · (length − reach)（上端，藏在进币盒里）
export function railEnds(rc, pitch = rc.pitch, yaw = rc.yaw) {
  const p = pitch * DEG;
  const y = yaw * DEG;
  const d = { x: Math.cos(p) * Math.cos(y), y: -Math.sin(p), z: Math.cos(p) * Math.sin(y) };
  const o = rc.pivot;
  const back = rc.length - rc.reach;
  return {
    from: { x: o.x - d.x * back, y: o.y - d.y * back, z: o.z - d.z * back },
    to: { x: o.x + d.x * rc.reach, y: o.y + d.y * rc.reach, z: o.z + d.z * rc.reach },
  };
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export class M5Rail extends CoinRail {
  constructor(sim, opt) {
    super(sim, { ...opt, ...railEnds(opt) });
    this.cfg = opt;
    this.pivot = { ...opt.pivot };
    this.reach = opt.reach;
    this.pitch = opt.pitch; // 当前的俯仰角 / 水平朝向（度）
    this.yaw = opt.yaw;
    this.pitchRange = opt.pitchRange || [opt.pitch, opt.pitch];
    this.yawRange = opt.yawRange || [opt.yaw, opt.yaw];
    this.turnSpeed = opt.turnSpeed ?? 20; // 按住键时每秒转多少度
    this.steering = 0; // 这一步有没有在转（画面上万向节的灯用，转的时候 = 1，之后衰减）
    this.kick = 0; // 刚放进一枚硬币时 = 1，之后衰减（画面上进币盒的灯闪一下）
    this._snap = [];
  }

  // 直接设角度（度），自动夹到允许的范围里。调试 / 测试脚本用：__game.sim.ext.rail.setAim(50, 20)
  setAim(pitch, yaw) {
    const p = clamp(pitch, this.pitchRange[0], this.pitchRange[1]);
    const y = clamp(yaw, this.yawRange[0], this.yawRange[1]);
    if (p === this.pitch && y === this.yaw) return false;
    this.pitch = p;
    this.yaw = y;
    const e = railEnds(this.cfg, p, y);
    this.setEnds(e.from, e.to);
    return true;
  }

  // 每步：按玩家按着的键转。dp / dy 是 −1 / 0 / 1（dp > 0 = 更陡、轨口压低；dy > 0 = 往外偏、轨口朝玩家）
  steer(dp, dy, dt) {
    if (!dp && !dy) return;
    const w = this.turnSpeed * dt;
    if (this.setAim(this.pitch + dp * w, this.yaw + dy * w)) this.steering = 1;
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
    this.steering = Math.max(0, this.steering - dt * 4);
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
