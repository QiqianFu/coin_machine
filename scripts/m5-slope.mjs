// 第五关：冰沟起伏的整体验收。雪炮在整个角度范围里（朝向 × 俯角的网格 + 默认的自动摆动）各连投一批，统计：
//   坡上卡住（轻推兜底）、跑出沟沿 / 掉到雪面下、直接落到第二层（出沟口 0.7 秒后不在推板顶上）、落到推板上的横向分布，
//   以及每枚币在坡上的路线：左右拐了几次（横向速度换向）、跳起来过没有（离雪面 0.3 以上）、横向走了多远。
//   node scripts/m5-slope.mjs [每格枚数=40] [自动摆动的枚数=300]
//   环境变量 YAWS=-22,0,22 PITCHES=0,10,30 换网格；SEED 换种子
import RAPIER from '@dimforge/rapier3d-compat';
import { Sim } from '../src/sim.js';
import init from '../src/levels/level5.init.js';

await RAPIER.init();
// CFG=路径 换一份关卡配置（比如对比改前的起伏）
const level = (await import(process.env.CFG ? new URL(process.env.CFG, `file://${process.cwd()}/`).href : '../src/levels/level5.js')).default;
const PER = Number(process.argv[2] ?? 40);
const SWING_N = Number(process.argv[3] ?? 300);
const YAWS = (process.env.YAWS ?? '-22,-16,-8,0,8,16,22').split(',').map(Number);
const PITCHES = (process.env.PITCHES ?? '0,10,30').split(',').map(Number);
const SEED = Number(process.env.SEED ?? 1);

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

const total = { hops: 0, n: 0, stuck: 0, escaped: 0, offShelf: 0, lost: 0, turns: 0, jumped: 0, sway: 0, hist: new Array(8).fill(0), still: 0 };

