// 第六关（淘金峡谷）机关的无头测试。
//   node scripts/m6-test.mjs rocket [发数=600]     火箭打气球：各气球命中次数（卡方）、相邻两次相关、超时 / 最低点 / 最长飞行；
//                                                 风随机（WIND=数字 固定风）；超级阶段的 5 连发；金矿斗的金火箭（多发一枚）
//   node scripts/m6-test.mjs cannon [每组秒=12]    淘金炮：自动扫的整个范围 × 各种风连投（自动扫一段 + 三档俯角 × 两头 / 正中固定角度）：
//                                                 坡上轻推、跑出峡谷、直接落到第二层、停投后还在峡谷里的
//   node scripts/m6-test.mjs targets              靶子：炮自动扫，瞄准线对上哪个靶就开炮：倒了、倒下后不自己立起来、全中后一起立起来、没有币停在靶子附近
//   node scripts/m6-test.mjs train [每种编组秒=40]  火车：几种编组（普通矿斗 / 水罐车 / 金矿斗）× 最慢 / 最快车速，往车上打币：
//                                                 每节每趟只算一次进筐、金矿斗记成金的、斗里的币不穿模不被甩出去、都进了金库、金库数量守恒
//   node scripts/m6-test.mjs chain [秒=120]        带规则层：炮自动扫、连投 + 抽奖 + 奖励（硬币 / 小球从炮口出来）+ 超级阶段，看没有卡住的
//   node scripts/m6-test.mjs compare [秒=120]      给用户参考的统计：「乱按」（固定间隔连投）和「看准了再按」（瞄准线对着矿斗 / 靶子才开炮）
//                                                 各打 sec 秒的进筐次数、打倒靶子数
//   node scripts/m6-test.mjs all
// 环境变量：SEED 换种子，WIND 固定风。
import RAPIER from '@dimforge/rapier3d-compat';
import { Sim } from '../src/sim.js';
import { Rules } from '../src/rules.js';
import level from '../src/levels/level6.js';
import wheelCfg from '../src/levels/level6.wheel.js';

const MODE = process.argv[2] || 'all';
// OVER='{"rockets.fuse":[0.6,2.4]}'：临时覆盖关卡配置里的参数（点号路径）
if (process.env.OVER) {
  for (const [k, v] of Object.entries(JSON.parse(process.env.OVER))) {
    const ks = k.split('.');
    let o = level;
    for (const kk of ks.slice(0, -1)) o = o[kk];
    o[ks[ks.length - 1]] = v;
  }
}
const ARG = Number(process.argv[3]);
let seed = Number(process.env.SEED ?? 6060);
const rng = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
await RAPIER.init();
let init = null;
try {
  init = (await import('../src/levels/level6.init.js')).default;
} catch {
  init = null;
}

let failed = 0;
const check = (ok, msg) => {
  console.log(`${ok ? '  ✓' : '  ✗ 失败：'} ${msg}`);
  if (!ok) failed++;
};

function makeSim() {
  const sim = new Sim(RAPIER, level, rng);
  if (init) sim.loadSnapshot(init);
  else {
    sim.prefill();
    sim.warmup(2);
  }
  if (process.env.WIND !== undefined) sim.ext.wind.fix(Number(process.env.WIND));
  return sim;
}
const run = (sim, sec, each) => {
  const n = Math.round(sec / sim.dt);
  for (let i = 0; i < n; i++) {
    sim.step();
    if (each) each(sim);
    sim.events.length = 0;
  }
};

