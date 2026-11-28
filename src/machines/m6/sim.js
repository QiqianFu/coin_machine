// 第六关（淘金峡谷）的物理扩展：cfg.simExt = (sim) => createM6(sim)。不能 import three（要能在 Node 里跑）。
//
// 由这几块组成（各自的说明见对应文件）：
//   canyon    背板后面的峡谷沟（canyon.js）：从矿洞口一路下到推板顶上，硬币真的在上面滑
//   cannon    矿洞口平台上的淘金炮（cannon.js）：dropCoin() 往矿洞里的暗管放一枚，到炮口变成真硬币打出去。
//             玩家 ← → 转方向、↑ ↓ 抬高 / 压低（beforeStep 里读 input）；触屏按手指的左右位置定方向。
//             奖励小球（规则层的 sim.spawnBall(color, 'shelf')）、靶子全中奖的小球也从这里打出来（ballQueue）
//   wind      阵风（wind.js）：每步给空中的硬币 / 小球一个横向的力（贴着坡面的只给一点点），火箭另算
//   targets   铁皮靶（targets.js）：打倒一个 → sim.events 里放 { type: 'score', n: points.knock }（规则层加分、飘字）；
//             一轮全倒过 =「全中」→ 加 points.sweep 分 + 一个小球（红 / 蓝随机）排进淘金炮
//   train     栈桥 + 小火车（train.js）：币落进矿斗留住 → 'basket'（进筐，排一次抽奖）；车钻进隧道 → 斗里的币运进金库
//   range     火箭 + 奖品气球（rocket.js，独立的 Rapier world），抽奖机是 lottery.js 的 RocketLottery
// 金库倒币：finale.pour 的终点在右边崖壁上的矿洞口（矿槽），核心的金库在那里生成真硬币，直接落进峡谷滑下来，不用接管。
//
// ext.events（给画面 / 测试读，读完自己清空；没人读时不会无限长）：
//   { type: 'knock', i, x, y, z } / { type: 'sweep' }   靶子
//   { type: 'hopper', car, ... } / { type: 'cart', vaulted }   进筐 / 进隧道收走
//   { type: 'trainOut' | 'trainStop' | 'trainGo' }      火车出隧道 / 进站 / 开车
//   { type: 'launch' | 'ignite' | 'pop', ... }           火箭（pop 的结算在 lottery.js）
import { Canyon } from './canyon.js';
import { GoldCannon } from './cannon.js';
import { Wind } from './wind.js';
import { Targets } from './targets.js';
import { Train } from './train.js';
import { RocketRange } from './rocket.js';
import { RocketLottery } from './lottery.js';

export function createM6(sim) {
  const cfg = sim.cfg;
  const rng = sim.rng;

  const canyon = new Canyon(sim, cfg);
  const cannon = new GoldCannon(sim, cfg.cannon, canyon);
  const wind = new Wind(cfg.wind, rng);
  const targets = new Targets(sim, cfg.targets, canyon, cannon);
  const train = new Train(sim, cfg.train, canyon);
  const range = new RocketRange(sim.R, cfg.rockets, rng, wind);

  const ballQueue = [];
  const spawnBall = sim.spawnBall.bind(sim);
  sim.spawnBall = (color = 'red', where = 'shelf') => {
    if (where !== 'shelf') return spawnBall(color, where);
    ballQueue.push(color);
    return null;
  };

  const ext = {
    canyon,
    slope: canyon, // 和第五关同名（老脚本用）
    cannon,
    rail: cannon,
    wind,
    targets,
    train,
    range,
    ballQueue,
    events: [],
    input: null,
    touchAim: false, // 画面在触屏设备上设成 true：指针的左右位置定炮口方向
    stats: { knocks: 0, sweeps: 0, sweepBalls: 0 },

    dropCoin() {
      return cannon.drop('coin');
    },

    outletPos() {
      const p = cannon.exitPos();
      p.y += 0.2;
      return p;
    },

    setInput(input) {
      ext.input = input;
    },

    beforeStep(dt) {
      range.events.length = 0;
      const inp = ext.input;
      if (inp) {
        // ↑ / W 抬高（俯角变小），↓ / S 压低；← / A 往左，→ / D 往右（Q / E 也认，和第五关一样）
        const dp = (inp.down ? 1 : 0) - (inp.up ? 1 : 0);
        const dy = (inp.right || inp.turnR ? 1 : 0) - (inp.left || inp.turnL ? 1 : 0);
        cannon.steer(dp, dy, dt);
        if (ext.touchAim && inp.active && !dy) cannon.aimTouch(inp.x, dt);
      }
      while (ballQueue.length && cannon.drop('ball', ballQueue[0])) ballQueue.shift();
      cannon.step(dt);
      train.beforeStep(dt);
      targets.beforeStep(dt);
      wind.step(dt);
      // 风：空中的硬币 / 小球受 w，贴着坡面的受 w × groundK，矿斗里的不受
      const w = wind.w;
      if (w !== 0) {
        const gk = cfg.wind.groundK;
        for (const c of sim.coins) {
          if (c.state !== 'live' || !c.feed || c.hopper) continue;
          const k = c.ground ? gk : 1;
          const m = c.mass;
          c.body.applyImpulse({ x: w * k * m * dt, y: 0, z: 0 }, true);
        }
      }
    },

    afterStep(dt) {
      targets.afterStep(dt);
      for (const e of targets.events) {
        ext.events.push(e);
        if (e.type === 'knock') {
          ext.stats.knocks++;
          sim.events.push({ type: 'score', n: cfg.targets.points.knock, source: 'target', label: `打中！+${cfg.targets.points.knock}分`, x: e.x, y: e.y, z: e.z });
        } else if (e.type === 'sweep') {
          ext.stats.sweeps++;
          const color = rng() < 0.5 ? 'red' : 'blue';
          ballQueue.push(color);
          ext.stats.sweepBalls++;
          sim.events.push({ type: 'score', n: cfg.targets.points.sweep, source: 'target', label: `全中！+${cfg.targets.points.sweep}分 +${color === 'red' ? '红球' : '蓝球'}`, x: e.x, y: e.y + 0.6, z: e.z, sweep: true, color });
          ext.events.push({ type: 'sweepBall', color });
        }
      }
      targets.events.length = 0;
      train.afterStep(dt);
      for (const e of train.events) ext.events.push(e);
      train.events.length = 0;
      // 矿斗里的、搭在车上的（车停站时）不算「坡上卡住」
      canyon.afterStep(dt, (c) => !!c.hopper || train.onTrain(c.body.translation()));
      range.step(dt);
      for (const e of range.events) if (e.type !== 'pop') ext.events.push(e);
      if (ext.events.length > 2000) ext.events.splice(0, ext.events.length - 500);
    },

    // 这枚硬币此刻在峡谷里（scripts/sim-test.mjs 用：峡谷里的币在后挡板后面，不算异常位置）
    onTerrain(c) {
      return canyon.onSlope(c.body.translation());
    },

    afterLoad() {},

    createLottery: null,
  };
  ext.createLottery = (wheelCfg, lrng) => new RocketLottery(wheelCfg, lrng, ext, cfg);
  return ext;
}
