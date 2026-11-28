// 第六关：炮自动扫的一个完整周期里，每个靶子 / 栈桥正中「瞄准线（不计风）穿过它」的时间窗口有多长（调靶子位置用）。
//   node scripts/m6-aim-probe.mjs
import RAPIER from '@dimforge/rapier3d-compat';
import { Sim } from '../src/sim.js';
import level from '../src/levels/level6.js';

await RAPIER.init();
let seed = 1;
const rng = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const sim = new Sim(RAPIER, level, rng);
const { cannon, targets, train } = sim.ext;
const a = level.cannon.auto;
const cycle = a.period * a.order.length / 2; // 俯角档一个循环
const pts = [];
const dt = 1 / 60;
const res = targets.list.map(() => ({ t: 0, tiers: new Set(), yaws: [] }));
const hop = { t: 0, x0: Infinity, x1: -Infinity };
for (let t = 0; t < cycle; t += dt) {
  const r = cannon.autoAt(t);
  cannon.setAim(r.pitch, r.yaw);
  cannon.predict(pts, 0.004);
  for (const tg of targets.list) {
    // 滑轮靶取它轨道中点
    const cc = tg.center;
    let d = Infinity;
    for (const q of pts) d = Math.min(d, Math.hypot(q.x - cc.x, q.y - cc.y, q.z - cc.z));
    if (d < tg.shape.r * 0.8) {
      res[tg.i].t += dt;
      res[tg.i].tiers.add(r.tier);
      res[tg.i].yaws.push(r.yaw);
    }
  }
  // 落进矿斗：弹道在栈桥 z ± 0.5 之间、高度在车底板 ~ 斗口之间
  const q = pts.find((p) => Math.abs(p.z - train.z) < 0.45 && p.y < train.deckY + 0.94 && p.y > train.deckY + 0.4);
  if (q) {
    hop.t += dt;
    hop.x0 = Math.min(hop.x0, q.x);
    hop.x1 = Math.max(hop.x1, q.x);
  }
}
console.log(`一个俯角循环 ${cycle.toFixed(1)} 秒`);
for (const tg of targets.list) {
  const r = res[tg.i];
  const ys = r.yaws.length ? `${Math.min(...r.yaws).toFixed(0)} ~ ${Math.max(...r.yaws).toFixed(0)}` : '-';
  console.log(`  靶 ${tg.i} ${tg.kind} (${tg.center.x.toFixed(2)}, ${tg.center.y.toFixed(2)}, ${tg.center.z.toFixed(2)}) 离地 ${(tg.hinge.y - tg.drop - tg.shape.h - sim.ext.canyon.L.heightAt(tg.hinge.x, tg.hinge.z)).toFixed(2)}：对得上 ${r.t.toFixed(2)} 秒，档 ${[...r.tiers].join(',')}，朝向 ${ys}`);
}
console.log(`  矿斗（栈桥上）：对得上 ${hop.t.toFixed(2)} 秒，x ${hop.x0.toFixed(2)} ~ ${hop.x1.toFixed(2)}`);
for (const p of [...new Set(a.tiers)]) {
  for (const y of [-a.yaw, 0, a.yaw]) {
    cannon.setAim(p, y);
    const r = cannon.predict(pts, 0.004);
    const at = pts.find((q) => q.z >= train.z);
    console.log(`  俯角 ${p} 朝向 ${y}：落点 x=${r.x.toFixed(2)} s=${(sim.ext.canyon.L.wallZ - r.z).toFixed(2)}；过桥 y=${at ? at.y.toFixed(2) : '-'} x=${at ? at.x.toFixed(2) : '-'}`);
  }
}