// ---------------- 「看准了再按」：瞄准线（加上当前的风）这一发会不会落进没进过币的矿斗 / 打中立着的靶子 ----------------
// 按下到出炮口要 feedLen / feedSpeed 秒（暗管），这段时间里炮还在转：按出炮那一刻的角度算
const LEAD = level.cannon.feedLen / level.cannon.feedSpeed;
const pathBuf = [];
const pathBuf2 = [];
function shotPath(sim, withWind, extra = 0, buf = pathBuf) {
  const c = sim.ext.cannon;
  const p0 = c.pitch;
  const y0 = c.yaw;
  if (c.auto) {
    const r = c.autoAt(c.autoT + LEAD + extra);
    c._set(r.pitch, r.yaw);
  }
  const w = withWind ? sim.ext.wind.w * (level.wind.coinK ?? 1) : 0;
  c.predict(buf, 0.006, w);
  c._set(p0, y0);
  return buf;
}
// 瞄准线穿过靶牌平面的那一点离靶心多远（移动靶按硬币到达那一刻的位置；穿不过 / 那时在棚里 = Infinity）
function targetMiss(T, t, pts, extra = 0) {
  const z = t.hinge.z;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    if (a.z > z || b.z < z) continue;
    const k = (z - a.z) / (b.z - a.z || 1);
    const x = a.x + (b.x - a.x) * k;
    const y = a.y + (b.y - a.y) * k;
    const p = T._pos(t, T.time + LEAD + extra + a.t + (b.t - a.t) * k);
    if (p.hidden) return Infinity;
    const cy = p.y - 0.14 - t.drop - t.shape.h / 2;
    return Math.hypot(x - p.x, y - cy);
  }
  return Infinity;
}
// 返回 { kind: 'hopper' | 'target', ... } 或 null
function goodShot(sim, { hoppers = true, targets = true, withWind = true } = {}) {
  const ext = sim.ext;
  const pts = shotPath(sim, withWind);
  const tr = ext.train;
  if (hoppers && tr.phase === 'run') {
    for (const q of pts) {
      if (Math.abs(q.z - tr.z) > 0.25) continue;
      const ly = q.y - tr.deckY;
      if (ly < 0.35 || ly > 1.0) continue;
      const dt = LEAD + q.t;
      for (const car of tr.hoppers) {
        if (car.scored) continue;
        const x = car.x + tr.v * dt;
        if (Math.abs(x) > tr.portalX - 0.5) continue;
        if (Math.abs(q.x - x) < car.dim.len / 2 - car.dim.wallT - 0.32) return { kind: 'hopper', car };
      }
      break;
    }
  }
  if (targets) {
    const T = ext.targets;
    for (const t of T.list) {
      if (t.state !== 'up') continue;
      // 玩家的做法：瞄准线（硬币中心的轨迹）正好穿过靶牌中间那一块的那一下开炮（再等一下会更准的话就再等等）
      const d = targetMiss(T, t, pts);
      if (d < t.shape.r * 0.5 && d <= targetMiss(T, t, shotPath(sim, withWind, 1 / 30, pathBuf2), 1 / 30)) return { kind: 'target', t };
    }
  }
  return null;
}

// ---------------- 火箭打气球 ----------------
function chi2(counts) {
  const n = counts.reduce((a, b) => a + b, 0);
  const e = n / counts.length;
  return counts.reduce((a, c) => a + ((c - e) * (c - e)) / e, 0);
}
// 卡方临界值（df = k − 1，α = 0.01）：k = 12 → 24.7
const CRIT = { 11: 24.7 };

