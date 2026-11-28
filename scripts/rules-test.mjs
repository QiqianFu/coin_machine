// 规则模块的无头检查（不跑物理，几秒钟跑完）：node scripts/rules-test.mjs
//
//  1. 转盘诚实性：大量抽样，各格频率是否均匀；结果是不是「指针实际指着的那一格」；普通盘恰好 1 格超级。
//  2. 老虎机诚实性：每个转轮各格频率是否均匀、三个转轮是否独立（三连的频率对不对）、结果是不是中线上的那一格。
//  3. 规则状态机：用一个假的 sim（只有时间和事件，没有物理）跑各种场景——
//     奖励硬币全部从出币口出来、间隔不小于 outlet.gap、和玩家连投互不饿死；奖励硬币进筐不触发；
//     集齐小球进特殊状态、计数清零；特殊状态和转盘排队互不打架；「硬币用完」的判定。
//     积分：前沿掉一枚 +1 分（小球不加）；抽奖的硬币奖拆成一半积分一半硬币（写了 points 就不拆）；
//     红色狂热只加分不出币、蓝色老虎机只给硬币（payAs 可以反过来）；积分到目标发 cleared。
//  4. 按配置算出来的理论数值：每次转盘 / 超级转盘 / 红 / 蓝各值多少（面值）。
import { Wheel } from '../src/wheel.js';
import { Slot } from '../src/slot.js';
import { Rules } from '../src/rules.js';
import level from '../src/levels/level1.js';
import cfg from '../src/levels/level1.wheel.js';
import { splitReward, prize } from '../src/prize.js';

let failed = 0;
const check = (ok, msg) => {
  console.log(`${ok ? '  ✓' : '  ✗ 失败：'} ${msg}`);
  if (!ok) failed++;
};
const makeRng = (seed) => () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
const TAU = Math.PI * 2;
const mod = (a, n) => ((a % n) + n) % n;
// 卡方的 99.9% 分位数近似（自由度 k）：均匀的话几乎不会超过
const chiLimit = (k) => k + 3.09 * Math.sqrt(2 * k) + 4;

// ---------- 1. 转盘 ----------
console.log('转盘');
{
  check(cfg.normal.filter((s) => s.reward.super).length === 1, '普通转盘恰好 1 格超级转盘');
  check(cfg.super.every((s) => s.reward.coins >= 10), `超级转盘每格都不少于 ×10（${cfg.super.map((s) => s.reward.coins).join(' / ')}）`);
  const N = 80000;
  // 第三组：队列里一直排着 8 次（触发「排队多了加快」），加快只该改时长，不该改概率
  for (const [mode, backlog] of [['normal', 1], ['super', 1], ['normal', 8]]) {
    const wheel = new Wheel(cfg, makeRng(mode === 'normal' ? backlog : 2));
    const n = cfg[mode].length;
    const seg = TAU / n;
    const counts = new Array(n).fill(0);
    let mismatch = 0;
    let nearEdge = 0;
    let done = 0;
    let guard = 0;
    let spinTime = 0;
    for (let i = 0; i < backlog; i++) wheel.enqueue({ mode });
    while (done < N && guard++ < N * 400) {
      wheel.update(0.05);
      if (wheel.state === 'spin') spinTime += 0.05;
      for (const e of wheel.events) {
        if (e.type !== 'result' || e.mode !== mode) continue;
        done++;
        counts[e.index]++;
        // 独立验算：盘面第 i 格画在「没转时正上方顺时针第 i 格」，转盘逆时针转了 angle，
        // 指针（正上方）落在第 i 格的条件是 angle 落在 [(i - 0.5), (i + 0.5)) × 每格弧度 里
        const a = mod(wheel.angle, TAU);
        const i = mod(Math.floor(a / seg + 0.5), n);
        if (i !== e.index || e.seg !== cfg[mode][e.index]) mismatch++;
        const off = Math.abs(mod(a - e.index * seg + Math.PI, TAU) - Math.PI) / seg; // 离格子中心多远（0 ~ 0.5）
        if (off > 0.5 - 0.11) nearEdge++;
        wheel.enqueue({ mode });
      }
      wheel.events.length = 0;
    }
    const exp = N / n;
    const chi = counts.reduce((s, c) => s + ((c - exp) * (c - exp)) / exp, 0);
    const name = (mode === 'normal' ? '普通盘' : '超级盘') + (backlog > 1 ? `（排队 ${backlog} 次，平均每次转 ${(spinTime / N).toFixed(2)} 秒）` : `（平均每次转 ${(spinTime / N).toFixed(2)} 秒）`);
    check(done === N, `${name}：转了 ${done} 次`);
    check(mismatch === 0, `${name}：结果都是指针实际指着的那一格（不一致 ${mismatch} 次）`);
    check(nearEdge === 0, `${name}：没有停在格线附近（离格线不足 11% 格宽的有 ${nearEdge} 次）`);
    check(chi < chiLimit(n - 1), `${name}：各格等概率（频率 ${counts.map((c) => ((c / N) * 100).toFixed(2)).join(' / ')} %，卡方 ${chi.toFixed(1)}，上限 ${chiLimit(n - 1).toFixed(1)}）`);
  }
}

