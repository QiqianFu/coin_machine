// 第三、四关出币槽里实体小篮子（src/machines/common/hoopBasket.js）的物理正确性测试。
// 用法：LEVEL=3 node scripts/basket-test.mjs [秒数=240] [投币间隔=0.35] [rain]
//   从开局快照开始一直投币，统计：
//     进筐数、篮圈高度上从篮口范围里掉下来的硬币有多少进了筐（只是看篮子有没有用，不是回报率）
//     卡币：兜底轻推次数（篮子附近不动超过 stuckTime）、结束时还停在篮子上 / 篮子附近的硬币
//     穿模：中心从网兜里面一步跑到网兜外面（或者反过来）、进了筐又从篮底掉下去
//     收走：篮子里同时最多有几枚（应该很少，不能越积越多）
//   rain：另外在篮子正上方随机撒硬币 / 小球（各种姿态、各种速度），专门砸篮圈
// 环境变量 SEED 换种子；BK='{"halfW":0.45}' 临时改篮子的参数（开局快照不跟着重新生成，只用来比较）。
import RAPIER from '@dimforge/rapier3d-compat';
import { Sim } from '../src/sim.js';

const LV = Number(process.env.LEVEL ?? 3);
const level = (await import(`../src/levels/level${LV}.js`)).default;
const snap = (await import(`../src/levels/level${LV}.init.js`)).default;
const seconds = Number(process.argv[2] ?? 240);
const interval = Number(process.argv[3] ?? 0.35);
const rain = process.argv[4] === 'rain';

if (process.env.BK) Object.assign(level.m3 ? level.m3.basket : level.basket, JSON.parse(process.env.BK));
let seed = Number(process.env.SEED ?? 4242);
const rng = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

await RAPIER.init();
const sim = new Sim(RAPIER, level, rng);
sim.loadSnapshot(snap);
sim.warmup(0.5);
const hoop = sim.ext.hoop;
const G = hoop.geo;
console.log(
  `第${LV}关 篮子：内侧 ${(2 * G.halfW).toFixed(2)} × ${(2 * G.halfD).toFixed(2)}（左右 × 前后），管径 ${G.tube}，管心 y ${G.y}，中心 z ${G.z.toFixed(3)}，` +
    `网兜深 ${G.depth}、下沿 ×${G.taper}；前沿到前挡板的缝 ${G.frontGap.toFixed(3)}`,
);

