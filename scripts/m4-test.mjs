// 第四关的无头测试。用法：node scripts/m4-test.mjs [wheel|burst|deck|chain|all=all] [数量]
//   wheel  一个一个地往轮盘里甩球（两球之间随机等一会儿），统计各格的落球次数（卡方检验）、用时、兜底次数。数量 = 球数（默认 740）
//   burst  超级阶段那样一次甩 5 个球，统计用时、兜底次数、有没有球被顶出盘。数量 = 批数（默认 80）
//   deck   从开局快照连投（间隔 0.3 秒），侧台一直来回刮：查有没有硬币穿过侧台、被夹飞、卡死，滑道有没有堵。数量 = 秒数（默认 600）
//   chain  带规则的整局：投币 → 侧台 → 台面 → 进筐 → 送球 → 落格 → 发奖，再强制走一次超级阶段，打印每一环第一次出现的时刻
import RAPIER from '@dimforge/rapier3d-compat';
import { Sim } from '../src/sim.js';
import { Rules } from '../src/rules.js';
import { CasinoWheel } from '../src/machines/m4/wheel.js';
import level from '../src/levels/level4.js';
import wheelCfg from '../src/levels/level4.wheel.js';
import snap from '../src/levels/level4.init.js';

const what = process.argv[2] ?? 'all';
const count = process.argv[3] !== undefined ? Number(process.argv[3]) : null;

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

await RAPIER.init();
const DT = 1 / level.physics.hz;
const pct = (arr, q) => arr[Math.min(arr.length - 1, Math.floor(q * arr.length))].toFixed(2);

// ---------- 轮盘：一个一个地甩 ----------
function testWheel(N) {
  const wc = level.wheel;
  const rng = rngFrom(Number(process.env.SEED ?? 1));
  const w = new CasinoWheel(RAPIER, wc, rng);
  const counts = new Array(wc.pockets).fill(0);
  const times = [];
  const colors = { red: 0, black: 0, green: 0 };
  let wait = rngFrom(99);
  for (let i = 0; i < N; i++) {
    // 和游戏里一样：每次甩球转子转速随机偏一点
    w.targetOmega = wc.rotor.omega * (1 + (rng() * 2 - 1) * wc.launch.omegaJitter);
    const b = w.launch(wc.launch.angle, wc.launch.speed * (1 + (rng() * 2 - 1) * wc.launch.jitter));
    let t = 0;
    while (b.state === 'roll') {
      w.step(DT);
      t += DT;
    }
    times.push(t);
    counts[b.index]++;
    colors[wheelCfg.normal[b.index].color]++;
    w.events.length = 0;
    const idle = 0.3 + wait() * 4;
    for (let k = 0; k < idle / DT; k++) w.step(DT);
  }
  times.sort((a, b) => a - b);
  const e = N / wc.pockets;
  const chi = counts.reduce((a, o) => a + (o - e) ** 2 / e, 0);
  console.log(`[轮盘] ${N} 个球，一个一个地甩（两球之间随机等 0.3 ~ 4.3 秒）`);
  console.log(`  甩出 → 落格用时：p10 ${pct(times, 0.1)}s  p50 ${pct(times, 0.5)}s  p90 ${pct(times, 0.9)}s  最长 ${times[N - 1].toFixed(2)}s`);
  console.log(`  兜底：抖一下 ${w.nudges} 次，强制判格 ${w.forced} 次`);
  console.log(`  各格（按格号，0 号是绿色 0）：${counts.join(' ')}`);
  console.log(`  最少 ${Math.min(...counts)}，最多 ${Math.max(...counts)}，期望 ${e.toFixed(1)}；卡方 ${chi.toFixed(1)}（自由度 ${wc.pockets - 1}，95% 临界值 51.0）${chi > 51 ? '  ← 偏了！' : ''}`);
  console.log(`  颜色：红 ${colors.red}（期望 ${(e * 18).toFixed(0)}） 黑 ${colors.black}（期望 ${(e * 18).toFixed(0)}） 绿 ${colors.green}（期望 ${e.toFixed(0)}）`);
}