// ---------- 2. 老虎机 ----------
console.log('老虎机');
{
  const strip = cfg.blue.reel;
  const n = strip.length;
  const slot = new Slot(cfg.blue, makeRng(3));
  const N = 120000;
  const counts = [0, 1, 2].map(() => new Array(n).fill(0));
  let triples = 0;
  let mismatch = 0;
  let sumTotal = 0;
  for (let k = 0; k < N; k++) {
    slot.start();
    let guard = 0;
    while (slot.state !== 'idle' && guard++ < 10000) slot.update(0.25);
    const r = slot.result;
    r.indices.forEach((ix, i) => {
      counts[i][ix]++;
      const at = mod(Math.round(slot.reels[i].pos), n);
      if (at !== ix || r.values[i] !== strip[ix] || slot.reels[i].pos !== Math.round(slot.reels[i].pos)) mismatch++;
    });
    if (r.triple) triples++;
    if (r.triple !== r.values.every((v) => v === r.values[0]) || r.sum !== r.values[0] + r.values[1] + r.values[2]) mismatch++;
    sumTotal += r.sum * (r.triple ? cfg.blue.tripleMult : 1);
    slot.events.length = 0;
  }
  check(mismatch === 0, `结果都是中线上实际停着的那一格，和 / 三连的判断正确（不一致 ${mismatch} 次）`);
  counts.forEach((c, i) => {
    const exp = N / n;
    const chi = c.reduce((s, v) => s + ((v - exp) * (v - exp)) / exp, 0);
    check(chi < chiLimit(n - 1), `第 ${i + 1} 个转轮各格等概率（卡方 ${chi.toFixed(1)}，上限 ${chiLimit(n - 1).toFixed(1)}）`);
  });
  // 三连的理论概率 = Σ (这个数字在带子上的格数 / 总格数)^3
  const freq = {};
  for (const v of strip) freq[v] = (freq[v] || 0) + 1;
  const pTriple = Object.values(freq).reduce((s, c) => s + Math.pow(c / n, 3), 0);
  const sd = Math.sqrt(pTriple * (1 - pTriple) / N);
  check(Math.abs(triples / N - pTriple) < 4 * sd, `三个转轮互相独立：三连频率 ${((triples / N) * 100).toFixed(2)}%，理论 ${(pTriple * 100).toFixed(2)}%`);
  console.log(`    每转一次平均出 ${(sumTotal / N).toFixed(2)} 枚`);
}

// ---------- 3. 规则状态机（假的 sim）----------
console.log('规则状态机');

// 只有时间和事件的假 sim。basketP：玩家 / 连射的硬币出口后 0.8 秒进筐的概率；每枚硬币 2 秒后从正面掉出来
function fakeSim({ basketP = 0, winP = 1, rng = makeRng(9) } = {}) {
  const sim = {
    dt: 1 / 120,
    time: 0,
    coins: [],
    events: [],
    guardsOn: false,
    drops: [],
    balls: [],
    _later: [],
    dropCoin() {
      const coin = { id: this.drops.length + 1, kind: 'coin', type: 'gold', value: 1 };
      this.drops.push({ t: this.time, coin });
      if (rng() < basketP) this._later.push({ at: this.time + 0.8, e: { type: 'basket', coin, x: 0, y: 8, z: 0 } });
      if (rng() < winP) this._later.push({ at: this.time + 2, e: { type: 'win', coin, x: 0, y: 0, z: 6 } });
      return coin;
    },
    spawnBall(color) {
      this.balls.push(color);
    },
    setGuards(on) {
      this.guardsOn = on;
    },
    step() {
      this.time += this.dt;
      this._later = this._later.filter((l) => (l.at <= this.time ? (this.events.push(l.e), false) : true));
    },
    winBall(color) {
      this.events.push({ type: 'win', coin: { kind: 'ball', type: color, value: 0 }, x: 0, y: 0, z: 6 });
    },
  };
  return sim;
}
const run = (rules, seconds, each) => {
  const n = Math.round(seconds / rules.sim.dt);
  for (let i = 0; i < n; i++) {
    if (each) each();
    rules.step();
  }
};

