// 第五关（硬币暴雨机）机关的无头测试。
//   node scripts/m5-test.mjs [项目] [参数]
//     holes [秒=300]     斜坡上的洞：从开局快照连投，进洞率、各洞分布、卡在洞口 / 斜坡 / 斜坡空腔里的硬币。
//                        雪炮的角度：PITCH=30 YAW=-22 固定在某个角度（会夹到允许范围里），SWEEP=1 边投边来回扫
//     board [阵数=60]    接币板：每阵雨多少枚、自动摆动的篮子平均接到多少、用方向键追着接能接到多少、多久落完、卡在钉子上的（轻推次数）
//     disc [球数=400]    圆盘：各洞分布、从甩进盘里到落洞的用时、卡球（兜底抖动）/ 强制判定次数；burst 测连放
//     chain [秒=240]     带规则的整局：投币 → 进洞 → 硬币雨 → 接币发奖 → 接到球 → 圆盘 → 发奖，确认整条链路走得通
//     all                全部跑一遍（参数用默认值）
// 环境变量 SEED 换种子。调试：globalThis.M5DEBUG = 1 时，洞口 / 接币板的兜底轻推会打印位置。
import RAPIER from '@dimforge/rapier3d-compat';
import { Sim } from '../src/sim.js';
import { Rules } from '../src/rules.js';
import { Roulette } from '../src/roulette.js';
import { CatchBoard } from '../src/machines/m5/board.js';
import level from '../src/levels/level5.js';
import wheelCfg from '../src/levels/level5.wheel.js';
import init from '../src/levels/level5.init.js';

const what = process.argv[2] ?? 'all';
const arg = process.argv[3];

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
const SEED = Number(process.env.SEED ?? 1);
const dt = 1 / level.physics.hz;
const stat = (a, unit = 's', d = 1) => {
  if (!a.length) return '-';
  const s = [...a].sort((x, y) => x - y);
  const q = (p) => s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(d);
  const avg = (s.reduce((x, y) => x + y, 0) / s.length).toFixed(d);
  return `平均 ${avg}${unit}，中位 ${q(0.5)}${unit}，p10 ${q(0.1)}${unit}，p90 ${q(0.9)}${unit}，最大 ${s[s.length - 1].toFixed(d)}${unit}`;
};

await RAPIER.init();

