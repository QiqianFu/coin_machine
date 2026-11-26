// 转盘塔的无头测试：一个一个放球，统计每层各洞的落球次数、从放行到出结果的用时、兜底抖动 / 强制判定次数。
// 用法：node scripts/roulette-test.mjs [球数=200] [关卡号=2] [burst]
//   burst：一次排进 12 个球（测排队、连放和多个球同时在盘上）
import RAPIER from '@dimforge/rapier3d-compat';
import { Roulette } from '../src/roulette.js';

const N = Number(process.argv[2] ?? 200);
const id = Number(process.argv[3] ?? 2);
const burst = process.argv[4] === 'burst';
const level = (await import(`../src/levels/level${id}.js`)).default;

function rngFrom(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

await RAPIER.init();
const rt = new Roulette(RAPIER, level.roulette, rngFrom(Number(process.env.SEED ?? 1)));
const dt = 1 / level.physics.hz;
const L = rt.layout;
console.log(
  `塔：进球管长 ${L.feed.len.toFixed(1)}，下行管长 ${L.chute ? L.chute.len.toFixed(1) : '-'}；` +
    L.tiers.map((t, i) => `第 ${i + 1} 层盘面三角形 ${t.disc.indices.length / 3}`).join('，'),
);

const counts = L.tiers.map((t) => t.holes.map(() => 0));
const times = L.tiers.map(() => []);
const enterAt = new Map();
let done = 0;
let maxBalls = 0;
let stepMs = 0;
let steps = 0;

if (burst) for (let i = 0; i < 12; i++) rt.enqueue();
let queued = burst ? 12 : 0;

const total = burst ? 12 : N;
let idleT = 0;
let wait = 0.3;
while (done < total && rt.time < total * 40) {
  if (!burst && queued < N && !rt.busy) {
    // 两个球之间随机等一会儿，让盘的相位和上一球无关
    idleT += dt;
    if (idleT > wait) {
      wait = 0.3 + Math.random() * 4; // 故意不用带种子的随机数：只影响间隔，不影响塔里的物理
      idleT = 0;
      rt.enqueue();
      queued++;
    }
  }
  const t0 = performance.now();
  rt.step(dt);
  stepMs += performance.now() - t0;
  steps++;
  maxBalls = Math.max(maxBalls, rt.balls.length);
  for (const e of rt.events) {
    if (e.type === 'enter') enterAt.set(e.id + ':' + e.tier, rt.time);
    else if (e.type === 'forced') console.log('  !! 强制判定', JSON.stringify(e));
    else if (e.type === 'result') {
      counts[e.tier][e.index]++;
      times[e.tier].push(rt.time - enterAt.get(e.id + ':' + e.tier));
      if (process.env.DEBUG) console.log(`  t=${rt.time.toFixed(2)} 球 ${e.id} 第 ${e.tier + 1} 层 → 洞 ${e.index}${e.pass ? '（通洞）' : ''}`);
    }
  }
  rt.events.length = 0;
  // 一个球走完：不在塔里了
  if (!rt.busy && queued > done) done = queued;
}

const stat = (a) => {
  if (!a.length) return '-';
  const s = [...a].sort((x, y) => x - y);
  const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(1);
  return `中位 ${q(0.5)}s，p10 ${q(0.1)}s，p90 ${q(0.9)}s，最长 ${s[s.length - 1].toFixed(1)}s`;
};
console.log(`放了 ${queued} 个球，模拟 ${rt.time.toFixed(0)} 秒，同时最多 ${maxBalls} 个球在塔里`);
counts.forEach((c, i) => {
  const n = c.reduce((a, b) => a + b, 0);
  console.log(`第 ${i + 1} 层：${n} 次，各洞 [${c.join(', ')}]`);
  console.log(`  甩进盘里 → 落洞：${stat(times[i])}`);
});
console.log(`兜底抖动 ${rt.nudges} 次，强制判定 ${rt.forced} 次；每步 ${(stepMs / steps).toFixed(3)} ms`);
if (rt.busy) console.log(`!! 结束时塔里还有 ${rt.balls.length} 个球：`, rt.balls.map((b) => `${b.state}@${b.tier} t=${b.t.toFixed(1)}`).join(' '));