{
  // 奖励出币：全部从出币口出来，间隔不小于 outlet.gap；玩家按住连投时双方都不被饿死
  const sim = fakeSim({ winP: 0 });
  const rules = new Rules({ ...level, rules: { ...level.rules, startCoins: 1000 } }, cfg, sim, makeRng(4));
  rules.debugPay(100, true); // 第二个参数：强制从出币口出（正常 100 枚会直接入账）
  run(rules, 40, () => rules.playerDrop());
  const bonus = sim.drops.filter((d) => d.coin.src === 'bonus');
  const player = sim.drops.filter((d) => d.coin.src === 'player');
  let minGap = Infinity;
  for (let i = 1; i < sim.drops.length; i++) minGap = Math.min(minGap, sim.drops[i].t - sim.drops[i - 1].t);
  const maxWait = (list, until) => {
    let w = 0;
    for (let i = 1; i < list.length && list[i].t <= until; i++) w = Math.max(w, list[i].t - list[i - 1].t);
    return w;
  };
  const end = bonus[bonus.length - 1].t;
  check(bonus.length === 100 && rules.payoutPending === 0, `×100 的奖励全部从出币口出来（${bonus.length} 枚），用时 ${(end - bonus[0].t).toFixed(1)} 秒（玩家同时按住连投）`);
  check(minGap >= cfg.outlet.gap - 1e-6, `出币口相邻两枚的间隔不小于 ${cfg.outlet.gap} 秒（最小 ${minGap.toFixed(3)}）`);
  check(maxWait(player, end) < 0.5 && maxWait(bonus, end) < 0.5, `出奖励期间谁也没被饿死：玩家最长等 ${maxWait(player, end).toFixed(2)} 秒，奖励最长等 ${maxWait(bonus, end).toFixed(2)} 秒`);
  check(rules.balance === 1000 - player.length, `奖励出币不扣玩家的币（投了 ${player.length} 枚，余额 ${rules.balance}）`);

  // 没人投币时 ×100 要多久
  const sim2 = fakeSim({ winP: 0 });
  const r2 = new Rules(level, cfg, sim2, makeRng(4));
  r2.debugPay(100, true);
  run(r2, 40);
  check(sim2.drops.length === 100, `没人投币时 ×100 出完用时 ${(sim2.drops[99].t - sim2.drops[0].t).toFixed(1)} 秒`);

  // 大奖直接入账：不出币，余额和过关进度当场加上
  const sim3 = fakeSim({ winP: 0 });
  const r3 = new Rules(level, cfg, sim3, makeRng(4));
  const b0 = r3.balance;
  const big = cfg.payout.creditFrom;
  r3.debugPay(big);
  r3.debugPay(big - 1);
  run(r3, 20);
  check(
    r3.balance === b0 + big && r3.won === big && r3.score === 0 && sim3.drops.length === big - 1,
    `一次 ${big} 枚硬币直接入账（余额 +${big}，积分不变），${big - 1} 枚的从出币口出`,
  );
}

{
  // 进筐：玩家的硬币和奖励硬币都排一次转盘
  const sim = fakeSim();
  const rules = new Rules(level, cfg, sim, makeRng(5));
  sim.events.push({ type: 'basket', coin: { src: 'player' }, x: 0, y: 0, z: 0 });
  sim.events.push({ type: 'basket', coin: { src: 'bonus' }, x: 0, y: 0, z: 0 });
  rules.step();
  check(rules.stats.baskets.spin === 2 && rules.stats.baskets.none === 0 && rules.wheel.busy, '玩家的硬币和奖励硬币进筐各排一次转盘');
}

{
  // 普通盘每一格的奖励都发对；转到超级格接着转超级盘
  const sim = fakeSim({ winP: 0 });
  const rules = new Rules(level, cfg, sim, makeRng(6));
  let ok = true;
  cfg.normal.forEach((seg, i) => {
    const before = { pay: sim.drops.length, balls: sim.balls.length, sup: rules.stats.specials.super, credit: rules.stats.credited, score: rules.score };
    rules.debugSpin('normal', i);
    run(rules, 40);
    const r = seg.reward;
    const got = { pay: sim.drops.length - before.pay, balls: sim.balls.slice(before.balls), sup: rules.stats.specials.super - before.sup, score: rules.score - before.score };
    // 面值 N：ceil(N/2) 分立刻加，floor(N/2) 枚从出币口出
    if (r.coins && (got.pay !== Math.floor(r.coins / 2) || got.score !== Math.ceil(r.coins / 2) || got.balls.length)) ok = false;
    if (r.ball && (got.pay !== 0 || got.score !== 0 || got.balls.length !== 1 || got.balls[0] !== r.ball)) ok = false;
    // 超级盘的奖：硬币那一半不出币，直接入账；积分那一半照加
    if (r.super && (got.sup !== 1 || got.pay !== 0 || rules.stats.credited - before.credit < 5 || got.score < 5 || rules.wheel.mode !== 'normal')) ok = false;
  });
  check(ok, '普通盘 8 格逐格指定：面值 N 加 ceil(N/2) 分、出 floor(N/2) 枚，红 / 蓝球掉对应的球，超级格接着转一次超级盘（硬币直接入账）再回到普通盘');
}

