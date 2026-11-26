// 无头物理测试：node scripts/sim-test.mjs [秒数] [弹性] [投币间隔] [额外硬币] [snap]
// 两个雨刮器交替连续投币，统计回报率、进筐率、过板时间、卡币情况、结算是否串槽和每步耗时。
// 连投结束后接着做「静止性」测试（停投 → 再停推板），见文件末尾。
// 环境变量：SEED 换随机种子；DEBUG=1 打印可疑硬币；REST=0 关掉静止锁存（对比用）；STILL=0 跳过静止性测试。
import RAPIER from '@dimforge/rapier3d-compat';
import { Sim } from '../src/sim.js';
const LV = Number(process.env.LEVEL ?? 1); // 关卡号：LEVEL=2 node scripts/...
const level = (await import(`../src/levels/level${LV}.js`)).default;

const seconds = Number(process.argv[2] ?? 120);
const restArg = process.argv[3];
const restitution = restArg !== undefined && restArg !== '-' ? Number(restArg) : undefined; // 传 - 表示用关卡默认值
const interval = Number(process.argv[4] ?? 0.5);
const extra = Number(process.argv[5] ?? 0); // 额外撒到第一层的硬币数（压力测试）

// 可复现的随机数（环境变量 SEED 可以换种子）
let seed = Number(process.env.SEED ?? 12345);
const rng = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};

await RAPIER.init();
const sim = new Sim(RAPIER, level, rng);
if (process.env.REST === '0') sim.rest.enabled = false;
const g = level.geo;
const L = sim.layout;
const D = level.coin.radius * 2;

// ---------- 静态检查：钉子排布和雨刮器出生点 ----------
{
  const W = g.halfW;
  const r = level.coin.radius;
  const rims = [];
  // 篮筐扫过的所有位置都算上
  for (let k = 0; k <= 200; k++) {
    const bx = g.basket.amp * Math.cos((k / 200) * Math.PI);
    rims.push({ x: bx - g.basket.halfOpen, y: g.basket.y, r: g.basket.rimR });
    rims.push({ x: bx + g.basket.halfOpen, y: g.basket.y, r: g.basket.rimR });
  }
  let minPegPeg = Infinity;
  let minPegRim = Infinity;
  let minRimWall = Infinity;
  const wallGaps = [];
  for (let i = 0; i < L.pegs.length; i++) {
    const a = L.pegs[i];
    for (let j = i + 1; j < L.pegs.length; j++) {
      const b = L.pegs[j];
      minPegPeg = Math.min(minPegPeg, Math.hypot(a.x - b.x, a.y - b.y) - a.r - b.r);
    }
    for (const m of rims) minPegRim = Math.min(minPegRim, Math.hypot(a.x - m.x, a.y - m.y) - a.r - m.r);
  }
  for (const m of rims) minRimWall = Math.min(minRimWall, W - Math.abs(m.x) - m.r);
  for (const row of g.pegRows) {
    const outer = Math.max(...row.xs.map(Math.abs));
    wallGaps.push(W - outer - g.pegR);
  }
  // 墙边间隙：要么 ≈ 0（贴墙钉），要么明显大于直径
  const badWall = wallGaps.filter((v) => v > 0.02 && v < D * 1.25);

  // 雨刮器：扫一遍所有摆角，出生点（末端）到墙 / 顶 / 钉子的最小净空（已扣掉硬币半径）
  const wp = g.wipers;
  let minWall = Infinity;
  let minTop = Infinity;
  let minPeg = Infinity;
  let minTipTip = Infinity;
  for (let k = 0; k <= 400; k++) {
    const tips = wp.pivots.map((pv, i) => {
      const a = wp.dirs[i] * wp.swing * Math.cos((k / 400) * Math.PI); // 摆角取遍 [-swing, swing]
      return { x: pv.x + wp.len * Math.sin(a), y: pv.y - wp.len * Math.cos(a) };
    });
    for (const t of tips) {
      minWall = Math.min(minWall, W - Math.abs(t.x) - r);
      for (const p of L.pegs) minPeg = Math.min(minPeg, Math.hypot(p.x - t.x, p.y - t.y) - p.r - r);
    }
  }
  for (const pv of wp.pivots) minTop = Math.min(minTop, g.topY - pv.y - r); // 往支点退的最高位置
  // 两臂末端之间的最小距离（各自取遍所有摆角）
  if (wp.pivots.length < 2) minTipTip = 1; // 只有一个出口时没有这一项
  for (let a = 0; a <= 100 && wp.pivots.length > 1; a++) {
    for (let b = 0; b <= 100; b++) {
      const a0 = -wp.swing + (2 * wp.swing * a) / 100;
      const a1 = -wp.swing + (2 * wp.swing * b) / 100;
      const dx = wp.pivots[1].x + wp.len * Math.sin(a1) - (wp.pivots[0].x + wp.len * Math.sin(a0));
      const dy = wp.pivots[1].y - wp.len * Math.cos(a1) - (wp.pivots[0].y - wp.len * Math.cos(a0));
      minTipTip = Math.min(minTipTip, Math.hypot(dx, dy) - D);
    }
  }
  const f = (v) => v.toFixed(3);
  console.log(
    `[静态] 硬币直径 ${D}；钉-钉最小净空 ${f(minPegPeg)}，钉-筐沿 ${f(minPegRim)}，筐沿-墙 ${f(minRimWall)}，筐内净宽 ${f(2 * (g.basket.halfOpen - g.basket.rimR))}`,
  );
  console.log(
    `[静态] 各排最外侧钉到墙的净空：${wallGaps.map(f).join(' / ')}${badWall.length ? '  ← 有小于 1.25 倍直径的死角！' : ''}`,
  );
  console.log(
    `[静态] 雨刮器出生点净空（扣掉硬币半径）：到墙 ${f(minWall)}，到顶 ${f(minTop)}，到钉子 ${f(minPeg)}，两臂末端之间 ${f(minTipTip)}`,
  );
  const ok = minPegPeg > D && minPegRim > D && minRimWall > D && !badWall.length && minWall > 0 && minTop > 0 && minPeg > 0 && minTipTip > 0;
  if (!ok) console.log('[静态] !!! 排布检查没通过');
}

