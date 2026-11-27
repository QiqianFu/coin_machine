// 整局经济模拟：用真实的规则模块（src/rules.js）+ 真实的物理，在 Node 里无头跑整局，多个种子统计。
//
//   node scripts/economy.mjs [选项]
//     --seeds N        跑几个种子（默认 10，每个种子一个子进程并行）
//     --time 秒        每局最长模拟多久（默认 900）
//     --interval 秒    机器人投币间隔（默认 0.7；写 hold = 按住连投，间隔就是关卡的 dropCooldown）
//     --goal N         覆盖过关目标（不改文件，用来试数字）
//     --start N        覆盖起手硬币数
//     --set 路径=值    覆盖奖励配置里的任意一项，可以写多次。例：--set red.perBasket=5 --set normal.4.reward.coins=8
//                      路径以 level. 开头则改关卡配置，例：--set level.rules.dropCooldown=0.2
//     --stop           过关就结束这一局（默认过关后继续投到时间用完，用来看长期回报率）
//     --jobs N         并行进程数（默认 CPU 数 - 1）
//     --verbose        每个种子打一行明细
//
// 开局和页面一样：读 levels/level1.init.js 的固定台面，再放 cfg.rules.startBalls 里的小球，起手 cfg.rules.startCoins 枚。
// 机器人按固定间隔投币（不瞄准）；余额为 0 且规则判定「硬币用完」就算破产，这一局结束。
//
// 输出：过关比例 / 用时 / 投币数、破产比例、余额最低点、回报率（全程 / 后半程）、进筐率、
//       各奖项和各特殊状态的触发次数、奖励硬币的来源构成、赢到各个数量的用时（给定过关目标用）。
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import os from 'node:os';

const LV = Number(process.env.LEVEL ?? 1); // 关卡号：LEVEL=2 node scripts/...
const args = process.argv.slice(2);
const opt = { seeds: 10, time: 900, interval: 0.7, goal: null, start: null, set: [], stop: false, jobs: 0, verbose: false, child: null };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--stop' || a === '--verbose') opt[a.slice(2)] = true;
  else if (a === '--set') opt.set.push(args[++i]);
  else if (a.startsWith('--') && a.slice(2) in opt) opt[a.slice(2)] = args[++i];
  else throw new Error(`不认识的参数：${a}`);
}
for (const k of ['seeds', 'time', 'jobs']) opt[k] = Number(opt[k]);

// 攒到这些积分各用了多久（用来定过关目标）
const MILESTONES = [60, 100, 150, 200, 300, 400, 500, 600, 800, 1000, 1500];

// ---------- 单局 ----------

function setPath(obj, path, value) {
  const keys = path.split('.');
  let o = obj;
  for (const k of keys.slice(0, -1)) o = o[k];
  const last = keys[keys.length - 1];
  if (!(last in o)) throw new Error(`配置里没有 ${path}`);
  o[last] = value;
}

async function loadConfig() {
  const level = structuredClone((await import(`../src/levels/level${LV}.js`)).default);
  const cfg = structuredClone((await import(`../src/levels/level${LV}.wheel.js`)).default);
  if (opt.goal != null) level.rules.goal = Number(opt.goal);
  if (opt.start != null) level.rules.startCoins = Number(opt.start);
  for (const s of opt.set) {
    const eq = s.indexOf('=');
    const path = s.slice(0, eq);
    const value = JSON.parse(s.slice(eq + 1));
    if (path.startsWith('level.')) setPath(level, path.slice(6), value);
    else setPath(cfg, path, value);
  }
  return { level, cfg };
}

