// 第四关「横推轮盘机」的物理扩展（cfg.simExt）。不 import three，能在 Node 里无头跑。
// 接口说明见 src/machines/README.md；尺寸都在 src/levels/level4.js。
//
// 推币机本体（推板 + 梯形台面 + 两腰漏币 + 出币口）完全是核心的，这一关只是把相机转到机器的右前方去看
// （level4.js 的 camera.yaw），所以推板在画面里是左右推、出币口朝左。这里只加了：
//   进币轨    共用的 CoinRail（machines/common/coinRail.js）：一条顺着世界 +z 斜下来的轨，从背板后面伸到第一层上方，
//             硬币立着滚出来、倒在推板顶面上；整条轨沿 x 正弦来回滑（rail.offset.x），把硬币铺开。
//             轨上的硬币是「摆」的，没有会推硬币的运动学部件，所以不需要 sim.addMover()
//   小篮圈    出币口外面固定不动的小篮圈（出币口沿线的正中间）：afterStep 里看这一步新出的 'win' 事件，
//             硬币中心正好从篮圈中间掉下去的补一个 'basket'
//   轮盘      src/machines/m4/wheel.js 的 CasinoWheel（独立的 Rapier world），在 afterStep 里跟着步进；
//             抽奖流程（送球管、超级阶段）在 lottery.js
import { CasinoWheel } from './wheel.js';
import { CasinoLottery } from './lottery.js';
import { makeFrame, Path, smoothPoints } from './geom.js';
import { CoinRail } from '../common/coinRail.js';

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

export class M4Ext {
  constructor(sim) {
    this.sim = sim;
    const cfg = sim.cfg;
    this.cfg = cfg;
    const R = sim.R;

    // ---------- 进币轨 ----------
    const rc = cfg.rail;
    this.rail = new CoinRail(sim, {
      from: { x: 0, y: rc.from.y, z: rc.from.z },
      to: { x: 0, y: rc.to.y, z: rc.to.z },
      v0: rc.v0,
      accel: rc.accel,
      vmax: rc.vmax,
      tip: rc.tip,
    });
    this.rail.offset.x = this._railAt(sim.time);
    this.railKick = 0; // 刚有硬币滚出轨口（给画面闪灯用，1 → 0 由画面自己衰减）

    // ---------- 小篮圈（固定） ----------
    this._evStart = 0;
    this.baskets = 0;

    // ---------- 轮盘 ----------
    const wc = cfg.wheel;
    this.frame = makeFrame(wc.frame);
    this.wheel = new CasinoWheel(R, wc, sim.rng);
    this.wheel.setHz(Math.round(1 / sim.dt));
    this.tube = this._buildTube();
    this.lottery = null;
  }

  // ---------- 进币轨 ----------

  // 整条轨此刻的 x（机器的宽度方向，画面里是斜着的远近）
  _railAt(t) {
    const r = this.cfg.rail;
    return r.xc + r.amp * Math.sin((t * TAU) / r.period);
  }

  // 轨此刻沿 x 滑动的速度
  _railVel(t) {
    const r = this.cfg.rail;
    return ((r.amp * TAU) / r.period) * Math.cos((t * TAU) / r.period);
  }

  // ---------- 送球管：储球斗 → 轮盘的甩球口 ----------
  // 球从轮盘顶上的储球斗底下出来，贴着轮盘右上方的外沿一路往下，斜着钻过玻璃盖板，
  // 最后顺着外圈轨道的切向甩出去。全程往下走（盘面是立着的，盘的局部 −z 是上方）。
  // 路径是固定的，控制点在盘的局部极坐标里给（level4.js 的 wheel.tube.route），这里换算到世界坐标
  _buildTube() {
    const wc = this.cfg.wheel;
    const fr = this.frame;
    const W = this.wheel.layout;
    const tc = wc.tube;
    const a = wc.launch.angle;
    // 管口：和 wheel.launch() 里球出现的位置一致
    const lr = W.track.r0 + (W.track.r1 - W.track.r0) * 0.55;
    const ly = W.apron.y1 + (lr - W.track.r0) * Math.tan(wc.track.angle) + W.ballR * 1.35;
    const endL = { x: lr * Math.cos(a), y: ly, z: lr * Math.sin(a) };
    const tan = { x: -Math.sin(a), y: 0, z: Math.cos(a) }; // 甩出去的方向（切向）
    const preL = { x: endL.x - tan.x * 1.2, y: ly, z: endL.z - tan.z * 1.2 };
    const ctrl = [
      ...tc.route.map((p) => fr.polar(p.a * DEG, p.r, p.y)),
      fr.toWorld(preL),
      fr.toWorld(endL),
    ];
    const points = smoothPoints(ctrl, 10);
    const path = new Path(points);
    return { start: ctrl[0], points, path, end: ctrl[ctrl.length - 1], dir: fr.dirToWorld(tan), len: path.len };
  }

  // 一个球的完整路径（所有球走同一条；Path 只读，可以共用）
  tubePath() {
    return this.tube.path;
  }

  // ---------- 接口 ----------

  // 往轨道上端放一枚硬币（返回的是轨上的「乘客」，滚出轨口才变成真硬币）；轨口被上一枚占着返回 null
  dropCoin() {
    const r = this.rail.drop();
    // 乘客不是真硬币，没有刚体。scripts/sim-test.mjs 会读刚投出来的硬币的位置和半径（查出生点有没有出界），
    // 给它垫一个只读的假刚体，位置就是它在轨上的位置
    if (r && !r.body) {
      r.radius = this.cfg.coin.radius;
      r.body = { translation: () => r };
    }
    return r;
  }

  beforeStep(dt) {
    const sim = this.sim;
    const rail = this.rail;
    rail.offset.x = this._railAt(sim.time);
    const n = sim.coins.length;
    rail.step(dt);
    // 这一步滚出轨口的硬币：把轨道自己滑动的速度带上一部分（共用的 CoinRail 只给沿轨方向的速度）。
    // 硬币是立着出来的，这点横向速度正好帮它倒下
    if (sim.coins.length > n) {
      const vx = this._railVel(sim.time) * this.cfg.rail.carry;
      for (let i = n; i < sim.coins.length; i++) {
        const b = sim.coins[i].body;
        const v = b.linvel();
        b.setLinvel({ x: v.x + vx, y: v.y, z: v.z }, true);
      }
      this.railKick = 1;
    }
    this._evStart = sim.events.length;
  }

  afterStep(dt) {
    const sim = this.sim;
    // 小篮圈：这一步新出的「赢」里，中心正好从篮圈中间掉下去的硬币 → 进筐
    const bk = this.cfg.basket;
    const n = sim.events.length;
    for (let i = this._evStart; i < n; i++) {
      const e = sim.events[i];
      if (e.type !== 'win' || e.coin.kind !== 'coin') continue;
      if (Math.abs(e.x - bk.x) < bk.halfW) {
        this.baskets++;
        sim.events.push({ type: 'basket', coin: e.coin, x: bk.x, y: bk.y, z: bk.z });
      }
    }
    this._evStart = sim.events.length;
    this.wheel.step(dt);
  }

  afterLoad() {
    this.rail.offset.x = this._railAt(this.sim.time);
  }

  createLottery(wheelCfg, rng) {
    this.lottery = new CasinoLottery(this, wheelCfg, rng);
    return this.lottery;
  }

  // 出币的火花喷在轨口
  outletPos() {
    return this.rail.exitPos();
  }
}

export default function simExt(sim) {
  return new M4Ext(sim);
}