// ---------- 斜坡上的洞 ----------
function testHoles(seconds = Number(arg ?? 300)) {
  console.log(`\n=== 斜坡洞口：开局快照连投 ${seconds}s（间隔 0.3s，和按住连投差不多） ===`);
  const sim = new Sim(RAPIER, level, rngFrom(SEED));
  sim.loadSnapshot(init);
  sim.warmup(0.5);
  // 雪炮的角度（ext.rail 是雪炮的别名）：PITCH / YAW 固定在某个角度；SWEEP=1 时整局按住键来回扫（俯仰和朝向各自在范围里往返，模拟玩家边投边调）
  const rail = sim.ext.rail;
  if (process.env.PITCH || process.env.YAW) rail.setAim(Number(process.env.PITCH ?? rail.pitch), Number(process.env.YAW ?? rail.yaw));
  // 写了 YAW 就固定朝向（不自动左右摆）；SWING=1 时照样摆（以 YAW 为中心），SWING=0 时不写 YAW 也不摆
  if ((process.env.YAW && process.env.SWING !== '1') || process.env.SWING === '0') rail.swing.amp = 0;
  const sweep = process.env.SWEEP === '1';
  const keys = { up: false, down: true, turnL: false, turnR: true };
  if (sweep) sim.ext.setInput(keys);
  console.log(`雪炮角度：${sweep ? '来回扫' : `俯角 ${rail.pitch}°，左右 ${rail.yaw}°${rail.swing.amp ? `（自动左右摆 ±${rail.swing.amp}°，周期 ${rail.swing.period}s）` : ''}`}，炮口 (${rail.to.x.toFixed(2)}, ${rail.to.y.toFixed(2)}, ${rail.to.z.toFixed(2)})`);
  const ap = sim.ext.apron;
  const L = ap.L;
  let dropped = 0;
  let basket = 0;
  let win = 0;
  let lost = 0;
  let next = sim.time;
  let fellOff = 0; // 从推板前沿掉下来（经过斜坡）的硬币数
  const onSlope = new Set();
  const passed = new Set();
  let maxSlopeStill = 0; // 斜坡上同一枚硬币连续静止的最长时间
  const still = new Map();
  let inCavity = 0; // 采样时在空腔里（坡面以下、挡板后面）却没被收走的
  let through = 0; // 被斜坡 / 挡板穿过（在挡板后面贴着台面）的
  let escaped = 0; // 冰沟上：跑出沟沿（|x| > 沟的半宽）、掉到雪面以下的（采样次数）
  const escapedIds = new Set();
  let flewHigh = 0; // 冰沟上：离雪面 2 以上（被雪包弹飞）的
  let samples = 0;
  // 进币轨：每枚硬币滚出轨口 0.7 秒后落在哪里（x 分 8 档）、落稳之后是不是还立着
  const riders = [];
  const landX = new Array(8).fill(0);
  let landed = 0;
  let landedUpright = 0;
  let lateUpright = 0;
  let offShelf = 0; // 没落在推板顶上（直接掉到了第二层）
  let refused = 0;
  const t0 = sim.time;
  while (sim.time - t0 < seconds) {
    if (sim.time >= next) {
      const r = sim.dropCoin();
      if (r) {
        dropped++;
        riders.push({ r, t: -1 });
        next = sim.time + 0.3;
      } else refused++;
    }
    if (sweep) {
      // 到头就反向（俯仰和朝向的往返周期不一样，扫得到各种组合）
      if (rail.pitch >= rail.pitchRange[1]) [keys.down, keys.up] = [false, true];
      else if (rail.pitch <= rail.pitchRange[0]) [keys.down, keys.up] = [true, false];
      if (rail.yaw >= rail.yawRange[1]) [keys.turnR, keys.turnL] = [false, true];
      else if (rail.yaw <= rail.yawRange[0]) [keys.turnR, keys.turnL] = [true, false];
    }
    sim.step();
    for (let i = riders.length - 1; i >= 0; i--) {
      const it = riders[i];
      if (!it.r.coin) continue;
      if (it.t < 0) {
        // 从沟口飞出来（越过后挡板正面）那一刻开始计时；还在冰沟上滑的不算
        const c0 = it.r.coin;
        if (c0.state !== 'live') {
          riders.splice(i, 1);
          continue;
        }
        if (c0.body.translation().z < level.geo.backWallZ) continue;
        it.t = sim.time;
        const v0 = c0.body.linvel();
        it.v0 = `(${v0.x.toFixed(1)}, ${v0.y.toFixed(1)}, ${v0.z.toFixed(1)})`;
      }
      if (sim.time - it.t < 0.7) continue;
      const c = it.r.coin;
      if (c.state !== 'live') {
        riders.splice(i, 1);
        continue;
      }
      const p = c.body.translation();
      const q = c.body.rotation();
      if (it.late) {
        // 出轨 3 秒后再看一次：还立着的（靠在背板 / 币堆上不倒的）
        if (sim.time - it.t < 3) continue;
        riders.splice(i, 1);
        if (Math.abs(1 - 2 * (q.x * q.x + q.z * q.z)) < 0.5) lateUpright++;
        continue;
      }
      it.late = true;
      landed++;
      landX[Math.max(0, Math.min(7, Math.floor(p.x + 4)))]++;
      if (Math.abs(1 - 2 * (q.x * q.x + q.z * q.z)) < 0.5) landedUpright++;
      if (p.y < level.geo.shelfTopY - 0.1) {
        offShelf++;
        if (process.env.DEBUG) console.log(`    没落在推板上：(${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}) 推板 z=${sim.pusherZ.toFixed(2)} 出沟口速度 ${it.v0}`);
      }
    }
    for (const e of sim.events) {
      if (e.type === 'basket') basket++;
      else if (e.type === 'win') win++;
      else if (e.type === 'lost') lost++;
    }
    sim.events.length = 0;
    const z0 = sim.pusherZ;
    for (const c of sim.coins) {
      if (c.state !== 'live' || c.kind !== 'coin') continue;
      const p = c.body.translation();
      const lz = p.z - z0;
      // 从推板顶上过了前沿、正在斜坡上
      if (lz > 0 && lz < L.depth && p.y < L.topY + 0.3 && p.y > L.lowY - 0.1 && L.above(p.y, lz) > -0.05) {
        if (!passed.has(c.id)) {
          passed.add(c.id);
          fellOff++;
        }
        const v = c.body.linvel();
        const sp = Math.hypot(v.x, v.y, v.z - (sim.pusherZ - sim._prevPusherZ) / dt);
        if (sp < 0.05) {
          const t = (still.get(c.id) || 0) + dt;
          still.set(c.id, t);
          if (t > maxSlopeStill) maxSlopeStill = t;
        } else still.delete(c.id);
      } else still.delete(c.id);
    }
    if (Math.round(sim.time / dt) % 12 === 0) {
      samples++;
      for (const c of sim.coins) {
        if (c.state !== 'live') continue;
        const p = c.body.translation();
        const lz = p.z - z0;
        if (lz > 0.05 && lz < L.depth - L.plateT - 0.05 && p.y > 0 && p.y < L.topY && L.above(p.y, lz) < -0.15) inCavity++;
        if (lz > 0.05 && lz < L.depth - L.plateT && p.y < L.lowY - 0.1 && p.y > -0.3) through++;
        if (p.z < level.geo.backWallZ - 0.05) {
          const SL = sim.ext.slope.L;
          const under = p.y < SL.heightAt(p.x, p.z) - 0.15;
          if (Math.abs(p.x) > SL.halfW - 0.1 || under || p.z < SL.wallZ - SL.len - 0.6) {
            escaped++;
            if (!escapedIds.has(c.id) && escapedIds.size < 5) console.log(`    冰沟上异常 t=${sim.time.toFixed(1)} (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}) 雪面 ${SL.heightAt(p.x, p.z).toFixed(2)}`);
            escapedIds.add(c.id);
          }
          if (p.y - SL.heightAt(p.x, p.z) > 2) flewHigh++;
        }
      }
    }
  }
  const sl = sim.ext.slope;
  console.log(`冰沟：坡上卡住轻推 ${sl.nudges} 次，坡上最快 ${sl.maxSpeed.toFixed(1)}，跑出沟沿 / 掉到雪面下 ${escapedIds.size} 枚（${escaped} 次采样），离雪面 2 以上 ${flewHigh} 次采样；结束时还在坡上 ${sim.coins.filter((c) => c.state === 'live' && sl.onSlope(c.body.translation())).length} 枚、雪炮暗管里 ${sim.ext.cannon.riders.length} 枚`);
  console.log(`雪炮：出沟口 0.7s 后的落点 x 分布（-4 ~ 4 每 1 一档）[${landX.join(', ')}]，这时还立着的 ${landedUpright} / ${landed}（出轨 3s 后还立着的 ${lateUpright}），没落在推板上的 ${offShelf}，暗管入口被占没投出去 ${refused} 次`);
  let standing = 0;
  for (const c of sim.coins) {
    if (c.state !== 'live' || c.kind !== 'coin') continue;
    const q = c.body.rotation();
    if (Math.abs(1 - 2 * (q.x * q.x + q.z * q.z)) < 0.5 && sim.isAtRest(c)) standing++;
  }
  console.log(`结束时台面上立着静止的硬币 ${standing} 枚`);
  console.log(`投入 ${dropped}，进洞 ${basket}（各洞 ${ap.holeCount.join(' / ')}），进洞率 ${((basket / dropped) * 100).toFixed(1)}%（按投币数）`);
  console.log(`经过斜坡的硬币 ${fellOff}，其中进洞 ${((basket / Math.max(1, fellOff)) * 100).toFixed(1)}%；出币 ${win}，侧漏 ${lost}`);
  console.log(`斜坡上同一枚硬币连续静止最长 ${maxSlopeStill.toFixed(2)}s；洞口轻推兜底 ${ap.nudges} 次`);
  console.log(`采样 ${samples} 次：空腔里没被收走的 ${inCavity}，被斜坡 / 挡板穿过的 ${through}；结束时台面 ${sim.coins.length} 枚`);
  return { dropped, basket, rate: basket / dropped };
}