// ---------- 轮盘：一次甩 5 个（超级阶段） ----------
function testBurst(rounds) {
  const wc = level.wheel;
  const rng = rngFrom(Number(process.env.SEED ?? 2));
  const w = new CasinoWheel(RAPIER, wc, rng);
  const K = wheelCfg.superBalls;
  const times = [];
  const counts = new Array(wc.pockets).fill(0);
  let maxR = 0;
  for (let r = 0; r < rounds; r++) {
    w.targetOmega = wc.rotor.superOmega * (1 + (rng() * 2 - 1) * wc.launch.omegaJitter);
    const balls = [];
    for (let i = 0; i < K; i++) {
      const a = wc.launch.angle + ((i + 0.5) / K) * Math.PI * 2;
      balls.push(w.launch(a, wc.launch.speed * (1 + (rng() * 2 - 1) * wc.launch.jitter)));
    }
    let t = 0;
    while (balls.some((b) => b.state === 'roll') && t < 60) {
      w.step(DT);
      t += DT;
      for (const b of balls) if (b.state === 'roll') maxR = Math.max(maxR, Math.hypot(b.x, b.z));
      if (process.env.DEBUG && t > 14 && Math.round(t / DT) % 60 === 0) {
        for (const b of balls) {
          if (b.state !== 'roll') continue;
          const v = b.body.linvel();
          const rvx = v.x - w.omega * b.z;
          const rvz = v.z + w.omega * b.x;
          console.log(`    第 ${r} 批 ${t.toFixed(1)}s 球 ${b.id}：r ${Math.hypot(b.x, b.z).toFixed(2)} y ${b.y.toFixed(3)} 速度 ${Math.hypot(v.x, v.z).toFixed(2)} 相对转子 ${Math.hypot(rvx, rvz, v.y).toFixed(2)} 格 ${w.pocketAt(b.x, b.z)}`);
        }
      }
    }
    times.push(t);
    for (const b of balls) counts[b.index]++;
    w.events.length = 0;
    for (let k = 0; k < 3 / DT; k++) w.step(DT);
  }
  times.sort((a, b) => a - b);
  const n = rounds * K;
  const e = n / wc.pockets;
  const chi = counts.reduce((a, o) => a + (o - e) ** 2 / e, 0);
  console.log(`[轮盘·多球] ${rounds} 批，每批同时甩 ${K} 个`);
  console.log(`  一批全部落定的用时：p50 ${pct(times, 0.5)}s  p90 ${pct(times, 0.9)}s  最长 ${times[rounds - 1].toFixed(2)}s`);
  console.log(`  兜底：抖一下 ${w.nudges} 次，强制判格 ${w.forced} 次；球离盘心最远 ${maxR.toFixed(2)}（外沿直壁 ${w.layout.outerR}）`);
  console.log(`  各格最少 ${Math.min(...counts)}，最多 ${Math.max(...counts)}，期望 ${e.toFixed(1)}；卡方 ${chi.toFixed(1)}（95% 临界值 51.0）`);
}