async function runOne(seedNo) {
  const RAPIER = (await import('@dimforge/rapier3d-compat')).default;
  const { Sim } = await import('../src/sim.js');
  const { Rules } = await import('../src/rules.js');
  const init = (await import(`../src/levels/level${LV}.init.js`)).default;
  const { level, cfg } = await loadConfig();
  await RAPIER.init();

  let seed = (seedNo * 7919 + 12345) >>> 0;
  const rng = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;

  // 和 main.js 的开局一致
  const sim = new Sim(RAPIER, level, rng);
  sim.loadSnapshot(init);
  for (const color of level.rules.startBalls || []) sim.spawnBall(color, 'bed');
  sim.warmup(1.2);
  const rules = new Rules(level, cfg, sim, rng);

  const interval = opt.interval === 'hold' ? level.rules.dropCooldown : Number(opt.interval);
  const t0 = sim.time;
  const coins0 = sim.coins.length;
  let nextBot = t0;
  let minBal = rules.balance;
  let minBalAt = 0;
  let clearedAt = null;
  let clearedDrops = null;
  let bustAt = null;
  let maxCoins = coins0;
  let maxPending = 0;
  let maxQueue = 0; // 转盘最多排了几次队
  let maxBoard = 0; // 钉板里同时有多少枚
  let half = null; // 半程时的快照，用来算后半程回报率
  let wins = 0;
  let bonusWins = 0; // 掉出来的硬币里，有多少本身是奖励硬币（只是成分统计）
  const drops = { player: 0, bonus: 0, fever: 0 };
  const milestones = {};
  const fevers = []; // 每次狂热的 { hits, total }
  const slots = []; // 每次老虎机的总数
  let starved = 0; // 玩家登记了投币却等了超过 0.5 秒才出去的次数
  let wantSince = null;
  // 钉板卡币（物理侧的「卡住轻推」兜底被触发）：隔了 5 秒以上的算新的一起，记下第一下的位置
  const jams = [];
  let nudges = 0;
  let lastNudgeAt = -1e9;

  while (sim.time - t0 < opt.time) {
    const t = sim.time;
    if (t >= nextBot && rules.playerDrop()) {
      nextBot = t + interval;
      wantSince = t;
    }
    rules.step();

    for (const e of rules.events) {
      if (e.type === 'drop') {
        drops[e.who]++;
        if (e.who === 'player' && wantSince != null) {
          if (t - wantSince > 0.5) starved++;
          wantSince = null;
        }
      } else if (e.type === 'win') {
        wins++;
        if (e.coin.src === 'bonus' || e.coin.src === 'fever') bonusWins++;
      } else if (e.type === 'special' && e.phase === 'end') {
        if (e.name === 'red') fevers.push({ hits: rules.fever.hits, total: e.total });
        else slots.push(e.total);
      }
    }
    rules.events.length = 0;

    const el = sim.time - t0;
    if (sim.nudges !== nudges) {
      nudges = sim.nudges;
      const k = sim.lastNudge;
      if (k && el - lastNudgeAt > 5) jams.push({ t: Math.round(el), x: +k.x.toFixed(2), y: +k.y.toFixed(2), planar: k.planar, pending: rules.payoutPending });
      lastNudgeAt = el;
    }
    if (rules.balance < minBal) {
      minBal = rules.balance;
      minBalAt = el;
    }
    // 里程碑按积分算（通关看积分）
    for (const m of MILESTONES) if (!(m in milestones) && rules.score >= m) milestones[m] = { t: el, drops: rules.dropped };
    if (clearedAt == null && rules.cleared) {
      clearedAt = el;
      clearedDrops = rules.dropped;
      if (opt.stop) break;
    }
    if (half == null && el >= opt.time / 2) half = { won: rules.won, dropped: rules.dropped };
    if (sim.coins.length > maxCoins) maxCoins = sim.coins.length;
    if (rules.payoutPending > maxPending) maxPending = rules.payoutPending;
    if (rules.wheel.pending > maxQueue) maxQueue = rules.wheel.pending;
    if ((sim.time * level.physics.hz) % 30 < 1) {
      let n = 0;
      for (const c of sim.coins) if (c.planar) n++;
      if (n > maxBoard) maxBoard = n;
    }
    if (rules.broke) {
      bustAt = el;
      break;
    }
  }

  const s = rules.stats;
  return {
    seed: seedNo,
    elapsed: sim.time - t0,
    goal: level.rules.goal,
    startCoins: level.rules.startCoins,
    interval,
    dropped: rules.dropped,
    won: rules.won,
    score: rules.score,
    scored: s.scored,
    balance: rules.balance,
    minBal,
    minBalAt,
    clearedAt,
    clearedDrops,
    bustAt,
    half,
    wins,
    bonusWins,
    lost: s.lost,
    drops,
    baskets: s.baskets,
    results: s.results,
    granted: s.granted,
    bonusOut: s.bonusOut,
    specials: s.specials,
    ballsGranted: s.ballsGranted,
    ballsWon: s.ballsWon,
    ballsHeld: { ...rules.balls },
    feverShots: s.feverShots,
    feverHits: s.feverHits,
    fevers,
    slots,
    slotSpins: s.slotSpins,
    slotTriples: s.slotTriples,
    milestones,
    coins0,
    coinsEnd: sim.coins.length,
    maxCoins,
    maxPending,
    maxQueue,
    queueEnd: rules.wheel.pending,
    maxBoard,
    nudges: sim.nudges,
    jams,
    starved,
    labels: { normal: cfg.normal.map((x) => x.text), super: cfg.super.map((x) => x.text) },
  };
}