if (restitution !== undefined) sim.setRestitution(restitution);
// 第 6 个参数传 snap 时从开局快照开始（和游戏里一样），否则从整齐铺币开始
if (process.argv[6] === 'snap') {
  const { default: snap } = await import(`../src/levels/level${LV}.init.js`);
  sim.loadSnapshot(snap);
  sim.warmup(0.5);
} else {
  sim.prefill();
  sim.warmup(2);
}
const prefilled = sim.coins.length;
for (let i = 0; i < extra; i++) sim.rainCoin();

const stats = { dropped: 0, win: 0, lost: 0, basket: 0, prefilled, afterWarmup: sim.coins.length };
const landed = { shelf: 0, bed: 0 };
const late = { dropped: 0, win: 0, lost: 0, basket: 0 }; // 后半段（接近稳态）
const tracked = new Map(); // id -> 投下时间
const inBoard = []; // 还在钉板里的 { coin, t }
const transit = []; // 从投出到离开钉板（解除平面锁定）的时间
let maxStep = 0;
let totalStep = 0;
let steps = 0;
let nextDrop = sim.time;
let maxCoins = 0;
let awakeSum = 0;
// 第二层硬币（已离开钉板、整枚都在推板前脸之前）里静止的比例：速度严格为 0（已锁定 / 睡着）
const tier2 = (c, p) => !c.planar && c.state === 'live' && p.z - c.radius - 0.06 > sim.pusherZ;
const atRest = (c) => {
  if (c.rest === 2 || c.body.isSleeping()) return true;
  const v = c.body.linvel();
  const w = c.body.angvel();
  return v.x === 0 && v.y === 0 && v.z === 0 && w.x === 0 && w.y === 0 && w.z === 0;
};
const still = { samples: 0, tier2: 0, rest: 0, all: 0, allRest: 0 };
let through = 0; // 被推板穿过的硬币（按采样次数计）
let spawnOverlap = 0; // 出生时和别的硬币重叠的次数
let spawnOutside = 0; // 出生点不在通道内的次数
let refused = 0; // 出口堵满、没投出去的次数
const longInChannel = new Set();
// 结算核对：记录每枚硬币的中心是从哪条边离开台面的（front / waist），和事件类型对一下
const exitEdge = new Map(); // coin id -> 'front' | 'waist'
const cross = { winViaWaist: 0, lostViaFront: 0, unknown: 0, checked: 0, eventPosBad: 0 };

