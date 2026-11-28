// 第四关「藏宝岛」的物理扩展（cfg.simExt）。不 import three，能在 Node 里无头跑。
// 接口说明见 src/machines/README.md；尺寸都在 src/levels/level4.js。
//
// 推币机本体（推板 + 梯形台面 + 两腰漏币 + 出币口）完全是核心的，这一关只是把相机放到机器 +x 那一侧的高处往下看
// （level4.js 的 camera），所以推板在画面里是左右推、出币口朝左。这里加了：
//   山        推板上游（背板后面）的一座岩山（mountain.js，独立的 Rapier world）：投的币从山顶洞口里那段左右摆的
//             木滑槽滚出来，顺着山坡上的沟真的滑下来，滑过悬崖边的石唇时交给核心世界，落到第一层上。
//             金库出币管的出口也在山顶：核心的 spawnCoin 包了一层，出口在山的区域里（z < 背板 − 0.3）生成的普通硬币
//             改到山的世界里生成，一样顺着沟滑下来。山上没有会推硬币的运动学部件，不需要 sim.addMover()
//   小篮子    出币口外面固定不动的实体小篮子（common/hoopBasket.js：篮圈 + 网兜都是固定刚体），
//             afterStep 里看哪枚硬币真的落进了网兜 → 'basket'，过一会儿收走
//   轮盘      src/machines/m4/wheel.js 的 CasinoWheel（独立的 Rapier world），在 afterStep 里跟着步进；
//             抽奖流程（送球管、超级阶段）在 lottery.js
//   出球槽    接管核心的 sim.spawnBall(color, 'shelf')（规则层发奖励小球时调它）：小球先从电机箱上对应颜色的玻璃罐里
//             沿着槽「摆」下来（chuteBalls，给画面画），到槽口才变成真的小球掉到第一层上。开局的 'bed' 不管
import { CasinoWheel } from './wheel.js';
import { CasinoLottery } from './lottery.js';
import { makeFrame, Path, smoothPoints } from './geom.js';
import { Mountain } from './mountain.js';
import { HoopBasket } from '../common/hoopBasket.js';

const TAU = Math.PI * 2;