// ---------- 汇总 ----------

function spawn(seedNo) {
  return new Promise((resolve, reject) => {
    const child = fork(fileURLToPath(import.meta.url), [...args, '--child', String(seedNo)], { stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
    let row = null;
    child.on('message', (m) => (row = m));
    child.on('exit', (code) => (row ? resolve(row) : reject(new Error(`种子 ${seedNo} 的子进程异常退出（${code}）`))));
  });
}

const sum = (xs) => xs.reduce((a, b) => a + b, 0);
const avg = (xs) => (xs.length ? sum(xs) / xs.length : NaN);
const med = (xs) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};
const pct = (a, b) => (b ? `${((a / b) * 100).toFixed(1)}%` : '—');
const f0 = (v) => (Number.isFinite(v) ? v.toFixed(0) : '—');
const f1 = (v) => (Number.isFinite(v) ? v.toFixed(1) : '—');
const range = (xs, f = f0) => (xs.length ? `中位 ${f(med(xs))}（${f(Math.min(...xs))} ~ ${f(Math.max(...xs))}）` : '—');

async function main() {
  const jobs = opt.jobs || Math.max(1, os.cpus().length - 1);
  const rows = [];
  const todo = Array.from({ length: opt.seeds }, (_, i) => i + 1);
  const t0 = Date.now();
  await Promise.all(
    Array.from({ length: Math.min(jobs, todo.length) }, async () => {
      while (todo.length) {
        const row = await spawn(todo.shift());
        rows.push(row);
        if (opt.verbose) {
          console.log(
            `种子 ${String(row.seed).padStart(2)}: 投 ${row.dropped} 赢 ${row.won} 积分 ${row.score} 余额 ${row.balance} 最低 ${row.minBal}@${row.minBalAt.toFixed(0)}s ` +
              `进筐 ${row.baskets.spin}+${row.baskets.fever} 超级 ${row.specials.super} 红 ${row.specials.red} 蓝 ${row.specials.blue} | ` +
              `过关 ${row.clearedAt == null ? '未过' : `${row.clearedAt.toFixed(0)}s / ${row.clearedDrops} 投`} | ` +
              `破产 ${row.bustAt == null ? '无' : `${row.bustAt.toFixed(0)}s`} | 回报率 ${pct(row.won, row.dropped)}`,
          );
        }
      }
    }),
  );
  rows.sort((a, b) => a.seed - b.seed);
  const n = rows.length;
  const r0 = rows[0];
  const T = sum(rows.map((r) => r.elapsed));
  const D = sum(rows.map((r) => r.dropped));
  const W = sum(rows.map((r) => r.won));
  const tot = (f) => sum(rows.map(f));

  console.log(`\n===== 经济模拟：${n} 个种子 × 最长 ${opt.time}s，投币间隔 ${r0.interval}s，起手 ${r0.startCoins} 枚，过关目标 ${r0.goal} 分 =====`);
  if (opt.set.length) console.log(`覆盖配置：${opt.set.join('  ')}`);

  const cleared = rows.filter((r) => r.clearedAt != null);
  const bust = rows.filter((r) => r.bustAt != null);
  console.log(`过关：${cleared.length}/${n}　用时 ${range(cleared.map((r) => r.clearedAt))} 秒　投币 ${range(cleared.map((r) => r.clearedDrops))} 枚`);
  console.log(`破产：${bust.length}/${n}${bust.length ? `　时刻 ${range(bust.map((r) => r.bustAt))} 秒，其中过关前破产 ${bust.filter((r) => r.clearedAt == null).length}` : ''}`);
  console.log(`余额最低点：${range(rows.map((r) => r.minBal))} 枚，出现在 ${range(rows.map((r) => r.minBalAt))} 秒`);

  const h = rows.filter((r) => r.half && r.bustAt == null);
  const lateW = sum(h.map((r) => r.won - r.half.won));
  const lateD = sum(h.map((r) => r.dropped - r.half.dropped));
  console.log(`回报率（赢得 / 投入）：全程 ${pct(W, D)}　后半程 ${pct(lateW, lateD)}　单局全程 ${range(rows.map((r) => (r.won / r.dropped) * 100), f0)}%`);
  console.log(`每分钟：投 ${f1((D / T) * 60)} 枚，赢 ${f1((W / T) * 60)} 枚，净 ${f1(((W - D) / T) * 60)} 枚`);

  const wins = tot((r) => r.wins);
  const lost = tot((r) => r.lost);
  const baskSpin = tot((r) => r.baskets.spin);
  const baskFever = tot((r) => r.baskets.fever);
  const baskNone = tot((r) => r.baskets.none);
  const dP = tot((r) => r.drops.player);
  const dB = tot((r) => r.drops.bonus);
  const dF = tot((r) => r.drops.fever);
  console.log(`\n台面：正面出币 ${wins}，侧漏 ${lost}（正面占 ${pct(wins, wins + lost)}）；场上硬币 开局 ${r0.coins0} → 结束时平均 ${f0(avg(rows.map((r) => r.coinsEnd)))}，峰值 ${Math.max(...rows.map((r) => r.maxCoins))}`);
  console.log(`出币口：玩家 ${dP} 枚，奖励 ${dB} 枚，狂热连射 ${dF} 枚（每投 1 枚玩家币，另有 ${((dB + dF) / dP).toFixed(2)} 枚奖励币进场）`);
  // 从出币口出来的硬币（玩家投的、连射的、奖励出的）进筐都算
  console.log(`进筐：${baskSpin + baskFever} 次（占出币口出币总数的 ${pct(baskSpin + baskFever, dP + dF + dB)}），其中抽奖 ${baskSpin}、狂热直接出币 ${baskFever}`);
  console.log(`钉板里同时最多 ${Math.max(...rows.map((r) => r.maxBoard))} 枚，待出的奖励最多攒到 ${Math.max(...rows.map((r) => r.maxPending))} 枚，卡币轻推 ${tot((r) => r.nudges)} 次，玩家投币被挤着等超过 0.5 秒 ${tot((r) => r.starved)} 次`);

  console.log(`转盘排队：最多同时排 ${Math.max(...rows.map((r) => r.maxQueue))} 次，结束时还排着 ${tot((r) => r.queueEnd)} 次（${n} 局合计）`);
  const jams = rows.flatMap((r) => r.jams.map((j) => ({ seed: r.seed, ...j })));
  if (jams.length) {
    console.log(`卡币 ${jams.length} 起（平均每 ${f0(T / jams.length)} 秒一起），第一下轻推的位置（种子 时刻 x y 是否还在钉板的平面约束里 当时待出的奖励）：`);
    console.log('  ' + jams.slice(0, 24).map((j) => `#${j.seed} ${j.t}s (${j.x}, ${j.y}) ${j.planar ? '板内' : '板底'} 待出${j.pending}`).join('；') + (jams.length > 24 ? ' …' : ''));
  }

  for (const mode of ['normal', 'super']) {
    const counts = r0.labels[mode].map((_, i) => tot((r) => r.results[mode][i]));
    const total = sum(counts);
    console.log(`\n${mode === 'normal' ? '普通转盘' : '超级转盘'}：共 ${total} 次（每局 ${f1(total / n)}）`);
    console.log('  ' + r0.labels[mode].map((t, i) => `${t} ${counts[i]}`).join('　'));
  }

  const g = (k) => tot((r) => r.granted[k]);
  const gAll = g('wheel') + g('super') + g('red') + g('blue');
  console.log(`\n奖励硬币来源：普通转盘 ${g('wheel')}（${pct(g('wheel'), gAll + dF)}）　超级转盘 ${g('super')}（${pct(g('super'), gAll + dF)}）　红色狂热 ${g('red')} + 连射 ${dF}（${pct(g('red') + dF, gAll + dF)}）　蓝色老虎机 ${g('blue')}（${pct(g('blue'), gAll + dF)}）`);

  const sp = (k) => tot((r) => r.specials[k]);
  const fevers = rows.flatMap((r) => r.fevers);
  const slots = rows.flatMap((r) => r.slots);
  console.log(`特殊状态（每局平均次数）：超级转盘 ${f1(sp('super') / n)}　红色狂热 ${f1(sp('red') / n)}　蓝色老虎机 ${f1(sp('blue') / n)}`);
  console.log(`  超级转盘：平均每次 ${f1(g('super') / sp('super'))} 枚`);
  console.log(`  红色狂热：平均每次进筐 ${f1(avg(fevers.map((x) => x.hits)))} 次，出 ${f1(avg(fevers.map((x) => x.total)))} 枚（另加免费连射的硬币）；最多一次 ${f0(Math.max(0, ...fevers.map((x) => x.total)))} 枚`);
  console.log(`  蓝色老虎机：平均每次 ${f1(avg(slots))} 枚（共转 ${tot((r) => r.slotSpins)} 次，三连 ${tot((r) => r.slotTriples)} 次）；最多一次 ${f0(Math.max(0, ...slots))} 枚`);
  console.log(`小球：抽中 红 ${tot((r) => r.ballsGranted.red)} / 蓝 ${tot((r) => r.ballsGranted.blue)}，掉出 红 ${tot((r) => r.ballsWon.red)} / 蓝 ${tot((r) => r.ballsWon.blue)}（开局每局各有 1 个在台面上）`);

  console.log('\n攒到 N 分的用时（秒）/ 投币数 —— 用来定过关目标：');
  for (const m of MILESTONES) {
    const hit = rows.filter((r) => r.milestones[m]);
    if (!hit.length) continue;
    console.log(
      `  ${String(m).padStart(5)} 枚：${hit.length}/${n} 局达到　用时 ${range(hit.map((r) => r.milestones[m].t))}　投币 ${range(hit.map((r) => r.milestones[m].drops))}`,
    );
  }
  console.log(`\n（模拟耗时 ${((Date.now() - t0) / 1000).toFixed(0)} 秒）`);
}

// ---------- 入口 ----------

if (opt.child != null) {
  const row = await runOne(Number(opt.child));
  process.send(row, () => process.exit(0));
} else {
  await main();
}
