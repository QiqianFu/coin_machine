// 第六关：峡谷坡面的起伏统计（坡面打磨轮）。node scripts/m6-slope-probe.mjs
//   各层起伏的幅度、沿沟往下的坡度分布（被「至少 minAngle」那一遍扫平的格子占多少）、靶牌 / 栈桥离坡面多远
import RAPIER from '@dimforge/rapier3d-compat';
import { buildCanyon } from '../src/machines/m6/canyon.js';
import { Sim } from '../src/sim.js';
import lv from '../src/levels/level6.js';

// BASE=1：按打磨之前的配置算（没有 relief、步长 0.25、最小坡 6°），对比用
if (process.env.BASE) Object.assign(lv.canyon, { relief: undefined, step: 0.25, minAngle: 6 });
const L = buildCanyon(lv);
const c = lv.canyon;
const DEG = Math.PI / 180;
console.log(`网格 ${L.nx} × ${L.ns}（步长 ${L.step}）`);

// 各层幅度（只看谷底 + 下半截坡：|x| < halfW − 0.5）
if (L.reliefParts) {
  const keys = ['step', 'ridge', 'rock', 'fine', 'total'];
  const st = Object.fromEntries(keys.map((k) => [k, { min: 0, max: 0 }]));
  for (let j = 0; j < L.ns; j++) {
    for (let i = 0; i < L.nx; i++) {
      const x = L.xs[i];
      if (Math.abs(x) > L.halfW - 0.5) continue;
      const p = L.reliefParts(x, L.sN[j]);
      for (const k of keys) {
        st[k].min = Math.min(st[k].min, p[k]);
        st[k].max = Math.max(st[k].max, p[k]);
      }
    }
  }
  for (const k of keys) console.log(`  ${k.padEnd(6)} ${st[k].min.toFixed(2)} ~ ${st[k].max.toFixed(2)}`);
}
// 实际网格相对光滑剖面的起伏（扫过之后）
{
  let mn = 0;
  let mx = 0;
  for (let j = 0; j < L.ns; j++) {
    for (let i = 0; i < L.nx; i++) {
      const x = L.xs[i];
      if (Math.abs(x) > L.halfW - 0.5) continue;
      const r = L.Y[j * L.nx + i] - L.floorY(L.sN[j]) - L.bankY(x, L.sN[j]);
      mn = Math.min(mn, r);
      mx = Math.max(mx, r);
    }
  }
  console.log(`网格实际起伏（相对光滑剖面）${mn.toFixed(2)} ~ ${mx.toFixed(2)}`);
}
// 沿沟往下的坡度分布（谷底 |x| < floorW）
{
  const bins = [0, 0, 0, 0, 0, 0];
  const edges = [c.minAngle + 0.5, 14, 20, 30, 45, 90];
  let n = 0;
  for (let j = 1; j < L.ns; j++) {
    for (let i = 0; i < L.nx; i++) {
      const x = L.xs[i];
      const s = L.sN[j];
      if (s < 1 || Math.abs(x) > L.floorW(s)) continue;
      const a = Math.atan((L.Y[j * L.nx + i] - L.Y[(j - 1) * L.nx + i]) / (L.sN[j] - L.sN[j - 1])) / DEG;
      let b = 0;
      while (b < edges.length - 1 && a > edges[b]) b++;
      bins[b]++;
      n++;
    }
  }
  const lab = ['≤ 最小坡+0.5°', '~14°', '14~20°', '20~30°', '30~45°', '> 45°'];
  console.log('谷底沿沟坡度分布：' + bins.map((v, k) => `${lab[k]} ${((100 * v) / n).toFixed(0)}%`).join('，'));
}
// 剖面：x = 0 / ±1.2 每 0.4 一格
for (const x of [-1.2, 0, 1.2]) {
  const row = [];
  for (let s = 1.6; s <= 11.2; s += 0.4) row.push((L.heightAt(x, L.wallZ - s) - L.floorY(s) - L.bankY(x, s)).toFixed(2).padStart(5));
  console.log(`x=${x} 起伏 s=1.6..11.2：${row.join('')}`);
}
// 靶牌 / 栈桥离坡面（建一个完整的 sim，targets 构造时检查）
await RAPIER.init();
const sim = new Sim(RAPIER, lv, () => 0.5);
const T = sim.ext.targets;
console.log(`靶子构造检查：${T.warnings.length ? T.warnings.join('；') : '都 ≥ 要求'}；最近：${Object.entries(T.minClear).map(([k, v]) => `${k} ${v.toFixed(2)}`).join('，')}`);
const br = c.bridge;
let minB = 1e9;
for (let x = -L.outerW; x <= L.outerW; x += 0.1) if (Math.abs(x) < L.halfW) for (let ds = -0.7; ds <= 0.7; ds += 0.1) minB = Math.min(minB, br.deckY - lv.train.girderH - L.heightAt(x, L.wallZ - br.s - ds));
console.log(`栈桥板梁下沿离坡面最近（|x| < halfW） ${minB.toFixed(2)}`);