// ---------- 接币板 ----------
function testBoard(rains = Number(arg ?? 60)) {
  console.log(`\n=== 接币板：${rains} 阵雨，篮子自动摆动（没人操控） ===`);
  const bc = level.board;
  const rng = rngFrom(SEED + 11);
  const board = new CatchBoard(RAPIER, bc, rng);
  const rc = level.rain;
  const per = [];
  const durs = [];
  const sizes = [];
  let ballsCaught = 0;
  let balls = 0;
  let maxItems = 0;
  let stepMs = 0;
  let steps = 0;
  const start = new Map();
  for (let k = 0; k < rains; k++) {
    // 一半单独的雨，一半连击（5 阵连着下）
    const combo = k % 10 < 5 ? 0 : k % 5;
    const coins = Math.min(rc.maxCoins, rc.coins + rc.perCombo * combo);
    const id = board.rain({ coins, ball: k % 3 === 0, combo, spawnRate: rc.spawnRate + rc.spawnRatePerCombo * combo });
    start.set(id, board.time);
    sizes.push(coins);
    // 连击的那几阵：上一阵撒完就接着下；单独的：等落完
    for (;;) {
      const t0 = performance.now();
      board.setControl(null, board.time);
      board.step(dt);
      stepMs += performance.now() - t0;
      steps++;
      maxItems = Math.max(maxItems, board.items.length);
      for (const e of board.events) {
        if (e.type === 'rainDone') {
          per.push(e.caught / e.total);
          durs.push(board.time - start.get(e.id));
          if (e.ball) {
            balls++;
            if (e.ball === 'caught') ballsCaught++;
          }
        }
      }
      board.events.length = 0;
      if (combo > 0 && k % 5 !== 4 ? !board.spawning : !board.busy) break;
    }
  }
  while (board.busy) {
    board.step(dt);
    for (const e of board.events) {
      if (e.type === 'rainDone') {
        per.push(e.caught / e.total);
        durs.push(board.time - start.get(e.id));
        if (e.ball) {
          balls++;
          if (e.ball === 'caught') ballsCaught++;
        }
      }
    }
    board.events.length = 0;
  }
  const s = board.stats;
  console.log(`每阵雨的硬币数：${stat(sizes, ' 枚', 0)}`);
  console.log(`撒出 ${s.spawned}（其中球 ${s.ballsSpawned}），接到硬币 ${s.caught}，漏掉 ${s.missed}；自动篮子接币率 ${((s.caught / (s.caught + s.missed)) * 100).toFixed(1)}%`);
  console.log(`每阵雨接到的比例：${stat(per.map((v) => v * 100), '%', 0)}；平均每阵接到 ${(s.caught / rains).toFixed(1)} 枚`);
  console.log(`球：${balls} 个，接到 ${ballsCaught} 个（${((ballsCaught / Math.max(1, balls)) * 100).toFixed(0)}%）`);
  console.log(`一阵雨从开始到全部落完：${stat(durs)}`);
  console.log(`板上同时最多 ${maxItems} 个；卡住轻推 ${s.nudges} 次，超时强制结算 ${s.forced} 次；每步 ${(stepMs / steps).toFixed(3)}ms`);

  // 用方向键追「最低的那枚硬币」（模拟一个认真接的玩家：硬币在篮子左边就按 ←，在右边就按 →），对比一下
  const b2 = new CatchBoard(RAPIER, bc, rngFrom(SEED + 12));
  const keys = { left: false, right: false };
  for (let k = 0; k < 20; k++) {
    b2.rain({ coins: rc.coins, ball: false, combo: 0, spawnRate: rc.spawnRate });
    while (b2.busy) {
      let low = null;
      for (const it of b2.items) if (it.y > bc.basket.y && (!low || it.y < low.y)) low = it;
      const d = low ? low.x - b2.basketX : 0;
      keys.left = d < -0.15;
      keys.right = d > 0.15;
      b2.setControl(keys, b2.time);
      b2.step(dt);
      b2.events.length = 0;
    }
  }
  console.log(`（对照）用方向键一直追最低那枚硬币：接币率 ${((b2.stats.caught / (b2.stats.caught + b2.stats.missed)) * 100).toFixed(1)}%，卡住轻推 ${b2.stats.nudges} 次`);

  // 压力：最高连击的雨一阵接一阵、不停地下 120 秒（再加 6 阵 70 枚的超级暴雨）
  const b3 = new CatchBoard(RAPIER, bc, rngFrom(SEED + 13));
  const top = rc.maxCombo;
  let k = 0;
  let maxN = 0;
  let maxMs = 0;
  while (b3.time < 120) {
    if (!b3.spawning) {
      const mega = k % 6 === 5;
      b3.rain(
        mega
          ? { coins: rc.mega.coins, ball: true, combo: 0, mega: true, spawnRate: rc.mega.spawnRate }
          : { coins: rc.maxCoins, ball: true, combo: top, spawnRate: rc.spawnRate + rc.spawnRatePerCombo * top },
      );
      k++;
    }
    const t0 = performance.now();
    b3.setControl(null, b3.time);
    b3.step(dt);
    maxMs = Math.max(maxMs, performance.now() - t0);
    maxN = Math.max(maxN, b3.items.length);
    b3.events.length = 0;
  }
  while (b3.busy) {
    b3.step(dt);
    b3.events.length = 0;
  }
  const s3 = b3.stats;
  console.log(
    `（压力）连着下 ${k} 阵满连击 / 超级暴雨共 ${s3.spawned} 枚：板上同时最多 ${maxN} 个，接币率 ${((s3.caught / (s3.caught + s3.missed)) * 100).toFixed(1)}%，` +
      `卡住轻推 ${s3.nudges} 次，超时强制结算 ${s3.forced} 次，每步最大 ${maxMs.toFixed(2)}ms`,
  );
}

