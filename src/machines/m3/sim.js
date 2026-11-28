// 第三关的物理扩展（cfg.simExt）：游乐园的两条滑梯（slides.js）、出币槽里的实体小篮子（common/hoopBasket.js）、摩天轮（disc.js）。
// 不 import three，能在 Node 里无头跑。接口说明见 src/machines/README.md。
//
// 硬币从哪里来（都从设施顶上的售票亭出来、顺着滑梯真的滑下来，不会凭空出现在台面上）：
//   玩家投币 / 奖励出币 / 狂热连射   sim.dropCoin() → 左或右售票亭（玩家用 ← → 选，不选就轮流）
//   金库倒币                         金库出币管的出口在右边售票亭里：核心的金库刚在那里生成真硬币，下一步就被收进
//                                    右边售票亭排队，顺右边的滑梯下来（src 仍是 'vault'）
//   金币雨（摩天轮的奖励）           左右售票亭轮流排队
//   奖励小球（sim.spawnBall(色, 'shelf')）  接管核心的 spawnBall：左右轮流排进售票亭，顺滑梯滚下来（开局的 'bed' 不管）
//
// 对外（sim.ext 上能读的）：
//   disc          摩天轮的物理（Disc）
//   slides        两条滑梯（Slides：lanes[0 左, 1 右].geo / queue，coins = 滑道上的硬币和小球）
//   basket        出币槽里的实体小篮子的几何（common/hoopBasket.js 的 basketGeometry：x / y / z 是篮圈中心）
//   hoop          篮子本身（HoopBasket：碰撞体、进筐判定、收走；count = 进筐数，nudges = 兜底次数）
//   lastPort      最近一次出币的那条滑梯 { side: -1 | 1, x, y, z, t }（x / y / z 是滑梯出口）
//   lottery       规则层创建的抽奖机（createLottery 之后才有）
//   side          下一枚从哪边出：玩家按住方向键 / 指针在左半边就走左边，否则左右轮流
import { Disc } from './disc.js';
import { DiscLottery } from './lottery.js';
import { Slides } from './slides.js';
import { HoopBasket } from '../common/hoopBasket.js';

export function createM3(sim) {
  const cfg = sim.cfg.m3;
  const disc = new Disc(sim.R, cfg.disc, sim.rng);
  disc.setHz(1 / sim.dt);
  // 出币槽里的小篮子：固定刚体（篮圈 + 网兜），硬币真的掉进网兜里才算进筐
  const hoop = new HoopBasket(sim, cfg.basket);
  const slides = new Slides(sim, cfg.slides);

  // 奖励小球：接管核心的 spawnBall('shelf')，改从售票亭排队顺滑梯滚下来
  let ballAlt = 1;
  const spawnBall0 = sim.spawnBall.bind(sim);
  sim.spawnBall = (color = 'red', where = 'shelf') => {
    if (where !== 'shelf') return spawnBall0(color, where);
    ballAlt = -ballAlt;
    slides.enqueue(ballAlt, { kind: 'ball', type: color, src: 'ball' });
    return null;
  };

  const ext = {
    disc,
    slides,
    _vaultSeen: 0,
    basket: hoop.geo,
    hoop,
    lastPort: null,
    lottery: null,
    side: 1,
    _alt: 1,
    _input: null,

    // 投币口：两条轨之一。玩家有方向偏好就只用那一条（轨口被占着就返回 null 等下一步）；没有就轮流，一条被占就用另一条
    dropCoin() {
      const want = this._wantSide();
      const sides = want ? [want] : [this._alt, -this._alt];
      for (const s of sides) {
        const c = this._feed(s);
        if (c) {
          if (!want) this._alt = -s;
          return c;
        }
      }
      return null;
    },

    _wantSide() {
      const inp = this._input;
      if (!inp) return 0;
      if (inp.left && !inp.right) return -1;
      if (inp.right && !inp.left) return 1;
      if (inp.active && Math.abs(inp.x) > 0.12) return inp.x < 0 ? -1 : 1;
      return 0;
    },

    // 往 s 那一侧的售票亭里放一枚。返回「乘客」：滑道上的硬币还不是核心世界里的真硬币，
    // 规则层会在它上面写 src，滑出滑梯时带到真硬币上。核心的脚本（sim-test 等）会读它的 body / radius / state，
    // 按「刚生成的硬币」对待：滑出之前报滑梯出口的位置（真硬币就是在那里进核心世界的），滑出之后转给真硬币
    _feed(s) {
      const item = { kind: 'coin', type: 'gold', src: undefined, coin: null };
      const rec = slides.tryDrop(s, item);
      if (!rec) return null;
      const e = slides.lane(s).geo.end.p;
      const r = {
        kind: 'rider',
        side: s,
        radius: sim.cfg.coin.radius,
        planar: false,
        value: 1,
        get src() {
          return item.src;
        },
        set src(v) {
          item.src = v;
          if (item.coin) item.coin.src = v;
        },
        get state() {
          return item.coin ? item.coin.state : 'live';
        },
        body: {
          translation: () => (item.coin ? item.coin.body.translation() : { x: e.x, y: e.y, z: e.z }),
          linvel: () => (item.coin ? item.coin.body.linvel() : rec.body.linvel()),
          rotation: () => (item.coin ? item.coin.body.rotation() : rec.body.rotation()),
          isSleeping: () => false,
        },
      };
      this.lastPort = { side: s, x: e.x, y: e.y, z: e.z, t: sim.time };
      return r;
    },

    // 金库：出币管在右边售票亭里生成的真硬币，下一步收进售票亭排队（金库自己的计数照旧，算「到台面」）
    _catchVault() {
      const v = sim.vault;
      if (!v || v.stats.spawned === this._vaultSeen) return;
      this._vaultSeen = v.stats.spawned;
      const d = v.dropPos;
      for (let i = sim.coins.length - 1; i >= 0; i--) {
        const c = sim.coins[i];
        if (c.src !== 'vault' || c.slid) continue;
        const p = c.body.translation();
        if (Math.hypot(p.x - d.x, p.y - d.y, p.z - d.z) > 1.5) continue;
        sim.removeCoin(c);
        slides.enqueue(cfg.vaultSide, { kind: 'coin', type: 'gold', src: 'vault', vault: true });
      }
    },

    // 金币雨：左右售票亭轮流排
    rain() {
      this._rainAlt = -(this._rainAlt || 1);
      slides.enqueue(this._rainAlt, { kind: 'coin', type: 'gold', src: 'rain' });
    },

    setInput(input) {
      this._input = input;
      const w = this._wantSide();
      this.side = w || this._alt;
    },

    beforeStep(dt) {
      this._catchVault();
      // 滑梯在自己的世界里走；滑出出口的硬币这一步就进核心世界（在核心 world.step 之前生成，接着就被一起算）
      slides.step(dt);
    },

    afterLoad() {
      slides.clear();
      this._vaultSeen = sim.vault ? sim.vault.stats.spawned : 0;
    },

    afterStep(dt) {
      // 星轮和硬币互不影响，跟着主模拟一起走
      disc.step(dt);
      // 小篮子：掉进网兜的硬币发 'basket'、过一会儿收走；卡在篮圈上的兜底轻推
      hoop.step(dt);
    },

    createLottery(wheelCfg, rng) {
      this.lottery = new DiscLottery(disc, wheelCfg, sim, rng);
      return this.lottery;
    },

    // 出币火花喷在最近出币的那条轨的轨口
    outletPos() {
      const p = this.lastPort;
      if (!p) return slides.lane(1).geo.end.p;
      return { x: p.x, y: p.y, z: p.z };
    },
  };
  return ext;
}
