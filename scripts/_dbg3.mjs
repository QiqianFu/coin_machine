import RAPIER from '@dimforge/rapier3d-compat';
import { Sim } from '../src/sim.js';
import level from '../src/levels/level6.js';
await RAPIER.init();
let seed = 1;
const rng = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const sim = new Sim(RAPIER, level, rng);
sim.ext.wind.fix(0);
sim.ext.cannon.setAim(Number(process.env.P ?? 0), Number(process.env.Y ?? 0));
const L = sim.ext.canyon.L;
const T = sim.ext.targets;
console.log('targets', T.list.map((t) => `${t.i}:${t.center.x.toFixed(2)},${t.center.y.toFixed(2)},${t.center.z.toFixed(2)} f=${t.f.x.toFixed(2)},${t.f.z.toFixed(2)}`).join(' '));
for (let i = 0; i < 60; i++) sim.step();
const r = sim.dropCoin();
for (let i = 0; i < 120 * 2; i++) {
  sim.step();
  sim.events.length = 0;
  if (!r.coin) continue;
  const p = r.coin.body.translation();
  const v = r.coin.body.linvel();
  const cs = [];
  sim.world.contactPairsWith(r.coin.collider, (o) => {
    sim.world.contactPair(r.coin.collider, o, (m) => {
      if (m.numContacts() > 0) {
        const t = o.translation();
        cs.push(`${o.shape.type}@${t.x.toFixed(2)},${t.y.toFixed(2)},${t.z.toFixed(2)}`);
      }
    });
  });
  if (cs.length || i % 10 === 0) console.log(sim.time.toFixed(3), `p=${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)} v=${v.x.toFixed(1)},${v.y.toFixed(1)},${v.z.toFixed(1)}`, cs.join(' '), T.list.map((t) => t.state[0]).join(''));
}
