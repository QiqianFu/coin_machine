// 第一、二关的主题地形：静态检查 + 一枚一枚单独投，打印每枚的轨迹要点。
// LEVEL=1 node scripts/terrain12-trace.mjs [枚数]      （SEED 换种子）
import RAPIER from '@dimforge/rapier3d-compat';
import { Sim } from '../src/sim.js';
const LV = Number(process.env.LEVEL ?? 1);
const level = (await import(`../src/levels/level${LV}.js`)).default;
await RAPIER.init();
let seed = Number(process.env.SEED ?? 5);
const rng = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const sim = new Sim(RAPIER, level, rng);
const T = sim.layout.terrain;
for (const l of T.check()) console.log(l);
const n = Number(process.argv[2] ?? 20);
const hp = T.hoop;
const dz = [];
const lx = [];
let baskets = 0;
for (let k = 0; k < n; k++) {
  for (let i = 0; i < 37 + Math.floor(rng() * 60); i++) sim.step();
  const c = sim.dropCoin();
  if (!c) {
    k--;
    continue;
  }
  const t0 = sim.time;
  let ledge = null;
  let maxV = 0;
  let exitV = null;
  let land = null;
  let bask = false;
  let prevY = 99;
  for (let i = 0; i < 120 * 10; i++) {
    sim.step();
    for (const e of sim.events) if (e.type === 'basket' && e.coin === c) bask = true;
    sim.events.length = 0;
    const p = c.body.translation();
    const v = c.body.linvel();
    const sp = Math.hypot(v.x, v.y, v.z);
    maxV = Math.max(maxV, sp);
    if (!ledge && p.z > T.zE) ledge = { t: sim.time - t0, x: p.x, vz: v.z, vy: v.y };
    if (prevY >= hp.y && p.y < hp.y && ledge && !land) land = { dz: p.z - T.zE, x: p.x };
    if (!c.feed && !exitV && p.y < T.yF) exitV = { t: sim.time - t0, sp, vz: v.z, vy: v.y, x: p.x };
    prevY = p.y;
    if (exitV && sim.time - t0 > exitV.t + 0.6) break;
  }
  if (land) dz.push(land.dz);
  if (ledge) lx.push(Math.abs(ledge.x));
  if (bask) baskets++;
  const p = c.body.translation();
  const f = (o, k2, d = 2) => (o ? o[k2].toFixed(d) : '-');
  console.log(
    `#${k} 崖边 t=${f(ledge, 't')} vz=${f(ledge, 'vz')} 筐口高度处离崖 ${f(land, 'dz')} x=${f(land, 'x')} | 出山脚 t=${f(exitV, 't')} v=${f(exitV, 'sp')} vz=${f(exitV, 'vz')} x=${f(exitV, 'x')} | 最快 ${maxV.toFixed(1)} 进筐 ${bask ? '是' : ' '} 终点 (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`,
  );
}
dz.sort((a, b) => a - b);
lx.sort((a, b) => a - b);
console.log(`崖边 |x|：p25 ${lx[Math.floor(lx.length * 0.25)]?.toFixed(2)} p50 ${lx[Math.floor(lx.length * 0.5)]?.toFixed(2)} p75 ${lx[Math.floor(lx.length * 0.75)]?.toFixed(2)} p90 ${lx[Math.floor(lx.length * 0.9)]?.toFixed(2)}`);
console.log(`筐口高度处离崖：p10 ${dz[Math.floor(dz.length * 0.1)]?.toFixed(2)} p50 ${dz[Math.floor(dz.length * 0.5)]?.toFixed(2)} p90 ${dz[Math.floor(dz.length * 0.9)]?.toFixed(2)}；进筐 ${baskets}/${n}；轻推 ${sim.nudges}`);