const tStart = sim.time; // 快照开局时 sim.time 不是从 0 开始，「后半段」要按相对时间算
const isLate = () => sim.time - tStart > seconds / 2;
const total = Math.round(seconds / sim.dt);
for (let i = 0; i < total; i++) {
  // dropCoin 在出口被堵满时返回 null（正常间隔下不会发生），那就下一步再试
  const c = sim.time >= nextDrop ? sim.dropCoin(stats.dropped % 2) : null; // 左右交替
  if (sim.time >= nextDrop && !c) refused++;
  if (c) {
    const p = c.body.translation();
    if (Math.abs(p.x) > g.halfW - c.radius || p.y > g.topY - c.radius) spawnOutside++;
    for (const o of sim.coins) {
      if (o === c || !o.planar) continue;
      const q = o.body.translation();
      if (Math.hypot(q.x - p.x, q.y - p.y) < o.radius + c.radius) spawnOverlap++;
    }
    tracked.set(c.id, { t: sim.time, coin: c, landed: false });
    inBoard.push({ coin: c, t: sim.time });
    stats.dropped++;
    if (isLate()) late.dropped++;
    nextDrop = sim.time + interval * (0.6 + rng() * 0.8);
  }
  const t0 = performance.now();
  sim.step();
  const el = performance.now() - t0;
  totalStep += el;
  if (el > maxStep) maxStep = el;
  steps++;
  maxCoins = Math.max(maxCoins, sim.coins.length);

  for (let k = inBoard.length - 1; k >= 0; k--) {
    if (!inBoard[k].coin.planar) {
      transit.push(sim.time - inBoard[k].t);
      inBoard[k] = inBoard[inBoard.length - 1];
      inBoard.pop();
    }
  }

  // 台面边缘附近的硬币：中心第一次出到台面轮廓之外时，记下是从前边还是从腰出去的
  for (const c of sim.coins) {
    if (c.state !== 'live' || c.planar || c.rest === 2 || c.body.isSleeping()) continue;
    const p = c.body.translation();
    if (p.z < g.flareZ0 || p.y > 0.8 || p.y < -0.3) continue;
    const inside = p.z <= g.bedFrontZ && Math.abs(p.x) <= L.bedHalfWAt(p.z);
    if (inside) exitEdge.delete(c.id);
    else if (!exitEdge.has(c.id)) exitEdge.set(c.id, p.z > g.bedFrontZ ? 'front' : 'waist');
  }

  for (const e of sim.events) {
    const lateOn = isLate();
    if (e.type === 'win') { stats.win += e.coin.value; if (lateOn) late.win += e.coin.value; }
    else if (e.type === 'lost') { stats.lost++; if (lateOn) late.lost++; }
    else if (e.type === 'basket') { stats.basket++; if (lateOn) late.basket++; }
    if (e.type === 'win' || e.type === 'lost') {
      const edge = exitEdge.get(e.coin.id);
      exitEdge.delete(e.coin.id);
      cross.checked++;
      if (!edge) cross.unknown++;
      else if (e.type === 'win' && edge === 'waist') cross.winViaWaist++;
      else if (e.type === 'lost' && edge === 'front') cross.lostViaFront++;
      // 结算瞬间的位置也核对一下：赢的应该在出币槽里，漏的应该在腰外侧的漏币槽里
      const ax = Math.abs(e.x);
      const okPos = e.type === 'win'
        ? e.z > g.bedFrontZ && ax < L.bed.halfW1
        : e.z < g.bedFrontZ && ax > L.bedHalfWAt(e.z) - 0.05 && ax < L.bedHalfWAt(e.z) + L.gutter.width + 0.05;
      if (!okPos) cross.eventPosBad++;
    }
  }
  sim.events.length = 0;

  if (i % 12 === 0) {
    let awake = 0;
    for (const c of sim.coins) if (!(c.rest === 2 || c.body.isSleeping())) awake++;
    awakeSum += awake;
    // 整枚硬币都在推板前脸后面、又比推板顶面低：说明它被推板穿过去了（锁定的硬币没被及时叫醒才会这样）
    for (const c of sim.coins) {
      if (c.planar || c.state !== 'live') continue;
      const p = c.body.translation();
      if (p.y < g.shelfTopY - 0.25 && p.z + c.radius < sim.pusherZ - 0.05) through++;
    }
    if (isLate()) {
      still.samples++;
      for (const c of sim.coins) {
        if (c.planar || c.state !== 'live') continue;
        const r = atRest(c);
        still.all++;
        if (r) still.allRest++;
        if (tier2(c, c.body.translation())) {
          still.tier2++;
          if (r) still.rest++;
        }
      }
    }
    for (const [id, tr] of tracked) {
      if (tr.coin.state !== 'live') { tracked.delete(id); continue; }
      const p = tr.coin.body.translation();
      const inChannel = tr.coin.planar || (p.z < L.glassZ1 && p.y > g.glassBottomY - 0.6);
      if (inChannel && sim.time - tr.t > 6) longInChannel.add(id);
      if (!inChannel && !tr.landed && sim.time - tr.t > 3) {
        tr.landed = true;
        if (p.y > g.shelfTopY - 0.2 && p.z < sim.pusherZ + 0.3) landed.shelf++;
        else landed.bed++;
      }
      if (tr.landed || tr.coin.state !== 'live') if (sim.time - tr.t > 8) tracked.delete(id);
    }
  }
}

