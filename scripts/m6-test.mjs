// 第六关（淘金峡谷）机关的无头测试。
//   node scripts/m6-test.mjs rocket [发数=600]     火箭打气球：各气球命中次数（卡方）、相邻两次相关、超时 / 最低点 / 最长飞行；
//                                                 风随机（WIND=数字 固定风）；最后测一次超级阶段的 5 连发（带抽奖机）
//   node scripts/m6-test.mjs cannon [每组秒=25]    淘金炮：俯角 × 朝向 × 风 的组合各连投一阵：坡上轻推、卡在桥上 / 靶子后面、
//                                                 跑出峡谷、直接落到第二层、结束时还在峡谷里的
//   node scripts/m6-test.mjs targets              靶子：每个靶子瞄准（不计风）打几发：倒没倒、立没立起来、有没有币停在靶子附近
//   node scripts/m6-test.mjs train [秒=120]        火车：往矿斗里打币（自动瞄准正在过桥的车）→ 进筐、跟着走、进隧道后进金库，数量守恒；
//                                                 斗里的币有没有穿模（掉到车底以下）/ 被甩飞
//   node scripts/m6-test.mjs chain [秒=120]        带规则层：连投 + 抽奖 + 奖励（硬币 / 小球从炮口出来）+ 超级阶段，看没有卡住的
//   node scripts/m6-test.mjs all
// 环境变量：SEED 换种子，WIND 固定风，PITCH / YAW 固定炮口角度（cannon / chain）。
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
  for (let i = 0; i < 120 * 5 && range.busy; i++) range.step(dt);
  lot.enqueue({ mode: 'super' });
  const res = [];
  for (let i = 0; i < 120 * 20 && (lot.busy || res.length === 0); i++) {
    range.events.length = 0;
    range.step(dt);
    lot.update(dt);
    for (const e of lot.events) if (e.type === 'result') res.push(e);
    lot.events.length = 0;
  }
  check(res.length === level.rockets.timing.superShots && res.every((e) => e.mode === 'super'), `超级阶段连发 ${res.length} 枚，全部按超级奖表发奖（${res.map((e) => e.seg.text.replace('\n', '')).join('、')}）`);
  check(!lot.busy && lot.mode === 'normal', `超级阶段结束后回到普通阶段（mode ${lot.mode}）`);
}

// ---------------- 淘金炮 ----------------
// 跑一组：固定角度和风，连投 sec 秒，再停投等 settle 秒。返回统计
function cannonRun(pitch, yaw, w, sec, opts = {}) {
  const sim = makeSim();
  const ext = sim.ext;
  ext.cannon.setAim(pitch, yaw);
  ext.wind.fix(w);
  const L = ext.canyon.L;
  const g = level.geo;
  const tracked = new Map();
  let bed = 0;
  let escaped = 0;
  let shelf = 0;
  let dropped = 0;
  let next = 0;
  const interval = opts.interval ?? 0.35;
  const total = sec + (opts.settle ?? 8);
  const n = Math.round(total / sim.dt);
  const nud0 = ext.canyon.nudges;
  const knocks0 = ext.targets.knocks;
  const tStart = sim.time; // 开局快照的时间不是 0
  const exitV = [];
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
  return { exit: `${q(0.5)}/${q(0.9)}/${q(1)}`, dropped, shelf, bed, escaped, stuck, nudges: ext.canyon.nudges - nud0, knocks: ext.targets.knocks - knocks0, train: ext.train.stats, maxSpeed: ext.canyon.maxSpeed, sim };
}