if (MODE === 'rocket' || MODE === 'all') {
  console.log('火箭打气球');
  const sim = new Sim(RAPIER, level, rng);
  const range = sim.ext.range;
  const wind = sim.ext.wind;
  if (process.env.WIND !== undefined) wind.fix(Number(process.env.WIND));
  const N = ARG || 600;
  const n = range.ring.n;
  const counts = new Array(n).fill(0);
  const pair = Array.from({ length: n }, () => new Array(n).fill(0));
  let prev = -1;
  let done = 0;
  let maxFlight = 0;
  let timeouts = 0;
  let lowest = Infinity;
  const dt = sim.dt;
  let t = 0;
  let next = 0;
  while (done < N) {
    t += dt;
    wind.step(dt);
    const tube = [0, 1, 2].find((i) => range.tubeFree(i));
    if (t >= next && range.rockets.length < 2 && tube !== undefined) {
      range.launch(tube);
      next = t + 1.0 + rng() * 1.5; // 发射间隔也随机（游戏里由进筐决定）
    }
    range.events.length = 0;
    range.step(dt);
    for (const e of range.events) {
      if (e.type !== 'pop') continue;
      counts[e.slot]++;
      if (prev >= 0) pair[prev][e.slot]++;
      prev = e.slot;
      done++;
      if (e.timeout) timeouts++;
      if (e.flight > maxFlight) maxFlight = e.flight;
    }
    for (const rk of range.rockets) if (rk.y < lowest) lowest = rk.y;
    if (t > N * 10) break;
  }
  const x2 = chi2(counts);
  console.log(`  ${done} 发：${counts.join(' / ')}`);
  check(x2 < CRIT[n - 1], `命中分布卡方 ${x2.toFixed(1)}（df ${n - 1}，1% 临界 ${CRIT[n - 1]}）`);
  // 相邻两次：「下一发相对上一发差几格」应该也均匀
  const diff = new Array(n).fill(0);
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) diff[(b - a + n) % n] += pair[a][b];
  const xd = chi2(diff);
  console.log(`  相邻两发相差的格数：${diff.join(' / ')}`);
  check(xd < CRIT[n - 1], `相邻两发不相关：差值分布卡方 ${xd.toFixed(1)}`);
  check(timeouts === 0, `超时没撞上（兜底判定）${timeouts} 次`);
  check(maxFlight < 3, `最长飞行 ${maxFlight.toFixed(2)} 秒；最低点 y=${lowest.toFixed(2)}（发射架 ${level.rockets.pads[0].y}）`);

  // 超级阶段：带抽奖机，排一次 super → 5 连发，都是 super 表
  const lot = sim.ext.createLottery(wheelCfg, rng);
  const settle = () => {
    for (let i = 0; i < 120 * 5 && range.busy; i++) range.step(dt);
  };
  const drain = (res) => {
    for (let i = 0; i < 120 * 20 && (lot.busy || res.length === 0); i++) {
      range.events.length = 0;
      range.step(dt);
      lot.update(dt);
      for (const e of lot.events) if (e.type === 'result') res.push(e);
      lot.events.length = 0;
    }
  };
  settle();
  lot.enqueue({ mode: 'super' });
  const res = [];
  drain(res);
  check(res.length === level.rockets.timing.superShots && res.every((e) => e.mode === 'super'), `超级阶段连发 ${res.length} 枚，全部按超级奖表发奖（${res.map((e) => e.seg.text.replace('\n', '')).join('、')}）`);
  check(!lot.busy && lot.mode === 'normal', `超级阶段结束后回到普通阶段（mode ${lot.mode}）`);

  // 金矿斗：规则层每处理一个 'basket' 调一次 enqueue，抽奖机按 basketTags 认出金的 → 两枚金火箭；普通的一枚
  settle();
  const launched = [];
  const origLaunch = range.launch.bind(range);
  range.launch = (tube, opt) => {
    const rk = origLaunch(tube, opt);
    launched.push(rk);
    return rk;
  };
  sim.ext.basketTags.push({ gold: true }, { gold: false });
  lot.enqueue();
  lot.enqueue();
  const res2 = [];
  drain(res2);
  range.launch = origLaunch;
  // 只看普通阶段的（金火箭撞上「超级」气球的话，后面会多出超级阶段的 5 连发）
  const normal = launched.filter((r) => r.stage === 'normal');
  const goldN = normal.filter((r) => r.gold).length;
  const res2n = res2.filter((e) => e.mode === 'normal');
  const goldRes = res2n.filter((e) => e.seg.label.startsWith('金火箭')).length;
  check(normal.length === 3 && goldN === 2 && goldRes === 2 && res2n.length === 3, `金矿斗进筐 = 两枚金火箭、普通矿斗一枚：普通阶段发了 ${normal.length} 枚（金 ${goldN}），出结果 ${res2n.length} 次（标「金火箭」${goldRes}）${launched.length > normal.length ? `；打中超级气球，又连发了 ${launched.length - normal.length} 枚` : ''}`);
}