// 检查有没有穿模、飞出去或者停在不该停的地方的硬币
let bad = 0;
let stray = 0;
let upright = 0;
for (const c of sim.coins) {
  const p = c.body.translation();
  if (
    !Number.isFinite(p.x) ||
    Math.abs(p.x) > L.outerHalfW + 0.1 ||
    p.y > g.topY + 0.1 ||
    p.z < g.backWallZ - 0.2 ||
    p.z > L.trayZ + 0.4
  ) bad++;
  const q = c.body.rotation();
  // 圆柱轴 (0,1,0) 旋转后的 y 分量：接近 0 说明硬币立着
  const ay = 1 - 2 * (q.x * q.x + q.z * q.z);
  const inChannel = c.planar || (p.z < L.glassZ1 && p.y > g.glassBottomY - 0.6);
  if (!inChannel && Math.abs(ay) < 0.5 && (c.rest === 2 || c.body.isSleeping())) upright++;
  // 还算「在场」却停在台面 / 推板以外的地方：墙顶、护栏、前角块上，或者台面以下没被结算。
  // 正在往下掉的不算（刚从边上出去、还没掉到结算线的硬币是正常的），所以要求基本静止
  if (c.state === 'live' && !inChannel) {
    const v = c.body.linvel();
    const still = c.rest === 2 || c.body.isSleeping() || Math.hypot(v.x, v.y, v.z) < 0.3;
    // 余量给到 2.5 个半径：堆得厚的时候，上层硬币可以被下面探出边缘的硬币托着、中心悬在台面外（过一会儿就掉）
    const m = c.radius * 2.5;
    const overBed = p.z <= g.bedFrontZ + m && Math.abs(p.x) <= L.bedHalfWAt(p.z) + m;
    if (still && (!overBed || p.y < -0.6 || p.y > g.sideH - 0.2)) {
      stray++;
      if (process.env.DEBUG) console.log(`  [stray] id=${c.id} ${c.type} pos=(${p.x.toFixed(3)}, ${p.y.toFixed(3)}, ${p.z.toFixed(3)}) 轴y=${ay.toFixed(2)} 睡=${c.body.isSleeping()} 台面半宽=${L.bedHalfWAt(p.z).toFixed(3)}`);
    }
  }
}

