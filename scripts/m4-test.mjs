// 第四关的无头测试。用法：node scripts/m4-test.mjs [wheel|burst|chain|all=all] [数量]
//   wheel  一个一个地往轮盘里甩球（两球之间随机等一会儿），统计各格的落球次数（卡方检验）、用时、兜底次数。数量 = 球数（默认 740）
//   burst  超级阶段那样一次甩 5 个球，统计用时、兜底次数、有没有球被顶出盘。数量 = 批数（默认 80）
//   chain  带规则的整局：投币（进币轨）→ 推板 → 台面 → 进筐 → 送球 → 落格 → 发奖，
//          再强制走一次超级阶段、红色狂热、黑色老虎机，打印每一环第一次出现的时刻。检查：
//          盘上写的数字和实际发的一致（红格 = 那么多枚硬币、黑格 = 那么多分）；数字小的格子送的小球数对得上；
//          红色狂热只发硬币、黑色老虎机只加分；奖励的小球都从出球槽落到了台面上（没有卡在半空）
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
      const a = (wc.launch.superAngles[i % wc.launch.superAngles.length] * Math.PI) / 180; // 和 lottery.js 的发射口一致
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
  let forcedRed = false;
  let forcedBlue = false;
  let badNum = 0; // 盘上的数字和实际发的对不上
  let checked = 0;
  const special = { red: { coins: 0, points: 0 }, blue: { coins: 0, points: 0 } };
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
    // 四分之三处还没进过红色狂热 / 黑色老虎机，强制各进一次（检查它们发的是硬币还是积分）
    if (!forcedRed && sim.time - t0 > seconds * 0.6 && !cnt['特殊：red']) {
      forcedRed = true;
      rules.debugSpecial('red');
    }
    if (!forcedBlue && sim.time - t0 > seconds * 0.6 && !cnt['特殊：blue']) {
      forcedBlue = true;
      rules.debugSpecial('blue');
    }
    // 这一步里抽奖结果应发的硬币 / 积分（按格子上写的数字）和实际发的
    let wantC = 0;
    let wantP = 0;
    let gotC = 0;
    let gotP = 0;
    for (const e of rules.events) {
      if (e.type === 'result' && !e.seg.reward.super) {
        const n = Number(e.seg.text);
        if (e.seg.color === 'red') wantC += n;
        else wantP += n;
        checked++;
      } else if (e.type === 'payout' && (e.source === 'wheel' || e.source === 'super')) gotC += e.n;
      else if (e.type === 'score' && (e.source === 'wheel' || e.source === 'super')) gotP += e.n;
      else if (e.type === 'payout' && special[e.source]) special[e.source].coins += e.n;
      else if (e.type === 'score' && special[e.source]) special[e.source].points += e.n;
    }
    if (wantC !== gotC || wantP !== gotP) badNum++;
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
          if (e.index < 0) inc('同色连击');
          else if (e.mode === 'normal' && e.seg.reward.ball) inc(e.seg.color === 'red' ? '红格' : '黑格');
          else if (e.mode === 'super' && e.seg.reward.ball) inc('超级阶段送了球（不应该）');
          break;
        case 'payout': mark(e.credit ? '大奖入账' : '发奖（出币口）'); inc(e.credit ? '入账枚数' : '出币口奖励枚数', e.n); break;
        case 'ballReward': mark('奖励小球'); inc(e.color === 'red' ? '掉下红球' : '掉下黑球'); break;
        case 'ball': mark('收集小球'); inc(e.color === 'red' ? '收集红球' : '收集黑球'); break;
        case 'win': mark('出币口赢币'); inc('赢币', e.value); break;
        case 'special': if (e.phase === 'start') { mark(`特殊：${e.name}`); inc(`特殊：${e.name}`); } break;
      }
    }
    rules.events.length = 0;
  }
  const lot = rules.wheel;
  console.log(`[整局] 带规则跑 ${seconds} 秒，一直按住投币`);
  console.log('  每一环第一次出现（秒）：' + Object.entries(first).map(([k, v]) => `${k} ${v.toFixed(1)}`).join('，'));
  console.log('  次数：' + Object.entries(cnt).map(([k, v]) => `${k} ${v}`).join('，'));
  console.log(`  轮盘兜底：抖一下 ${lot.wheel.nudges} 次，强制判格 ${lot.wheel.forced} 次；结束时管里 ${lot.tubeBalls.length} 个、盘上 ${lot.wheel.balls.length} 个、排队 ${lot.queued} 个`);
  console.log(`  盘上数字 vs 实际发奖：核对 ${checked} 个结果，对不上的步数 ${badNum} ${badNum ? '✗' : '✓'}`);
  const sp = (c) => `硬币 ${special[c].coins}、积分 ${special[c].points}`;
  const okSp = special.red.points === 0 && special.blue.coins === 0;
  console.log(`  红色狂热发了 ${sp('red')}；黑色老虎机发了 ${sp('blue')} ${okSp ? '✓（红是币、黑是分）' : '✗ 类型不对！'}`);
  // 送球的格子（红格送红球、黑格送黑球）：落格次数和掉下来的小球数要对得上（最后一两秒落格的还在延时 / 槽里，允许差一两个）
  const okRed = Math.abs((cnt['红格'] || 0) - (cnt['掉下红球'] || 0)) <= 2 && (cnt['掉下红球'] || 0) > 0;
  const okBlack = Math.abs((cnt['黑格'] || 0) - (cnt['掉下黑球'] || 0)) <= 2 && (cnt['掉下黑球'] || 0) > 0;
  console.log(`  红格 ${cnt['红格'] || 0} 次 → 红球 ${cnt['掉下红球'] || 0} 个 ${okRed ? '✓' : '✗ 对不上！'}；黑格 ${cnt['黑格'] || 0} 次 → 黑球 ${cnt['掉下黑球'] || 0} 个 ${okBlack ? '✓' : '✗ 对不上！'}`);
  // 小球都在台面上：没有卡在顶盖上面或者飞出机器的
  let ballsLive = 0;
  let ballsBad = 0;
  for (const c of sim.coins) {
    if (c.kind !== 'ball' || c.state !== 'live') continue;
    ballsLive++;
    const p = c.body.translation();
    if (p.y > 4.5 && Math.abs(c.body.linvel().y) < 0.5) ballsBad++;
  }
  console.log(`  台面上的小球 ${ballsLive} 个，停在半空的 ${ballsBad} 个${ballsBad ? '  ← 有小球卡住了！' : ''}`);
  console.log(`  结束时出球槽里还在滚的小球 ${sim.ext.chuteBalls.length} 个（刚发的还在路上，个位数正常）`);
  console.log(`  积分 ${rules.score}（目标 ${level.rules.goal}），余额 ${rules.balance}，累计赢币 ${rules.won}`);
}

if (what === 'wheel' || what === 'all') testWheel(count ?? 740);
if (what === 'burst' || what === 'all') testBurst(count ?? 80);
if (what === 'chain' || what === 'all') testChain(count ?? 240);
