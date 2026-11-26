// 第四关侧台的诊断：连投，每 10 秒打印侧台 / 滑道上的硬币数、堆高、被拒投币次数
// 用法：node scripts/m4-deck.mjs [秒=60] [投币间隔=0.5]
import RAPIER from '@dimforge/rapier3d-compat';
import { Sim } from '../src/sim.js';
import level from '../src/levels/level4.js';

await RAPIER.init();
let seed = Number(process.env.SEED ?? 5);
const rng = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const sim = new Sim(RAPIER, level, rng);
sim.prefill();
sim.warmup(1);
const secs = Number(process.argv[2] ?? 60);
const gap = Number(process.argv[3] ?? 0.5);
const d = level.deck;
let next = 0;
let refused = 0;
let dropped = 0;
let lastPrint = sim.time;
while (sim.time < secs) {
  if (sim.time >= next) {
    if (sim.dropCoin()) {
      dropped++;
      next = sim.time + gap;
    } else refused++;
  }
  sim.step();
  sim.events.length = 0;
  if (sim.time - lastPrint >= 10) {
    lastPrint = sim.time;
    let onDeck = 0;
    let onRamp = 0;
    let maxY = 0;
    const hist = {};
    for (const c of sim.coins) {
      if (c.state !== 'live') continue;
      const p = c.body.translation();
      if (p.y > d.topY - 0.1 && p.z > d.z0 - 0.5 && p.z < d.z1 + 0.5) {
        if (p.y > 3.1 && p.x < 3.5) onRamp++;
        else {
          onDeck++;
          maxY = Math.max(maxY, p.y);
          const k = Math.floor((p.x + 1) / 0.5) * 0.5 - 1;
          hist[k] = (hist[k] || 0) + 1;
        }
      }
    }
    const h = Object.keys(hist).map(Number).sort((a, b) => a - b).map((k) => `${k}:${hist[k]}`).join(' ');
    console.log(`t=${sim.time.toFixed(0)} 投 ${dropped} 拒 ${refused} 侧台 ${onDeck}（最高 y=${maxY.toFixed(2)}）滑道 ${onRamp}  x 分布 ${h}`);
  }
}
