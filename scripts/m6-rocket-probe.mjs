// 第六关：火箭弹道探针（调发射参数用）。node scripts/m6-rocket-probe.mjs  —— 不同风 × 发射角下第一次碰到气球圈的位置
import RAPIER from '@dimforge/rapier3d-compat';
import { RocketRange } from '../src/machines/m6/rocket.js';
import level from '../src/levels/level6.js';
await RAPIER.init();
let seed = 5;
const rng = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const c = level.rockets;
for (const w of [-level.wind.max, 0, level.wind.max]) {
  for (const da of [-c.angleJitter, 0, c.angleJitter]) {
    for (const tube of [0, 3, 4]) {
      const wind = { w };
      const r = new RocketRange(RAPIER, { ...c, angleJitter: 0, launchAngle: c.launchAngle + da }, rng, wind);
      r.ring.R = 1e-6; // 先不撞：只看弹道
      const rk = r.launch(tube);
      rk.fuse = 0;
      let best = Infinity, at = null, t = 0, top = -1e9;
      const C = { x: c.ring.x, y: c.ring.y };
      for (let i = 0; i < 120 * 4; i++) {
        r.step(1 / 120);
        t += 1 / 120;
        if (!r.rockets.length) break;
        const d = Math.hypot(rk.x - C.x, rk.y - C.y);
        if (d < best) { best = d; at = { x: rk.x, y: rk.y, t }; }
        top = Math.max(top, rk.y);
      }
      // 第一次进入气球带（d < R + r）的位置
      console.log(`风 ${w} 角 ${c.launchAngle + da} 管 ${tube}：离圆心最近 ${best.toFixed(2)}（R+r=${(c.ring.R + Math.PI * c.ring.R / c.ring.n).toFixed(2)}）at (${at.x.toFixed(2)}, ${at.y.toFixed(2)}) t=${at.t.toFixed(2)} 最高 ${top.toFixed(1)}`);
    }
  }
}
