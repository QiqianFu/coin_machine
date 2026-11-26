// 「静止锁存」的唤醒验证：node scripts/wake-test.mjs
// 每个场景都摆一个确定的小局面，分别在「锁存开」和「锁存关」（= 纯引擎，作为参照）下跑一遍，对比结果。
// 要验证的是：已经锁定（速度严格为 0）的硬币被推板推到、被别的硬币推到 / 砸到、或者下面的支撑没了的时候，
// 会立刻醒来，之后的运动和不锁存时一样。
import RAPIER from '@dimforge/rapier3d-compat';
import { Sim } from '../src/sim.js';
const LV = Number(process.env.LEVEL ?? 1); // 关卡号：LEVEL=2 node scripts/...
const level = (await import(`../src/levels/level${LV}.js`)).default;

await RAPIER.init();
const g = level.geo;
const R = level.coin.radius;
const T = level.coin.thickness;
const FLAT_Y = T / 2 + 0.002;
const f = (v, d = 3) => v.toFixed(d);
let failed = 0;
const check = (ok, msg) => {
  console.log(`   ${ok ? '✓' : '✗ 没通过：'} ${msg}`);
  if (!ok) failed++;
};

function make(restOn) {
  let seed = 7;
  const sim = new Sim(RAPIER, level, () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296));
  sim.rest.enabled = restOn;
  return sim;
}
const run = (sim, seconds, each) => {
  const n = Math.round(seconds / sim.dt);
  for (let i = 0; i < n; i++) {
    sim.step();
    sim.events.length = 0;
    if (each) each(i);
  }
};
const pos = (c) => c.body.translation();
const latched = (c) => c.rest === 2;
// 推板前脸扎进硬币多深（只看前脸前方、贴着台面的硬币；> 0 表示穿进去了）
const facePen = (sim, c) => {
  const p = pos(c);
  return p.y < g.shelfTopY ? sim.pusherZ - (p.z - R) : 0;
};

// ---------- 1. 推板推到锁定的硬币 ----------
{
  console.log('[唤醒 1] 推板推到已锁定的硬币（一排 7 枚平躺在推板行程内）');
  const res = [];
  for (const on of [true, false]) {
    const sim = make(on);
    const coins = [];
    for (let i = -3; i <= 3; i++) coins.push(sim.spawnCoin({ x: i * 1.0, y: FLAT_Y, z: 0.55 }));
    // 推板从缩回状态出发；先等它们锁定（推板前脸在 -1 附近，离硬币还远）
    run(sim, 0.6);
    const allLatched = coins.every(latched);
    const z0 = coins.map((c) => pos(c).z);
    let maxPen = 0;
    let firstMove = -1;
    let contactStep = -1;
    const zPrev = z0.slice();
    run(sim, g.pusherPeriod / 2, (i) => {
      for (let k = 0; k < coins.length; k++) {
        maxPen = Math.max(maxPen, facePen(sim, coins[k]));
        const z = pos(coins[k]).z;
        if (firstMove < 0 && z !== zPrev[k]) firstMove = i;
        zPrev[k] = z;
      }
      if (contactStep < 0 && sim.pusherZ >= z0[3] - R) contactStep = i;
    });
    res.push({ on, allLatched, z1: coins.map((c) => pos(c).z), maxPen, firstMove, contactStep, coins, sim });
  }
  const [a, b] = res;
  check(a.allLatched, `推之前 7 枚都已锁定`);
  check(a.firstMove >= 0 && a.firstMove <= a.contactStep, `前脸碰到硬币（第 ${a.contactStep} 步）之前硬币就已经醒来并开始动（第 ${a.firstMove} 步；不锁存时第 ${b.firstMove} 步）`);
  check(a.maxPen < 0.02, `推板扎进硬币最深 ${f(a.maxPen, 4)}（不锁存 ${f(b.maxPen, 4)}）`);
  const dz = Math.max(...a.z1.map((z, i) => Math.abs(z - b.z1[i])));
  check(dz < 0.02, `推到头时硬币的位置和不锁存时最多差 ${f(dz, 4)}（都被推到 z≈${f(a.z1[3], 3)}）`);
}