{
  // 小球：集齐 3 个进特殊状态，计数清零，可以再集；特殊状态要等转盘空下来
  const sim = fakeSim({ winP: 0 });
  const rules = new Rules(level, cfg, sim, makeRng(7));
  sim.winBall('red');
  sim.winBall('red');
  rules.step();
  check(rules.balls.red === 2 && rules.mode === 'wheel', '2 个红球：还没触发');
  rules.debugSpin('normal', 0); // 转盘正在转的时候凑齐
  run(rules, 0.5);
  sim.winBall('red');
  sim.winBall('red'); // 多出来的 1 个留到下一轮
  rules.step();
  check(rules.mode === 'wheel' && rules.wheel.state === 'spin' && rules.hud().balls.red === 4, '转盘在转的时候凑齐：先不进场（计数显示 4）');
  let seen = [];
  run(rules, 40, () => {
    for (const e of rules.events) if (e.type === 'special') seen.push(`${e.name}:${e.phase}`);
    rules.events.length = 0;
  });
  check(seen.join(' ') === 'red:start red:run red:summary red:end', `转盘停下后进红色狂热，走完 进场 → 进行 → 结算 → 结束（${seen.join(' ')}）`);
  check(rules.balls.red === 1 && rules.mode === 'wheel', '进场时扣掉 3 个，剩 1 个留着再集');
  const fever = sim.drops.filter((d) => d.coin.src === 'fever');
  check(fever.length === cfg.red.shots, `狂热免费连射 ${fever.length} 枚`);
  check(!sim.guardsOn && rules.guardLeft === 0, '狂热结束后护栏按时降下');

  // 狂热期间进筐：直接加分，不出币，不转盘
  rules.debugSpecial('red');
  run(rules, cfg.red.intro + 1);
  const spinsBefore = rules.stats.baskets.spin;
  const grantBefore = rules.stats.granted.red;
  const scoreBefore = rules.score;
  const pendBefore = rules.payoutPending;
  sim.events.push({ type: 'basket', coin: { src: 'player' }, x: 0, y: 0, z: 0 });
  sim.events.push({ type: 'basket', coin: { src: 'fever' }, x: 0, y: 0, z: 0 });
  sim.events.push({ type: 'basket', coin: { src: 'bonus' }, x: 0, y: 0, z: 0 });
  rules.step();
  check(
    sim.guardsOn && rules.stats.baskets.spin === spinsBefore && rules.score - scoreBefore === 3 * cfg.red.perBasket &&
      rules.stats.granted.red === grantBefore && rules.payoutPending === pendBefore,
    `狂热期间护栏升着；玩家、连射、奖励的硬币进筐各直接 +${cfg.red.perBasket} 分，不出币、不转盘`,
  );
  run(rules, 40);

  // 蓝色：集齐进老虎机；期间进筐的转盘排队，结束后接着转
  sim.winBall('blue');
  sim.winBall('blue');
  sim.winBall('blue');
  const blueBefore = rules.stats.granted.blue;
  const blueScore0 = rules.stats.scored.blue;
  run(rules, cfg.blue.intro + 0.5);
  check(rules.mode === 'blue' && rules.balls.blue === 0 && rules.hud().special === cfg.blue.name, '3 个蓝球：进蓝色老虎机，计数清零');
  sim.events.push({ type: 'basket', coin: { src: 'player' }, x: 0, y: 0, z: 0 });
  rules.step();
  check(rules.wheel.pending === 1 && rules.wheel.state === 'idle', '老虎机期间进筐：转盘次数排队等着');
  const n0 = rules.stats.results.normal.reduce((a, b) => a + b, 0);
  run(rules, 60);
  check(rules.stats.slotSpins === cfg.blue.spins, `老虎机转了 ${rules.stats.slotSpins} 次，共出 ${rules.stats.granted.blue - blueBefore} 枚`);
  check(rules.stats.granted.blue > blueBefore && rules.stats.scored.blue === blueScore0, '老虎机的奖励全部是硬币，不加分');
  check(rules.mode === 'wheel' && rules.stats.results.normal.reduce((a, b) => a + b, 0) === n0 + 1, '老虎机结束后回到转盘，把排队的那一次转掉');

  // 调试入口指定三连
  const before = rules.stats.granted.blue;
  rules.debugSpecial('blue', [5, 5, 5]);
  run(rules, cfg.blue.intro + cfg.blue.spin + cfg.blue.reelGap * 2 + 0.5);
  const v = cfg.blue.reel[5];
  check(rules.stats.granted.blue - before === v * 3 * cfg.blue.tripleMult, `指定三个 ${v}：三连，出 ${v}×3×${cfg.blue.tripleMult} = ${rules.stats.granted.blue - before} 枚`);
  run(rules, 60);
}