const st = { dropped: 0, win: 0, basket: 0, rained: 0, cand: 0, candIn: 0, wallOut: 0, wallIn: 0, fellThrough: 0, maxIn: 0 };
const prev = new Map(); // id -> { inside, d }
let next = sim.time;
let nextRain = sim.time;
const N = Math.round(seconds / sim.dt);
for (let i = 0; i < N; i++) {
  if (sim.time >= next && sim.dropCoin()) {
    st.dropped++;
    next = sim.time + interval * (0.6 + rng() * 0.8);
  }
  if (rain && sim.time >= nextRain) {
    // 篮子正上方：x 在篮圈外沿 ±0.4 以内，z 在整条槽里，随机姿态 / 速度 / 自旋
    const type = rng() < 0.12 ? (rng() < 0.5 ? 'red' : 'blue') : 'gold';
    const a = rng() * Math.PI * 2;
    const b = rng() * Math.PI;
    const q = { x: Math.sin(b / 2) * Math.cos(a), y: 0, z: Math.sin(b / 2) * Math.sin(a), w: Math.cos(b / 2) };
    sim.spawnCoin({
      x: G.x + (rng() * 2 - 1) * (G.A + G.tube + 0.4),
      y: G.y + 0.6 + rng() * 0.9,
      z: G.bedFrontZ + 0.42 + rng() * (1.5 - 0.84),
      type,
      rot: q,
      vel: { x: (rng() - 0.5) * 2, y: -rng() * 3, z: (rng() - 0.5) * 2 },
      angvel: { x: (rng() - 0.5) * 12, y: (rng() - 0.5) * 6, z: (rng() - 0.5) * 12 },
    });
    st.rained++;
    nextRain = sim.time + 0.25;
  }
  const nBefore = hoop.nudges;
  sim.step();
  if (process.env.DEBUG && hoop.nudges > nBefore) {
    const n = hoop.lastNudge;
    console.log(`  [轻推] t=${n.time.toFixed(2)} id=${n.id} ${n.kind} ${n.state} (${n.x.toFixed(3)}, ${n.y.toFixed(3)}, ${n.z.toFixed(3)}) 管心以下 ${n.d.toFixed(3)}`);
    for (const c of sim.coins) {
      const p = c.body.translation();
      if (Math.hypot(p.x - n.x, p.y - n.y, p.z - n.z) > 1.0) continue;
      const q = c.body.rotation();
      const ay = 1 - 2 * (q.x * q.x + q.z * q.z);
      const v = c.body.linvel();
      console.log(`      id=${c.id} ${c.kind} ${c.state} rest=${c.rest} (${p.x.toFixed(3)}, ${p.y.toFixed(3)}, ${p.z.toFixed(3)}) 轴y=${ay.toFixed(2)} v=${Math.hypot(v.x, v.y, v.z).toFixed(2)}`);
    }
  }
  for (const e of sim.events) {
    if (e.type === 'win' && e.coin.kind === 'coin') st.win++;
    else if (e.type === 'basket') st.basket++;
  }
  sim.events.length = 0;

  let inNow = 0;
  for (const c of sim.coins) {
    if (c.planar) continue;
    const p = c.body.translation();
    const dx = p.x - G.x;
    const dz = p.z - G.z;
    const d = G.y - p.y;
    const band = d > 0.08 && d < G.depth;
    if (c.bkIn !== undefined) {
      // 已经进筐（还没收走）：必须一直待在网兜里
      inNow++;
      if (d > G.depth + 0.25) st.fellThrough++;
      else if (band && !hoop.inside(dx, dz, d, -0.06)) st.wallOut++;
      continue;
    }
    const pv = prev.get(c.id);
    // 在管心以下的那一段里：明确在网兜里面 'in' / 明确在外面 'out'；高出篮圈或者低过篮底就清掉
    let side = pv ? pv.side : null;
    if (!band) side = null;
    else if (hoop.inside(dx, dz, d, 0.06)) {
      if (side === 'out') st.wallIn++;
      side = 'in';
    } else if (!hoop.inside(dx, dz, d, -0.06)) {
      if (side === 'in') st.wallOut++;
      side = 'out';
    }
    // 篮圈高度：中心从上往下穿过管心这一圈所在的平面时，是不是在篮口的范围里
    if (pv && pv.d <= 0 && d > 0 && c.kind === 'coin' && hoop.inside(dx, dz, 0, -0.4)) c.cand = true;
    prev.set(c.id, { d, side });
  }
  if (inNow > st.maxIn) st.maxIn = inNow;
  // 候选硬币结算：进筐或者掉到篮底以下
  for (const c of sim.coins) {
    if (!c.cand || c.candDone) continue;
    if (c.basketed) {
      st.cand++;
      st.candIn++;
      c.candDone = true;
    } else if (c.body.translation().y < G.y - G.depth - 0.4) {
      st.cand++;
      c.candDone = true;
    }
  }
}

// 结束时还在篮子附近、几乎不动的
let stuck = 0;
for (const c of sim.coins) {
  if (c.planar || c.bkIn !== undefined) continue;
  const p = c.body.translation();
  if (p.z < G.bedFrontZ || p.y > G.y + 0.6 || p.y < G.y - G.depth - 0.6) continue;
  const v = c.body.linvel();
  if (Math.hypot(v.x, v.y, v.z) < 0.3) {
    stuck++;
    console.log(`  [还停着] id=${c.id} ${c.type} ${c.state} (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`);
  }
}

console.log(`模拟 ${seconds}s，投币 ${st.dropped}${rain ? `，篮子上方撒 ${st.rained}` : ''}；前沿掉币 ${st.win}，进筐 ${st.basket}，收走 ${hoop.removed}`);
console.log(`  篮口范围（管心外扩 0.4）里穿过篮圈高度的硬币 ${st.cand}，其中进筐 ${st.candIn}`);
console.log(`  兜底轻推 ${hoop.nudges}${hoop.lastNudge ? `（最后一次 ${JSON.stringify(hoop.lastNudge, (k, v) => (typeof v === 'number' ? +v.toFixed(2) : v))}）` : ''}`);
console.log(`  穿模：网兜里 → 外 ${st.wallOut}，外 → 网兜里 ${st.wallIn}，进筐后从篮底掉出 ${st.fellThrough}；篮子里同时最多 ${st.maxIn} 枚；结束时停在篮子附近 ${stuck}`);
const ok = hoop.nudges === 0 && st.wallOut === 0 && st.wallIn === 0 && st.fellThrough === 0 && stuck === 0 && st.basket > 0;
console.log(ok ? '通过' : '!!! 有问题');
