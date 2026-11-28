// 终极大奖的物理测试（无头，不跑规则）：LEVEL=N node scripts/finale-test.mjs [vault|all]
//   vault  金库：往两侧漏币槽里撒硬币 → 全部经提升管进金库、满了就不收；开闸倒 1/3、再倒全部 →
//          落出柜子的都沿出币管到了台面上、没有卡在闸门 / 管里 / 柜子里；数量守恒（核对每一步）；
//          倒出来的硬币 10 秒后都在台面上（或者已经被推下去），没有掉出机器、没有异常位置。
// 不写参数 = vault。规则层（三盏灯、两种触发、金球、老虎机）在 scripts/rules-test.mjs 里测。
import RAPIER from '@dimforge/rapier3d-compat';
import { Sim } from '../src/sim.js';

const LV = Number(process.env.LEVEL ?? 1);
const level = (await import(`../src/levels/level${LV}.js`)).default;
const init = (await import(`../src/levels/level${LV}.init.js`)).default;

let seed = Number(process.env.SEED ?? 4242);
const rng = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};

let failed = 0;
const check = (ok, msg) => {
  console.log(`${ok ? '  ✓' : '  ✗ 失败：'} ${msg}`);
  if (!ok) failed++;
};

await RAPIER.init();
const sim = new Sim(RAPIER, level, rng);
sim.loadSnapshot(init);
const v = sim.vault;
if (!v) {
  console.log(`第 ${LV} 关没有 finale.vault`);
  process.exit(1);
}
const g = level.geo;
const L = sim.layout;
const G = v.geo;
let auditBad = 0;
const step = (sec) => {
  const n = Math.round(sec / sim.dt);
  for (let i = 0; i < n; i++) {
    sim.step();
    sim.events.length = 0;
    if (!v.audit().ok) auditBad++;
  }
};
const inBox = (p) => Math.abs(p.x - G.x) < G.w / 2 + 0.05 && Math.abs(p.z - G.z) < G.d / 2 + 0.05 && p.y > G.gateY - 0.5 && p.y < G.top + 1.2;
const t0 = performance.now();

console.log(`第 ${LV} 关 金库：开局 ${v.count} 枚，容量 ${v.c.capacity}；柜子 ${G.w}×${G.d}，漏斗口 y=${G.holeY}，柜顶 y=${G.top.toFixed(2)}`);

// ---------- 1. 进金库 ----------
console.log('进金库');
{
  const zs = [g.flareZ0 + 0.8, (g.flareZ0 + g.bedFrontZ) / 2, g.bedFrontZ - 0.8];
  const want = v.c.capacity - v.count + 15; // 多撒 15 枚，测「满了不收」
  let thrown = 0;
  for (let k = 0; k < want; k++) {
    const s = k % 2 ? 1 : -1;
    const z = zs[k % 3];
    const x = s * (L.bedHalfWAt(z) + g.sideT * 0.5);
    sim.spawnCoin({ x, y: -0.2, z, vel: { x: 0, y: -2, z: 0 } });
    thrown++;
    step(0.12);
  }
  step(8);
  const st = v.stats;
  check(v.leaks.length === 0, `闸门关着时没有硬币漏出去（${v.leaks.length} 枚${v.leaks.length ? '：' + v.leaks.map((p) => `(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}) t=${p.t.toFixed(1)}`).join(' ') : ''}）`);
  check(st.taken + st.refused === thrown, `撒进漏币槽 ${thrown} 枚：收进提升管 ${st.taken} 枚，满了没收 ${st.refused} 枚`);
  check(v.count === v.c.capacity && v.lift.length === 0, `金库满了：柜里 ${v.count} / ${v.c.capacity}，管里还剩 ${v.lift.length}`);
  const out = v.coins.filter((c) => !inBox(c.body.translation())).length;
  check(out === 0, `柜里的硬币都在柜子里（出界 ${out} 枚）；最高的一枚 y=${Math.max(...v.coins.map((c) => c.body.translation().y)).toFixed(2)}（柜顶 ${G.top.toFixed(2)}）`);
  check(v.value === v.count, `金库上的数字 = 面值之和 = ${v.value}`);
}

// ---------- 2. 开闸 ----------
const vaultCoins = new Set();
const watch = () => {
  for (const c of sim.coins) if (c.src === 'vault') vaultCoins.add(c);
};
const pour = (frac, label) => {
  const before = v.count;
  const arr0 = v.stats.arrived;
  const want = v.open(Math.round(before * frac));
  let t = 0;
  while (v.busy && t < 40) {
    step(0.1);
    watch();
    t += 0.1;
  }
  step(0.5);
  watch();
  check(!v.busy && v.pour.length === 0, `${label}：要放 ${want} 枚，落出柜子 ${v.released} 枚，到台面 ${v.spawned} 枚，用时 ${t.toFixed(1)}s，震了 ${v.shakes} 次`);
  check(Math.abs(v.released - want) <= 4 && v.spawned === v.released, `${label}：放出的数对得上（要 ${want}，实际 ${v.released}：关闸那一下正在喉管里的硬币拦不住，允许差几枚）`);
  const back = v.stats.arrived - arr0; // 倒出去的硬币又从两侧漏下去、被提升管送回来的
  check(v.count === before - v.released + back, `${label}：柜里剩 ${v.count} = ${before} − ${v.released} + 又漏回来的 ${back}`);
};
console.log('开闸');
pour(1 / 3, '倒 1/3');
pour(1, '全倒');
check(v.count - 0 <= 1 + v.stats.arrived, `全倒之后柜里还剩 ${v.count} 枚`);

// ---------- 3. 倒出来的硬币落到哪了 ----------
console.log('倒出来的硬币');
step(10);
let onTable = 0;
let gone = 0;
let weird = 0;
for (const c of vaultCoins) {
  if (c.state !== 'live' || !sim.coins.includes(c)) {
    gone++;
    continue;
  }
  const p = c.body.translation();
  const okPos = p.y > -0.4 && p.y < 3 && Math.abs(p.x) < g.halfW + 2 && p.z > g.backWallZ - 0.5 && p.z < g.bedFrontZ + 0.5;
  if (okPos) onTable++;
  else {
    weird++;
    if (weird <= 5) console.log(`    异常位置 (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)})`);
  }
}
check(weird === 0, `${vaultCoins.size} 枚：在台面上 ${onTable}，已经被推下去 / 漏掉 ${gone}，异常位置 ${weird}`);
check(auditBad === 0, `数量守恒：每一步都核对（不守恒 ${auditBad} 步）；${JSON.stringify(v.audit())}`);
console.log(`  用时 ${((performance.now() - t0) / 1000).toFixed(1)}s`);
if (failed) {
  console.log(`\n${failed} 项失败`);
  process.exit(1);
}
console.log('\n全部通过');