{
  // 硬币用完的判定：转盘没转完 / 奖励没出完 / 特殊状态进行中都不算
  const sim = fakeSim({ winP: 0 });
  const rules = new Rules({ ...level, rules: { ...level.rules, startCoins: 1 } }, cfg, sim, makeRng(8));
  rules.playerDrop();
  rules.step();
  check(rules.balance === 0 && !rules.broke, '最后一枚刚投出去：不算用完');
  rules.debugSpin('normal', 4); // ×10：从出币口出（大奖会直接入账，那样就不算「用完」了）
  rules.debugSpecial('red');
  rules.debugSpecial('blue');
  let early = false;
  let busyUntil = 0;
  run(rules, 120, () => {
    if (rules.busy) busyUntil = sim.time;
    if (rules.broke && sim.time < busyUntil + cfg.overDelay - 0.1) early = true;
  });
  check(!early && rules.broke, `转盘 + 红 + 蓝 + 出币全部结束后再过 ${cfg.overDelay} 秒才判「硬币用完」（全部结束于 ${busyUntil.toFixed(0)} 秒）`);
  const g = rules.stats.granted;
  check(
    sim.drops.filter((d) => d.coin.src === 'bonus').length + rules.stats.credited === g.wheel + g.super + g.red + g.blue && rules.payoutPending === 0,
    `期间的奖励全部发完（其中直接入账 ${rules.stats.credited} 枚）`,
  );
}

{
  // 积分：前沿掉一枚 +1 分（硬币照样进余额），小球掉下来不加分
  const sim = fakeSim({ winP: 0 });
  const rules = new Rules(level, cfg, sim, makeRng(10));
  const b0 = rules.balance;
  for (let i = 0; i < 5; i++) sim.events.push({ type: 'win', coin: { kind: 'coin', type: 'gold', value: 1 }, x: 0, y: 0, z: 6 });
  sim.winBall('red');
  rules.step();
  const evs = rules.events.filter((e) => e.type === 'score' && e.source === 'win');
  check(rules.score === 5 && rules.balance === b0 + 5 && evs.length === 5, `前沿掉 5 枚硬币 + 1 个小球：+5 分、余额 +5，发 5 个 score 事件（积分 ${rules.score}）`);
}

{
  // 拆分：面值 N → ceil(N/2) 分 + floor(N/2) 币；写了 points 就不拆
  const ok =
    [1, 2, 3, 10, 15, 29, 100].every((n) => {
      const p = prize(n);
      return p.points === Math.ceil(n / 2) && p.coins === Math.floor(n / 2) && p.points + p.coins === n;
    }) &&
    JSON.stringify(splitReward({ coins: 6, points: 0 })) === JSON.stringify({ points: 0, coins: 6 }) &&
    JSON.stringify(splitReward({ coins: 0, points: 6 })) === JSON.stringify({ points: 6, coins: 0 }) &&
    JSON.stringify(splitReward({ coins: 7 })) === JSON.stringify({ points: 4, coins: 3 });
  check(ok, '面值 N 拆成 ceil(N/2) 分 + floor(N/2) 币；{ coins, points } 写了 points 就照写的发');

  // 规则层：大奖的硬币那一半按拆分后的枚数判断要不要直接入账（creditFrom）
  const sim = fakeSim({ winP: 0 });
  const c2 = { ...cfg, normal: [{ label: 't', text: 't', reward: { coins: 2 * cfg.payout.creditFrom } }, { label: 'u', text: 'u', reward: { coins: 2 * cfg.payout.creditFrom - 2 } }, { label: 'v', text: 'v', reward: { coins: 6, points: 0 } }, { label: 'w', text: 'w', reward: { coins: 0, points: 6 } }] };
  const rules = new Rules(level, c2, sim, makeRng(11));
  const cf = cfg.payout.creditFrom;
  rules.debugSpin('normal', 0);
  run(rules, 20);
  const a = { score: rules.score, credited: rules.stats.credited, drops: sim.drops.length };
  rules.debugSpin('normal', 1);
  run(rules, 30);
  const b = { score: rules.score - a.score, credited: rules.stats.credited - a.credited, drops: sim.drops.length - a.drops };
  check(a.score === cf && a.credited === cf && a.drops === 0, `面值 ${2 * cf}：+${cf} 分，${cf} 枚硬币够 creditFrom 直接入账`);
  check(b.score === cf - 1 && b.credited === 0 && b.drops === cf - 1, `面值 ${2 * cf - 2}：+${cf - 1} 分，${cf - 1} 枚硬币不够 creditFrom，从出币口出`);
  const c0 = { score: rules.score, drops: sim.drops.length };
  rules.debugSpin('normal', 2);
  run(rules, 20);
  rules.debugSpin('normal', 3);
  run(rules, 20);
  check(rules.score - c0.score === 6 && sim.drops.length - c0.drops === 6, '{ coins: 6, points: 0 } 只出 6 枚硬币；{ coins: 0, points: 6 } 只加 6 分');
}