// ---------- 侧台：长时间来回刮 ----------
function testDeck(seconds) {
  const sim = new Sim(RAPIER, level, rngFrom(Number(process.env.SEED ?? 3)));
  sim.loadSnapshot(snap);
  const ext = sim.ext;
  const d = level.deck;
  const top = d.topY;
  const bottom = d.topY - d.thick;
  let next = sim.time;
  let dropped = 0;
  let refusedRun = 0;
  let maxRefusedRun = 0;
  let inside = 0; // 中心跑进了侧台板子里（被穿过）
  let flung = 0; // 侧台附近被弹飞
  let underTouch = 0; // 推板上的硬币顶到了侧台底面
  let maxOnDeck = 0;
  let sumOnDeck = 0;
  let samples = 0;
  let fellLeft = 0;
  let lost = 0;
  let win = 0;
  let maxStep = 0;
  const stepTimes = [];
  const seen = new Set();
  const flungIds = new Set();
  const total = Math.round(seconds / DT);
  const onDeckIds = new Map(); // id → 上一次采样时还在侧台上的时刻
  let longest = 0; // 一枚硬币在侧台上连续待过最久多少秒
  for (let i = 0; i < total; i++) {
    if (sim.time >= next) {
      if (sim.dropCoin()) {
        dropped++;
        next = sim.time + 0.3;
        refusedRun = 0;
      } else {
        refusedRun += DT;
        maxRefusedRun = Math.max(maxRefusedRun, refusedRun);
      }
    }
    const t0 = performance.now();
    sim.step();
    const el = performance.now() - t0;
    maxStep = Math.max(maxStep, el);
    stepTimes.push(el);
    for (const e of sim.events) {
      if (e.type === 'win') win++;
      else if (e.type === 'lost') lost++;
    }
    sim.events.length = 0;
    if (i % 6 !== 0) continue;
    let n = 0;
    samples++;
    for (const c of sim.coins) {
      if (c.state !== 'live') continue;
      const p = c.body.translation();
      const overDeck = p.x > ext.deckX + 0.02 && p.x < d.wallX && p.z > d.z0 && p.z < d.z1;
      if (overDeck && p.y < top - 0.01 && p.y > bottom + 0.01) inside++;
      const v = c.body.linvel();
      const nearDeck = p.x > ext.deckX - 1.5 && p.z > d.z0 - 0.5 && p.z < d.z1 + 1 && p.y > 1.2;
      // 被夹飞 / 弹飞：往上蹿（vy > 5）、水平速度 > 8（侧台最快 2.3），或者飞到了滑道以上
      if (nearDeck && (v.y > 5 || Math.hypot(v.x, v.z) > 8 || p.y > 5.2)) {
        if (!flungIds.has(c.id)) {
          flung++;
          if (process.env.DEBUG) console.log(`    弹飞：id ${c.id} (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}) 速度 (${v.x.toFixed(1)}, ${v.y.toFixed(1)}, ${v.z.toFixed(1)}) t=${sim.time.toFixed(2)} 侧台左边沿 ${ext.deckX.toFixed(2)}`);
        }
        flungIds.add(c.id);
      }
      // 侧台底下（离左边沿一个半径以上，刚从边上翻下去的不算）
      if (overDeck && p.x > ext.deckX + c.radius + 0.05 && p.y < bottom) {
        // 硬币最高点：轴向分量 × 半厚 + 径向分量 × 半径
        const q = c.body.rotation();
        const ay = Math.abs(1 - 2 * (q.x * q.x + q.z * q.z));
        const hi = p.y + ay * (c.thickness / 2) + Math.sqrt(Math.max(0, 1 - ay * ay)) * c.radius;
        if (hi > bottom - 0.01) {
          underTouch++;
          if (process.env.DEBUG && underTouch % 50 === 1) console.log(`    顶到底面：id ${c.id} (${p.x.toFixed(2)}, ${p.y.toFixed(2)}, ${p.z.toFixed(2)}) 轴y ${ay.toFixed(2)} 最高点 ${hi.toFixed(2)} 侧台左边沿 ${ext.deckX.toFixed(2)} 推板 ${sim.pusherZ.toFixed(2)}`);
        }
      }
      if (p.y > top - 0.05 && p.y < 3.3 && p.z > d.z0 - 0.1 && p.z < d.z1 + 0.1 && p.x > ext.deckX - 0.3) {
        n++;
        if (!onDeckIds.has(c.id)) onDeckIds.set(c.id, sim.time);
        seen.add(c.id);
      } else if (onDeckIds.has(c.id)) {
        longest = Math.max(longest, sim.time - onDeckIds.get(c.id));
        onDeckIds.delete(c.id);
        fellLeft++;
      }
    }
    sumOnDeck += n;
    maxOnDeck = Math.max(maxOnDeck, n);
  }
  let stillOn = 0;
  for (const [id, t] of onDeckIds) {
    stillOn = Math.max(stillOn, sim.time - t);
  }
  console.log(`[侧台] 从开局快照连投 ${seconds} 秒（间隔 0.3 秒），侧台周期 ${d.period} 秒`);
  console.log(`  投出 ${dropped} 枚；滑道口最长连续被堵 ${maxRefusedRun.toFixed(2)} 秒；赢 ${win} 漏 ${lost}`);
  console.log(`  侧台上平均 ${(sumOnDeck / samples).toFixed(1)} 枚、最多 ${maxOnDeck} 枚；离开侧台（掉下去）${fellLeft} 枚；一枚硬币在侧台上待得最久 ${longest.toFixed(1)} 秒（结束时还在台上的最久 ${stillOn.toFixed(1)} 秒）`);
  console.log(`  穿进侧台板子里的采样 ${inside} 次，被夹飞 / 弹飞 ${flung} 枚，推板上的硬币顶到侧台底面的采样 ${underTouch} 次，「卡住轻推」兜底 ${sim.nudges} 次`);
  stepTimes.sort((a, b) => a - b);
  console.log(`  每步耗时：平均 ${(stepTimes.reduce((a, b) => a + b, 0) / stepTimes.length).toFixed(2)}ms，p99.9 ${pct(stepTimes, 0.999)}ms，最长 ${maxStep.toFixed(2)}ms；结束时场上 ${sim.coins.length} 枚`);
}

