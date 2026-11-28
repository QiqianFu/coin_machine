// 第五关（硬币暴雨机）的物理扩展：cfg.simExt = (sim) => createM5(sim)。不能 import three（要能在 Node 里跑）。
//
// 由五块组成（各自的说明见对应文件）：
//   slope     背板后面的冰沟（snow.js 的 SnowSlope）：从山顶一路下到推板顶上，硬币真的在上面滑
//   cannon    山顶的雪炮（snow.js 的 SnowCannon）：dropCoin() 往山体里的暗管放一枚，到炮口变成真硬币打到坡上。
//             玩家用 ↑ ↓ / W S 调俯仰、Q E 调左右（beforeStep 里读 input）。ext.rail 是它的别名（老脚本用这个名字）。
//             奖励小球也从雪炮里出来（接管 sim.spawnBall(color, 'shelf')）
//   apron     推板前端带 3 个洞的斜坡（apron.js）：硬币掉进洞 → sim.events 里放 'basket'
//   board     左翼的接币板（board.js，独立 world）：硬币雨 + 玩家用方向键操控的篮子
//   disc      右翼的大奖盘（src/roulette.js 的 Roulette，只有一层，独立 world）
// 接到的球不「运」过去：篮子把它就地收走，隔 transfer.delay 秒，大奖盘上方的储球斗放出一个球（disc.enqueue()），
// 顺着盘自己的进球管往下滚进盘里。pending 里是「接到了、储球斗还没放」的那几个。
//
// 板面局部坐标 ↔ 世界坐标：world = origin + x·U + y·Y，U = (cos yaw, 0, −sin yaw)（绕 y 转 yaw，和 three.js 的 rotation.y 一致）。
//
// ext.events（给 lottery.js 读，读完清空）：board 的事件原样转过来，另外有
//   { type: 'ballLaunch', id }            接到了球（篮子收走）
//   { type: 'ballArrive', id }            储球斗把球放进了进球管
//   { type: 'discResult', index, x, y, z } 圆盘上的球落进了第 index 个洞
//   { type: 'discRelease' } / { type: 'discEnter' }   进球管的闸门放行 / 球甩进盘里（只播音效用）
import { Apron } from './apron.js';
import { CatchBoard } from './board.js';
import { Roulette } from '../../roulette.js';
import { SnowSlope, SnowCannon } from './snow.js';
import { RainLottery } from './lottery.js';

