// 第五关（硬币暴雨机）的物理扩展：cfg.simExt = (sim) => createM5(sim)。不能 import three（要能在 Node 里跑）。
//
// 由四块组成（各自的说明见对应文件）：
//   rail      装在左边的进币轨（rail.js，包了一层的共用 CoinRail）：dropCoin() 往轨上放一枚立着的硬币，滚出轨口倒在推板顶上。
//             玩家用 ↑ ↓ / W S 调俯仰、Q E 调水平朝向（beforeStep 里读 input），轨道绕进币盒上的万向节转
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
import { M5Rail } from './rail.js';
import { RainLottery } from './lottery.js';

export function createM5(sim) {
  const cfg = sim.cfg;
  const R = sim.R;
  const rng = sim.rng;
  const bc = cfg.board;

  const apron = new Apron(sim, cfg);
  const board = new CatchBoard(R, bc, rng);
  const disc = new Roulette(R, cfg.disc, rng);
  const rail = new M5Rail(sim, cfg.rail);

  const ext = {
    apron,
    board,
    disc,
    rail,
    pending: [], // 接到了、储球斗还没放出来的球 { id, t }
    events: [],
    input: null,
    stats: { launched: 0, arrived: 0, discResults: 0 },
    _nextTransfer: 1,

    // 投币口：往进币轨的上端放一枚。轨口还被上一枚占着就返回 null（调用方下一步再试）
    dropCoin() {
      return rail.drop();
    },

    outletPos() {
      const p = rail.exitPos();
      p.y += 0.1;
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
      // 玩家调进币轨的角度（ui.js 的 input）：↑ / W 轨口抬高（更平、送得更远），↓ / S 轨口压低（更陡、落得更近），
      // Q 朝里（轨口往背板那边偏），E 朝外（轨口往玩家这边偏）。范围和转速见 level5.js 的 rail 段
      const inp = ext.input;
      if (inp) rail.steer((inp.down ? 1 : 0) - (inp.up ? 1 : 0), (inp.turnR ? 1 : 0) - (inp.turnL ? 1 : 0), dt);
      rail.step(dt);
    },

    afterStep(dt) {
      apron.afterStep(dt);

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

    afterLoad() {
      apron.afterLoad();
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