// ---------------- 淘金炮 ----------------
// 跑一组：固定角度（或自动扫）和风，连投 sec 秒，再停投等 settle 秒。返回统计
function cannonRun(pitch, yaw, w, sec, opts = {}) {
  const sim = makeSim();
  const ext = sim.ext;
  if (pitch !== null) ext.cannon.setAim(pitch, yaw);
  ext.wind.fix(w);
  const L = ext.canyon.L;
  const g = level.geo;
  const tracked = new Map();
  let bed = 0;
  let escaped = 0;
  let shelf = 0;
  let dropped = 0;
  let next = 0;
  const interval = opts.interval ?? 0.3;
  const total = sec + (opts.settle ?? 8);
  const n = Math.round(total / sim.dt);
  const nud0 = ext.canyon.nudges;
  const knocks0 = ext.targets.knocks;
  const tStart = sim.time; // 开局快照的时间不是 0
  const exitV = [];
  const exitX = [];
  const cy = ext.canyon;
  const hops0 = cy.hops;
  const turns0 = cy.turns;
  const steps0 = cy.slopeSteps;
  for (let i = 0; i < n; i++) {
    if (sim.time < tStart + sec && sim.time >= next) {
      const r = sim.dropCoin();
      if (r) {
        dropped++;
        tracked.set(r, { t: sim.time, out: false, landed: false });
      }
      next = sim.time + interval;
    }
    sim.step();
    sim.events.length = 0;
    for (const [r, tr] of tracked) {
      if (!r.coin) continue;
      const c = r.coin;
      if (c.state !== 'live') {
        tracked.delete(r);
        continue;
      }
      const p = c.body.translation();
      if (!Number.isFinite(p.x) || Math.abs(p.x) > L.outerW + 0.6 || p.z < L.wallZ - L.len - 0.8 || p.y > L.topY + 9) {
        escaped++;
        tracked.delete(r);
        continue;
      }
      if (!tr.landed && p.z > L.wallZ + 0.05) {
        // 刚出沟口：0.7 秒后看它在第一层还是第二层
        tr.landed = sim.time;
        const v = c.body.linvel();
        exitV.push(Math.hypot(v.x, v.y, v.z));
        exitX.push(p.x);
      }
      if (tr.landed && sim.time - tr.landed > 0.7) {
        if (p.y > g.shelfTopY - 0.2 && p.z < sim.pusherZ + 0.2) shelf++;
        else bed++;
        tracked.delete(r);
      }
    }
  }
  // 结束时还在峡谷里（停投 settle 秒之后）
  let stuck = 0;
  for (const c of sim.coins) {
    if (c.state === 'live' && ext.canyon.onSlope(c.body.translation())) {
      stuck++;
      if (process.env.DEBUG) {
        const p = c.body.translation();
        console.log(`    [还在峡谷] id=${c.id} (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`);
      }
    }
  }
  exitV.sort((a, b) => a - b);
  const q = (k) => (exitV.length ? exitV[Math.min(exitV.length - 1, Math.floor(k * exitV.length))].toFixed(1) : '-');
  return { exit: `${q(0.5)}/${q(0.9)}/${q(1)}`, exitX, hops: cy.hops - hops0, turns: cy.turns - turns0, slopeT: (cy.slopeSteps - steps0) * sim.dt, dropped, shelf, bed, escaped, stuck, nudges: ext.canyon.nudges - nud0, knocks: ext.targets.knocks - knocks0, train: ext.train.stats, sim };
}

if (MODE === 'cannon' || MODE === 'all') {
  console.log('淘金炮：自动扫的范围 × 风');
  const sec = ARG || 12;
  const au = level.cannon.auto;
  const W = process.env.WIND !== undefined ? [Number(process.env.WIND)] : [-level.wind.max, 0, level.wind.max];
  const tot = { dropped: 0, shelf: 0, bed: 0, escaped: 0, stuck: 0, nudges: 0, knocks: 0, basket: 0, hops: 0, turns: 0, slopeT: 0 };
  const allX = [];
  const show = (label, r) => {
    for (const k of Object.keys(tot)) tot[k] += k === 'basket' ? r.train.basket : r[k];
    allX.push(...r.exitX);
    const bad = r.bed + r.escaped + r.stuck + r.nudges;
    console.log(`  ${label}：投 ${r.dropped}，第一层 ${r.shelf}，直接第二层 ${r.bed}，跑出峡谷 ${r.escaped}，停投后还在峡谷 ${r.stuck}，坡上轻推 ${r.nudges}，打倒靶 ${r.knocks}，进筐 ${r.train.basket}，出沟口速度 p50/p90/max ${r.exit}${bad ? '  ←' : ''}`);
  };
  // 自动扫：每种风连投 6 个完整的俯角循环
  const cyc = (au.period * au.order.length) / 2;
  if (process.env.PITCH === undefined) for (const w of W) show(`自动扫 ${(6 * cyc).toFixed(0)} 秒 风 ${String(w).padStart(4)}`, cannonRun(null, 0, w, 6 * cyc));
  // 固定角度：各档俯角、两档中间（换档时扫过）、档位外再多 4° × 两头 / 正中（PITCH / YAW 环境变量只跑一个角度）
  const lo = Math.min(...au.tiers);
  const hi = Math.max(...au.tiers);
  const pitches = process.env.PITCH !== undefined ? [Number(process.env.PITCH)] : [...new Set([lo - 4, ...au.tiers, Math.round((lo + hi) / 2), hi + 4])];
  const yaws = process.env.YAW !== undefined ? [Number(process.env.YAW)] : [-au.yaw, 0, au.yaw];
  for (const p of pitches) {
    for (const y of yaws) {
      for (const w of W) show(`俯角 ${String(p).padStart(3)} 朝向 ${String(y).padStart(3)} 风 ${String(w).padStart(4)}`, cannonRun(p, y, w, sec));
    }
  }
  check(tot.bed === 0, `直接落到第二层的 ${tot.bed} 枚（共投 ${tot.dropped}）`);
  check(tot.escaped === 0, `跑出峡谷的 ${tot.escaped} 枚`);
  check(tot.stuck === 0, `停投 8 秒后还在峡谷里（卡在坡上 / 桥上 / 靶子后面）的 ${tot.stuck} 枚`);
  check(tot.nudges === 0, `坡上卡住兜底轻推 ${tot.nudges} 次`);
  console.log(`  合计打倒靶子 ${tot.knocks} 次，进筐 ${tot.basket} 次`);
  // 坡上的行为（坡面打磨轮加的统计）：每枚落地后又腾空几次、横向速度换几次方向、在坡上待多久；出沟口的 x 分布（落到第一层铺不铺得开）
  allX.sort((a, b) => a - b);
  const qx = (k) => (allX.length ? allX[Math.min(allX.length - 1, Math.floor(k * allX.length))].toFixed(2) : '-');
  const n = Math.max(1, tot.dropped);
  console.log(`  坡上：每枚腾空 ${(tot.hops / n).toFixed(2)} 次、横向换向 ${(tot.turns / n).toFixed(2)} 次、待 ${(tot.slopeT / n).toFixed(2)} 秒；出沟口 x 的 p10/p50/p90 ${qx(0.1)}/${qx(0.5)}/${qx(0.9)}`);
}

