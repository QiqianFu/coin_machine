// 第四关「藏宝岛」的山：硬币从山顶洞口的木滑槽出来、顺着沟滑下来、滑过石唇落到第一层，全过程的无头测试。
// 用法：node scripts/m4-mountain.mjs [drop|vault|all=all] [秒=120]
//   drop   按住投币（每 interval 秒一枚，INTERVAL 环境变量可改，默认 0.3）连投一段时间：
//          每枚硬币从投出到滑过石唇的用时、交接处的 x 分布（落点沿宽度方向散开了没有）、落到推板上还是直接掉到第二层、
//          山上的兜底轻推次数（应该是 0）、跑出山的区域的（应该是 0）、停投之后山上 / 石唇上有没有剩下的
//   vault  金库开闸全倒（出口在山顶）：倒出来的币都顺着沟滑到了第一层，没有卡在山上
// OVER='{"friction":0.2,"spout.amp":28}' 临时改 level4.js 的 mountain 段；SEED=3 换种子
import RAPIER from '@dimforge/rapier3d-compat';
import { Sim } from '../src/sim.js';
import level from '../src/levels/level4.js';
import snap from '../src/levels/level4.init.js';

const what = process.argv[2] ?? 'all';
const seconds = Number(process.argv[3] ?? 120);
const interval = Number(process.env.INTERVAL ?? 0.3);
const over = JSON.parse(process.env.OVER || '{}');
for (const [k, v] of Object.entries(over)) {
  const ks = k.split('.');
  let o = level.mountain;
  while (ks.length > 1) o = o[ks.shift()];
  o[ks[0]] = v;
}
await RAPIER.init();
let seed = Number(process.env.SEED ?? 1);
const rng = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
const m = level.mountain;
let failed = 0;
const check = (ok, msg) => {
  console.log(`${ok ? '  ✓' : '  ✗ 失败：'} ${msg}`);
  if (!ok) failed++;
};

function makeSim() {
  const sim = new Sim(RAPIER, level, rng);
  sim.loadSnapshot(snap);
  sim.warmup(0.3);
  return sim;
}

// 追踪交给核心世界之后的硬币：0.8 秒后看它落在哪
function tracker(sim) {
  const mt = sim.ext.mountain;
  const list = [];
  const xs = [];
  const vs = [];
  const up = { n: 0 };
  const land = { shelf: 0, bed: 0, other: 0 };
  mt.onHand = (nc) => {
    const p = nc.body.translation();
    const v = nc.body.linvel();
    xs.push(p.x);
    vs.push(Math.hypot(v.x, v.z));
    const q = nc.body.rotation();
    if (Math.abs(1 - 2 * (q.x * q.x + q.z * q.z)) < 0.5) up.n++;
    list.push({ c: nc, t: sim.time });
  };
  const update = () => {
    for (let i = list.length - 1; i >= 0; i--) {
      const it = list[i];
      if (sim.time - it.t < 0.8) continue;
      list.splice(i, 1);
      const p = it.c.body.translation();
      if (it.c.state !== 'live') land.other++;
      else if (p.y > level.geo.shelfTopY - 0.2 && p.z < sim.pusherZ + 0.6) land.shelf++;
      else if (p.y > -0.3 && p.y < 0.8) land.bed++;
      else {
        land.other++;
        console.log(`    落点异常 (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`);
      }
    }
  };
  return { xs, vs, up, land, update };
}

function hist(xs, lo, hi, n) {
  const b = new Array(n).fill(0);
  for (const x of xs) b[Math.max(0, Math.min(n - 1, Math.floor(((x - lo) / (hi - lo)) * n)))]++;
  return b;
}

// 石唇附近（核心世界里）停住的硬币：中心在悬崖面之前、比推板顶面高很多
function onLip(sim) {
  let n = 0;
  for (const c of sim.coins) {
    if (c.state !== 'live') continue;
    const p = c.body.translation();
    if (p.z < m.lip.z + 0.5 && p.y > m.lip.y - 0.4) n++;
  }
  return n;
}

