import RAPIER from '@dimforge/rapier3d-compat';
import { Roulette } from '../src/roulette.js';
import level from '../src/levels/level2.js';
await RAPIER.init();
const over = JSON.parse(process.env.OVER || '{}');
const cfg = structuredClone(level.roulette);
for (const [k, v] of Object.entries(over)) { const p = k.split('.'); let o = cfg; for (let i = 0; i < p.length - 1; i++) o = o[p[i]]; o[p[p.length - 1]] = v; }
let s = Number(process.env.SEED || 1);
const rng = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
const rt = new Roulette(RAPIER, cfg, rng);
rt.enqueue(process.env.TIER ? { tier: 1 } : {});
let next = 0;
while (rt.time < 40 && rt.busy) {
  rt.step(1 / 120);
  for (const e of rt.events) console.log(`t=${rt.time.toFixed(2)}`, e.type, e.tier ?? '', e.index ?? '');
  rt.events.length = 0;
  const b = rt.balls[0];
  if (b && rt.time >= next) {
    next += 0.4;
    const r = Math.hypot(b.x - cfg.center.x, b.z - cfg.center.z);
    const v = b.body ? b.body.linvel() : { x: 0, y: 0, z: 0 };
    console.log(`t=${rt.time.toFixed(2)} ${b.state}@${b.tier} r=${r.toFixed(2)} y=${b.y.toFixed(2)} v=${Math.hypot(v.x, v.z).toFixed(2)} vy=${v.y.toFixed(2)} s=${b.s.toFixed(1)}`);
  }
}
console.log('nudges', rt.nudges, 'forced', rt.forced);