transit.sort((a, b) => a - b);
const pct = (q) => (transit.length ? transit[Math.min(transit.length - 1, Math.floor(q * transit.length))].toFixed(2) : '-');

console.log(`模拟 ${seconds}s，弹性 ${sim.restitution}，摩擦 ${sim.friction}，投币间隔 ~${interval}s（左右雨刮器交替）`);
console.log(`开局铺币 ${stats.prefilled}，预热后 ${stats.afterWarmup}，结束时 ${sim.coins.length}，峰值 ${maxCoins}`);
console.log(`投入 ${stats.dropped}  赢得 ${stats.win}  漏掉 ${stats.lost}  进筐 ${stats.basket}`);
console.log(`回报率 ${(stats.win / stats.dropped * 100).toFixed(1)}%  进筐率 ${(stats.basket / stats.dropped * 100).toFixed(1)}%`);
console.log(`后半段：投入 ${late.dropped} 赢得 ${late.win} 漏掉 ${late.lost} 进筐 ${late.basket} → 前出:侧漏 = ${(late.win / (late.win + late.lost) * 100).toFixed(0)}:${(late.lost / (late.win + late.lost) * 100).toFixed(0)}`);
console.log(`落点：第一层 ${landed.shelf}，直接掉到第二层 ${landed.bed}`);
console.log(`过板时间（投出 → 离开钉板，${transit.length} 枚）：p50 ${pct(0.5)}s  p90 ${pct(0.9)}s  p99 ${pct(0.99)}s  最长 ${transit.length ? transit[transit.length - 1].toFixed(2) : '-'}s；仍在板内 ${inBoard.length}`);
console.log(`通道内滞留 >6s 的硬币：${longInChannel.size}，「卡住轻推」兜底触发：${sim.nudges} 次`);
console.log(`异常位置：${bad}，被推板穿过：${through}，停在不该停的地方：${stray}，立着静止的：${upright}，出生重叠：${spawnOverlap}，出生点出界：${spawnOutside}，投币被拒：${refused}`);
console.log(`结算核对（${cross.checked} 枚）：赢却是从腰出去的 ${cross.winViaWaist}，漏却是从前边出去的 ${cross.lostViaFront}，没追踪到出边的 ${cross.unknown}，结算位置不对的 ${cross.eventPosBad}`);
console.log(`平均清醒硬币 ${(awakeSum / (steps / 12)).toFixed(0)}`);
console.log(`[静止 3] 连投稳态（后半段）：第二层平均 ${(still.tier2 / still.samples).toFixed(0)} 枚，其中静止（速度严格为 0）的占 ${(still.rest / still.tier2 * 100).toFixed(1)}%；全部已落台硬币里静止的占 ${(still.allRest / still.all * 100).toFixed(1)}%`);
console.log(`每步耗时：平均 ${(totalStep / steps).toFixed(3)}ms，最大 ${maxStep.toFixed(2)}ms（每帧 ${level.physics.hz / 60} 步，预算 16.7ms）`);