// ---------------- 靶子 ----------------
if (MODE === 'targets' || MODE === 'all') {
  console.log('靶子（炮自动扫，瞄准线对上靶子才开炮）');
  const sim = makeSim();
  const ext = sim.ext;
  ext.wind.fix(0);
  const T = ext.targets;
  // 火车停在山里（不挡弹道）：这里只测靶子本身
  ext.train.phase = 'wait';
  ext.train.t = 1e9;
  const tries = new Array(T.list.length).fill(0);
  const fellAt = new Array(T.list.length).fill(-1);
  let sweepAt = -1;
  let resetSeen = false;
  let next = 0;
  let stayedDown = true;
  const t0 = sim.time;
  for (let i = 0; i < 120 * 90 && sweepAt < 0; i++) {
    if (sim.time >= next) {
      const g = goodShot(sim, { hoppers: false, withWind: false });
      if (g && sim.dropCoin()) {
        tries[g.t.i]++;
        if (process.env.DEBUG) console.log(`    [开炮] t=${sim.time.toFixed(2)} 靶 ${g.t.i} 俯角 ${ext.cannon.pitch.toFixed(1)} 朝向 ${ext.cannon.yaw.toFixed(1)} 档 ${ext.cannon.tier}`);
        next = sim.time + 0.9; // 一发一发地打，等上一发的结果
      }
    }
    sim.step();
    sim.events.length = 0;
    for (const t of T.list) if (fellAt[t.i] < 0 && t.state !== 'up') fellAt[t.i] = sim.time;
    // 倒下的靶子在全中之前一直倒着
    for (const t of T.list) if (fellAt[t.i] >= 0 && sweepAt < 0 && (t.state === 'up' || t.state === 'rise')) stayedDown = false;
    if (T.sweeps > 0 && sweepAt < 0) sweepAt = sim.time;
  }
  for (const t of T.list) {
    const kind = { disc: '圆靶', pan: '淘金盘', can: '铁罐', cactus: '仙人掌' }[t.kind];
    const where = `轨道 ${t.track.i}（s=${t.track.cfg.s}，${t.track.mode === 'loop' ? '循环链' : '往返'}）`;
    check(fellAt[t.i] >= 0, `靶子 ${t.i}（${kind}，${where}，${t.points} 分）：瞄准开了 ${tries[t.i]} 炮 → ${fellAt[t.i] >= 0 ? `第 ${(fellAt[t.i] - t0).toFixed(1)} 秒倒了` : '没倒'}`);
  }
  check(stayedDown, `倒下的靶子在全中之前没有自己立起来（最早倒下的那个倒了 ${(sweepAt - Math.min(...fellAt.filter((x) => x >= 0))).toFixed(1)} 秒）`);
  check(T.sweeps === 1 && ext.stats.sweepBalls === 1, `全打倒 → 全中 ${T.sweeps} 次，奖励小球 ${ext.stats.sweepBalls} 个（第 ${(sweepAt - t0).toFixed(1)} 秒）`);
  // 全中之后 resetDelay + riseTime 秒内一起立起来
  let allUp = -1;
  for (let i = 0; i < 120 * 5 && allUp < 0; i++) {
    sim.step();
    sim.events.length = 0;
    for (const e of ext.events) if (e.type === 'reset') resetSeen = true;
    ext.events.length = 0;
    if (T.allUp) allUp = sim.time;
  }
  check(allUp > 0 && resetSeen, `全中后 ${(allUp - sweepAt).toFixed(2)} 秒全部一起立起来（resetDelay ${level.targets.resetDelay} + riseTime ${level.targets.riseTime}）`);
  run(sim, 8);
  let near = 0;
  for (const c of sim.coins) {
    if (c.state !== 'live') continue;
    const p = c.body.translation();
    // 靶子都悬在坡面 1 以上：停在坡上的币本来就不该有（这里数峡谷里停着的币）
    if (ext.canyon.onSlope(p)) near++;
  }
  check(near === 0 && T.warnings.length === 0, `打完 8 秒后峡谷里停着的币 ${near} 枚；轨道 / 拉杆 / 靶牌离坡面都在 1（靶牌 0.9）以上（${T.warnings.length ? T.warnings.join('；') : '构造检查没有警告'}）`);
}