{
  // payAs 反过来：红 = 硬币，蓝 = 积分
  const sim = fakeSim({ winP: 0 });
  const c3 = { ...cfg, red: { ...cfg.red, payAs: 'coins' }, blue: { ...cfg.blue, payAs: 'points' } };
  const rules = new Rules(level, c3, sim, makeRng(12));
  rules.debugSpecial('red');
  run(rules, cfg.red.intro + 1);
  sim.events.push({ type: 'basket', coin: { src: 'player' }, x: 0, y: 0, z: 0 });
  rules.step();
  const redOk = rules.score === 0 && rules.stats.granted.red === cfg.red.perBasket;
  run(rules, 40);
  rules.debugSpecial('blue', [5, 5, 5]);
  run(rules, 60);
  const v = cfg.blue.reel[5];
  check(
    redOk && rules.stats.scored.blue >= v * 3 * cfg.blue.tripleMult && rules.stats.granted.blue === 0,
    `payAs 反过来：红色进筐给 ${cfg.red.perBasket} 枚硬币、不加分；蓝色老虎机只加分（${rules.stats.scored.blue} 分）、不出币`,
  );
}

{
  // 过关：积分到目标发一次 cleared（硬币再多也不算）
  const sim = fakeSim({ winP: 0 });
  const goal = 20;
  const rules = new Rules({ ...level, rules: { ...level.rules, goal, startCoins: 1000 } }, cfg, sim, makeRng(13));
  rules.debugPay(cfg.payout.creditFrom * 3); // 硬币直接入账：不加分
  rules.step();
  const noClear = !rules.cleared;
  rules.debugScore(goal - 1);
  rules.step();
  const notYet = !rules.cleared;
  sim.events.push({ type: 'win', coin: { kind: 'coin', type: 'gold', value: 1 }, x: 0, y: 0, z: 6 });
  rules.step();
  const n1 = rules.events.filter((e) => e.type === 'cleared').length;
  rules.debugScore(50);
  rules.step();
  const n2 = rules.events.filter((e) => e.type === 'cleared').length;
  check(noClear && notYet && rules.cleared && n1 === 1 && n2 === 1 && rules.hud().score === rules.score, `硬币再多也不过关；积分到 ${goal} 时发一次 cleared，之后不再发`);
}

