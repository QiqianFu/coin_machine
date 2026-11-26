// 护栏升降验证：node scripts/guard-test.mjs [种子数]
// 环境变量：SHORT=1 只测升起那一下；GT=秒 改升降时间；EASE='关于 t 的表达式' 换速度曲线（调参用）。
// 连投到稳态 → 升起护栏（看有没有把压在腰上的硬币弹飞）→ 护栏升着继续投 30 秒（看还漏不漏）
// → 降下护栏再投 60 秒（看有没有恢复正常）。
import RAPIER from '@dimforge/rapier3d-compat';
import { Sim } from '../src/sim.js';
const LV = Number(process.env.LEVEL ?? 1); // 关卡号：LEVEL=2 node scripts/...
const level = (await import(`../src/levels/level${LV}.js`)).default;

await RAPIER.init();
const g = level.geo;
const nSeeds = Number(process.argv[2] ?? 4);
const f = (v, d = 2) => v.toFixed(d);
let failed = 0;

for (let sd = 1; sd <= nSeeds; sd++) {
  let seed = sd;
  const rng = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  const sim = new Sim(RAPIER, level, rng);
  if (process.env.REST === '0') sim.rest.enabled = false;
  if (process.env.EASE) sim._guardEase = new Function('t', `return ${process.env.EASE};`);
  if (process.env.GT) level.geo.guardTime = Number(process.env.GT);
  const L = sim.layout;
  sim.prefill();
  sim.warmup(2);
  let next = 0;
  let n = 0;
  const count = { win: 0, lost: 0 };
  const step = () => {
    if (sim.time >= next) {
      sim.dropCoin();
      n++;
      next = sim.time + 0.5 * (0.6 + rng() * 0.8);
    }
    sim.step();
    for (const e of sim.events) {
      if (e.type === 'win') count.win += e.coin.value;
      else if (e.type === 'lost') count.lost++;
    }
    sim.events.length = 0;
  };
  const run = (seconds, each) => {
    const k = Math.round(seconds / sim.dt);
    for (let i = 0; i < k; i++) {
      step();
      if (each) each(i);
    }
  };
  // 离腰的距离（垂直于腰量；正数 = 在台面内侧）
  const waistDist = (p) => (L.bedHalfWAt(p.z) - Math.abs(p.x)) * Math.cos(L.bed.flareAngle);
  const onWaist = (c) => {
    if (c.planar || c.state !== 'live') return false;
    const p = c.body.translation();
    if (p.z < g.flareZ0 || p.z > g.bedFrontZ || p.y < -0.1 || p.y > g.guardH) return false;
    const d = waistDist(p);
    return d < c.radius && d > -c.radius;
  };

  run(120 + sd * 1.7);
  const over = sim.coins.filter(onWaist); // 压线的硬币：边缘探出腰外
  const before = { ...count };

  // ---- 升起 ----
  // 盯着升起前压线的那些硬币：水平 / 向上的最大速度、到过的最高点
  sim.setGuards(true);
  let maxUp = 0;
  let maxH = 0;
  let maxY = 0;
  const hopped = new Set(); // 被顶得离开台面往上飞的（上抛速度 > 2.5）
  let liftSteps = -1;
  let monotonic = true;
  let prevLift = sim.guardLift ?? 0;
  run(1.5, (i) => {
    const lift = sim.guardLift ?? 1;
    if (lift < prevLift) monotonic = false;
    prevLift = lift;
    if (liftSteps < 0 && lift >= 1) liftSteps = i + 1;
    for (const c of over) {
      if (c.state !== 'live') continue;
      const p = c.body.translation();
      if (p.y < -0.1) continue;
      const v = c.body.linvel();
      const h = Math.hypot(v.x, v.z);
      if (v.y > maxUp) maxUp = v.y;
      if (h > maxH) maxH = h;
      if (p.y > maxY) maxY = p.y;
      if (v.y > 2.5) hopped.add(c.id);
    }
  });
  const rise = { win: count.win - before.win, lost: count.lost - before.lost };

  // ---- 护栏升着 ----
  const a0 = { ...count };
  if (process.env.SHORT) {
    console.log(`种子 ${sd}：压线 ${over.length} 枚，升起 ${f(liftSteps * sim.dt)}s；最大上抛 ${f(maxUp)}，最大水平 ${f(maxH)}，最高 y=${f(maxY)}，上抛 >2.5 的 ${hopped.size} 枚；赢 ${rise.win} 漏 ${rise.lost}`);
    continue;
  }
  run(30);
  const up = { win: count.win - a0.win, lost: count.lost - a0.lost };
  // 停在护栏顶上 / 护栏外面的硬币
  let onTop = 0;
  for (const c of sim.coins) {
    if (c.planar || c.state !== 'live') continue;
    const p = c.body.translation();
    if (p.z > g.flareZ0 && p.z < g.bedFrontZ && waistDist(p) < 0 && p.y > 0) onTop++;
  }

  // ---- 降下 ----
  sim.setGuards(false);
  run(1.5);
  const liftDown = sim.guardLift ?? 0;
  const b0 = { ...count };
  run(90);
  const down = { win: count.win - b0.win, lost: count.lost - b0.lost };
  let bad = 0;
  for (const c of sim.coins) {
    const p = c.body.translation();
    if (!Number.isFinite(p.x) || Math.abs(p.x) > L.outerHalfW + 0.1 || p.y > g.topY + 0.1 || p.z > L.trayZ + 0.4) bad++;
  }

  // 通过标准：压线硬币没有被弹开（上抛 ≤ 3、水平 ≤ 3.5、没有飞过护栏顶），护栏升着时不漏，降下后又会漏，guardLift 回到 0
  const ok = maxUp <= 3 && maxH <= 3.5 && maxY <= g.guardH + 0.2 && up.lost === 0 && down.lost > 0 && liftDown === 0 && bad === 0 && monotonic;
  if (!ok) failed++;
  console.log(
    `种子 ${sd}：升起前压线 ${over.length} 枚；升起用了 ${liftSteps} 步（${f(liftSteps * sim.dt)}s）${monotonic ? '' : '，guardLift 不单调！'}；` +
      `压线硬币的最大上抛速度 ${f(maxUp)}、最大水平速度 ${f(maxH)}、最高 y=${f(maxY)}，上抛超过 2.5 的 ${hopped.size} 枚；升起过程中赢 ${rise.win} 漏 ${rise.lost}\n` +
      `        护栏升着 30s：赢 ${up.win} 漏 ${up.lost}，停在腰外侧 / 护栏顶上的 ${onTop} 枚；` +
      `降下后 guardLift=${liftDown}，90s：赢 ${down.win} 漏 ${down.lost}（前出:侧漏 ${f((down.win / (down.win + down.lost)) * 100, 0)}:${f((down.lost / (down.win + down.lost)) * 100, 0)}），异常位置 ${bad}  ${ok ? '✓' : '✗'}`,
  );
}
console.log(failed ? `有 ${failed} 个种子没通过` : '全部通过');
process.exit(failed ? 1 : 0);