// ---------------- 火车 ----------------
if (MODE === 'train' || MODE === 'all') {
  console.log('火车：各种编组 × 车速，往车上打币');
  const sec = ARG || 40;
  const consists = [
    ['hopper', 'hopper', 'hopper'],
    ['hopper', 'tank', 'hopper', 'gold'],
    ['hopper', 'gold', 'tank', 'hopper', 'tank'],
  ];
  const speeds = [level.train.speed[0], level.train.speed[1]];
  let failBasket = 0;
  let totBasket = 0;
  let totGold = 0;
  let totIn = 0;
  let through = 0;
  let flung = 0;
  let knocked = 0;
  let auditBad = 0;
  let leftBehind = 0;
  const tankHit = new Set(); // 打到水罐车顶上（弹开）的币
  let collectBad = 0;
  for (const kinds of consists) {
    for (const sp of speeds) {
      const sim = makeSim();
      const ext = sim.ext;
      ext.wind.fix(0);
      const tr = ext.train;
      tr.forceKinds = kinds;
      tr.forceSpeed = sp;
      tr.phase = 'wait';
      tr.t = 0.2;
      tr.trip = 1; // 跳过开局那一趟的固定编组
      const v = sim.vault;
      const st0 = { ...tr.stats };
      const perTrip = new Map(); // trip → Map(car → { coins, baskets })
      let next = 0;
      const wasIn = new Map();
      const lastIn = new Map();
      const spill = new Set();
      const inHop = new Set();
      const n = Math.round(sec / sim.dt);
      let tripBaskets = 0;
      let curTrip = tr.trip;
      const tripCheck = () => {
        // 这一趟：进筐次数 = 有币落进去的敞口矿斗数（每节一次）
        const m = perTrip.get(curTrip);
        if (!m) return;
        let cars = 0;
        let bad = 0;
        for (const [, r] of m) {
          if (r.coins > 0) cars++;
          if (r.baskets > 1) bad++;
        }
        if (bad || tripBaskets !== cars) failBasket++;
        tripBaskets = 0;
      };
      for (let i = 0; i < n; i++) {
        // 每 0.3 秒一发：矿斗那档俯角，朝向在 ±10° 里随机（落在栈桥正中一段）
        if (sim.time >= next) {
          ext.cannon.setAim(level.cannon.auto.tiers[2] + (rng() * 2 - 1) * 2, -10 + 20 * rng());
          sim.dropCoin();
          next = sim.time + 0.3;
        }
        sim.step();
        for (const e of sim.events) if (e.type === 'basket') tripBaskets++;
        sim.events.length = 0;
        if (tr.trip !== curTrip) {
          tripCheck();
          curTrip = tr.trip;
        }
        for (const e of tr.events) {
          if (e.type !== 'hopper') continue;
          if (!perTrip.has(tr.trip)) perTrip.set(tr.trip, new Map());
          const m = perTrip.get(tr.trip);
          const key = e.car;
          if (!m.has(key)) m.set(key, { coins: 0, baskets: 0 });
          const r = m.get(key);
          r.coins++;
          if (e.scored) r.baskets++;
        }
        tr.events.length = 0;
        for (const c of sim.coins) {
          if (c.state !== 'live') continue;
          const prev = wasIn.get(c);
          const p = c.body.translation();
          if (c.hopper) {
            if (!prev) lastIn.set(c.hopper, sim.time);
            inHop.add(c);
            if (p.y < tr.deckY + 0.2) through++;
          } else if (prev && c.basketed && (Math.abs(p.x - prev.x) > 0.75 || Math.abs(p.z - tr.z) > 0.6)) {
            // 进过筐的币离开了矿斗（不是进隧道被收走）
            if (sim.time - (lastIn.get(prev) ?? -9) < 0.5) knocked++;
            else {
              flung++;
              if (process.env.DEBUG) console.log(`    [出斗] t=${sim.time.toFixed(2)} v=${tr.v.toFixed(2)} p=(${p.x.toFixed(2)},${(p.y - tr.deckY).toFixed(2)},${(p.z - tr.z).toFixed(2)}) 车 x=${prev.x.toFixed(2)}`);
            }
          } else if (prev && c.basketed) spill.add(c);
          // 打到水罐车上（罐顶附近）的币
          if (!prev && !c.hopper && tr.phase === 'run' && Math.abs(p.z - tr.z) < 0.7 && p.y > tr.deckY + 0.9 && p.y < tr.deckY + 1.6) {
            for (const car of tr.cars) if (car.kind === 'tank' && Math.abs(p.x - car.x) < car.len / 2) tankHit.add(c);
          }
          wasIn.set(c, c.hopper || null);
        }
        if (!v.audit().ok) auditBad++;
      }
      tripCheck();
      run(sim, 15);
      const st = tr.stats;
      totBasket += st.basket - st0.basket;
      totGold += st.gold - st0.gold;
      totIn += st.inHopper - st0.inHopper;
      if (st.collected - st0.collected !== st.vaulted - st0.vaulted + st.dropped - st0.dropped) collectBad++;
      const left = [...inHop].filter((c) => c.basketed && c.state === 'live').length;
      const spilled = [...spill].filter((c) => c.state === 'live').length;
      leftBehind += Math.max(0, left - spilled);
      let stuck = 0;
      for (const c of sim.coins) if (c.state === 'live' && ext.canyon.onSlope(c.body.translation())) stuck++;
      console.log(`  编组 [${kinds.join(' ')}] 车速 ${sp}：${st.trains - st0.trains} 趟，进筐 ${st.basket - st0.basket}（金 ${st.gold - st0.gold}），落进斗里的币 ${st.inHopper - st0.inHopper}，运走 ${st.collected - st0.collected}（进金库 ${st.vaulted - st0.vaulted}），停投 15 秒后峡谷里剩 ${stuck}`);
      if (stuck) leftBehind += stuck;
    }
  }
  check(totBasket > 0 && totGold > 0, `进筐 ${totBasket} 次（其中金矿斗 ${totGold}），落进斗里的币 ${totIn} 枚`);
  check(failBasket === 0, `每节矿斗每趟只算一次进筐：进筐次数和「有币落进去的车厢数」对不上的趟数 ${failBasket}`);
  check(through === 0 && flung === 0, `斗里的币穿模到车底以下 ${through} 次、被车甩出斗 ${flung} 次（被后来砸进斗的币撞出去的 ${knocked} 枚，算正常碰撞）`);
  check(collectBad === 0 && auditBad === 0, `进隧道收走 = 进金库 + 满了没收；金库每步核对数量守恒（不对 ${auditBad} 次）`);
  check(leftBehind === 0, `停投后峡谷里 / 桥上没有剩下的币（${leftBehind}）；打到水罐车顶上弹开的 ${tankHit.size} 枚`);
}

