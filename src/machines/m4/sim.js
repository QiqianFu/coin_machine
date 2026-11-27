// 第四关「横推轮盘机」的物理扩展（cfg.simExt）。不 import three，能在 Node 里无头跑。
// 接口说明见 src/machines/README.md；尺寸都在 src/levels/level4.js。
//
// 推币机本体（推板 + 梯形台面 + 两腰漏币 + 出币口）完全是核心的，这一关只是把相机放到机器 +x 那一侧的高处往下看
// （level4.js 的 camera），所以推板在画面里是左右推、出币口朝左。这里只加了：
//   进币轨    共用的 CoinRail（machines/common/coinRail.js）：一条顺着世界 +z 斜下来的轨，从背板后面伸到第一层上方，
//             硬币立着滚出来、倒在推板顶面上；整条轨沿 x 正弦来回滑（rail.offset.x），把硬币铺开。
//             轨上的硬币是「摆」的，没有会推硬币的运动学部件，所以不需要 sim.addMover()
//   小篮圈    出币口外面固定不动的小篮圈（出币口沿线的正中间）：afterStep 里看这一步新出的 'win' 事件，
//             硬币中心正好从篮圈中间掉下去的补一个 'basket'
//   轮盘      src/machines/m4/wheel.js 的 CasinoWheel（独立的 Rapier world），在 afterStep 里跟着步进；
//             抽奖流程（送球管、超级阶段）在 lottery.js
//   出球槽    接管核心的 sim.spawnBall(color, 'shelf')（规则层发奖励小球时调它）：小球先从电机箱上对应颜色的玻璃罐里
//             沿着槽「摆」下来（chuteBalls，给画面画），到槽口才变成真的小球掉到第一层上。开局的 'bed' 不管
import { CasinoWheel } from './wheel.js';
import { CasinoLottery } from './lottery.js';
import { makeFrame, Path, smoothPoints } from './geom.js';
import { CoinRail } from '../common/coinRail.js';

