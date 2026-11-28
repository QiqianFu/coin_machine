// 第六关：炮自动扫 + 移动靶一起走 60 秒，每个靶子「这一刻开炮、瞄准线（不计风）正好穿过它」的时间有多少、在哪一档、
// 打到它时它在轨道的哪一段；还有矿斗那档落在栈桥上的范围。调轨道 / 俯角档用。
//   node scripts/m6-aim-probe.mjs [秒=60]
import RAPIER from '@dimforge/rapier3d-compat';
import { Sim } from '../src/sim.js';
import level from '../src/levels/level6.js';

await RAPIER.init();
let seed = 1;
const rng = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const sim = new Sim(RAPIER, level, rng);
const { cannon, targets, train } = sim.ext;
const T = Number(process.argv[2]) || 60;
const dt = 1 / 60;
const pts = [];
const res = targets.list.map(() => ({ t: 0, tiers: new Set(), xs: [] }));
const hop = { t: 0, x0: Infinity, x1: -Infinity };
for (const w of targets.warnings) console.log(`  ⚠ ${w}`);
for (let t = 0; t < T; t += dt) {
  const r = cannon.autoAt(t);
  cannon._set(r.pitch, r.yaw);
  cannon.predict(pts, 0.004);
  for (const tg of targets.list) {
    let hitNow = false;
    for (const q of pts) {
      const p = targets._pos(tg, t + q.t);
      if (p.hidden) continue;
      const cy = p.y - 0.14 - tg.drop - tg.shape.h / 2;
      if (Math.abs(q.z - tg.hinge.z) < 0.05 && Math.hypot(q.x - p.x, q.y - cy) < tg.shape.r * 0.5) {
        hitNow = true;
        res[tg.i].xs.push(p.x);
        break;
      }
    }
    if (hitNow) {
      res[tg.i].t += dt;
      res[tg.i].tiers.add(r.tier);
    }
  }
  const q = pts.find((p) => Math.abs(p.z - train.z) < 0.45 && p.y < train.deckY + 0.94 && p.y > train.deckY + 0.4);
  if (q) {
    hop.t += dt;
    hop.x0 = Math.min(hop.x0, q.x);
    hop.x1 = Math.max(hop.x1, q.x);
  }
}
console.log(`${T} 秒（俯角档一个循环 ${((level.cannon.auto.period * level.cannon.auto.order.length) / 2).toFixed(1)} 秒）`);
for (const tg of targets.list) {
  const r = res[tg.i];
  const xs = r.xs.length ? `${Math.min(...r.xs).toFixed(1)} ~ ${Math.max(...r.xs).toFixed(1)}` : '-';
  console.log(`  靶 ${tg.i}（轨道 ${tg.track.i}，${tg.kind}）：对得上 ${r.t.toFixed(2)} 秒，档 ${[...r.tiers].join(',')}，打到时它在 x ${xs}`);
}
console.log(`  矿斗（栈桥上）：对得上 ${hop.t.toFixed(2)} 秒，x ${hop.x0.toFixed(2)} ~ ${hop.x1.toFixed(2)}`);