// ---------------- 带规则层的整链 ----------------
if (MODE === 'chain' || MODE === 'all') {
  console.log('整链（规则层 + 炮自动扫 + 抽奖 + 奖励从炮口出来）');
  const sec = ARG || 120;
  const sim = makeSim();
  const rules = new Rules(level, wheelCfg, sim, rng);
  const ext = sim.ext;
  rules.balance = 100000;
  const counts = { result: 0, super: 0, gold: 0, ball: 0, basket: 0 };
  let superSeen = false;
  const n = Math.round(sec / sim.dt);
  let next = 0;
  for (let i = 0; i < n; i++) {
    if (sim.time >= next) {
      rules.playerDrop();
      next = sim.time + 0.3;
    }
    if (i === Math.round(n / 3)) rules.debugSpin('super');
    rules.step();
    for (const e of rules.events) {
      if (e.type === 'result') {
        counts.result++;
        if (e.mode === 'super') counts.super++;
        if (e.seg && e.seg.label.startsWith('金火箭')) counts.gold++;
      } else if (e.type === 'ballReward') counts.ball++;
      else if (e.type === 'basket') counts.basket++;
    }
    if (rules.wheel.mode === 'super') superSeen = true;
    rules.events.length = 0;
  }
  // 停投等结算完
  let waited = 0;
  for (let i = 0; i < 120 * 400 && rules.busy; i++) {
    rules.step();
    rules.events.length = 0;
    waited++;
  }
  const busyAfter = rules.busy;
  const busyWhy = `模式 ${rules.mode}，抽奖 ${rules.wheel.busy}，待出币 ${rules.payoutPending}，终极大奖 ${rules.finale.phase}/排队 ${rules.finale.queued}`;
  for (let i = 0; i < 120 * 8; i++) {
    rules.step();
    rules.events.length = 0;
  }
  let stuck = 0;
  for (const c of sim.coins) if (c.state === 'live' && ext.canyon.onSlope(c.body.translation())) stuck++;
  console.log(`  进筐 ${counts.basket}（金矿斗 ${ext.train.stats.gold}），抽奖结果 ${counts.result}（超级 ${counts.super}，金火箭 ${counts.gold}），奖励小球 ${counts.ball}，打倒靶子 ${ext.stats.knocks}（全中 ${ext.stats.sweeps}），积分 ${rules.score}`);
  check(counts.result > 0 && superSeen, `有抽奖结果、进过超级阶段`);
  check(ext.ballQueue.length === 0 && ext.cannon.riders.length === 0, `奖励小球都从炮口打出来了（排队 ${ext.ballQueue.length}，暗管 ${ext.cannon.riders.length}）`);
  check(stuck === 0, `结束时还在峡谷里的 ${stuck} 枚；坡上轻推 ${ext.canyon.nudges} 次`);
  check(!busyAfter, `停投之后规则层结算得完（等了 ${(waited / 120).toFixed(0)} 秒；${busyWhy}）`);
}