export function createM5(sim) {
  const cfg = sim.cfg;
  const R = sim.R;
  const rng = sim.rng;
  const bc = cfg.board;

  const apron = new Apron(sim, cfg);
  const board = new CatchBoard(R, bc, rng);
  const disc = new Roulette(R, cfg.disc, rng);
  const slope = new SnowSlope(sim, cfg);
  const cannon = new SnowCannon(sim, cfg.snow.cannon, slope);
  const rail = cannon;
  // 奖励的小球（规则层调 sim.spawnBall(color, 'shelf')）不再凭空出现在推板上方，而是从雪炮里打出来、顺着冰沟滚下来。
  // 开局铺在台面上的（'bed'）不管。炮口的暗管被占着时排队（_ballQueue），下一步再试
  const ballQueue = [];
  const spawnBall = sim.spawnBall.bind(sim);
  sim.spawnBall = (color = 'red', where = 'shelf') => {
    if (where !== 'shelf') return spawnBall(color, where);
    ballQueue.push(color);
    return null;
  };

  const ext = {
    apron,
    board,
    disc,
    rail,
    slope,
    cannon,
    ballQueue,
    vaultQueue: 0, // 金库倒出来、在山体里排队等着进雪炮暗管的枚数
    _vaultSeen: 0,
    pending: [], // 接到了、储球斗还没放出来的球 { id, t }
    events: [],
    input: null,
    stats: { launched: 0, arrived: 0, discResults: 0 },
    _nextTransfer: 1,

    // 投币口：往雪炮的暗管里放一枚。暗管入口还被上一枚占着就返回 null（调用方下一步再试）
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

    // 接到球：登记一个，delay 秒后储球斗放球（调试入口也用它：__game.debugSpin('super') 直接放一个）
    launchBall(delay = cfg.transfer.delay) {
      const id = ext._nextTransfer++;
      ext.pending.push({ id, t: delay });
      ext.events.push({ type: 'ballLaunch', id });
      ext.stats.launched++;
      return id;
    },

    beforeStep(dt) {
      apron.beforeStep(dt);
      // 玩家调雪炮（ui.js 的 input）：↑ / W 炮口抬高（打得远），↓ / S 压低（打得近），Q 往左转，E 往右转。
      // 范围和转速见 level5.js 的 snow.cannon 段
      const inp = ext.input;
      // 不按 Q / E 时雪炮自己左右摆（swing），按住时接管方向，见 snow.js 的 SnowCannon.steer
      cannon.steer(inp ? (inp.down ? 1 : 0) - (inp.up ? 1 : 0) : 0, inp ? (inp.turnR ? 1 : 0) - (inp.turnL ? 1 : 0) : 0, dt);
      ext._catchVault();
      while (ballQueue.length && cannon.drop('ball', ballQueue[0])) ballQueue.shift();
      while (ext.vaultQueue > 0 && cannon.drop('coin', null, 'vault')) ext.vaultQueue--;
      cannon.step(dt);
    },

    // 金库倒币：出币管（看不见，在山体里）的终点在冰壁后面的山体里，核心的金库在那里生成真硬币；
    // 这里下一步把它们删掉、排进雪炮的暗管，从炮口打出来（金库自己的计数照旧，算「到台面」；打出去的币 src 还是 'vault'）
    _catchVault() {
      const v = sim.vault;
      if (!v || v.stats.spawned === ext._vaultSeen) return;
      ext._vaultSeen = v.stats.spawned;
      const d = v.dropPos;
      for (let i = sim.coins.length - 1; i >= 0; i--) {
        const c = sim.coins[i];
        if (c.src !== 'vault') continue;
        const p = c.body.translation();
        if (Math.hypot(p.x - d.x, p.y - d.y, p.z - d.z) > 1.5) continue;
        sim.removeCoin(c);
        ext.vaultQueue++;
      }
    },

    afterStep(dt) {
      apron.afterStep(dt);
      slope.afterStep(dt);

      // 接币板
      board.setControl(ext.input, sim.time);
      board.step(dt);
      for (const e of board.events) {
        ext.events.push(e);
        if (e.type === 'catch' && e.kind === 'ball') ext.launchBall();
      }
      board.events.length = 0;

      // 储球斗放球
      for (let i = ext.pending.length - 1; i >= 0; i--) {
        const b = ext.pending[i];
        b.t -= dt;
        if (b.t > 0) continue;
        ext.pending.splice(i, 1);
        disc.enqueue();
        ext.stats.arrived++;
        ext.events.push({ type: 'ballArrive', id: b.id });
      }

      // 圆盘
      disc.step(dt);
      for (const e of disc.events) {
        if (e.type === 'result') {
          ext.stats.discResults++;
          ext.events.push({ type: 'discResult', index: e.index, x: e.x, y: e.y, z: e.z });
        } else if (e.type === 'release') ext.events.push({ type: 'discRelease' });
        else if (e.type === 'enter') ext.events.push({ type: 'discEnter' });
      }
      disc.events.length = 0;

      // 没人读事件（只跑物理的脚本）时不让它无限长
      if (ext.events.length > 2000) ext.events.splice(0, ext.events.length - 500);
    },

    // 这枚硬币此刻在冰沟上（scripts/sim-test.mjs 用：坡上正在滑的币在后挡板后面，不算异常位置）
    onTerrain(c) {
      return slope.onSlope(c.body.translation());
    },

    afterLoad() {
      apron.afterLoad();
      ext.vaultQueue = 0;
      ext._vaultSeen = sim.vault ? sim.vault.stats.spawned : 0;
    },

    // 圆盘这边还有没结算完的球（等着放的 + 管里和盘上的）
    get discBusy() {
      return ext.pending.length > 0 || disc.busy;
    },

    createLottery: null, // 下面赋值（要用到 ext 本身）
  };
  ext.createLottery = (wheelCfg, lrng) => new RainLottery(wheelCfg, lrng, ext, cfg);
  return ext;
}