// ---------- 圆盘 ----------
function testDisc(N = Number(arg ?? 400)) {
  const burst = process.argv[4] === 'burst' || arg === 'burst';
  if (arg === 'burst') N = 12;
  console.log(`\n=== 圆盘：${burst ? '一次排进 12 个球（连放）' : `${N} 个球，一个一个放`} ===`);
  const rt = new Roulette(RAPIER, level.disc, rngFrom(SEED + 5));
  const L = rt.layout;
  const counts = L.tiers[0].holes.map(() => 0);
  const times = [];
  const total = [];
  const enterAt = new Map();
  const feedAt = new Map();
  let done = 0;
  let queued = 0;
  let maxBalls = 0;
  let idleT = 0;
  let wait = 0.3;
  const wr = rngFrom(SEED + 99); // 只影响放球间隔
  if (burst) {
    for (let i = 0; i < 12; i++) rt.enqueue();
    queued = 12;
  }
  let results = 0;
  while (results < (burst ? 12 : N) && rt.time < N * 60) {
    if (!burst && queued < N && !rt.busy) {
      idleT += dt;
      if (idleT > wait) {
        wait = 0.3 + wr() * 4;
        idleT = 0;
        rt.enqueue();
        queued++;
      }
    }
    rt.step(dt);
    maxBalls = Math.max(maxBalls, rt.balls.length);
    for (const e of rt.events) {
      if (e.type === 'feed') feedAt.set(e.id, rt.time);
      else if (e.type === 'enter') enterAt.set(e.id, rt.time);
      else if (e.type === 'forced') console.log('  !! 强制判定', JSON.stringify(e));
      else if (e.type === 'result') {
        results++;
        counts[e.index]++;
        times.push(rt.time - enterAt.get(e.id));
        total.push(rt.time - feedAt.get(e.id));
      }
    }
    rt.events.length = 0;
  }
  while (rt.busy && rt.time < N * 60 + 30) rt.step(dt);
  const n = counts.reduce((a, b) => a + b, 0);
  const exp = n / counts.length;
  const chi = counts.reduce((a, c) => a + (c - exp) ** 2 / exp, 0);
  console.log(`落洞 ${n} 次，各洞 [${counts.join(', ')}]（期望各 ${exp.toFixed(1)}，χ² = ${chi.toFixed(1)}，自由度 ${counts.length - 1}，χ² < 16.9 即 95% 置信下看不出不均）`);
  console.log(`甩进盘里 → 落洞：${stat(times)}`);
  console.log(`进管口 → 落洞（含排队）：${stat(total)}`);
  console.log(`同时最多 ${maxBalls} 个球；兜底抖动 ${rt.nudges} 次，强制判定 ${rt.forced} 次${rt.busy ? `；!! 结束时还有 ${rt.balls.length} 个球没走完` : ''}`);
}