// ---------- 2. 被推来的硬币推到（接触链） ----------
for (const [label, pitch] of [['一枚挨一枚', 2 * R + 0.001], ['每枚隔开 0.12', 2 * R + 0.12]]) {
  console.log(`[唤醒 2] 推力沿着一串锁定的硬币传下去（6 枚排成一列，${label}）`);
  const res = [];
  for (const on of [true, false]) {
    const sim = make(on);
    const coins = [];
    for (let i = 0; i < 6; i++) coins.push(sim.spawnCoin({ x: 0.3, y: FLAT_Y, z: 0.55 + i * pitch }));
    run(sim, 0.9);
    const allLatched = coins.every(latched);
    const z0 = coins.map((c) => pos(c).z);
    const first = coins.map(() => -1);
    let minGap = Infinity;
    let maxPen = 0;
    run(sim, g.pusherPeriod / 2, (i) => {
      maxPen = Math.max(maxPen, facePen(sim, coins[0]));
      for (let k = 0; k < coins.length; k++) {
        const p = pos(coins[k]);
        if (first[k] < 0 && Math.abs(p.z - z0[k]) > 1e-4) first[k] = i;
        if (k > 0) {
          const q = pos(coins[k - 1]);
          minGap = Math.min(minGap, Math.hypot(p.x - q.x, p.z - q.z) - 2 * R);
        }
      }
    });
    res.push({ allLatched, z1: coins.map((c) => pos(c).z), x1: coins.map((c) => pos(c).x), first, minGap, maxPen });
  }
  const [a, b] = res;
  check(a.allLatched, '推之前 6 枚都已锁定');
  check(a.first.every((s) => s >= 0), `6 枚全部被推动；开始动的步数 ${a.first.join(' / ')}（不锁存：${b.first.join(' / ')}）`);
  const lag = Math.max(...a.first.map((s, i) => s - b.first[i]));
  check(lag <= 3, `每枚开始动的时刻比不锁存时最多晚 ${lag} 步（1 步 = 8.3ms）`);
  check(a.minGap > -0.03, `相邻两枚互相挤进去最深 ${f(-Math.min(0, a.minGap), 4)}（不锁存 ${f(-Math.min(0, b.minGap), 4)}），推板扎进第一枚最深 ${f(a.maxPen, 4)}`);
  const dz = Math.max(...a.z1.map((z, i) => Math.hypot(z - b.z1[i], a.x1[i] - b.x1[i])));
  check(dz < 0.08, `推到头时各枚位置和不锁存时最多差 ${f(dz, 4)}（最前一枚 z=${f(a.z1[5], 3)} / ${f(b.z1[5], 3)}）`);
}