// ---------- 3b. 终极大奖（金球、三盏灯、两种触发、金库老虎机）----------
console.log('终极大奖');
// 假的金库：只记开闸的数，开闸后 1 秒「倒完」
function fakeVault(sim, count = 60) {
  return {
    count,
    get value() {
      return this.count;
    },
    opened: [],
    events: [],
    _until: 0,
    get pouring() {
      return sim.time < this._until;
    },
    get busy() {
      return this.pouring;
    },
    open(n) {
      const k = Math.min(n, this.count);
      this.opened.push(k);
      this.count -= k;
      this._until = sim.time + 1;
      return k;
    },
  };
}
const collect = (rules, list) => () => {
  for (const e of rules.events) list.push(e);
  rules.events.length = 0;
};
{
  // 金球：推下前沿 +goldPoints 分，点亮金灯，不触发特殊模式
  const sim = fakeSim({ winP: 0 });
  const rules = new Rules(level, cfg, sim, makeRng(21));
  const gp = rules.finale.c.goldPoints;
  sim.winBall('gold');
  rules.step();
  const ev = rules.events.find((e) => e.type === 'ball');
  check(
    rules.score === gp && rules.balls.gold === 1 && rules.finale.lamps.gold && !rules.finale.lamps.red && rules.specialQueue.length === 0 && ev && ev.points === gp,
    `金球推下前沿：+${gp} 分，金灯亮，不进特殊模式`,
  );
  rules.debugGold();
  run(rules, 1);
  check(sim.balls.includes('gold') && rules.stats.ballsGranted.gold === 1, '作弊「金球 +1」：从台面上方真的掉一个金球（sim.spawnBall("gold")）');

  // 三盏灯：红、蓝各推下一次 → 三盏全亮，排一次终极大奖，灯熄灭重新攒；红 / 蓝球照样算进集齐 3 个的计数
  const got = [];
  sim.winBall('red');
  rules.step();
  sim.winBall('red');
  rules.step();
  const mid = rules.finale.queued === 0 && rules.finale.lamps.red && !rules.finale.lamps.blue;
  sim.winBall('blue');
  rules.step();
  collect(rules, got)();
  const lampEv = got.filter((e) => e.type === 'lamp');
  const reds = lampEv.filter((e) => e.color === 'red');
  const last = lampEv[lampEv.length - 1];
  check(mid && reds.length === 1 && !reds[0].complete && last.color === 'blue' && last.complete, '红、红、蓝：第二个红球不重复亮灯；蓝球点亮最后一盏 → complete');
  check(
    rules.stats.finales.queued === 1 && !rules.finale.lamps.red && !rules.finale.lamps.blue && !rules.finale.lamps.gold && rules.hud().lamps.gold,
    '三盏全亮：排一次终极大奖，灯熄灭重新攒（庆祝期间 HUD 显示全亮）',
  );
  check(rules.balls.red === 2 && rules.balls.blue === 1, '推下去的红 / 蓝球照样算进「集齐 3 个」的计数');
}
{
  // 超级阶段抽中最大格（jackpot 且真的发奖）也排一次；普通格、超级里的普通格不排
  const sim = fakeSim({ winP: 0 });
  const rules = new Rules(level, cfg, sim, makeRng(22));
  const jp = cfg.super.findIndex((s) => s.jackpot && !s.reward.super);
  const plain = cfg.super.findIndex((s) => !s.jackpot);
  rules.debugSpin('super', plain);
  run(rules, 15);
  const a = rules.stats.finales.queued;
  rules.debugSpin('normal', 0);
  run(rules, 8);
  const b = rules.stats.finales.queued;
  rules.debugSpin('super', jp);
  run(rules, 12);
  check(a === 0 && b === 0 && rules.stats.finales.queued === 1, `超级转盘停在 jackpot 格（第 ${jp} 格）排一次终极大奖；普通格 / 超级里的普通格不排`);
  const off = new Rules({ ...level, finale: { ...level.finale, onSuper: false } }, cfg, fakeSim({ winP: 0 }), makeRng(22));
  off.debugSpin('super', jp);
  run(off, 12);
  check(off.stats.finales.queued === 0, 'finale.onSuper = false：超级大奖不触发');
}
{
  // 一次完整的终极大奖：老虎机 → 结果 → 开闸 → 金库时间 → 退场
  const sim = fakeSim({ winP: 0 });
  sim.vault = fakeVault(sim, 60);
  const rules = new Rules(level, cfg, sim, makeRng(23));
  const fc = rules.finale.c;
  const evs = [];
  const seven = fc.strip.indexOf('seven');
  rules.debugFinale([seven, seven, seven]);
  run(rules, 30, collect(rules, evs));
  const phases = evs.filter((e) => e.type === 'finale').map((e) => e.phase);
  const want = ['queued', 'start', 'spin', 'reelStop', 'reelStop', 'reach', 'reelStop', 'result', 'pour', 'outro', 'end'];
  check(phases.join(' ') === want.join(' '), `流程：${phases.join(' → ')}`);
  const res = evs.find((e) => e.type === 'finale' && e.phase === 'result');
  check(res && res.key === 'seven' && sim.vault.opened[0] === 60 && rules.finale.mult === 5, `777：金库 60 枚全倒（开闸 ${sim.vault.opened[0]}），金库时间 ×${rules.finale.mult}`);
  // 金库时间：前沿掉一枚 ×5 分
  const s0 = rules.score;
  sim.events.push({ type: 'win', coin: { kind: 'coin', type: 'gold', value: 1 }, x: 0, y: 0, z: 6 });
  rules.step();
  check(rules.score - s0 === 5 && rules.hud().vaultMult === 5 && rules.hud().vaultLeft > 0, '金库时间里前沿掉一枚 +5 分');
  run(rules, rules.finale.multLeft + 0.5);
  const s1 = rules.score;
  sim.events.push({ type: 'win', coin: { kind: 'coin', type: 'gold', value: 1 }, x: 0, y: 0, z: 6 });
  rules.step();
  check(rules.score - s1 === 1 && rules.finale.mult === 1, '金库时间结束后回到 +1 分');
  check(!rules.busy, '全部结束后规则层不再 busy（能判硬币用完）');
}
{
  // 等特殊模式空下来才开始；终极大奖进行中不进特殊模式、虚拟转盘不转
  const sim = fakeSim({ winP: 0 });
  sim.vault = fakeVault(sim, 30);
  const rules = new Rules(level, cfg, sim, makeRng(24));
  rules.debugSpecial('red');
  rules.step();
  rules.debugFinale();
  run(rules, 1);
  const waited = rules.mode === 'red' && !rules.finale.active;
  run(rules, 25);
  const after = rules.finale.active && rules.mode === 'wheel';
  rules.debugSpecial('blue');
  rules.debugSpin('normal', 0);
  run(rules, 2);
  check(waited && after, '红色狂热进行中排的终极大奖：等狂热结束才开始');
  check(rules.mode === 'wheel' && rules.wheel.state === 'idle' && rules.specialQueue.length === 1, '终极大奖进行中：蓝色老虎机排着队不进场，显示器上的转盘也不转');
  run(rules, 30);
  check(!rules.finale.active && rules.stats.specials.blue === 1, '终极大奖结束后蓝色老虎机才进场');
}
{
  // 转轴诚实：停在哪格是减速那一刻抽的，各格等概率，画面停的位置（pos）反查出来的符号就是结果
  const sim = fakeSim({ winP: 0 });
  sim.vault = fakeVault(sim, 0);
  const rules = new Rules(level, cfg, sim, makeRng(25));
  Object.assign(rules.finale.c, { intro: 0.05, result: 0.05, outro: 0.05, firstStop: 0.2, stopGap: 0.05, reachExtra: 0.3 });
  const n = rules.finale.c.strip.length;
  const counts = new Array(n).fill(0);
  let mismatch = 0;
  let reach = 0;
  let pairs = 0;
  const N = 600;
  for (let k = 0; k < N; k++) {
    rules.debugFinale();
    const evs = [];
    let guard = 0;
    while ((rules.finale.queued || rules.finale.active) && guard++ < 120 * 30) {
      rules.step();
      collect(rules, evs)();
    }
    const stops = evs.filter((e) => e.type === 'finale' && e.phase === 'reelStop');
    rules.finale.reels.forEach((r, i) => {
      counts[r.index]++;
      if (rules.finale.symbolAt(r.pos) !== rules.finale.c.strip[r.index] || stops[i].symbol !== rules.finale.c.strip[r.index]) mismatch++;
    });
    const res = evs.find((e) => e.phase === 'result');
    if (res.symbols[0] === res.symbols[1]) pairs++;
    if (evs.some((e) => e.phase === 'reach')) reach++;
  }
  const exp = (N * 3) / n;
  const chi = counts.reduce((a, c) => a + ((c - exp) * (c - exp)) / exp, 0);
  check(mismatch === 0, `${N} 次：每个转轴停下的位置反查出来的符号 = 抽中的那格（不一致 ${mismatch}）`);
  check(chi < chiLimit(n - 1), `转轴带各格等概率（卡方 ${chi.toFixed(1)}，上限 ${chiLimit(n - 1).toFixed(1)}）`);
  check(reach === pairs, `前两个一样才听牌（听牌 ${reach} 次 = 前两个相同 ${pairs} 次，约 ${((reach / N) * 100).toFixed(0)}%）`);
}
{
  // goldChance：小概率附送金球（格子文字后面加「+ 金球」）
  const sim = fakeSim({ winP: 0 });
  const rules = new Rules(level, { ...cfg, goldChance: 1 }, sim, makeRng(26));
  rules.debugSpin('normal', 0);
  const evs = [];
  run(rules, 8, collect(rules, evs));
  const res = evs.find((e) => e.type === 'result');
  check(res && res.seg.reward.ball === 'gold' && /金球/.test(res.seg.label) && sim.balls.includes('gold'), `goldChance：结果附送金球（${res && res.seg.label}）`);
}