// ---------- 整条链路（带规则） ----------
function testChain(seconds = Number(arg ?? 240)) {
  console.log(`\n=== 整局链路：开局快照 + 规则，按住连投 ${seconds}s（篮子自动摆动） ===`);
  const rng = rngFrom(SEED + 3);
  const sim = new Sim(RAPIER, level, rng);
  sim.loadSnapshot(init);
  for (const color of level.rules.startBalls || []) sim.spawnBall(color, 'bed');
  sim.warmup(1.2);
  const rules = new Rules(level, wheelCfg, sim, rng);
  const lot = rules.wheel;
  const n = {
    drop: 0,
    basket: 0,
    rainStart: 0,
    rainResult: 0,
    poured: 0,
    caughtCoins: 0,
    ballCaught: 0,
    disc: 0,
    discByHole: wheelCfg.super.map(() => 0),
    storm: 0,
    megaResult: 0,
    payoutCoins: 0,
    credited: 0,
    maxCombo: 0,
    specials: 0,
    modeSuper: 0,
  };
  const firsts = {};
  const mark = (k) => {
    if (firsts[k] === undefined) firsts[k] = sim.time;
  };
  const t0 = sim.time;
  let msMax = 0;
  let msSum = 0;
  let steps = 0;
  while (sim.time - t0 < seconds) {
    if (rules.balance > 0) rules.playerDrop();
    const a = performance.now();
    rules.step();
    const el = performance.now() - a;
    msSum += el;
    msMax = Math.max(msMax, el);
    steps++;
    for (const e of rules.events) {
      if (e.type === 'drop' && e.who === 'player') n.drop++;
      else if (e.type === 'basket') {
        n.basket++;
        mark('进洞');
      } else if (e.type === 'spinStart') {
        if (e.mode === 'normal') {
          n.rainStart++;
          mark('硬币雨开始');
        }
      } else if (e.type === 'wheelMode' && e.mode === 'super') n.modeSuper++;
      else if (e.type === 'result') {
        const r = e.seg.reward;
        if (e.seg.rain === 'normal') {
          n.rainResult++;
          n.caughtCoins += r.coins || 0;
          if (r.coins > 0) mark('接币发奖');
          if (e.mode === 'normal') n.poured++;
        } else if (e.seg.rain === 'mega') {
          n.megaResult++;
          n.caughtCoins += r.coins || 0;
          mark('超级暴雨发奖');
        } else if (e.seg.ballCatch) {
          n.ballCaught++;
          mark('接到球');
        } else if (e.index >= 0) {
          n.disc++;
          n.discByHole[e.index]++;
          mark('圆盘发奖');
          if (e.seg.storm) n.storm++;
        }
      } else if (e.type === 'payout') {
        n.payoutCoins += e.n;
        if (e.credit) n.credited += e.n;
      } else if (e.type === 'special' && e.phase === 'start') n.specials++;
    }
    rules.events.length = 0;
    n.maxCombo = Math.max(n.maxCombo, lot.combo);
  }
  // 停投，等所有东西结算完
  let tail = 0;
  while (rules.busy && tail < 120 / dt) {
    rules.step();
    rules.events.length = 0;
    tail++;
  }
  const b = sim.ext.board.stats;
  const fmt = Object.entries(firsts)
    .sort((x, y) => x[1] - y[1])
    .map(([k, t]) => `${k} ${(t - t0).toFixed(1)}s`)
    .join(' → ');
  console.log(`首次出现：${fmt}`);
  console.log(`玩家投币 ${n.drop}，进洞 ${n.basket}（${((n.basket / n.drop) * 100).toFixed(1)}%），硬币雨 ${n.rainStart} 阵（结算 ${n.rainResult}，其中倒回台面 ${n.poured}、直接入账 ${n.rainResult - n.poured}），最高连击 ${n.maxCombo + 1} 连`);
  console.log(`接币板：撒出 ${b.spawned}，接到 ${b.caught}；球 ${b.ballsSpawned} 个，接到 ${n.ballCaught} 个 → 圆盘结果 ${n.disc} 次（各洞 ${n.discByHole.join(' ')}），其中超级暴雨 ${n.storm} 次、暴雨结算 ${n.megaResult} 次`);
  console.log(`发奖：共 ${n.payoutCoins} 枚（直接入账 ${n.credited}），进入超级阶段 ${n.modeSuper} 次，红 / 蓝特殊状态 ${n.specials} 次`);
  console.log(
    `结束：余额 ${rules.balance}，累计赢 ${rules.won}，积分 ${rules.score}；停投后 ${(tail * dt).toFixed(1)}s 结算完${rules.busy ? '（!! 还没结算完）' : ''}；` +
      `板上卡住轻推 ${b.nudges}，板上超时 ${b.forced}，圆盘兜底 ${sim.ext.disc.nudges}/${sim.ext.disc.forced}，洞口轻推 ${sim.ext.apron.nudges}；每步最大 ${msMax.toFixed(2)}ms（平均 ${(msSum / steps).toFixed(3)}ms）`,
  );
}

if (what === 'holes' || what === 'all') testHoles();
if (what === 'board' || what === 'all') testBoard();
if (what === 'disc' || what === 'all') testDisc();
if (what === 'chain' || what === 'all') testChain();