// ---------- 3. 被别的硬币撞到 / 砸到 ----------
{
  console.log('[唤醒 3a] 一枚硬币贴着台面高速滑过来，撞上锁定的硬币（看动量有没有传过去）');
  const res = [];
  for (const on of [true, false]) {
    const sim = make(on);
    sim.pusherSpeed = 0;
    const target = sim.spawnCoin({ x: 0, y: FLAT_Y, z: 3.5 });
    run(sim, 0.6);
    const wasLatched = latched(target);
    const z0 = pos(target).z;
    const shooter = sim.spawnCoin({ x: 0.05, y: FLAT_Y, z: 2.2, vel: { x: 0, y: 0, z: 5 } });
    let vmax = 0;
    run(sim, 1.5, () => {
      vmax = Math.max(vmax, target.body.linvel().z);
    });
    res.push({ wasLatched, travel: pos(target).z - z0, vmax, shooterZ: pos(shooter).z, relatch: latched(target) });
  }
  const [a, b] = res;
  check(a.wasLatched, '被撞之前已锁定');
  check(Math.abs(a.vmax - b.vmax) < 0.15 * b.vmax, `被撞硬币获得的最大速度 ${f(a.vmax)}（不锁存 ${f(b.vmax)}）`);
  check(Math.abs(a.travel - b.travel) < 0.1 * b.travel + 0.02, `被撞后滑出 ${f(a.travel)}（不锁存 ${f(b.travel)}）；撞它的那枚停在 z=${f(a.shooterZ)} / ${f(b.shooterZ)}`);
  check(a.relatch, '停下后重新锁定');

  console.log('[唤醒 3b] 一枚硬币从高处砸在锁定硬币探出台面前沿的那一半上（应该把它砸翻掉下去）');
  const res2 = [];
  for (const on of [true, false]) {
    const sim = make(on);
    sim.pusherSpeed = 0;
    // 中心在前沿以内 0.08：自己待得住；探出去的部分被砸就会翻
    const yLip = g.lipRise + FLAT_Y;
    const target = sim.spawnCoin({ x: 0, y: yLip + 0.02, z: g.bedFrontZ - 0.08, rot: { x: Math.sin(-0.07), y: 0, z: 0, w: Math.cos(-0.07) } });
    run(sim, 1.2);
    const wasLatched = latched(target);
    const stayed = target.state === 'live' && pos(target).y > 0;
    sim.spawnCoin({ x: 0, y: 2.2, z: g.bedFrontZ + 0.22 });
    let wonAt = -1;
    run(sim, 2, (i) => {
      if (wonAt < 0 && target.state !== 'live') wonAt = i;
    });
    res2.push({ wasLatched, stayed, wonAt, state: target.state });
  }
  const [c, d] = res2;
  check(c.wasLatched && c.stayed, '被砸之前稳稳停在前沿上并已锁定');
  check(c.state === d.state, `结果一致：锁存 ${c.state}（第 ${c.wonAt} 步结算），不锁存 ${d.state}（第 ${d.wonAt} 步）`);
  check(c.state !== 'live', '被砸翻掉了下去');
}