if (MODE === 'cannon' || MODE === 'all') {
  console.log('淘金炮：俯角 × 朝向 × 风');
  const sec = ARG || 25;
  const cn = level.cannon;
  const P = process.env.PITCH !== undefined ? [Number(process.env.PITCH)] : [cn.pitchRange[0], -5, 10, 25, cn.pitchRange[1]];
  const Y = process.env.YAW !== undefined ? [Number(process.env.YAW)] : [cn.yawRange[0], 0, cn.yawRange[1]];
  const W = process.env.WIND !== undefined ? [Number(process.env.WIND)] : [-level.wind.max, 0, level.wind.max];
  let tot = { dropped: 0, shelf: 0, bed: 0, escaped: 0, stuck: 0, nudges: 0, knocks: 0, basket: 0 };
  for (const p of P) {
    for (const y of Y) {
      for (const w of W) {
        const r = cannonRun(p, y, w, sec);
        for (const k of Object.keys(tot)) tot[k] += k === 'basket' ? r.train.basket : r[k];
        const bad = r.bed + r.escaped + r.stuck + r.nudges;
        console.log(`  俯角 ${String(p).padStart(3)} 朝向 ${String(y).padStart(3)} 风 ${String(w).padStart(4)}：投 ${r.dropped}，第一层 ${r.shelf}，直接第二层 ${r.bed}，跑出峡谷 ${r.escaped}，停投后还在峡谷 ${r.stuck}，坡上轻推 ${r.nudges}，打倒靶 ${r.knocks}，进筐 ${r.train.basket}，运走 ${r.train.collected}，出沟口速度 p50/p90/max ${r.exit}${bad ? '  ←' : ''}`);
      }
    }
  }
  check(tot.bed === 0, `直接落到第二层的 ${tot.bed} 枚（共投 ${tot.dropped}）`);
  check(tot.escaped === 0, `跑出峡谷的 ${tot.escaped} 枚`);
  check(tot.stuck === 0, `停投 8 秒后还在峡谷里（卡在坡上 / 桥上 / 靶子后面）的 ${tot.stuck} 枚`);
  check(tot.nudges === 0, `坡上卡住兜底轻推 ${tot.nudges} 次`);
  console.log(`  合计打倒靶子 ${tot.knocks} 次，进筐 ${tot.basket} 枚`);
}

// ---------------- 靶子 ----------------
// 找一个不计风时弹道正好穿过靶心的角度（扫俯角 / 朝向，取离靶心最近的）
// 弹道擦着栈桥（护板顶 / 钢轨上方 0.45 以内）的角度不要：会被桥挡住
function aimAt(cannon, p, train = null) {
  let best = null;
  const pts = [];
  const F = train && train.fascia;
  for (let pitch = cannon.pitchRange[0]; pitch <= cannon.pitchRange[1]; pitch += 0.5) {
    for (let yaw = cannon.yawRange[0]; yaw <= cannon.yawRange[1]; yaw += 0.5) {
      cannon.setAim(pitch, yaw);
      cannon.predict(pts, 0.004);
      let d = Infinity;
      let blocked = false;
      for (const q of pts) {
        d = Math.min(d, Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z));
        if (F && q.z > train.z - 0.8 && q.z < F.z + 0.15 && q.y < F.y1 + 0.4 && q.y > F.y0 - 0.5) blocked = true;
      }
      if (blocked) continue;
      if (!best || d < best.d) best = { pitch, yaw, d };
    }
  }
  return best;
}

if (MODE === 'targets' || MODE === 'all') {
  console.log('靶子');
  const sim = makeSim();
  const ext = sim.ext;
  ext.wind.fix(0);
  const T = ext.targets;
  // 火车停在山里（不挡弹道）：这里只测靶子本身
  ext.train.phase = 'wait';
  ext.train.t = 1e9;
  for (const t of T.list) {
    const a = aimAt(ext.cannon, t.center, t.hang ? null : ext.train);
    ext.cannon.setAim(a.pitch, a.yaw);
    // 等它立着，再打 3 发
    run(sim, 0.5);
    let fell = false;
    let tFell = 0;
    const k0 = T.knocks;
    for (let s = 0; s < 3 && !fell; s++) {
      sim.dropCoin();
      for (let i = 0; i < 120 * 0.9; i++) {
        sim.step();
        sim.events.length = 0;
        if (!fell && t.state !== 'up') {
          fell = true;
          tFell = sim.time;
        }
      }
    }
    // 等它立起来
    let rose = false;
    for (let i = 0; i < 120 * 7 && fell; i++) {
      sim.step();
      sim.events.length = 0;
      if (t.state === 'up') {
        rose = true;
        break;
      }
    }
    const kind = { disc: '圆靶', can: '铁罐', cactus: '仙人掌' }[t.kind];
    check(fell && rose, `靶子 ${t.i}（${kind}，s=${t.it.s} x=${t.it.x}）：瞄准 俯角 ${a.pitch} 朝向 ${a.yaw}（弹道离靶心 ${a.d.toFixed(2)}）→ ${fell ? '倒了' : '没倒'}${fell ? (rose ? '、立起来了' : '、没立起来') : ''}（打倒计数 +${T.knocks - k0}）`);
    void tFell;
  }
  run(sim, 8);
  let near = 0;
  for (const c of sim.coins) {
    if (c.state !== 'live') continue;
    const p = c.body.translation();
    for (const t of T.list) if (Math.hypot(p.x - t.hinge.x, p.z - t.hinge.z) < 1.2 && p.y > t.ground - 0.5) near++;
  }
  check(near === 0, `打完 8 秒后停在靶子附近的币 ${near} 枚`);
  check(T.sweeps >= 1, `一轮全打倒 → 全中 ${T.sweeps} 次，奖励小球 ${ext.stats.sweepBalls} 个`);
}