// ---------------- 「乱按」vs「看准了再按」 ----------------
if (MODE === 'compare' || MODE === 'all') {
  const sec = ARG || 120;
  console.log(`打法对比（各 ${sec} 秒，炮自动扫、风随机，同一个种子）`);
  const cd = level.rules.dropCooldown;
  const play = (name, smart, interval) => {
    const s0 = seed;
    const sim = makeSim();
    const ext = sim.ext;
    const st0 = { ...ext.train.stats };
    const k0 = ext.targets.knocks;
    let next = 0;
    let shots = 0;
    const t0 = sim.time;
    run(sim, 0); // 占位
    const n = Math.round(sec / sim.dt);
    for (let i = 0; i < n; i++) {
      if (sim.time >= next) {
        const ok = smart ? goodShot(sim) : true;
        if (ok && sim.dropCoin()) {
          shots++;
          next = sim.time + (smart ? cd : interval);
        }
      }
      sim.step();
      sim.events.length = 0;
    }
    const st = ext.train.stats;
    const r = { shots, basket: st.basket - st0.basket, gold: st.gold - st0.gold, inHopper: st.inHopper - st0.inHopper, knocks: ext.targets.knocks - k0, sweeps: ext.targets.sweeps, trains: st.trains - st0.trains };
    console.log(`  ${name}：开炮 ${r.shots} 次，进筐 ${r.basket} 次（金 ${r.gold}；落进斗里的币 ${r.inHopper}），打倒靶子 ${r.knocks} 个（全中 ${r.sweeps}），这段时间过了 ${r.trains} 趟车；每 10 炮进筐 ${((10 * r.basket) / Math.max(1, r.shots)).toFixed(2)}、打倒 ${((10 * r.knocks) / Math.max(1, r.shots)).toFixed(2)}`);
    seed = s0;
    void t0;
    return r;
  };
  const randomR = play('乱按（每 0.4 秒一炮）', false, 0.4);
  const slowR = play('乱按（每 1.0 秒一炮）', false, 1.0);
  const smartR = play('看准了再按', true);
  const per = (r) => (r.basket + r.knocks) / Math.max(1, r.shots);
  check(per(smartR) > 2 * per(randomR) && per(smartR) > 2 * per(slowR), `看准了按每一炮的收获（进筐 + 打倒）${per(smartR).toFixed(2)}，乱按 ${per(randomR).toFixed(2)} / ${per(slowR).toFixed(2)}`);
}

console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
process.exit(failed ? 1 : 0);
