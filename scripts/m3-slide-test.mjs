// 第三关「游乐园」滑梯的无头测试：从开局快照开始连投，统计滑梯上的硬币 / 小球：
//   滑了多久、出口速度、落点（第一次落到第一层高度时的 x / z）、兜底轻推、飞出滑道、结束时还留在滑梯上的。
// 用法：LEVEL=3 node scripts/m3-slide-test.mjs [秒=120] [模式=alt|left|right|flood]
//   alt    左右轮流，按投币冷却（0.22s）一直投
//   left / right  只投一边（按住方向键）
//   flood  左右轮流一直投 + 每 3 秒往两边各排 6 枚（金币雨）+ 2 个奖励小球 + 金库开闸倒币（右边）
// 环境变量 SEED 换种子
import RAPIER from '@dimforge/rapier3d-compat';
import { Sim } from '../src/sim.js';
import level from '../src/levels/level3.js';
import init from '../src/levels/level3.init.js';

const seconds = Number(process.argv[2] ?? 120);
const mode = process.argv[3] || 'alt';
let seed = Number(process.env.SEED ?? 777);
const rng = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};

await RAPIER.init();
const sim = new Sim(RAPIER, level, rng);
sim.loadSnapshot(init);
sim.warmup(0.3);
const ext = sim.ext;
const S = ext.slides;
if (mode === 'left' || mode === 'right') ext.setInput({ left: mode === 'left', right: mode === 'right', active: false, x: 0, y: 0 });

const rides = []; // 滑梯上的：{ rec, t0, side }
const times = [[], []];
const exitV = [[], []];
const land = [[], []];
const watching = new Map(); // 交接出去的核心硬币 → side（看它落到哪）
let next = 0;
let nextFlood = 2;
let dropped = 0;
const t0 = sim.time;
const steps = Math.round(seconds / sim.dt);
const seen = new Set();
for (let i = 0; i < steps; i++) {
  if (sim.time >= next) {
    const r = sim.dropCoin();
    if (r) {
      r.src = 'player';
      dropped++;
      next = sim.time + level.rules.dropCooldown;
    }
  }
  if (mode === 'flood' && sim.time - t0 >= nextFlood) {
    nextFlood += 3;
    for (let k = 0; k < 6; k++) ext.rain(), ext.rain();
    sim.spawnBall(rng() < 0.5 ? 'red' : 'blue', 'shelf');
    sim.spawnBall('gold', 'shelf');
    if (sim.vault && !sim.vault.busy && sim.vault.count > 20) sim.vault.open(15);
  }
  sim.step();
  for (const c of S.coins) if (!seen.has(c)) { seen.add(c); rides.push({ rec: c, t0: sim.time }); }
  for (let k = rides.length - 1; k >= 0; k--) {
    const r = rides[k];
    if (S.coins.includes(r.rec)) continue;
    rides.splice(k, 1);
    const coin = r.rec.item.coin;
    if (!coin) continue; // 飞出去的（放回亭子了）
    const sIdx = r.rec.side < 0 ? 0 : 1;
    times[sIdx].push(sim.time - r.t0);
    const v = coin.body.linvel();
    exitV[sIdx].push(Math.hypot(v.x, v.y, v.z));
    watching.set(coin, sIdx);
  }
  for (const [coin, sIdx] of watching) {
    const p = coin.body.translation();
    if (!sim.coins.includes(coin)) { watching.delete(coin); continue; }
    if (p.y < 1.0 + 0.6) {
      land[sIdx].push({ x: p.x, z: p.z });
      watching.delete(coin);
    }
  }
  sim.events.length = 0;
}
// 停投，等滑梯上的都下来
let wait = 0;
while ((S.coins.length || S.queued) && wait < 30) {
  sim.step();
  sim.events.length = 0;
  wait += sim.dt;
}
const q = (a, f) => (a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(f * a.length))].toFixed(2) : '-');
console.log(`第三关滑梯：${seconds}s，模式 ${mode}，玩家投币 ${dropped}`);
console.log(`滑道世界：放出 ${S.stats.spawned}，交给核心 ${S.stats.handed}，兜底轻推 ${S.stats.nudges}，飞出滑道 ${S.stats.escapes}，亭子里排队最多 ${S.stats.maxQueue}`);
for (const k of [0, 1]) {
  const L = land[k];
  const xs = L.map((p) => p.x);
  const zs = L.map((p) => p.z);
  console.log(
    `  ${k ? '右' : '左'}：${times[k].length} 枚；滑梯用时 p10 ${q(times[k], 0.1)} p50 ${q(times[k], 0.5)} p90 ${q(times[k], 0.9)} 最长 ${q(times[k], 1)}s；` +
      `出口速度 p10 ${q(exitV[k], 0.1)} p50 ${q(exitV[k], 0.5)} p90 ${q(exitV[k], 0.9)}；落点 x ${q(xs, 0.05)}~${q(xs, 0.95)}（中 ${q(xs, 0.5)}），z ${q(zs, 0.05)}~${q(zs, 0.95)}`,
  );
}
console.log(`停投后 ${wait.toFixed(1)}s：滑梯上还剩 ${S.coins.length}，亭子里还排着 ${S.queued}`);
if (S.lastNudge) console.log('  最后一次轻推', JSON.stringify(S.lastNudge));
if (S.lastEscape) console.log('  最后一次飞出', JSON.stringify(S.lastEscape));
const bad = S.stats.nudges + S.stats.escapes + S.coins.length + S.queued;
process.exit(bad ? 1 : 0);