// ---------- 4. 支撑没了 ----------
{
  console.log('[唤醒 4a] 上面的硬币搭在两枚硬币上，其中一枚被撞走（上面那枚应该跟着塌下来）');
  const res = [];
  for (const on of [true, false]) {
    const sim = make(on);
    sim.pusherSpeed = 0;
    const s1 = sim.spawnCoin({ x: -0.55, y: FLAT_Y, z: 3.5 });
    const s2 = sim.spawnCoin({ x: 0.55, y: FLAT_Y, z: 3.5 });
    const top = sim.spawnCoin({ x: 0, y: FLAT_Y + T + 0.002, z: 3.5 });
    run(sim, 0.8);
    const wasLatched = latched(s1) && latched(s2) && latched(top);
    const y0 = pos(top).y;
    // 从侧面把 s2 撞走
    sim.spawnCoin({ x: 2.6, y: FLAT_Y, z: 3.5, vel: { x: -7, y: 0, z: 0 } });
    let firstMove = -1;
    run(sim, 2, (i) => {
      if (firstMove < 0 && Math.abs(pos(top).y - y0) > 1e-4) firstMove = i;
    });
    const p = pos(top);
    const q = top.body.rotation();
    res.push({ wasLatched, y0, y1: p.y, tilt: Math.acos(Math.min(1, Math.abs(1 - 2 * (q.x * q.x + q.z * q.z)))) * 57.3, firstMove, s2x: pos(s2).x });
  }
  const [a, b] = res;
  check(a.wasLatched, '三枚都已锁定');
  check(a.firstMove >= 0, `上面那枚醒了（第 ${a.firstMove} 步开始动；不锁存第 ${b.firstMove} 步）`);
  check(Math.abs(a.s2x - b.s2x) < 0.25, `被撞的那枚滑到 x=${f(a.s2x)}（不锁存 ${f(b.s2x)}）`);
  check(Math.abs(a.y1 - b.y1) < 0.03, `上面那枚最后的高度 ${f(a.y1)}、倾角 ${f(a.tilt, 0)}°（不锁存 ${f(b.y1)}、${f(b.tilt, 0)}°；原来 ${f(a.y0)}）`);

  console.log('[唤醒 4b] 推板停着时硬币斜靠在它的前脸上并锁定，推板重新开始缩回（硬币应该倒下）');
  const res2 = [];
  for (const on of [true, false]) {
    const sim = make(on);
    // 走到最前再停
    run(sim, g.pusherPeriod / 2);
    sim.pusherSpeed = 0;
    const a60 = (68 * Math.PI) / 180;
    // 绕 x 轴转 68°：下沿在前（+z），上沿靠在前脸上
    const lean = sim.spawnCoin({
      x: 0,
      y: R * Math.sin(a60) + 0.07,
      z: sim.pusherZ + R * Math.cos(a60) + 0.07,
      rot: { x: Math.sin(a60 / 2), y: 0, z: 0, w: Math.cos(a60 / 2) },
    });
    run(sim, 1.5);
    const p0 = pos(lean);
    const q0 = lean.body.rotation();
    const tilt0 = Math.acos(Math.min(1, Math.abs(1 - 2 * (q0.x * q0.x + q0.z * q0.z)))) * 57.3;
    const wasLatched = latched(lean);
    sim.pusherSpeed = 1;
    run(sim, g.pusherPeriod / 2);
    const p1 = pos(lean);
    const q1 = lean.body.rotation();
    res2.push({ wasLatched, tilt0, y0: p0.y, y1: p1.y, tilt1: Math.acos(Math.min(1, Math.abs(1 - 2 * (q1.x * q1.x + q1.z * q1.z)))) * 57.3 });
  }
  const [c, d] = res2;
  check(c.wasLatched && c.tilt0 > 30, `推板停着时它斜靠着（倾角 ${f(c.tilt0, 0)}°）并已锁定`);
  check(c.tilt1 < 12 && Math.abs(c.y1 - d.y1) < 0.03, `推板缩回后它倒下平躺：倾角 ${f(c.tilt1, 0)}°、高度 ${f(c.y1)}（不锁存 ${f(d.tilt1, 0)}°、${f(d.y1)}）`);
}

// ---------- 5. 整堆硬币（开局快照）被推一个周期：统计量对比 ----------
{
  console.log('[唤醒 5] 开局快照的整堆硬币不投币空推 3 个周期（从推板缩回到底开始），对比第二层硬币的总位移');
  const { default: snap } = await import(`../src/levels/level${LV}.init.js`);
  const res = [];
  for (const on of [true, false]) {
    const sim = make(on);
    sim.loadSnapshot(snap);
    sim.warmup(0.5);
    // 走到推板缩回到底的时刻再开始（这时第二层应该已经全部静止）
    for (let prev = sim.pusherZ, was = 0; ; ) {
      sim.step();
      sim.events.length = 0;
      const d = sim.pusherZ - prev;
      prev = sim.pusherZ;
      if (was < 0 && d >= 0) break;
      was = d;
    }
    const start = new Map();
    for (const c of sim.coins) start.set(c, pos(c));
    const restBefore = sim.restCount;
    let maxPen = 0;
    let out = 0;
    run(sim, g.pusherPeriod * 3, () => {
      for (const c of sim.coins) {
        if (c.state !== 'live' || c.planar) continue;
        const p = pos(c);
        // 整枚硬币都在推板前脸后面、又比推板顶面低：说明被推板穿过去了
        if (p.y < g.shelfTopY - 0.3 && p.z + c.radius < sim.pusherZ) out++;
        if (p.y < 0.2) maxPen = Math.max(maxPen, sim.pusherZ - (p.z - c.radius));
      }
    });
    let sum = 0;
    let n = 0;
    let moved = 0;
    for (const [c, p0] of start) {
      if (p0.z < 1.1 || p0.y > 0.9) continue; // 只看一开始就在第二层的
      const p = c.state === 'live' && sim.coins.includes(c) ? pos(c) : null;
      n++;
      const d = p ? p.z - p0.z : g.bedFrontZ - p0.z;
      sum += d;
      if (Math.abs(d) > 0.05) moved++;
    }
    res.push({ restBefore, sum, n, moved, maxPen, out, left: sim.coins.length });
  }
  const [a, b] = res;
  check(a.restBefore > 100, `推之前已锁定 ${a.restBefore} 枚`);
  check(a.out === 0, `没有硬币被推板穿过；平躺硬币被前脸扎进最深 ${f(a.maxPen, 4)}（不锁存 ${f(b.maxPen, 4)}）`);
  check(Math.abs(a.sum - b.sum) < 0.15 * Math.abs(b.sum) + 1, `第二层 ${a.n} 枚的 z 向总位移 ${f(a.sum, 2)}（不锁存 ${f(b.sum, 2)}），挪动超过 0.05 的 ${a.moved} 枚（不锁存 ${b.moved} 枚）`);
}