export class M4Ext {
  constructor(sim) {
    this.sim = sim;
    const cfg = sim.cfg;
    this.cfg = cfg;
    const R = sim.R;

    // ---------- 山：投币口 + 山坡（独立的物理世界） ----------
    // 金库倒币的出口在山顶：核心的 spawnCoin 包一层，山的区域里生成的普通硬币放进山的世界。
    // 山上的硬币滑过石唇时用核心原本的 spawnCoin 生成到核心世界里（mountain.coreSpawn）
    const coreSpawn = sim.spawnCoin.bind(sim);
    this.mountain = new Mountain(sim, cfg.mountain);
    this.mountain.coreSpawn = coreSpawn;
    const inMountain = cfg.geo.backWallZ - 0.3;
    sim.spawnCoin = (o) => {
      const isBall = o.ball ?? (o.type === 'red' || o.type === 'blue');
      if (!isBall && o.z < inMountain) return this.mountain.spawn(o);
      return coreSpawn(o);
    };
    this.railKick = 0; // 刚有硬币滚出槽口（给画面闪灯用，1 → 0 由画面自己衰减）

    // ---------- 小篮子（固定刚体） ----------
    this.hoop = new HoopBasket(sim, cfg.basket);
    this.basket = this.hoop.geo; // 篮子的几何（画面读）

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

  // ---------- 出球槽：朗姆酒桶 → 竹槽 → 槽口 ----------
  // 每条槽：从桶底出来，经过 via 的控制点（越过推板两侧的直墙）到槽口。全程往下走
  _buildChutes() {
    const cc = this.cfg.chutes;
    const out = {};
    for (const color of ['red', 'blue']) {
      const c = cc[color];
      if (!c) continue;
      const j = c.jar;
      const m = c.mouth;
      const y0 = j.y - cc.jarR * 0.55; // 罐底的出口
      // 写了 via（中间的控制点）就按它走：酒桶在推币机两侧的岩坡上，竹槽要先越过侧墙再伸到第一层上方
      const ctrl = c.via
        ? [{ x: j.x, y: y0, z: j.z }, ...c.via, { x: m.x, y: m.y, z: m.z }]
        : [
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
    // 金球（终极大奖的第三种球）没有自己的罐子：借红球那条槽滚下来（cc.goldVia 可以改成 'blue'）
    const via = cc.goldVia || 'red';
    if (out[via]) out.gold = { ...out[via], color: 'gold', lane: via };
    return out;
  }

  // 规则层要往第一层放一个这种颜色的小球：先从罐里放进槽
  _feedChute(color) {
    const ch = this.chutes[color];
    // lane：走哪条槽（金球借红球的槽，同一条槽里的球要排队）
    const b = { color, lane: ch.lane || color, path: ch.path, s: 0, v: 0.5, x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 1, spin: 0 };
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
      const lim = Math.min(b.path.len, lead[b.lane]);
      b.v = Math.min(cc.speed, b.v + 12 * dt);
      let s = b.s + b.v * dt;
      if (s >= lim) {
        s = Math.max(b.s, lim); // 前面的球还没让开：停在原地（还在罐口里）等着
        b.v = 0;
      }
      b.spin += (s - b.s) / r;
      b.s = s;
      b.path.at(s, b);
      lead[b.lane] = s - gap;
    }
    for (let i = 0; i < this.chuteBalls.length; i++) {
      const b = this.chuteBalls[i];
      if (b.s < b.path.len - 1e-6) continue;
      const m = this.chutes[b.color].mouth;
      if (!this._mouthFree(m, r)) continue;
      const x = m.x + (sim.rng() * 2 - 1) * cc.spread;
      sim.spawnCoin({ x, y: m.y, z: m.z, type: b.color, ball: true, vel: { x: 0, y: -0.5, z: cc.exitSpeed } });
      this.chuteKick[b.lane] = 1;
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

  // 投币：往山顶洞口里那段木滑槽的上端放一枚（返回的是槽里的「乘客」，滚出槽口变成山上的真硬币，
  // 滑过石唇才变成核心世界里的硬币）；槽口被上一枚占着返回 null
  dropCoin() {
    const r = this.mountain.drop();
    // scripts/sim-test.mjs 会读刚投出来的硬币的位置查「出生点出界」：乘客在山顶的洞里（机器的封顶高度以上），
    // 假刚体报石唇正中（硬币最后进到推币机里的地方）
    if (r) {
      const lip = this.cfg.mountain.lip;
      const p = { x: 0, y: lip.y + 0.1, z: lip.z };
      r.body = { ...r.body, translation: () => p };
    }
    return r;
  }

  beforeStep(dt) {
    if (this.chuteBalls.length) this._stepChutes(dt);
  }

  // 进筐的硬币数
  get baskets() {
    return this.hoop.count;
  }

  afterStep(dt) {
    // 山：摆滑槽、槽里的硬币往下走、山的世界走一步、滑过石唇的交给核心世界（这一步生成的硬币下一步才参与核心的物理）
    const m = this.mountain;
    m.step(dt);
    if (m.kick > 0) {
      this.railKick = 1;
      m.kick = 0;
    }
    // 小篮子：真的落进网兜的硬币 → 'basket'，过一会儿收走；卡在篮圈上的兜底轻推
    this.hoop.step(dt);
    this.wheel.step(dt);
  }

  createLottery(wheelCfg, rng) {
    this.lottery = new CasinoLottery(this, wheelCfg, rng);
    return this.lottery;
  }

  // 出币的火花喷在山顶的槽口
  outletPos() {
    return this.mountain.spoutTip();
  }
}

export default function simExt(sim) {
  return new M4Ext(sim);
}
