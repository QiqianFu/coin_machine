// 第四关进币轨的调参小工具：连投一段时间，数「立着静止」的硬币和落点分布。
// 用法：node scripts/m4-rail.mjs [秒=120]；OVER='{"tip":12,"vmax":3}' 临时改 level4.js 的 rail 段，SEED=3 换种子
import RAPIER from '@dimforge/rapier3d-compat';
import { Sim } from '../src/sim.js';
import level from '../src/levels/level4.js';
import snap from '../src/levels/level4.init.js';

const seconds = Number(process.argv[2] ?? 120);
const over = JSON.parse(process.env.OVER || '{}');
for (const [k, v] of Object.entries(over)) {
  const ks = k.split('.');
  let o = level.rail;
  while (ks.length > 1) o = o[ks.shift()];
  o[ks[0]] = v;
}
await RAPIER.init();
let s = Number(process.env.SEED ?? 1);
const rng = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
const sim = new Sim(RAPIER, level, rng);
sim.loadSnapshot(snap);
const g = level.geo;
let next = sim.time;
let dropped = 0;
let refused = 0;
const land = []; // 新硬币出轨 1.5 秒后的位置
const fresh = [];
let seen = sim.coins.length ? Math.max(...sim.coins.map((c) => c.id)) : 0;
let upSum = 0;
let samples = 0;
const isUp = (c) => {
  const q = c.body.rotation();
  return Math.abs(1 - 2 * (q.x * q.x + q.z * q.z)) < 0.5;
};
const total = Math.round(seconds / sim.dt);
for (let i = 0; i < total; i++) {
  if (sim.time >= next) {
    if (sim.dropCoin()) {
      dropped++;
      next = sim.time + 0.5 * (0.6 + rng() * 0.8);
    } else refused++;
  }
  sim.step();
  sim.events.length = 0;
  for (const c of sim.coins) {
    if (c.id > seen) {
      seen = c.id;
      fresh.push({ c, t: sim.time });
    }
  }
  while (fresh.length && sim.time - fresh[0].t > 1.5) {
    const f = fresh.shift();
    if (f.c.state !== 'live') continue;
    const p = f.c.body.translation();
    land.push({ x: p.x, y: p.y, z: p.z, up: isUp(f.c) });
  }
  if (i % 120 === 0 && sim.time - snap.time > seconds / 2) {
    let up = 0;
    for (const c of sim.coins) if (c.kind === 'coin' && c.state === 'live' && isUp(c) && sim.isAtRest(c)) up++;
    upSum += up;
    samples++;
  }
}
const xs = land.map((p) => p.x).sort((a, b) => a - b);
const q = (arr, f) => arr[Math.min(arr.length - 1, Math.floor(f * arr.length))].toFixed(2);
const shelf = land.filter((p) => p.y > g.shelfTopY - 0.2).length;
console.log(`rail = ${JSON.stringify(level.rail)}`);
console.log(`投 ${dropped} 枚（被拒 ${refused} 次）；出轨 1.5s 后：还立着 ${land.filter((p) => p.up).length} 枚，在第一层上 ${shelf} 枚，直接到第二层 ${land.length - shelf} 枚`);
console.log(`落点 x：p5 ${q(xs, 0.05)}  p25 ${q(xs, 0.25)}  p50 ${q(xs, 0.5)}  p75 ${q(xs, 0.75)}  p95 ${q(xs, 0.95)}`);
console.log(`后半段平均「立着静止」的硬币：${(upSum / Math.max(1, samples)).toFixed(1)} 枚（场上 ${sim.coins.length} 枚）`);