// ---------- 带规则的整局：确认链路走得通 ----------
function testChain(seconds) {
  const rng = rngFrom(Number(process.env.SEED ?? 4));
  const sim = new Sim(RAPIER, level, rng);
  sim.loadSnapshot(snap);
  const rules = new Rules(level, wheelCfg, sim, rng);
  const first = {};
  const mark = (k) => {
    if (!(k in first)) first[k] = sim.time - t0;
  };
  const t0 = sim.time;
  const cnt = {};
  const inc = (k, n = 1) => (cnt[k] = (cnt[k] || 0) + n);
  let forcedSuper = false;
  const total = Math.round(seconds / DT);
  for (let i = 0; i < total; i++) {
    if (rules.balance > 0) rules.playerDrop();
    rules.step();
    // 到一半还没自然进过超级阶段，就用调试入口强制进一次，确认超级阶段那条线
    if (!forcedSuper && sim.time - t0 > seconds / 2 && !cnt['超级阶段']) {
      forcedSuper = true;
      rules.debugSpin('super');
      inc('强制进超级');
    }
    for (const e of rules.events) {
      switch (e.type) {
        case 'drop':
          if (e.who === 'player') { mark('投币'); inc('投币'); }
          else { mark('奖励出币'); inc('奖励出币'); }
          break;
        case 'basket': mark('进筐'); inc('进筐'); break;
        case 'ballFeed': mark('送球进管'); inc('送球进管'); break;
        case 'spinStart': mark(e.mode === 'super' ? '超级甩球' : '甩进轮盘'); inc(e.mode === 'super' ? '超级甩球' : '甩进轮盘'); break;
        case 'wheelMode': if (e.mode === 'super') { mark('超级阶段'); inc('超级阶段'); } break;
        case 'result':
          mark(e.mode === 'super' ? '超级落格' : '落格');
          inc(e.mode === 'super' ? '超级落格' : '落格');
          if (e.seg.betHit) inc('押中');
          if (e.index < 0) inc('同色连击');
          break;
        case 'payout': mark(e.credit ? '大奖入账' : '发奖（出币口）'); inc(e.credit ? '入账枚数' : '出币口奖励枚数', e.n); break;
        case 'ballReward': mark('奖励小球'); inc('奖励小球'); break;
        case 'win': mark('出币口赢币'); inc('赢币', e.value); break;
        case 'special': if (e.phase === 'start') { mark(`特殊：${e.name}`); inc(`特殊：${e.name}`); } break;
      }
    }
    rules.events.length = 0;
  }
  const lot = rules.wheel;
  console.log(`[整局] 带规则跑 ${seconds} 秒，一直按住投币（押 ${lot.bet === 'red' ? '红' : '黑'}）`);
  console.log('  每一环第一次出现（秒）：' + Object.entries(first).map(([k, v]) => `${k} ${v.toFixed(1)}`).join('，'));
  console.log('  次数：' + Object.entries(cnt).map(([k, v]) => `${k} ${v}`).join('，'));
  console.log(`  轮盘兜底：抖一下 ${lot.wheel.nudges} 次，强制判格 ${lot.wheel.forced} 次；结束时管里 ${lot.tubeBalls.length} 个、盘上 ${lot.wheel.balls.length} 个、排队 ${lot.queued} 个`);
  console.log(`  余额 ${rules.balance}，累计赢 ${rules.won}`);
}

if (what === 'wheel' || what === 'all') testWheel(count ?? 740);
if (what === 'burst' || what === 'all') testBurst(count ?? 80);
if (what === 'deck' || what === 'all') testDeck(count ?? 600);
if (what === 'chain' || what === 'all') testChain(count ?? 240);