function run(label, n, setup) {
  const sim = new Sim(RAPIER, level, rngFrom(SEED));
  sim.loadSnapshot(init);
  sim.warmup(0.5);
  const cn = sim.ext.cannon;
  setup(cn);
  const L = sim.ext.slope.L;
  const wallZ = L.wallZ;
  const items = [];
  let dropped = 0;
  let next = sim.time;
  const escapedIds = new Set();
  const r = { hops: 0, vSum: 0, vMax: 0, n: 0, escaped: 0, offShelf: 0, turns: 0, jumped: 0, sway: 0, hist: new Array(8).fill(0), lost: 0 };
  const t0 = sim.time;
  while ((dropped < n || items.length) && sim.time - t0 < n * 0.3 + 12) {
    if (dropped < n && sim.time >= next) {
      const c = sim.dropCoin();
      if (c) {
        dropped++;
        items.push({ c, phase: 0, sgn: 0, turns: 0, air: 0, x0: null, xmin: Infinity, xmax: -Infinity });
        next = sim.time + 0.3;
      }
    }
    sim.step();
    sim.events.length = 0;
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      const coin = it.c.coin;
      if (!coin) continue;
      if (coin.state !== 'live') {
        r.lost++;
        items.splice(i, 1);
        continue;
      }
      const p = coin.body.translation();
      if (it.phase === 0) {
        if (p.z < wallZ) {
          // 在坡上
          const h = L.heightAt(p.x, p.z);
          const d = p.y - h;
          if (it.x0 === null && d < 0.15) {
            it.x0 = p.x; // 第一次落坡
            it.sLand = wallZ - p.z;
          }
          if (it.x0 !== null) {
            it.xmin = Math.min(it.xmin, p.x);
            it.xmax = Math.max(it.xmax, p.x);
            // 跳：落坡之后又往下走了 0.6 以上，币的最低点离开雪面 0.15 以上（不算雪炮打下来那一下的弹跳；
            // 立着滚的币中心高，按币的倾角扣掉中心到最低点的高度）
            if (wallZ - p.z < it.sLand - 0.6) {
              const q = coin.body.rotation();
              const ay = Math.min(1, Math.abs(1 - 2 * (q.x * q.x + q.z * q.z)));
              const gap = d - (0.0575 * ay + 0.4 * Math.sqrt(1 - ay * ay));
              if (gap > it.air) it.air = gap;
              if (gap > 0.15 && !it.up) {
                it.up = true;
                it.hops = (it.hops || 0) + 1;
              } else if (gap < 0.05) it.up = false;
            }
            const vx = coin.body.linvel().x;
            const sg = vx > 0.6 ? 1 : vx < -0.6 ? -1 : 0;
            if (sg && it.sgn && sg !== it.sgn) it.turns++;
            if (sg) it.sgn = sg;
          }
          if (Math.abs(p.x) > L.halfW - 0.1 || d < -0.15 || p.z < wallZ - L.len - 0.6) {
            if (!escapedIds.has(coin.id)) {
              escapedIds.add(coin.id);
              r.escaped++;
              console.log(`    [${label}] 冰沟上异常 (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}) 雪面 ${h.toFixed(2)}`);
            }
          }
        } else {
          it.phase = 1;
          it.tLip = sim.time;
          const v = coin.body.linvel();
          it.vLip = Math.hypot(v.x, v.y, v.z);
          r.vSum += it.vLip;
          r.vMax = Math.max(r.vMax, it.vLip);
        }
      } else if (sim.time - it.tLip > 0.7) {
        r.n++;
        r.hist[Math.max(0, Math.min(7, Math.floor(p.x + 4)))]++;
        if (p.y < level.geo.shelfTopY - 0.1) {
          r.offShelf++;
          console.log(`    [${label}] 没落在推板上 (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}) 出沟口速度 ${it.vLip.toFixed(1)} 推板 z=${sim.pusherZ.toFixed(2)}`);
        }
        r.turns += it.turns;
        if (it.air > 0.15) r.jumped++;
        r.hops += it.hops || 0;
        if (it.x0 !== null) r.sway += it.xmax - it.xmin;
        items.splice(i, 1);
      }
    }
  }
  const sl = sim.ext.slope;
  const still = sim.coins.filter((c) => c.state === 'live' && sl.onSlope(c.body.translation())).length;
  const m = Math.max(1, r.n);
  console.log(
    `${label.padEnd(16)} 投 ${String(dropped).padStart(3)} 落到推板 ${String(r.n).padStart(3)}  卡坡轻推 ${sl.nudges}  跑出 ${r.escaped}  直落第二层 ${r.offShelf}  结束时坡上 ${still}  ` +
      `出沟口 ${(r.vSum / m).toFixed(1)}/${r.vMax.toFixed(1)}  平均拐 ${(r.turns / m).toFixed(2)} 次  跳起 ${((r.jumped / m) * 100).toFixed(0)}%（平均 ${(r.hops / m).toFixed(2)} 跳）  横向摆幅 ${(r.sway / m).toFixed(2)}  落点 [${r.hist.join(',')}]`,
  );
  total.n += r.n;
  total.stuck += sl.nudges;
  total.escaped += r.escaped;
  total.offShelf += r.offShelf;
  total.turns += r.turns;
  total.jumped += r.jumped;
  total.hops += r.hops;
  total.sway += r.sway;
  total.still += still;
  total.lost += r.lost;
  for (let k = 0; k < 8; k++) total.hist[k] += r.hist[k];
}

for (const pitch of PER > 0 ? PITCHES : []) {
  for (const yaw of YAWS) {
    run(`俯${pitch} 向${yaw}`, PER, (cn) => {
      cn.swing.amp = 0;
      cn.setAim(pitch, yaw);
    });
  }
}
if (SWING_N > 0) run('默认自动摆动', SWING_N, () => {});
const m = Math.max(1, total.n);
console.log(
  `\n合计：落到推板 ${total.n}，卡坡轻推 ${total.stuck}，跑出沟沿 / 掉到雪面下 ${total.escaped}，直落第二层 ${total.offShelf}，结束时还在坡上 ${total.still}，中途消失 ${total.lost}`,
);
console.log(`路线：平均拐 ${(total.turns / m).toFixed(2)} 次，跳起 ${((total.jumped / m) * 100).toFixed(0)}%（平均 ${(total.hops / m).toFixed(2)} 跳），横向摆幅 ${(total.sway / m).toFixed(2)}；落点 x（-4 ~ 4 每 1 一档）[${total.hist.join(', ')}]`);