// ---------------- 火车 ----------------
if (MODE === 'train' || MODE === 'all') {
  console.log('火车');
  const sec = ARG || 120;
  const sim = makeSim();
  const ext = sim.ext;
  ext.wind.fix(0);
  const tr = ext.train;
  const v = sim.vault;
  const v0 = { count: v.count, taken: v.stats.taken, refused: v.stats.refused };
  // 炮口瞄着栈桥正中（俯角 13 ~ 20 正好落进斗里），左右扫一点
  let next = 0;
  let dropped = 0;
  let through = 0; // 斗里的币掉到车底板以下（穿模）
  let flung = 0; // 进过筐的币越过四壁出了斗（被车甩出去）：只算那节车厢 0.5 秒里没有新币砸进来的时候（被别的币砸飞是正常的碰撞）
  let knocked = 0; // 被后来砸进来的币撞出斗的
  const inHop = new Set();
  const lastIn = new Map(); // 车厢 → 最近一次有新币进来的时刻
  const wasIn = new Map(); // 币 → 上一步在哪节车厢
  const spill = new Set();
  const n = Math.round(sec / sim.dt);
  let auditBad = 0;
  for (let i = 0; i < n; i++) {
    if (sim.time >= next) {
      ext.cannon.setAim(13 + 7 * rng(), -10 + 20 * rng());
      if (sim.dropCoin()) dropped++;
      next = sim.time + 0.4;
    }
    sim.step();
    sim.events.length = 0;
    for (const c of sim.coins) {
      if (c.state !== 'live') continue;
      const prev = wasIn.get(c);
      if (c.hopper) {
        if (!prev) lastIn.set(c.hopper, sim.time);
        inHop.add(c);
        const p = c.body.translation();
        const vv = c.body.linvel();
        const quiet = sim.time - (lastIn.get(c.hopper) ?? -9) > 0.5;
        void quiet;
        void vv;
        if (p.y < tr.deckY + 0.2) through++;
      } else if (prev && c.basketed && (Math.abs(c.body.translation().x - prev.x) > 0.75 || Math.abs(c.body.translation().z - tr.z) > 0.6)) {
        // 进过筐的币从矿斗的四壁那边出去了（叠高了冒出斗口不算）
        // 进过筐的币离开了矿斗（不是进隧道被收走）
        if (sim.time - (lastIn.get(prev) ?? -9) < 0.5) knocked++;
        else {
          flung++;
          const p = c.body.translation();
          if (process.env.DEBUG) console.log(`    [出斗] t=${sim.time.toFixed(2)} ${tr.phase} v=${tr.v.toFixed(2)} p=(${p.x.toFixed(2)},${(p.y - tr.deckY).toFixed(2)},${(p.z - tr.z).toFixed(2)}) 车 x=${prev.x.toFixed(2)}`);
        }
      }
      else if (prev && c.basketed) spill.add(c); // 叠得太高、从斗口冒出来了（之后可能从斗边滑下去）
      wasIn.set(c, c.hopper || null);
    }
    if (!v.audit().ok) auditBad++;
  }
  run(sim, 20);
  const st = tr.stats;
  const settled = [...inHop].filter((c) => c.basketed).length;
  check(st.basket > 0, `投 ${dropped} 枚，进筐（落进矿斗并留住）${st.basket} 枚，出过 ${st.trains} 趟车`);
  check(through === 0 && flung === 0, `斗里的币穿模到车底以下 ${through} 次、被车甩飞 / 甩出斗 ${flung} 次（被后来砸进斗的币撞出去的 ${knocked} 枚，算正常碰撞）`);
  const left = [...inHop].filter((c) => c.basketed && c.state === 'live').length;
  const spilled = [...spill].filter((c) => c.state === 'live').length;
  check(left <= knocked + spilled, `进筐的币都跟着车进了隧道被收走（还留在峡谷里的 ${left} 枚：被砸出斗的 ${knocked}、斗装太满从斗口溢出来的 ${spilled}；进过筐 ${settled}）`);
  check(st.collected === st.vaulted + st.dropped, `进隧道收走 ${st.collected} 枚 = 进金库 ${st.vaulted} + 金库满了没收 ${st.dropped}`);
  check(v.stats.taken - v0.taken >= st.vaulted && auditBad === 0, `金库数量守恒（每步核对，不对 ${auditBad} 次）：柜里 ${v0.count} → ${v.count}（管里 ${v.lift.length}）`);
  let stuck = 0;
  for (const c of sim.coins) if (c.state === 'live' && ext.canyon.onSlope(c.body.translation())) stuck++;
  check(stuck === 0, `停投 20 秒后还在峡谷里（桥上 / 车上）的币 ${stuck} 枚`);
}