const TAU = Math.PI * 2;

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

    // ---------- 出球槽 ----------
    this.chutes = this._buildChutes();
    this.chuteBalls = []; // 槽里正在滚的小球 { color, path, s, v, x, y, z, spin }
    this.chuteKick = { red: 0, blue: 0 }; // 刚从槽口掉出一个（给画面闪灯，1 → 0 由画面衰减）
    const spawnBall = sim.spawnBall.bind(sim);
    sim.spawnBall = (color = 'red', where = 'shelf') => {
      if (where !== 'shelf' || !this.chutes[color]) return spawnBall(color, where);
      this._feedChute(color);
      return null;
    };

    // ---------- 轮盘 ----------
    const wc = cfg.wheel;
    this.frame = makeFrame(wc.frame);
    this.wheel = new CasinoWheel(R, wc, sim.rng);
    this.wheel.setHz(Math.round(1 / sim.dt));
    this.tube = this._buildTube();
    this.lottery = null;
  }

  // ---------- 进币轨 ----------

  // 整条轨此刻的 x（机器的宽度方向，画面里是上下）
  _railAt(t) {
    const r = this.cfg.rail;
    return r.xc + r.amp * Math.sin((t * TAU) / r.period);
  }

  // 轨此刻沿 x 滑动的速度
  _railVel(t) {
    const r = this.cfg.rail;
    return ((r.amp * TAU) / r.period) * Math.cos((t * TAU) / r.period);
  }

  // ---------- 送球管：画面外的储球处 → 轮盘的甩球口 ----------
  // 球从右上方画面外的高处下来，沿着盘的右沿斜着越过灯箱圈、钻过玻璃盖板，最后顺着外圈轨道的切向甩出去。
  // 全程往下走。路径是固定的，控制点在盘的局部坐标里给（level4.js 的 wheel.tube.route），这里换算到世界坐标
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
    const ctrl = [...tc.route.map((p) => fr.toWorld(p)), fr.toWorld(preL), fr.toWorld(endL)];
    // 管子必须全程往下（最后一段切向直线是平的）：哪一段往上走了直接报错
    for (let i = 1; i < ctrl.length; i++) {
      if (ctrl[i].y > ctrl[i - 1].y + 1e-6) throw new Error(`送球管第 ${i} 段往上走了（${ctrl[i - 1].y.toFixed(2)} → ${ctrl[i].y.toFixed(2)}）`);
    }
    const points = smoothPoints(ctrl, 10);
    const path = new Path(points);
    const posts = (tc.posts || []).map((i) => ctrl[i]);
    return { start: ctrl[0], ctrl, points, path, posts, end: ctrl[ctrl.length - 1], dir: fr.dirToWorld(tan), len: path.len };
  }

  // 一个球的完整路径（所有球走同一条；Path 只读，可以共用）
  tubePath() {
    return this.tube.path;
  }

  // ---------- 出球槽：玻璃罐 → 槽口 ----------
  // 每条槽：从罐底出来，先往下拐一点，再一路斜着越过背板的矮墙到槽口。全程往下走
  _buildChutes() {
    const cc = this.cfg.chutes;
    const out = {};
    for (const color of ['red', 'blue']) {
      const c = cc[color];
      if (!c) continue;
      const j = c.jar;
      const m = c.mouth;
      const y0 = j.y - cc.jarR * 0.55; // 罐底的出口
      const ctrl = [
        { x: j.x, y: y0, z: j.z },
        { x: j.x, y: y0 - 0.35, z: j.z + 0.55 },
        { x: (j.x * 2 + m.x) / 3, y: y0 - 0.35 - (y0 - 0.35 - m.y) * 0.4, z: j.z + 0.55 + (m.z - j.z - 0.55) * 0.4 },
        { x: m.x, y: m.y, z: m.z },
      ];
      const points = smoothPoints(ctrl, 10);
      for (let i = 1; i < points.length; i++) {
        if (points[i].y > points[i - 1].y + 1e-6) throw new Error(`出球槽（${color}）往上走了`);
      }
      const path = new Path(points);
      out[color] = { color, jar: j, mouth: m, points, path, len: path.len };
    }
    return out;
  }

  // 规则层要往第一层放一个这种颜色的小球：先从罐里放进槽
  _feedChute(color) {
    const ch = this.chutes[color];
    const b = { color, path: ch.path, s: 0, v: 0.5, x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 1, spin: 0 };
    ch.path.at(0, b);
    this.chuteBalls.push(b);
  }

  // 槽里的球往下滚；同一条槽里前后至少隔一个球；到了槽口、口上没被别的球占着就变成真的小球
  _stepChutes(dt) {
    const cc = this.cfg.chutes;
    const sim = this.sim;
    const r = this.cfg.ball.radius;
    const gap = r * 2 + 0.06;
    const lead = { red: Infinity, blue: Infinity };
    for (let i = 0; i < this.chuteBalls.length; i++) {
      const b = this.chuteBalls[i];
      const lim = Math.min(b.path.len, lead[b.color]);
      b.v = Math.min(cc.speed, b.v + 12 * dt);
      let s = b.s + b.v * dt;
      if (s >= lim) {
        s = Math.max(b.s, lim); // 前面的球还没让开：停在原地（还在罐口里）等着
        b.v = 0;
      }
      b.spin += (s - b.s) / r;
      b.s = s;
      b.path.at(s, b);
      lead[b.color] = s - gap;
    }
    for (let i = 0; i < this.chuteBalls.length; i++) {
      const b = this.chuteBalls[i];
      if (b.s < b.path.len - 1e-6) continue;
      const m = this.chutes[b.color].mouth;
      if (!this._mouthFree(m, r)) continue;
      const x = m.x + (sim.rng() * 2 - 1) * cc.spread;
      sim.spawnCoin({ x, y: m.y, z: m.z, type: b.color, vel: { x: 0, y: -0.5, z: cc.exitSpeed } });
      this.chuteKick[b.color] = 1;
      this.chuteBalls.splice(i, 1);
      i--;
    }
  }

  // 槽口附近有没有别的硬币 / 小球（刚放出去的还没掉远）
  _mouthFree(m, r) {
    const lim = r * 2 + 0.1;
    for (const c of this.sim.coins) {
      if (c.state !== 'live' || !c.body) continue;
      const p = c.body.translation();
      if (Math.abs(p.x - m.x) < lim && Math.abs(p.y - m.y) < lim && Math.abs(p.z - m.z) < lim) return false;
    }
    return true;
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
    if (this.chuteBalls.length) this._stepChutes(dt);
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
