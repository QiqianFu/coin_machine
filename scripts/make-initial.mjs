// 生成开局快照：node scripts/make-initial.mjs [关卡号] [投币秒数，默认 150]
// 让机器先被「玩」一阵子，把自然堆积出来的台面存下来当开局，
// 这样一开始看到的就是真实的硬币堆，而不是整齐的网格。
//
// 结果是确定的：随机数用固定种子，物理引擎本身也是确定的，同样的命令每次生成的文件逐字节相同。
// 只验证不写文件：node scripts/make-initial.mjs [关卡号] check
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import RAPIER from '@dimforge/rapier3d-compat';
import { Sim } from '../src/sim.js';

const id = Number(process.argv[2] ?? 1);
const checkOnly = process.argv[3] === 'check';
const seconds = Number((checkOnly ? undefined : process.argv[3]) ?? 150);
const { default: level } = await import(`../src/levels/level${id}.js`);
const out = new URL(`../src/levels/level${id}.init.js`, import.meta.url);

await RAPIER.init();
const period = level.geo.pusherPeriod;

function makeSim() {
  let seed = 2026;
  const rng = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  return { sim: new Sim(RAPIER, level, rng), rng };
}

// 走到推板下一次缩回到底的时刻；返回这段时间里赢 / 漏的数量
function runToRetracted(sim) {
  let win = 0;
  let lost = 0;
  let prev = sim.pusherZ;
  let was = 0;
  for (;;) {
    sim.step();
    for (const e of sim.events) {
      if (e.type === 'win') win++;
      else if (e.type === 'lost') lost++;
    }
    sim.events.length = 0;
    const d = sim.pusherZ - prev;
    prev = sim.pusherZ;
    if (was < 0 && d >= 0) return { win, lost };
    was = d;
  }
}

function generate() {
  const { sim, rng } = makeSim();
  sim.prefill();
  sim.warmup(2);

  // 1. 连投一阵子
  let next = 0;
  let dropped = 0;
  const dropUntil = sim.time + seconds;
  while (sim.time < dropUntil) {
    if (sim.time >= next) {
      sim.dropCoin(dropped++ % 2); // 左右雨刮器交替
      next = sim.time + 0.3 + rng() * 0.4;
    }
    sim.step();
    sim.events.length = 0;
  }

  // 2. 停投，让推板空推，直到连续 QUIET 个周期一枚都没掉（台面不再自己掉币），
  //    并且停在推板缩回到底的时刻：这时第二层的硬币已经全部静止（锁定）
  const QUIET = 8;
  let quiet = 0;
  let cycles = 0;
  let fell = 0;
  while (quiet < QUIET && cycles < 80) {
    const r = runToRetracted(sim);
    cycles++;
    fell += r.win + r.lost;
    quiet = r.win + r.lost === 0 ? quiet + 1 : 0;
  }
  let moving = 0;
  let live = 0;
  for (const c of sim.coins) {
    if (c.planar || c.state !== 'live') continue;
    live++;
    if (!sim.isAtRest(c)) moving++;
  }
  console.log(
    `投了 ${dropped} 枚；停投后空推 ${cycles} 个周期（其间又掉了 ${fell} 枚），最后连续 ${quiet} 个周期没有掉币；` +
      `存盘时台面上 ${live} 枚，其中没静止的 ${moving} 枚（都在推板上 / 挨着推板）`,
  );
  const snap = sim.snapshot();
  return `// 由 scripts/make-initial.mjs 生成，请勿手改。\n// [是否大币, x, y, z, qx, qy, qz, qw, 已静止(可省略)]\nexport default ${JSON.stringify(snap)};\n`;
}

// 验证：像游戏里一样加载快照，完全不投币跑 30 秒，看会不会自己掉币、多久之后第二层全部静止
async function verify(text) {
  const snap = JSON.parse(text.slice(text.indexOf('export default ') + 15, text.lastIndexOf(';')));
  const { sim } = makeSim();
  sim.loadSnapshot(snap);
  const n0 = sim.coins.length;
  // 加载后第二层多久全部静止（推板缩回到底的时刻存的盘，所以这时推板还没碰到第二层）
  let moving0 = 0;
  for (const c of sim.coins) if (c.cz - c.radius - 0.1 >= sim.pusherZ && !sim.isAtRest(c)) moving0++;
  let settle = moving0 === 0 ? 0 : -1;
  let win = 0;
  let lost = 0;
  const total = Math.round(30 / sim.dt);
  const perCycle = [];
  let cw = 0;
  for (let i = 0; i < total; i++) {
    sim.step();
    for (const e of sim.events) {
      if (e.type === 'win') win++;
      else if (e.type === 'lost') lost++;
      if (e.type === 'win' || e.type === 'lost') cw++;
    }
    sim.events.length = 0;
    if (settle < 0) {
      let moving = 0;
      for (const c of sim.coins) {
        if (c.planar || c.state !== 'live' || c.cz - c.radius - 0.1 < sim.pusherZ) continue;
        if (!sim.isAtRest(c)) moving++;
      }
      if (moving === 0) settle = i + 1;
    }
    if ((i + 1) % Math.round(period / sim.dt) === 0) {
      perCycle.push(cw);
      cw = 0;
    }
  }
  console.log(
    `验证：加载 ${n0} 枚（t=${snap.time}，推板相位 ${snap.pusherPhase}）；` +
      `第二层在加载后 ${settle < 0 ? '30s 内没有' : (settle * sim.dt).toFixed(2) + 's'} 全部静止；` +
      `不投币 30s：赢 ${win} 漏 ${lost}（逐周期掉币 ${perCycle.join(' ')}），还剩 ${sim.coins.length} 枚`,
  );
}

const text = checkOnly ? readFileSync(out, 'utf8') : generate();
if (!checkOnly) {
  writeFileSync(out, text);
  console.log(`已写入 ${out.pathname}：${(text.match(/\],\[/g) || []).length + 1} 枚硬币`);
}
console.log(`sha1 ${createHash('sha1').update(text).digest('hex')}`);
await verify(text);