// ---------- 6. 高弹性（果冻）模式下的弹跳 ----------
{
  console.log('[唤醒 6] 弹性 0.6：硬币从高处落下的弹跳高度（锁存不应该把正常的弹跳压掉）');
  for (const [label, withPile] of [['落在空台面上', false], ['落在一枚锁定的硬币上', true]]) {
    const res = [];
    for (const on of [true, false]) {
      const sim = make(on);
      sim.pusherSpeed = 0;
      sim.setRestitution(0.6);
      let base = null;
      if (withPile) {
        base = sim.spawnCoin({ x: 0, y: FLAT_Y, z: 3.5 });
        run(sim, 0.6);
      }
      const baseLatched = base ? latched(base) : true;
      const c = sim.spawnCoin({ x: 0, y: 2.0, z: 3.5 });
      const apex = [];
      let prevY = 2.0;
      let rising = false;
      let restAt = -1;
      run(sim, 3, (i) => {
        const y = pos(c).y;
        if (y > prevY) rising = true;
        else if (rising && y < prevY) {
          apex.push(prevY);
          rising = false;
        }
        prevY = y;
        if (restAt < 0 && latched(c)) restAt = i;
      });
      res.push({ apex, restAt, baseLatched, y: pos(c).y });
    }
    const [a, b] = res;
    const h = (r) => r.apex.slice(0, 5).map((y) => f(y - r.y, 3)).join(' / ');
    console.log(`   ${label}：各次弹起的高度  锁存 ${h(a)}；不锁存 ${h(b)}`);
    check(a.baseLatched, '落下之前下面的硬币已锁定');
    // 落在硬币上时两边的细节（下面那枚有没有微小的速度）不完全一样，弹起高度允许差一点
    const n = Math.min(3, a.apex.length, b.apex.length);
    let same = n >= 1;
    for (let i = 0; i < n; i++) if (Math.abs(a.apex[i] - b.apex[i]) > 0.05 + 0.1 * (b.apex[i] - b.y)) same = false;
    check(same, `前 ${n} 次弹起的高度和不锁存时基本一致（第一次弹起 ${f(a.apex[0] - a.y, 3)} / ${f(b.apex[0] - b.y, 3)}，下落高度 ${f(2.0 - a.y, 2)}）`);
    check(a.restAt > 0, `弹完之后锁定（落下后第 ${a.restAt} 步，${f(a.restAt / 120)}s）`);
  }
}

console.log(failed ? `\n有 ${failed} 项没通过` : '\n全部通过');
process.exit(failed ? 1 : 0);