// ---------------- 带规则层的整链 ----------------
if (MODE === 'chain' || MODE === 'all') {
  console.log('整链（规则层 + 抽奖 + 奖励从炮口出来）');
  const sec = ARG || 120;
  const sim = makeSim();
  const rules = new Rules(level, wheelCfg, sim, rng);
  const ext = sim.ext;
  rules.balance = 100000;
  const counts = { result: 0, super: 0, ball: 0, basket: 0, knock: 0, extScore: 0 };
  let superSeen = false;
  const n = Math.round(sec / sim.dt);
  let next = 0;
  for (let i = 0; i < n; i++) {
    if (sim.time >= next) {
      ext.cannon.setAim(-6 + 30 * rng(), -20 + 40 * rng());
      rules.playerDrop();
      next = sim.time + 0.3;
    }
    if (i === Math.round(n / 3)) rules.debugSpin('super');
    rules.step();
    for (const e of rules.events) {
      if (e.type === 'result') {
        counts.result++;
        if (e.mode === 'super') counts.super++;
      } else if (e.type === 'ballReward') counts.ball++;
      else if (e.type === 'basket') counts.basket++;
      else if (e.type === 'extScore') counts.extScore++;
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
    if (process.env.DEBUG && i % 600 === 0) console.log(`    t=${sim.time.toFixed(0)} finale=${rules.finale.phase}/${rules.finale.phaseT.toFixed(1)} q=${rules.finale.queued} wheel=${rules.wheel.busy} pay=${rules.payoutPending} mode=${rules.mode}`);
  }
  if (process.env.DEBUG) console.log(`    等了 ${(waited / 120).toFixed(0)} 秒`);
  const busyAfter = rules.busy;
  const busyWhy = `模式 ${rules.mode}，抽奖 ${rules.wheel.busy}，待出币 ${rules.payoutPending}，终极大奖 ${rules.finale.phase}/排队 ${rules.finale.queued}`;
  for (let i = 0; i < 120 * 8; i++) {
    rules.step();
    rules.events.length = 0;
  }
  let stuck = 0;
  for (const c of sim.coins) if (c.state === 'live' && ext.canyon.onSlope(c.body.translation())) stuck++;
  console.log(`  进筐 ${counts.basket}，抽奖结果 ${counts.result}（超级 ${counts.super}），奖励小球 ${counts.ball}，靶子加分 ${counts.extScore} 次，积分 ${rules.score}`);
  check(counts.result > 0 && superSeen, `有抽奖结果、进过超级阶段`);
  check(ext.ballQueue.length === 0 && ext.cannon.riders.length === 0, `奖励小球都从炮口打出来了（排队 ${ext.ballQueue.length}，暗管 ${ext.cannon.riders.length}）`);
  check(stuck === 0, `结束时还在峡谷里的 ${stuck} 枚；坡上轻推 ${ext.canyon.nudges} 次`);
  check(!busyAfter, `停投之后规则层结算得完（等了 ${(waited / 120).toFixed(0)} 秒；${busyWhy}）`);
}

console.log(failed ? `\n${failed} 项失败` : '\n全部通过');
process.exit(failed ? 1 : 0);
