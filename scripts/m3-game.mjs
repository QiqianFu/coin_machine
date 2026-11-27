// 第三关的整局冒烟测试：Sim + Rules，按住连投一段时间，只确认「投币 → 进筐 → 放球 → 落坑 → 发奖」这条链路走得通
// （以及分裂 / 金币雨 / 流星雨这几种特效有没有被触发、有没有报错），不统计回报率。
// 用法：node scripts/m3-game.mjs [秒数=240]；环境变量 SEED 换种子
import RAPIER from '@dimforge/rapier3d-compat';
import { Sim } from '../src/sim.js';
import { Rules } from '../src/rules.js';
import level from '../src/levels/level3.js';
import wheelCfg from '../src/levels/level3.wheel.js';
import snap from '../src/levels/level3.init.js';

const seconds = Number(process.argv[2] ?? 240);
let seed = Number(process.env.SEED ?? 7);
const rng = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

await RAPIER.init();
const sim = new Sim(RAPIER, level, rng);
sim.loadSnapshot(snap);
for (const c of level.rules.startBalls) sim.spawnBall(c, 'bed');
const rules = new Rules(level, wheelCfg, sim, rng);
const disc = sim.ext.disc;

const n = { drop: 0, dropL: 0, dropR: 0, basket: 0, feed: 0, spin: 0, result: 0, payout: 0, credit: 0, ballReward: 0, special: 0, superOn: 0 };
const fx = { multi: 0, rain: 0, super: 0, more: 0 };
const first = {};
const steps = Math.round(seconds / sim.dt);
let maxDisc = 0;
for (let i = 0; i < steps; i++) {
  rules.playerDrop(); // 按住连投
  rules.step();
  maxDisc = Math.max(maxDisc, disc.inPlay);
  for (const e of rules.events) {
    const t = sim.time.toFixed(1);
    if (e.type === 'drop' && e.who === 'player') {
      n.drop++;
      if (e.coin.side < 0) n.dropL++; // e.coin 是进币轨上的「乘客」，side 是它在哪条轨上
      else n.dropR++;
    } else if (e.type === 'basket') n.basket++;
    else if (e.type === 'ballFeed') n.feed++;
    else if (e.type === 'spinStart') n.spin++;
    else if (e.type === 'result') {
      n.result++;
      const s = e.seg;
      if (s.multi) fx.multi++;
      if (s.rain) fx.rain++;
      if (s.more) fx.more++;
      else if (s.reward.super) fx.super++;
    } else if (e.type === 'payout') {
      n.payout++;
      if (e.credit) n.credit++;
    } else if (e.type === 'ballReward') n.ballReward++;
    else if (e.type === 'special' && e.phase === 'start') n.special++;
    else if (e.type === 'wheelMode' && e.mode === 'super') n.superOn++;
    if (!(e.type in first)) first[e.type] = t;
  }
  rules.events.length = 0;
}

console.log(`第三关整局 ${seconds}s（按住连投）：`);
console.log(`  投币 ${n.drop}（左轨 ${n.dropL} / 右轨 ${n.dropR}），进筐 ${n.basket}，进球管 ${n.feed}，闸门放行 ${n.spin}，落坑出结果 ${n.result}`);
console.log(`  发硬币奖励 ${n.payout} 次（其中直接入账 ${n.credit}），奖励小球掉下 ${n.ballReward}，红 / 蓝特殊状态 ${n.special} 次，流星雨 ${n.superOn} 次`);
console.log(`  特效：分裂 ${fx.multi}，金币雨 ${fx.rain}，流星雨入口 ${fx.super}，流星 +3 ${fx.more}`);
console.log(`  盘里同时最多 ${maxDisc} 个球；星轮兜底：抖动 ${disc.nudges}，强制判定 ${disc.forced}`);
console.log(`  各事件第一次出现的时刻：${Object.entries(first).map(([k, v]) => `${k}@${v}`).join(' ')}`);
console.log(`  结束时：余额 ${rules.balance}，累计赢 ${rules.won}，积分 ${rules.score}，场上硬币 ${sim.coins.length}，还在排队的抽奖 ${rules.wheel.pending}`);
const ok = n.basket > 0 && n.feed > 0 && n.spin > 0 && n.result > 0 && n.payout > 0;
console.log(ok ? '链路：投币 → 进筐 → 放球 → 落坑 → 发奖 ✓' : '!!! 链路没走通');
if (!ok) process.exitCode = 1;