// ---------- 静止性测试 ----------
// 判断「在动」不看引擎报的速度，而是直接比较相邻两步的位置和朝向：有任何一个分量变了就算在动。
if (process.env.STILL !== '0') {
  const pose = new Map(); // coin -> [x, y, z, qx, qy, qz, qw]
  // 走一步，返回这一步里在动的硬币：{ t2: 第二层在动的数量, t2micro: 其中速度 < 0.05 的, all: 全部已落台硬币里在动的, t2n: 第二层总数 }
  const stepAndCount = () => {
    sim.step();
    sim.events.length = 0;
    const out = { t2: 0, t2micro: 0, all: 0, t2n: 0, maxV: 0 };
    for (const c of sim.coins) {
      if (c.planar || c.state !== 'live') { pose.delete(c); continue; }
      const p = c.body.translation();
      const q = c.body.rotation();
      const o = pose.get(c);
      const isT2 = tier2(c, p);
      if (isT2) out.t2n++;
      if (o) {
        const moved = o[0] !== p.x || o[1] !== p.y || o[2] !== p.z || o[3] !== q.x || o[4] !== q.y || o[5] !== q.z || o[6] !== q.w;
        if (moved) {
          out.all++;
          if (isT2) {
            const lin = Math.hypot(p.x - o[0], p.y - o[1], p.z - o[2]) / sim.dt;
            const dot = Math.min(1, Math.abs(o[3] * q.x + o[4] * q.y + o[5] * q.z + o[6] * q.w));
            const ang = (2 * Math.acos(dot) / sim.dt) * c.radius;
            const sp = Math.max(lin, ang);
            out.t2++;
            if (sp < 0.05) out.t2micro++;
            if (sp > out.maxV) out.maxV = sp;
          }
        }
        o[0] = p.x; o[1] = p.y; o[2] = p.z; o[3] = q.x; o[4] = q.y; o[5] = q.z; o[6] = q.w;
      } else {
        pose.set(c, [p.x, p.y, p.z, q.x, q.y, q.z, q.w]);
      }
    }
    return out;
  };

  // --- 1. 停止投币，推板照常运动 ---
  // 先等板里的硬币落完、再空转 2 个周期（让推板上没摆稳的硬币掉完），然后看 3 个完整周期
  const period = g.pusherPeriod / sim.pusherSpeed;
  const stepsPerCycle = Math.round(period / sim.dt);
  for (let i = 0; i < Math.round(4 / sim.dt); i++) stepAndCount();
  // 对齐到推板伸到最前（开始缩回）的时刻
  {
    let prev = sim.pusherZ;
    let rising = false;
    for (let i = 0; i < stepsPerCycle * 3; i++) {
      stepAndCount();
      const d = sim.pusherZ - prev;
      prev = sim.pusherZ;
      if (d > 0) rising = true;
      else if (rising && d < 0 && i > stepsPerCycle * 2) break;
    }
  }
  console.log(`[静止 1] 停止投币、推板照常运动（周期 ${period.toFixed(2)}s，缩回的半个周期 ${(period / 2).toFixed(2)}s）。时间从推板开始缩回算起；「微动」= 位置在变但速度 < 0.05：`);
  let series = '';
  const NCYC = 4;
  const half = Math.floor(stepsPerCycle / 2);
  const worst = { micro: 0, any: 0, quiet: 0, never: 0 };
  for (let k = 0; k < NCYC; k++) {
    const any = [];
    const micro = [];
    let t2n = 0;
    let peak = 0;
    for (let i = 0; i < stepsPerCycle; i++) {
      const m = stepAndCount();
      any.push(m.t2);
      micro.push(m.t2micro);
      t2n = m.t2n;
      if (m.t2 > peak) peak = m.t2;
      if (k === NCYC - 1 && i % 24 === 0) series += ` ${m.t2}${m.t2micro ? `(${m.t2micro})` : ''}`;
    }
    // 缩回的半个周期里：最后一次有硬币微动 / 有硬币在动（任何速度）的时刻
    let lastMicro = -1;
    let lastAny = -1;
    for (let i = 0; i < half; i++) {
      if (micro[i] > 0) lastMicro = i;
      if (any[i] > 0) lastAny = i;
    }
    // 下次被推：前进的半个周期里第一次有硬币在动
    let first = -1;
    for (let i = half; i < stepsPerCycle; i++) if (any[i] > 0) { first = i; break; }
    // 全部停下之后、下次被推之前，有多少步又出现了运动（目标 0）
    let quiet = 0;
    const end = first >= 0 ? first : stepsPerCycle;
    for (let i = lastAny + 1; i < end; i++) if (any[i] > 0) quiet++;
    const tt = (i) => ((i + 1) * sim.dt).toFixed(2);
    const never = lastAny >= half - 2;
    if (never) worst.never++;
    worst.micro = Math.max(worst.micro, lastMicro + 1);
    worst.any = Math.max(worst.any, lastAny + 1);
    worst.quiet += quiet;
    const pushZ = first >= 0 ? g.pusherCenterZ + g.pusherAmp * Math.cos((first / stepsPerCycle) * Math.PI * 2) : NaN;
    console.log(
      `  周期 ${k + 1}：第二层 ${t2n} 枚，被推时最多 ${peak} 枚在动；` +
        (lastMicro >= half - 2 ? '微动直到缩回结束都没有归零，' : `微动在 ${lastMicro < 0 ? '0.00' : tt(lastMicro)}s 归零，`) +
        (never
          ? `直到缩回结束仍有硬币在动（最后 0.1s 里：真在移动的最多 ${Math.max(...any.slice(half - 12, half).map((v, j) => v - micro[half - 12 + j]))} 枚，微动最多 ${Math.max(...micro.slice(half - 12, half))} 枚）；`
          : `全部停下是 ${lastAny < 0 ? '0.00' : tt(lastAny)}s；`) +
        `之后到下次被推之前的 ${end - lastAny - 1} 步里有 ${quiet} 步出现过运动；` +
        (first >= 0 ? `${tt(first)}s 再次动起来（推板在前进，前脸 z=${pushZ.toFixed(2)}）` : '整个前进半周期都没有再动'),
    );
  }
  console.log(`  最后一个周期每 0.2s 的第二层在动数量（括号里是其中的微动）：${series}`);
  console.log(
    `  小结：${NCYC} 个周期里` +
      (worst.micro >= half - 1 ? '微动有的周期一直没有归零' : `微动最晚 ${(worst.micro * sim.dt).toFixed(2)}s 归零`) +
      `，全部停下最晚 ${(worst.any * sim.dt).toFixed(2)}s` +
      `${worst.never ? `（其中 ${worst.never} 个周期到缩回结束还有硬币在动）` : ''}；停下之后、被推之前又动起来的步数合计 ${worst.quiet}`,
  );

  // --- 2. 推板也停下（仅测试）：多久之后全部静止 ---
  // 先让推板走到缩回一半的位置再停，避免停在刚好顶着币堆的相位
  sim.pusherSpeed = 0;
  let lastAny = -1;
  let lastCount = 0;
  const N2 = Math.round(12 / sim.dt);
  const hist = [];
  for (let i = 0; i < N2; i++) {
    const m = stepAndCount();
    if (m.all > 0) { lastAny = i; }
    lastCount = m.all;
    if (i % 60 === 59) hist.push(m.all);
  }
  let live = 0;
  let resting = 0;
  for (const c of sim.coins) {
    if (c.planar || c.state !== 'live') continue;
    live++;
    if (atRest(c)) resting++;
  }
  console.log(
    `[静止 2] 推板也停下：${lastAny < 0 ? '一开始就全部静止' : lastAny >= N2 - 1 ? `12s 后仍有 ${lastCount} 枚在动` : `${((lastAny + 1) * sim.dt).toFixed(2)}s 后全部静止并保持到 12s`}；` +
      `结束时 ${live} 枚里静止（锁定 / 睡着 / 速度为 0）${resting} 枚。每 0.5s 在动数量：${hist.slice(0, 12).join(' ')}${hist.length > 12 ? ' …' : ''}`,
  );
}
