import RAPIER from '@dimforge/rapier3d-compat';
import { Sim } from '../src/sim.js';
import level from '../src/levels/level6.js';
await RAPIER.init();
let seed = Number(process.env.SEED ?? 1);
const rng = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const sim = new Sim(RAPIER, level, rng);
sim.prefill();
sim.ext.wind.fix(Number(process.env.W ?? 0));
sim.ext.cannon.setAim(Number(process.env.P ?? 0), Number(process.env.Y ?? 0));
const L = sim.ext.canyon.L;
const hist = new Map();
let next = 0;
for (let i = 0; i < 120 * 25; i++) {
  if (sim.time > next && sim.time < 18) {
    const r = sim.dropCoin();
    if (r) hist.set(r, []);
    next = sim.time + 0.35;
  }
  sim.step();
  sim.events.length = 0;
  for (const [r, h] of hist) {
    if (!r.coin) continue;
    const p = r.coin.body.translation();
    const v = r.coin.body.linvel();
    if (i % 6 === 0) {
      const cs = [];
      sim.world.contactPairsWith(r.coin.collider, (o) => {
        const t = o.translation();
        sim.world.contactPair(r.coin.collider, o, (m) => {
          if (m.numContacts() > 0) cs.push(`${o.shape.type}@${t.x.toFixed(1)},${t.y.toFixed(1)},${t.z.toFixed(1)}`);
        });
      });
      h.push(`s${(L.wallZ - p.z).toFixed(1)} x${p.x.toFixed(1)} y${p.y.toFixed(1)} v${Math.hypot(v.x, v.y, v.z).toFixed(1)} ${cs.join('|')}`);
    }
    if (p.z > L.wallZ + 0.05) {
      if (Math.hypot(v.x, v.y, v.z) > 7) console.log('FAST', Math.hypot(v.x, v.y, v.z).toFixed(1), h.join(' ; '));
      hist.delete(r);
    }
  }
}
