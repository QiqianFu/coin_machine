// 第五关（硬币暴雨机）的物理扩展：cfg.simExt = (sim) => createM5(sim)。不能 import three（要能在 Node 里跑）。
//
// 由四块组成（各自的说明见对应文件）：
//   inlet     投币喷嘴：悬在推板后上方左右扫，dropCoin() 在喷嘴口放一枚平躺的硬币，落到推板顶上
//   apron     推板前端带 3 个洞的斜坡（apron.js）：硬币掉进洞 → sim.events 里放 'basket'
//   board     左边的接币板（board.js，独立 world）：硬币雨 + 玩家操控的篮子
//   disc      右边的悬空圆盘（src/roulette.js 的 Roulette，只有一层，独立 world）
// 外加 transfers：接到的球沿一根悬空管道「摆」过去（不是真算的，管子真算的话容易卡、也看不出区别），
// 到了圆盘的进球管口就交给 disc.enqueue()。
//
// 板面局部坐标 ↔ 世界坐标：world = origin + x·U + y·Y，U = (cos yaw, 0, −sin yaw)（绕 y 转 yaw，和 three.js 的 rotation.y 一致）。
//
// ext.events（给 lottery.js 读，读完清空）：board 的事件原样转过来，另外有
//   { type: 'ballLaunch', id }            接到的球进了悬空管道
//   { type: 'ballArrive', id }            球到了圆盘的进球管口
//   { type: 'discResult', index, x, y, z } 圆盘上的球落进了第 index 个洞
//   { type: 'discRelease' } / { type: 'discEnter' }   进球管的闸门放行 / 球甩进盘里（只播音效用）
import { Apron } from './apron.js';
import { CatchBoard } from './board.js';
import { Roulette } from '../../roulette.js';
import { boardToWorld, buildRoutes } from './geom.js';
import { RainLottery } from './lottery.js';

export function createM5(sim) {
  const cfg = sim.cfg;
  const R = sim.R;
  const rng = sim.rng;
  const inl = cfg.inlet;
  const bc = cfg.board;

  const apron = new Apron(sim, cfg);
  const board = new CatchBoard(R, bc, rng);
  const disc = new Roulette(R, cfg.disc, rng);
  const routes = buildRoutes(cfg, disc);

  const ext = {
    apron,
    board,
    disc,
    routes,
    transfers: [], // 管道里的球 { id, s, v, x, y, z, spin }
    events: [],
    input: null,
    aim: null, // 画面侧算出来的：指针对准的板面局部 x（没对准板是 null）
    nozzle: { x: 0, y: inl.y, z: inl.z, kick: 0 },
    stats: { launched: 0, arrived: 0, discResults: 0 },
    _nextTransfer: 1,

    nozzleX(t = sim.time) {
      return inl.amp * Math.sin((t * 2 * Math.PI) / inl.period);
    },

    // 投币口：喷嘴口放一枚平躺的硬币，往前下方飞出去落到推板顶上。喷嘴口还被上一枚占着就返回 null
    dropCoin() {
      const x = ext.nozzleX();
      const y = inl.y;
      const z = inl.z;
      const r = cfg.coin.radius;
      for (const c of sim.coins) {
        if (c.state !== 'live') continue;
        const p = c.body.translation();
        const d = r + c.radius + 0.05;
        if ((p.x - x) ** 2 + (p.y - y) ** 2 + (p.z - z) ** 2 < d * d) return null;
      }
      const j = () => 1 + (rng() * 2 - 1) * inl.jitter;
      // 喷嘴扫动的速度也带上（硬币是从一个在动的喷嘴里出来的）
      const vx = (inl.amp * 2 * Math.PI) / inl.period * Math.cos((sim.time * 2 * Math.PI) / inl.period) * 0.5;
      const tilt = (rng() - 0.5) * 0.3;
      ext.nozzle.kick = 1;
      return sim.spawnCoin({
        x,
        y,
        z,
        vel: { x: vx, y: -inl.down * j(), z: inl.speed * j() },
        angvel: { x: (rng() - 0.5) * 2, y: (rng() - 0.5) * 4, z: (rng() - 0.5) * 2 },
        rot: { x: Math.sin(tilt / 2), y: 0, z: 0, w: Math.cos(tilt / 2) },
      });
    },

    outletPos() {
      return { x: ext.nozzle.x, y: inl.y + 0.2, z: inl.z + 0.3 };
    },

    setInput(input) {
      ext.input = input;
    },

    // 把接到的球送进悬空管道（调试入口也用它：直接给圆盘放一个球）
    launchBall(fromX = board.basketX) {
      const id = ext._nextTransfer++;
      const start = boardToWorld(bc, fromX, bc.basket.y - 0.3);
      // 篮子底下先斜着滑到收集口，再接上固定的管道
      const path = routes.ball;
      ext.transfers.push({ id, s: 0, v: cfg.transfer.startSpeed, x: start.x, y: start.y, z: start.z, spin: 0, lead: { from: start, t: 0 } });
      ext.events.push({ type: 'ballLaunch', id });
      ext.stats.launched++;
      return id;
    },

    beforeStep(dt) {
      apron.beforeStep(dt);
      const n = ext.nozzle;
      n.x = ext.nozzleX();
      n.kick = Math.max(0, n.kick - dt * 5);
    },

    afterStep(dt) {
      apron.afterStep(dt);

      // 接币板
      board.setControl(ext.input, ext.aim, sim.time);
      board.step(dt);
      for (const e of board.events) {
        ext.events.push(e);
        if (e.type === 'catch' && e.kind === 'ball') ext.launchBall(e.x);
      }
      board.events.length = 0;

      // 悬空管道里的球：先用 0.35 秒从篮子滑到收集口，再按速度沿管道走
      const T = cfg.transfer;
      const path = routes.ball;
      const tmp = ext._tmp || (ext._tmp = {});
      for (let i = ext.transfers.length - 1; i >= 0; i--) {
        const b = ext.transfers[i];
        if (b.lead) {
          b.lead.t += dt / 0.35;
          path.at(0, tmp);
          const u = Math.min(1, b.lead.t);
          const k = u * u * (3 - 2 * u);
          b.x = b.lead.from.x + (tmp.x - b.lead.from.x) * k;
          b.y = b.lead.from.y + (tmp.y - b.lead.from.y) * k - Math.sin(u * Math.PI) * 0.3;
          b.z = b.lead.from.z + (tmp.z - b.lead.from.z) * k;
          b.spin += dt * 8;
          if (u >= 1) b.lead = null;
          continue;
        }
        b.v = Math.min(T.speed, b.v + T.accel * dt);
        b.s += b.v * dt;
        b.spin += (b.v * dt) / 0.32;
        path.at(b.s, tmp);
        b.x = tmp.x;
        b.y = tmp.y;
        b.z = tmp.z;
        if (b.s >= path.len) {
          ext.transfers.splice(i, 1);
          disc.enqueue();
          ext.stats.arrived++;
          ext.events.push({ type: 'ballArrive', id: b.id });
        }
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

    // 圆盘这边还有没结算完的球（管道里的 + 盘上的）
    get discBusy() {
      return ext.transfers.length > 0 || disc.busy;
    },

    createLottery: null, // 下面赋值（要用到 ext 本身）
  };
  ext.createLottery = (wheelCfg, lrng) => new RainLottery(wheelCfg, lrng, ext, cfg);
  return ext;
}
