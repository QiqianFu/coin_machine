// 第一、二关的主题地形：连投压力测试（无头）。
//   LEVEL=1 node scripts/terrain12-test.mjs [秒数=120] [投币间隔=0.4] [模式]
//   模式：normal（默认，从开局快照开始连投）| burst（出币口一直满负荷出币，像奖励连出）| balls（每 3 秒放一个奖励小球）
// 统计：从出币口到离开地形（掉到推板上）的用时、离开时的速度和落点、进筐数、兜底轻推（应该是 0）、
// 结束时还在坡上而且不动的硬币（卡住）、跑出地形范围的硬币（穿模）。SEED 换种子。
import RAPIER from '@dimforge/rapier3d-compat';
import { Sim } from '../src/sim.js';
const LV = Number(process.env.LEVEL ?? 1);
const level = (await import(`../src/levels/level${LV}.js`)).default;
const seconds = Number(process.argv[2] ?? 120);
const interval = Number(process.argv[3] ?? 0.4);
const mode = process.argv[4] ?? 'normal';
await RAPIER.init();
let seed = Number(process.env.SEED ?? 12345);
const rng = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const sim = new Sim(RAPIER, level, rng);
const T = sim.layout.terrain;
for (const l of T.check()) console.log(l);
try {
  const { default: snap } = await import(`../src/levels/level${LV}.init.js`);
  sim.loadSnapshot(snap);
} catch {
  sim.prefill();
}
sim.warmup(0.5);

const track = new Map(); // coin -> { t, kind }
const transit = [];
const exitSp = [];
let shelf = 0;
let bed = 0;
let dropped = 0;
let baskets = 0;
let escaped = 0;
let next = sim.time;
let nextBall = sim.time + 3;
const nudgeLog = [];
let lastNudges = 0;
const t0 = sim.time;
const n = Math.round(seconds / sim.dt);
let maxStep = 0;
let sum = 0;
for (let i = 0; i < n; i++) {
  if (mode === 'balls' && sim.time >= nextBall) {
    sim.spawnBall(['red', 'blue', 'gold'][Math.floor(rng() * 3)], 'shelf');
    nextBall = sim.time + 3;
  }
  if (sim.time >= next) {
    const c = sim.dropCoin();
    if (c) {
      dropped++;
      track.set(c, { t: sim.time });
      next = mode === 'burst' ? sim.time : sim.time + interval * (0.6 + rng() * 0.8);
    }
  }
  const a = performance.now();
  sim.step();
  const el = performance.now() - a;
  sum += el;
  maxStep = Math.max(maxStep, el);
  for (const e of sim.events) if (e.type === 'basket') baskets++;
  sim.events.length = 0;
  if (sim.nudges !== lastNudges) {
    lastNudges = sim.nudges;
    const ln = sim.lastNudge;
    const q = ln.coin.body.rotation();
    const ay = 1 - 2 * (q.x * q.x + q.z * q.z); // 硬币轴的 y 分量：接近 0 = 立着
    let near = 0;
    for (const o of sim.coins) if (o !== ln.coin && o.feed && Math.hypot(o.cx - ln.x, o.cy - ln.y, o.cz - ln.z) < 1.0) near++;
    let rock = Infinity;
    for (const r of T.rocks) rock = Math.min(rock, Math.hypot(r.x - ln.x, r.y - ln.y, r.z - ln.z) - r.r);
    nudgeLog.push(`t=${(ln.time - t0).toFixed(2)} (${ln.x.toFixed(2)}, ${ln.y.toFixed(2)}, ${ln.z.toFixed(2)}) ${ln.coin.kind} 轴y=${ay.toFixed(2)} 旁边硬币 ${near} 离石头 ${rock.toFixed(2)} 离地表 ${(ln.y - T.H(ln.x, ln.z)).toFixed(2)}`);
  }
  // 小球：出了出币口才有刚体，按 feed 认出来
  for (const c of sim.coins) if (c.feed && !track.has(c) && c.kind === 'ball') track.set(c, { t: sim.time, ball: true });
  for (const [c, tr] of track) {
    const p = c.body.translation();
    if (Math.abs(p.x) > T.bounds.x1 + 0.6 || p.y > T.ceilY + 0.5 || !Number.isFinite(p.x)) {
      escaped++;
      track.delete(c);
      continue;
    }
    if (!c.feed && c.state === 'live' && p.y < T.yF - 0.6) {
      transit.push(sim.time - tr.t);
      const v = c.body.linvel();
      exitSp.push(Math.hypot(v.x, v.y, v.z));
      track.delete(c);
      tr.land = true;
      if (p.z < sim.pusherZ + 0.2) shelf++;
      else bed++;
    } else if (c.state !== 'live') track.delete(c);
  }
}
// 结束时还在坡上的
let stuck = 0;
let onSlope = 0;
for (const c of sim.coins) {
  if (!c.feed) continue;
  onSlope++;
  const v = c.body.linvel();
  if (Math.hypot(v.x, v.y, v.z) < 0.2) {
    stuck++;
    const p = c.body.translation();
    console.log(`  [坡上不动] ${c.kind} (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`);
  }
}
const q = (arr, k) => {
  const s = [...arr].sort((x, y) => x - y);
  return s.length ? s[Math.min(s.length - 1, Math.floor(k * s.length))].toFixed(2) : '-';
};
console.log(`关卡 ${LV}，${seconds}s，模式 ${mode}，投入 ${dropped}，进筐 ${baskets}（${((baskets / dropped) * 100).toFixed(1)}%）`);
console.log(`坡上用时 p50 ${q(transit, 0.5)} p90 ${q(transit, 0.9)} p99 ${q(transit, 0.99)} 最长 ${q(transit, 1)}；离开地形时速度 p50 ${q(exitSp, 0.5)} p90 ${q(exitSp, 0.9)}`);
console.log(`落到第一层 ${shelf}，直接落到第二层 ${bed}；结束时坡上 ${onSlope} 枚，其中不动的 ${stuck}`);
console.log(`兜底轻推 ${sim.nudges} 次${nudgeLog.length ? '：' + nudgeLog.slice(0, 12).join('；') : ''}`);
console.log(`跑出地形范围 ${escaped}；每步平均 ${(sum / n).toFixed(3)}ms，最大 ${maxStep.toFixed(2)}ms；硬币 ${sim.coins.length}`);
