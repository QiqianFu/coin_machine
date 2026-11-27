// 第三关「星轮」的无头测试：一个一个放球，统计各坑的落球次数、从放行（落进盘面）到落坑的用时、兜底抖动 / 强制判定次数。
// 用法：node scripts/m3-test.mjs [球数=400] [burst|super]
//   burst：一次排进 12 个球（测排队、连放和多个球同时在盘里）
//   super：流星雨式的连发：每次 6 个球直接从管口接连落下，外圈反转加速（测多球同时在盘里）
// 环境变量 SEED 换种子；OVER='{"ball.restitution":0.5}' 临时改 disc 段的参数（点号路径）
import RAPIER from '@dimforge/rapier3d-compat';
import { Disc } from '../src/machines/m3/disc.js';
import level from '../src/levels/level3.js';

const N = Number(process.argv[2] ?? 400);
const mode = process.argv[3] || 'single';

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

const cfg = structuredClone({ ...level.m3.disc });
if (process.env.OVER) {
  for (const [k, v] of Object.entries(JSON.parse(process.env.OVER))) {
    const path = k.split('.');
    let o = cfg;
    for (const p of path.slice(0, -1)) o = o[p];
    o[path[path.length - 1]] = v;
  }
}

await RAPIER.init();
const disc = new Disc(RAPIER, cfg, rngFrom(Number(process.env.SEED ?? 1)));
const dt = 1 / level.physics.hz;
disc.setHz(level.physics.hz);
const L = disc.layout;
{
  const pts = L.path.points;
  let up = 0;
  for (let i = 1; i < pts.length; i++) if (pts[i].y > pts[i - 1].y) up++;
  console.log(`进球管：长 ${L.path.len.toFixed(1)}，起点高 ${pts[0].y.toFixed(2)} → 管口高 ${pts[pts.length - 1].y.toFixed(2)}，往上走的采样段 ${up} 个（应为 0），闸门在离起点 ${L.gateS.toFixed(1)} 处`);
}
console.log(
  `星轮：钉子 ${L.pegs.length} 颗，外圈 ${L.pockets} 个坑（内沿 ${L.Rin} / 坑底 ${L.Rout}），小转盘凹口里球心半径 ${L.spinners.map((s) => s.seatR.toFixed(2)).join(' / ')}，进球管长 ${L.path.len.toFixed(1)}`,
);

// 静态净空检查：钉-钉、钉-小转盘外沿、钉-坑壁内端都要大于球的直径
{
  const D = L.ballR * 2;
  let pp = Infinity;
  let ps = Infinity;
  let pr = Infinity;
  for (let i = 0; i < L.pegs.length; i++) {
    const a = L.pegs[i];
    for (let j = i + 1; j < L.pegs.length; j++) pp = Math.min(pp, Math.hypot(a.x - L.pegs[j].x, a.y - L.pegs[j].y) - 2 * a.r);
    for (const s of L.spinners) ps = Math.min(ps, Math.hypot(a.x - s.x, a.y - s.y) - s.R - a.r);
    pr = Math.min(pr, L.Rin - L.dividerT / 2 - Math.hypot(a.x, a.y) - a.r);
  }
  const sr = Math.min(...L.spinners.map((s) => L.Rin - Math.hypot(s.x, s.y) - s.R));
  const ok = pp > D && ps > D && pr > D && sr > D;
  console.log(`[静态] 球直径 ${D}；钉-钉 ${pp.toFixed(3)}，钉-小转盘 ${ps.toFixed(3)}，钉-坑壁 ${pr.toFixed(3)}，小转盘-坑壁 ${sr.toFixed(3)}${ok ? '' : '  !!! 有小于球直径的净空'}`);
}

const counts = new Array(L.pockets).fill(0);
const times = [];
const enterAt = new Map();
let done = 0;
let maxBalls = 0;
let stepMs = 0;
let steps = 0;
let spinnerHits = 0; // 被小转盘的凹口带着转过的次数（粗略：球心在凹口那一圈附近、速度和转盘表面速度相近）
const carried = new Set();

if (mode === 'burst') for (let i = 0; i < 12; i++) disc.enqueue();
let queued = mode === 'burst' ? 12 : 0;
const total = mode === 'burst' ? 12 : N;
let idleT = 0;
let wait = 0.3;
const jr = rngFrom(99); // 只决定两次投放之间等多久，不影响盘里的物理
while (done < total && disc.time < total * 60) {
  if (mode !== 'burst' && queued < N && !disc.busy) {
    idleT += dt;
    if (idleT > wait) {
      wait = 0.3 + jr() * 3;
      idleT = 0;
      if (mode === 'super') {
        disc.setTable(jr() < 0.5 ? 'super' : 'normal');
        const k = Math.min(6, N - queued);
        for (let i = 0; i < k; i++) disc.addExpress('gold', i * 0.45);
        queued += k;
      } else {
        disc.enqueue();
        queued++;
      }
    }
  }
  const t0 = performance.now();
  disc.step(dt);
  stepMs += performance.now() - t0;
  steps++;
  let n = 0;
  for (const b of disc.balls) {
    if (b.state !== 'play') continue;
    n++;
    for (let i = 0; i < L.spinners.length; i++) {
      const s = L.spinners[i];
      const d = Math.hypot(b.x - s.x, b.y - s.y);
      if (Math.abs(d - s.seatR) < 0.08 && Math.hypot(b.vx, b.vy) > 0.5) {
        const key = b.id * 10 + i;
        if (!carried.has(key)) {
          // 速度方向和转盘在这一点的切向一致才算「被带着转」
          const tx = (-(b.y - s.y) / d) * s.omega;
          const ty = ((b.x - s.x) / d) * s.omega;
          const along = (b.vx * tx + b.vy * ty) / (Math.hypot(tx, ty) * Math.hypot(b.vx, b.vy));
          if (along > 0.9) {
            carried.add(key);
            spinnerHits++;
          }
        }
      }
    }
  }
  maxBalls = Math.max(maxBalls, n);
  for (const e of disc.events) {
    if (e.type === 'enter') enterAt.set(e.id, disc.time);
    else if (e.type === 'result') {
      counts[e.index]++;
      times.push(disc.time - enterAt.get(e.id));
      done++;
    }
  }
  disc.events.length = 0;
}

times.sort((a, b) => a - b);
const q = (p) => times[Math.min(times.length - 1, Math.floor(p * times.length))].toFixed(2);
const exp = done / L.pockets;
const chi = counts.reduce((a, c) => a + ((c - exp) * (c - exp)) / exp, 0);
console.log(`模式 ${mode}：放了 ${queued} 个，落坑 ${done} 个；盘里同时最多 ${maxBalls} 个`);
console.log(`各坑：${counts.join(' / ')}（期望各 ${exp.toFixed(1)}，卡方 ${chi.toFixed(1)}，自由度 ${L.pockets - 1}：< 25 算均匀）`);
console.log(`落进盘面 → 落坑：p10 ${q(0.1)}s  p50 ${q(0.5)}s  p90 ${q(0.9)}s  最长 ${times[times.length - 1].toFixed(2)}s`);
console.log(`被小转盘凹口带着转过：${spinnerHits} 次（平均每球 ${(spinnerHits / Math.max(1, done)).toFixed(2)} 次）`);
console.log(`兜底：抖动 ${disc.nudges} 次，强制判定 ${disc.forced} 次`);
console.log(`每步平均 ${(stepMs / steps).toFixed(3)}ms`);