if (what === 'drop' || what === 'all') {
  console.log(`[投币] 每 ${interval}s 投一枚，连投 ${seconds}s`);
  const sim = makeSim();
  const mt = sim.ext.mountain;
  const tr = tracker(sim);
  const times = [];
  const pend = new Map();
  let dropped = 0;
  let refused = 0;
  let next = sim.time;
  let maxOn = 0;
  const t0 = performance.now();
  const n = Math.round(seconds / sim.dt);
  for (let i = 0; i < n; i++) {
    if (sim.time >= next) {
      const r = sim.dropCoin();
      if (r) {
        dropped++;
        r.src = { id: dropped };
        pend.set(dropped, sim.time);
        next = sim.time + interval;
      } else refused++;
    }
    const before = mt.handed;
    sim.step();
    sim.events.length = 0;
    if (mt.handed > before) {
      for (const c of sim.coins.slice(-(mt.handed - before))) {
        const id = c.src && c.src.id;
        if (id && pend.has(id)) {
          times.push(sim.time - pend.get(id));
          pend.delete(id);
        }
      }
    }
    maxOn = Math.max(maxOn, mt.coins.length);
    tr.update();
  }
  // 停投，等山上的滑完
  for (let i = 0; i < Math.round(6 / sim.dt); i++) {
    sim.step();
    sim.events.length = 0;
    tr.update();
  }
  times.sort((a, b) => a - b);
  const q = (f) => (times.length ? times[Math.min(times.length - 1, Math.floor(f * times.length))].toFixed(2) : '-');
  console.log(`  投出 ${dropped} 枚（槽口被占着拒绝 ${refused} 次），交给核心世界 ${mt.handed} 枚；山上同时最多 ${maxOn} 枚`);
  console.log(`  投出 → 滑过石唇：p50 ${q(0.5)}s  p90 ${q(0.9)}s  最长 ${q(1)}s；在山上待得最久 ${mt.maxT.toFixed(2)}s`);
  const h = hist(tr.xs, -4, 4, 16);
  console.log(`  交接处的 x 分布（−4 ~ 4，每格 0.5）：${h.join(' ')}`);
  const sd = Math.sqrt(tr.xs.reduce((a, x) => a + x * x, 0) / Math.max(1, tr.xs.length));
  console.log(`  x 的均方根 ${sd.toFixed(2)}，最左 ${Math.min(...tr.xs).toFixed(2)}，最右 ${Math.max(...tr.xs).toFixed(2)}`);
  tr.vs.sort((a, b) => a - b);
  console.log(`  交接时的水平速度：p50 ${tr.vs[tr.vs.length >> 1]?.toFixed(2)}  最大 ${tr.vs[tr.vs.length - 1]?.toFixed(2)}；交接时立着的 ${tr.up.n} 枚`);
  console.log(`  落点：推板（第一层）${tr.land.shelf}，直接到第二层 ${tr.land.bed}，别处 / 已经结算 ${tr.land.other}`);
  check(mt.nudges === 0, `山上的兜底轻推 ${mt.nudges} 次${mt.lastNudge ? `（最后一次在 (${mt.lastNudge.x.toFixed(2)}, ${mt.lastNudge.y.toFixed(2)}, ${mt.lastNudge.z.toFixed(2)})）` : ''}`);
  check(mt.escapes === 0, `跑出山的区域 ${mt.escapes} 枚`);
  check(mt.coins.length === 0 && mt.rail.riders.length === 0, `停投 6 秒后山上还剩 ${mt.coins.length} 枚、槽里 ${mt.rail.riders.length} 枚`);
  check(mt.handed === dropped, `投出的都下了山（${mt.handed} / ${dropped}）`);
  const lip = onLip(sim);
  check(lip === 0, `石唇上停着的硬币 ${lip} 枚`);
  console.log(`  用时 ${((performance.now() - t0) / 1000).toFixed(1)}s`);
}

if (what === 'vault' || what === 'all') {
  console.log('[金库全倒] 出币管的出口在山顶');
  const sim = makeSim();
  const mt = sim.ext.mountain;
  const v = sim.vault;
  const tr = tracker(sim);
  const want = v.open(v.count);
  let t = 0;
  let maxOn = 0;
  while ((v.busy || mt.coins.length) && t < 60) {
    for (let i = 0; i < 12; i++) {
      sim.step();
      sim.events.length = 0;
      tr.update();
      maxOn = Math.max(maxOn, mt.coins.length);
    }
    t += 0.1;
  }
  for (let i = 0; i < Math.round(2 / sim.dt); i++) {
    sim.step();
    sim.events.length = 0;
    tr.update();
  }
  console.log(`  开闸放 ${want} 枚：放出 ${v.released}、出币管出口生成 ${v.spawned}、下了山 ${mt.handed}，用时 ${t.toFixed(1)}s，山上同时最多 ${maxOn} 枚`);
  console.log(`  交接处的 x 分布：${hist(tr.xs, -4, 4, 16).join(' ')}`);
  console.log(`  落点：推板 ${tr.land.shelf}，第二层 ${tr.land.bed}，别处 / 已经结算 ${tr.land.other}`);
  check(mt.handed === v.spawned && mt.coins.length === 0, `倒到山上的币都下了山（${mt.handed} / ${v.spawned}），山上剩 ${mt.coins.length}`);
  check(mt.nudges === 0 && mt.escapes === 0, `兜底轻推 ${mt.nudges}、跑出山 ${mt.escapes}`);
  check(onLip(sim) === 0, `石唇上停着的硬币 ${onLip(sim)} 枚`);
  check(v.audit().ok, `金库数量守恒 ${JSON.stringify(v.audit())}`);
}

if (failed) {
  console.log(`\n${failed} 项失败`);
  process.exit(1);
}
console.log('\n全部通过');
