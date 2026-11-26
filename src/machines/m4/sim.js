// 第四关「横推轮盘机」的物理扩展（cfg.simExt）。不 import three，能在 Node 里无头跑。
// 接口说明见 src/machines/README.md；尺寸都在 src/levels/level4.js。
//
// 推币机本体（推板 + 梯形台面 + 两腰漏币 + 出币口）完全是核心的，这一关只是把相机转到机器右侧去看
// （level4.js 的 camera.yaw = π/2），所以推板在画面里是左右推、出币口朝左。这里只加了：
//   投币口    推板上方横跨机器纵深（世界 x 方向）的一根横梁，喷嘴沿横梁来回扫；dropCoin() 在喷嘴口放一枚平躺的硬币，
//             直接落到推板顶面（第一层）上。没有会推硬币的运动学部件，所以不需要 sim.addMover()
//   小篮圈    出币口外面固定不动的小篮圈（出币口沿线的正中间）：afterStep 里看这一步新出的 'win' 事件，
//             硬币中心正好在篮圈上方掉出去的补一个 'basket'
//   轮盘      src/machines/m4/wheel.js 的 CasinoWheel（独立的 Rapier world），在 afterStep 里跟着步进；
//             抽奖流程（送球管、押注、超级阶段）在 lottery.js
import { CasinoWheel } from './wheel.js';
import { CasinoLottery } from './lottery.js';
import { makeFrame, Path, smoothPoints } from './geom.js';

const TAU = Math.PI * 2;

export class M4Ext {
  constructor(sim) {
    this.sim = sim;
    const cfg = sim.cfg;
    this.cfg = cfg;
    const R = sim.R;

    // ---------- 投币口 ----------
    this.nozzleX = this._nozzleAt(sim.time);
    this.nozzleKick = 0; // 刚出过币（给画面闪灯用，1 → 0 由画面自己衰减）
    this._spawnClear = cfg.coin.radius * 2 + 0.1;

    // ---------- 小篮圈（固定） ----------
    this.basketX = cfg.basket.x;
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

  // ---------- 投币口 ----------

  // 喷嘴此刻的 x（机器的纵深方向，画面里是远近）
  _nozzleAt(t) {
    const n = this.cfg.inlet;
    return n.xc + n.amp * Math.sin((t * TAU) / n.period);
  }

  // ---------- 送球管：小篮圈 → 轮盘的甩球口 ----------
  // 球从篮圈底下进管，沿出币槽底下的横轨往远处（−x）滚，贴着远侧的高背板爬上去，从机器上方绕到轮盘，
  // 最后顺着外圈轨道的切向钻进盖板。路径是固定的（篮圈不动）
  _buildTube() {
    const wc = this.cfg.wheel;
    const fr = this.frame;
    const W = this.wheel.layout;
    const bk = this.cfg.basket;
    const tc = wc.tube;
    const a = wc.launch.angle;
    const lr = W.track.r0 + (W.track.r1 - W.track.r0) * 0.55;
    const ly = W.apron.y1 + (lr - W.track.r0) * Math.tan(wc.track.angle) + W.ballR * 1.35;
    const end = fr.toWorld({ x: lr * Math.cos(a), y: ly, z: lr * Math.sin(a) });
    const dir = fr.dirToWorld({ x: -Math.sin(a), y: 0, z: Math.cos(a) });
    const start = { x: bk.x, y: bk.y - 0.45, z: bk.z };
    const ctrl = [
      start,
      ...tc.route,
      { x: end.x - dir.x * 1.2, y: end.y - dir.y * 1.2, z: end.z - dir.z * 1.2 },
      end,
    ];
    const points = smoothPoints(ctrl, 10);
    const path = new Path(points);
    return { start, points, path, end, dir, len: path.len };
  }

  // 一个球的完整路径（篮圈固定，所有球走同一条；Path 只读，可以共用）
  tubePath() {
    return this.tube.path;
  }

  // ---------- 接口 ----------

  dropCoin() {
    const sim = this.sim;
    const n = this.cfg.inlet;
    const x = this.nozzleX;
    const clear = this._spawnClear;
    for (const c of sim.coins) {
      if (c.state !== 'live') continue;
      const p = c.body.translation();
      if ((p.x - x) ** 2 + (p.y - n.y) ** 2 + (p.z - n.z) ** 2 < clear * clear) return null;
    }
    const rng = sim.rng;
    const j = () => 1 + (rng() * 2 - 1) * n.jitter;
    // 喷嘴扫动的速度也带一半（硬币是从一个在动的喷嘴里出来的）
    const vx = ((n.amp * TAU) / n.period) * Math.cos((sim.time * TAU) / n.period) * 0.5;
    const tilt = (rng() - 0.5) * 0.3;
    this.nozzleKick = 1;
    return sim.spawnCoin({
      x,
      y: n.y,
      z: n.z + (rng() * 2 - 1) * n.zJitter,
      vel: { x: vx, y: -n.down * j(), z: n.speed * j() },
      angvel: { x: (rng() - 0.5) * 2, y: (rng() - 0.5) * 4, z: (rng() - 0.5) * 2 },
      rot: { x: Math.sin(tilt / 2), y: 0, z: 0, w: Math.cos(tilt / 2) },
    });
  }

  beforeStep() {
    const sim = this.sim;
    this.nozzleX = this._nozzleAt(sim.time);
    this._evStart = sim.events.length;
  }

  afterStep(dt) {
    const sim = this.sim;
    // 小篮圈：这一步新出的「赢」里，中心正好在篮圈上方掉出去的硬币 → 进筐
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
    this.nozzleX = this._nozzleAt(this.sim.time);
  }

  createLottery(wheelCfg, rng) {
    this.lottery = new CasinoLottery(this, wheelCfg, rng);
    return this.lottery;
  }

  setInput(input) {
    this.input = input;
    if (this.lottery) this.lottery.setInput(input);
  }

  // 出币的火花喷在投币喷嘴口
  outletPos() {
    const n = this.cfg.inlet;
    return { x: this.nozzleX, y: n.y + 0.3, z: n.z };
  }
}

export default function simExt(sim) {
  return new M4Ext(sim);
}