// ---------- 4. 理论数值 ----------
console.log('按配置算的理论数值（面值：抽奖的硬币奖一半是积分；红色狂热进筐是积分）');
{
  const avgCoins = (segs) => segs.reduce((s, x) => s + (x.reward.coins || 0), 0) / segs.length;
  const strip = cfg.blue.reel;
  const n = strip.length;
  let slotEv = 0;
  for (const a of strip) for (const b of strip) for (const c of strip) slotEv += (a + b + c) * (a === b && b === c ? cfg.blue.tripleMult : 1);
  slotEv /= n * n * n;
  const p = 0.114; // 进筐率（实测，见 economy.mjs 的输出）
  const superEv = avgCoins(cfg.super);
  const blueEv = slotEv * cfg.blue.spins;
  const redEv = cfg.red.shots * (1 + p * cfg.red.perBasket);
  const balls = (c) => cfg.normal.filter((s) => s.reward.ball === c).length / cfg.normal.length;
  const spinEv = avgCoins(cfg.normal) + superEv / cfg.normal.length + (balls('red') * redEv + balls('blue') * blueEv) / cfg.ballGoal;
  console.log(`    超级转盘一次：平均 ${superEv.toFixed(1)}（${Math.min(...cfg.super.map((s) => s.reward.coins))} ~ ${Math.max(...cfg.super.map((s) => s.reward.coins))}）`);
  console.log(`    红色狂热一次：连射 ${cfg.red.shots} 枚 + 进筐约 ${(cfg.red.shots * p * cfg.red.perBasket).toFixed(1)} 枚 ≈ ${redEv.toFixed(1)}（不算玩家自己多投的、不算护栏）`);
  console.log(`    蓝色老虎机一次：${cfg.blue.spins} 次 × ${slotEv.toFixed(2)} ≈ ${blueEv.toFixed(1)}`);
  console.log(`    普通转盘一次：直接硬币 ${avgCoins(cfg.normal).toFixed(2)} + 超级 ${(superEv / cfg.normal.length).toFixed(2)} + 小球折算 ${((balls('red') * redEv + balls('blue') * blueEv) / cfg.ballGoal).toFixed(2)} ≈ ${spinEv.toFixed(2)}`);
  console.log(`    进筐率按 ${(p * 100).toFixed(1)}% 算：每投 1 枚大约带来 ${(p * spinEv).toFixed(2)} 枚奖励硬币进场`);
}

console.log(failed ? `\n有 ${failed} 项没通过` : '\n全部通过');
process.exit(failed ? 1 : 0);
