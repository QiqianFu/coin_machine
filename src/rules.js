// 奖励规则的总状态机：余额、小球计数、转盘、特殊状态、出币口的排队，全在这里。
// 不依赖 DOM 和 three，只通过 sim 的公开接口（dropCoin / spawnBall / setGuards / step / events）操作物理，
// 所以同一份规则既驱动页面（main.js），也能在 Node 里跑整局模拟（scripts/economy.mjs）。
//
// 用法：每个物理步调一次 rules.step()（里面会调 sim.step()）；玩家按投币时调 rules.playerDrop()。
// 表现层读 rules.events（读完清空）播音效 / 火花 / 提示，读 rules.hud() 画界面，
// 显示器（screen.js）直接读 rules 上的状态（mode / phase / wheel / slot / fever / payoutPending / notice）。
//
// 显示器的节目（mode）：
//   'wheel'  转盘（默认）。普通盘 / 超级盘的切换在 wheel.js 里（wheel.mode）；
//            有转盘塔的关卡这里是塔的俯视图，抽奖由塔里的球决定（ballLottery.js），其余规则完全一样
//   'red'    红色狂热：护栏升起，免费连射，进筐直接发 perBasket（默认是积分，见 red.payAs）
//   'blue'   蓝色老虎机：免费转几次，三个数字的和就是奖励（默认是硬币，见 blue.payAs）
// 特殊状态分三段（phase）：intro 进场 → run 进行 → outro 结算，然后回到转盘。
// 小球集齐后要等转盘空下来（不在转、不在超级模式）才进特殊状态；期间进筐的转盘次数照常排队，回来接着转。
//
// 出币口：玩家投币（player）、奖励出币（bonus）、狂热连射（fever）共用 sim.dropCoin() 这一个出口，
// 相邻两枚至少隔 outlet.gap；同时有人在等时，让最久没出过的那一方先出（轮流），谁也不会被饿死。
// 每枚从出币口出来的硬币会挂上 coin.src = 'player' | 'bonus' | 'fever'（只用于统计）。
// 从出币口出来的硬币不管是谁的，进筐的效果都一样：奖励硬币进筐照样抽奖 / 狂热时照样直接发奖。
//
// 积分和通关：通关看积分（score >= level.rules.goal），不看手里有多少硬币。积分有三个来源（见 _addScore）：
//   'win'   推板前沿掉进出币槽的每一枚硬币 +1 分（硬币照样进余额；小球不加分）
//   'wheel' / 'super'  抽奖结果里的积分
//   'red' / 'blue'  特殊状态的奖励：wheelCfg.red.payAs / blue.payAs = 'points' 发成积分（不出币），= 'coins' 发成硬币（不加分）。
//            默认红 = 'points'（狂热每次进筐 +perBasket 分）、蓝 = 'coins'（老虎机的和全部是硬币），写在 level1.wheel.js，各关可以改
// 抽奖结果的 reward 没写 points 就自动拆成一半积分一半硬币，写了 points 就按写的发（见 prize.js 的 splitReward）。
// won 是累计赢到的硬币（前沿掉币 + 直接入账），只做统计。
//
// 硬币奖励发多少、怎么发（见 _pay）：
//   小奖（硬币不到 payout.creditFrom 枚）  从出币口一枚一枚出来，走钉板落下去
//   大奖（硬币达到 creditFrom，或者是超级转盘 / 第二层盘的奖）  不出币，直接加到玩家手里的硬币数上
// creditFrom 比的是拆分之后真正要发的硬币数，不是拆分前的面值：它管的是「一口气往台面上倒多少枚」。
// 这样大奖不会把台面灌满，也给奖励硬币「进筐再中奖」的连锁设了上限（每枚出来的硬币平均只能再带出不到 1 枚）。
//
// 事件（rules.events）：
//   { type: 'drop', who, coin, left }                      出币口出了一枚；left 是这一方还剩多少（玩家是余额）
//   { type: 'basket', effect, coin, x, y, z, pay }         effect: 'spin' 排了一次转盘 | 'fever' 狂热直接发 pay（分或枚，见 red.payAs）| 'none'
//   { type: 'win', coin, value, x, y, z }                  硬币从出币口掉出来
//   { type: 'ball', color, count, ready, x, y, z }         小球从出币口掉出来；ready = 这一个正好凑齐
//   { type: 'lost', coin, x, y, z }
//   { type: 'spinStart', mode } / { type: 'tick', kind } / { type: 'wheelMode', mode }
//   { type: 'result', mode, index, seg, x, y, z }          转盘停了 / 球落进洞了（实体转盘才有 x / y / z：洞口的世界坐标）
//   { type: 'ballFeed' }                                   实体转盘：一个球进了塔顶的螺旋管
//   { type: 'payout', n, source, big, credit }             发了一笔硬币奖励（source: wheel | super | red | blue | debug）；
//                                                          credit = true：直接入账，不从出币口出
//   { type: 'score', n, source, total, x, y, z }           加了 n 分（source: win | wheel | super | red | blue | debug），total 是加完的总分；
//                                                          x / y / z 是得分处的世界坐标（win / red 有，抽奖结果有就带上）
//   { type: 'ballReward', color }                          奖励的小球掉下来了
//   { type: 'special', name, phase }                       phase: 'start' | 'run' | 'summary' | 'end'；summary / end 带 total
//   { type: 'feverShot', left } / { type: 'reelStop', reel, value } / { type: 'slotStart', left }
//   { type: 'slotResult', values, sum, triple, total }
//   { type: 'guard', on }
//   { type: 'cleared' }                                    积分达到过关目标（只发一次）
import { Wheel } from './wheel.js';
import { BallLottery } from './ballLottery.js';
import { Slot } from './slot.js';
import { splitReward } from './prize.js';

const SOURCES = ['player', 'fever', 'bonus'];
// 红 / 蓝特殊状态的奖励发成什么（wheelCfg.red.payAs / blue.payAs 没写时用这个）：'points' 积分 | 'coins' 硬币
const PAY_AS = { red: 'points', blue: 'coins' };

export class Rules {
  // level: 关卡配置（用 rules.startCoins / goal / dropCooldown）；cfg: 显示器 + 奖励配置（levels/level1.wheel.js）
  constructor(level, cfg, sim, rng = Math.random) {
    this.level = level;
    this.cfg = cfg;
    this.sim = sim;
    this.rng = rng;
    // 抽奖机：第一关是显示器上的虚拟转盘；有转盘塔的关卡（sim.roulette）是实体的，球真的在盘上滚。
    // 两者接口一样（enqueue / update / events / busy / pending / mode / superBlend），下面统一叫 wheel
    // 第三关起，关卡的扩展（sim.ext）可以提供自己的抽奖机（继承 lotteryBase.js 的 LotteryBase）
    const custom = sim.ext && sim.ext.createLottery ? sim.ext.createLottery(cfg, rng) : null;
    this.wheel = custom || (sim.roulette ? new BallLottery(sim.roulette, cfg) : new Wheel(cfg, rng));
    this.slot = new Slot(cfg.blue, rng);

    this.balance = level.rules.startCoins;
    this.score = 0; // 积分：达到 level.rules.goal 过关
    this.won = 0; // 累计赢到的硬币（前沿掉币 + 直接入账的奖励），只做统计
    this.dropped = 0;
    this.cleared = false;
    this.balls = { red: 0, blue: 0 }; // 已经从出币口收集到、还没用掉的小球

    this.mode = 'wheel';
    this.phase = '';
    this.phaseT = 0; // 当前阶段已经过的时间
    this.specialQueue = []; // 等着进场的特殊状态 { color, spend }
    this._reserved = { red: 0, blue: 0 }; // 已经排进 specialQueue、还没扣掉的小球数

    this.payoutPending = 0; // 还没从出币口出来的奖励硬币
    this._payoutAt = 0;
    this._blockedT = 0;
    this.pendingBalls = []; // 延时掉下来的奖励小球 { at, color }

    // 红色狂热
    this.fever = { shots: cfg.red.shots, shotsLeft: 0, hits: 0, total: 0, nextAt: 0, doneAt: null };
    this.guardUntil = 0; // 狂热结束后护栏降下的时刻（0 = 没有在倒计时）
    // 蓝色老虎机
    this.slotLeft = 0; // 还剩几次没转
    this.slotTotal = 0;
    this._slotForce = null;

    // 出币口
    this._wantPlayer = false;
    this.nextDropAt = 0;
    this._outletAt = 0;
    this._served = { player: -1, fever: -1, bonus: -1 };
    this._serial = 0;

    this.lastActivity = sim.time;
    this.events = [];
    // 显示器上的横幅：serial 变了就换一条。style: normal | super | red | blue
    this.notice = { serial: 0, text: '', style: 'normal', dur: 0 };

    // 统计（economy.mjs 用）
    this.stats = {
      baskets: { spin: 0, fever: 0, none: 0 },
      results: { normal: (cfg.normal || []).map(() => 0), super: (cfg.super || []).map(() => 0) },
      granted: { wheel: 0, super: 0, red: 0, blue: 0, debug: 0 }, // 各来源记下的奖励硬币数
      scored: { win: 0, wheel: 0, super: 0, red: 0, blue: 0, debug: 0 }, // 各来源加的积分
      bonusOut: 0, // 实际从出币口出来的奖励硬币
      specials: { super: 0, red: 0, blue: 0 },
      ballsGranted: { red: 0, blue: 0 },
      ballsWon: { red: 0, blue: 0 },
      feverShots: 0,
      credited: 0, // 直接入账的奖励硬币
      feverHits: 0,
      slotSpins: 0,
      slotTriples: 0,
      lost: 0,
    };
  }

  // ---------- 对外 ----------

  // 玩家想投一枚。只是登记，真正出币在 step() 里和奖励出币一起排队（最多等一两个 outlet.gap）。
  // 返回 false = 这次按键不算（没币、还在冷却、上一枚还没出去）
  playerDrop() {
    if (this.balance <= 0 || this._wantPlayer || this.sim.time < this.nextDropAt) return false;
    this._wantPlayer = true;
    return true;
  }

  // 走一个物理步
  step() {
    const sim = this.sim;
    this._outlet();
    while (this.pendingBalls.length && this.pendingBalls[0].at <= sim.time) {
      const b = this.pendingBalls.shift();
      sim.spawnBall(b.color, 'shelf');
      this.events.push({ type: 'ballReward', color: b.color });
    }
    if (this.guardUntil && sim.time >= this.guardUntil && this.mode !== 'red') {
      this.guardUntil = 0;
      sim.setGuards(false);
      this.events.push({ type: 'guard', on: false });
    }

    sim.step();

    this._simEvents();
    this._special(sim.dt);
    // 虚拟转盘占着显示器，特殊状态期间不转；实体转盘不占显示器，球在塔里照常滚、照常发奖
    if (this.mode === 'wheel' || this.wheel.physical) {
      this.wheel.update(sim.dt);
      this._wheelEvents();
    }
    this._checkCleared(); // 积分够了就过关（这一步里所有来源的积分都加完之后再看）
    // 转盘没转完 / 奖励没出完 / 特殊状态进行中，都算「有动静」，不能判硬币用完
    if (this.busy) this.lastActivity = sim.time;
  }

  // 还有没有没结算完的东西
  get busy() {
    return (
      this.wheel.busy ||
      this.payoutPending > 0 ||
      this.pendingBalls.length > 0 ||
      this.mode !== 'wheel' ||
      this.specialQueue.length > 0 ||
      this._wantPlayer
    );
  }

  // 硬币用完了：没币、没有任何没结算完的东西，而且已经 overDelay 秒没有硬币掉出来
  get broke() {
    return this.balance <= 0 && !this.busy && this.sim.time - this.lastActivity >= this.cfg.overDelay;
  }

  // 给机身灯光用（view.js 读它）：0 普通 → 1 超级转盘
  get superBlend() {
    return this.wheel.superBlend;
  }

  // 当前的主题色：'normal' | 'super' | 'red' | 'blue'。显示器自己按 mode 换画面；
  // 这个是留给机身灯光用的（view.js 目前只认 superBlend，红 / 蓝状态下机身灯光还不会变色）
  get theme() {
    if (this.mode !== 'wheel') return this.mode;
    return this.wheel.mode === 'super' || this.wheel.state === 'superIntro' ? 'super' : 'normal';
  }

  // 当前特殊状态的名字（没有就是 null）
  get special() {
    if (this.mode === 'red') return this.cfg.red.name;
    if (this.mode === 'blue') return this.cfg.blue.name;
    if (this.wheel.mode === 'super' || this.wheel.state === 'superIntro') return this.cfg.superName || '超级转盘';
    return null;
  }

  // 护栏还剩多少秒（狂热进行中是估计值：出币口要和别人轮流，实际只会更长）
  get guardLeft() {
    const t = this.sim.time;
    if (this.mode !== 'red') return this.guardUntil ? Math.max(0, this.guardUntil - t) : 0;
    const c = this.cfg.red;
    const f = this.fever;
    let left = c.guardExtra;
    if (this.phase === 'intro') left += c.intro - this.phaseT + c.shots * c.gap + c.tail + c.outro;
    else if (this.phase === 'run') left += f.shotsLeft * c.gap + c.tail - (f.doneAt == null ? 0 : t - f.doneAt) + c.outro;
    else left += c.outro - this.phaseT;
    return Math.max(0, left);
  }

  // 给界面的状态（ui.renderHud 的参数）
  hud() {
    const sp = this.special;
    return {
      balance: this.balance,
      score: this.score,
      won: this.won,
      goal: this.level.rules.goal,
      guardLeft: this.guardLeft,
      spinsPending: this.wheel.pending,
      balls: this.balls,
      ballGoal: this.cfg.ballGoal,
      special: sp,
      // 狂热 = 剩余免费连射数；老虎机 = 剩余次数；超级转盘没有
      specialLeft: this.mode === 'red' ? this.fever.shotsLeft : this.mode === 'blue' ? this.slotLeft : undefined,
      payoutPending: this.payoutPending,
    };
  }

  // ---------- 调试入口（main.js 的 __game.debugXxx 转到这里）----------

  debugSpin(mode = 'normal', index = null) {
    this.wheel.enqueue({ mode: mode === 'super' ? 'super' : 'normal', force: index });
    return this.wheel.pending;
  }

  // 直接排一次特殊状态（不动小球计数）。蓝色可以用 force 指定三个转轮停在第几格，例如 [5, 5, 5]
  debugSpecial(color, force = null) {
    if (color !== 'red' && color !== 'blue') return this.specialQueue.length;
    this.specialQueue.push({ color, spend: false, force });
    return this.specialQueue.length;
  }

  // 直接加小球计数（和小球从出币口掉出来一样，凑齐就进特殊状态）
  debugBalls(color, n = 1) {
    for (let i = 0; i < n; i++) this._collectBall(color);
    return { ...this.balls };
  }

  // 作弊：把一种颜色的小球补到正好集齐（马上排一次特殊状态）
  debugFillBalls(color) {
    if (color !== 'red' && color !== 'blue') return { ...this.balls };
    const need = this.cfg.ballGoal - (this.balls[color] - this._reserved[color]);
    return this.debugBalls(color, Math.max(1, need));
  }

  // 直接发一笔奖励硬币。pour = true：不管多少都从出币口出（测试用）；否则和正常奖励一样，大额直接入账
  debugPay(n, pour = false) {
    this._pay(n, 'debug', pour);
    return this.payoutPending;
  }

  // 直接加分（测试用）
  debugScore(n) {
    this._addScore(n, 'debug');
    return this.score;
  }

  // ---------- 出币口 ----------

  _outlet() {
    const sim = this.sim;
    const t = sim.time;
    if (t < this._outletAt) return;
    const o = this.cfg.outlet;

    let bonusReady = this.payoutPending > 0 && t >= this._payoutAt;
    if (bonusReady && sim.coins.length >= o.maxCoins) {
      // 场上太满：先等等。等了 5 秒还是满的（台面完全不动了）就照出，免得卡死
      this._blockedT += sim.dt;
      if (this._blockedT < 5) bonusReady = false;
    }
    const ready = {
      player: this._wantPlayer,
      fever: this.mode === 'red' && this.phase === 'run' && this.fever.shotsLeft > 0 && t >= this.fever.nextAt,
      bonus: bonusReady,
    };
    // 同时在等的几方里，最久没出过的先出
    let who = null;
    for (const s of SOURCES) if (ready[s] && (who === null || this._served[s] < this._served[who])) who = s;
    if (!who) return;

    const coin = sim.dropCoin();
    if (!coin) return; // 出口被占：下一步再试
    coin.src = who;
    this._served[who] = ++this._serial;
    this._outletAt = t + o.gap;
    this.lastActivity = t;

    let left;
    if (who === 'player') {
      this._wantPlayer = false;
      this.balance--;
      this.dropped++;
      this.nextDropAt = t + this.level.rules.dropCooldown;
      left = this.balance;
    } else if (who === 'fever') {
      const f = this.fever;
      f.shotsLeft--;
      f.nextAt = t + this.cfg.red.gap;
      if (f.shotsLeft === 0) f.doneAt = t;
      this.stats.feverShots++;
      left = f.shotsLeft;
      this.events.push({ type: 'feverShot', left });
    } else {
      this.payoutPending--;
      this._payoutAt = t + this._payoutGap();
      this._blockedT = 0;
      this.stats.bonusOut++;
      left = this.payoutPending;
    }
    this.events.push({ type: 'drop', who, coin, left });
  }

  // 奖励出币的间隔：欠得越多出得越快
  _payoutGap() {
    const p = this.cfg.payout;
    const n = this.payoutPending;
    const u = Math.min(1, Math.max(0, (n - p.slowBelow) / Math.max(1, p.fastFrom - p.slowBelow)));
    return Math.max(this.cfg.outlet.gap, p.gapSlow + (p.gapFast - p.gapSlow) * u);
  }

  // 发一笔硬币奖励。小额从出币口出；大额（或者超级奖）直接加到玩家手里，见文件头的说明
  _pay(n, source, pour = false) {
    if (!(n > 0)) return;
    const p = this.cfg.payout;
    this.stats.granted[source] += n;
    if (!pour && (source === 'super' || n >= p.creditFrom)) {
      this.balance += n;
      this.won += n;
      this.stats.credited += n;
      this.lastActivity = this.sim.time;
      this.events.push({ type: 'payout', n, source, big: true, credit: true });
      return;
    }
    if (this.payoutPending === 0) this._payoutAt = this.sim.time + p.delay;
    this.payoutPending += n;
    this.events.push({ type: 'payout', n, source, big: n >= p.bigFrom, credit: false });
  }

  // 红 / 蓝特殊状态的奖励发成什么：'points' | 'coins'
  payAs(color) {
    return (this.cfg[color] && this.cfg[color].payAs) || PAY_AS[color];
  }

  // 奖励单位的字（提示文字用）：积分「分」，硬币「枚」
  unit(color) {
    return this.payAs(color) === 'points' ? '分' : '枚';
  }

  // 按 red / blue 的 payAs 发一笔特殊状态的奖励
  _paySpecial(n, color, pos) {
    if (this.payAs(color) === 'points') this._addScore(n, color, pos);
    else this._pay(n, color);
  }

  // 加积分。pos 是得分处的世界坐标（可以不给），表现层在那里飘字
  _addScore(n, source, pos = {}) {
    if (!(n > 0)) return;
    this.score += n;
    this.stats.scored[source] = (this.stats.scored[source] || 0) + n;
    this.lastActivity = this.sim.time;
    this.events.push({ type: 'score', n, source, total: this.score, x: pos.x, y: pos.y, z: pos.z });
  }

  _notice(text, style, dur) {
    const n = this.notice;
    n.serial++;
    n.text = text;
    n.style = style;
    n.dur = dur;
  }

  // ---------- 物理事件 ----------

  _simEvents() {
    const sim = this.sim;
    for (const e of sim.events) {
      if (e.type === 'basket') {
        const src = e.coin.src;
        let effect = 'none';
        let pay = 0;
        // 进筐的硬币不管是谁的都算（玩家投的、奖励出的、狂热连射的；有些关卡的「筐」在出币口边上，接的是台面上被推下来的硬币）
        {
          if (this.mode === 'red') {
            // 狂热：不转盘，直接发奖（默认是积分，见 red.payAs）
            effect = 'fever';
            pay = this.cfg.red.perBasket;
            const f = this.fever;
            f.hits++;
            f.total += pay;
            this.stats.feverHits++;
            this._paySpecial(pay, 'red', e);
            this._notice(`进筐！+${pay}${this.unit('red')}`, 'red', 1.0);
          } else {
            effect = 'spin';
            this.wheel.enqueue();
          }
        }
        this.stats.baskets[effect]++;
        this.events.push({ type: 'basket', effect, pay, coin: e.coin, x: e.x, y: e.y, z: e.z });
      } else if (e.type === 'win') {
        this.lastActivity = sim.time;
        if (e.coin.kind === 'ball') {
          const color = e.coin.type;
          this.stats.ballsWon[color]++;
          const ready = this._collectBall(color);
          this.events.push({ type: 'ball', color, count: this.balls[color], ready, x: e.x, y: e.y, z: e.z });
        } else {
          const v = e.coin.value;
          this.balance += v;
          this.won += v;
          this.events.push({ type: 'win', coin: e.coin, value: v, x: e.x, y: e.y, z: e.z });
          this._addScore(1, 'win', e); // 前沿每掉下来一枚 +1 分
        }
      } else if (e.type === 'lost') {
        this.stats.lost++;
        this.events.push({ type: 'lost', coin: e.coin, x: e.x, y: e.y, z: e.z });
      }
    }
    sim.events.length = 0;
  }

  // 积分达到过关目标：发一次 cleared
  _checkCleared() {
    if (!this.cleared && this.score >= this.level.rules.goal) {
      this.cleared = true;
      this.events.push({ type: 'cleared' });
    }
  }

  // 收集到一个小球。凑齐 ballGoal 个就排一次特殊状态（进场时才扣掉），返回是否正好凑齐
  _collectBall(color) {
    this.balls[color]++;
    if (this.balls[color] - this._reserved[color] < this.cfg.ballGoal) return false;
    this._reserved[color] += this.cfg.ballGoal;
    this.specialQueue.push({ color, spend: true, force: null });
    return true;
  }

  // ---------- 转盘 ----------

  _wheelEvents() {
    const wheel = this.wheel;
    for (const e of wheel.events) {
      if (e.type === 'tick') {
        this.events.push({ type: 'tick', kind: 'wheel' });
      } else if (e.type === 'feed') {
        this.events.push({ type: 'ballFeed' }); // 实体转盘：一个球进了塔顶的螺旋管
      } else if (e.type === 'start') {
        this.events.push({ type: 'spinStart', mode: e.mode });
      } else if (e.type === 'mode') {
        if (e.mode === 'super') this.stats.specials.super++;
        this.events.push({ type: 'wheelMode', mode: e.mode });
      } else if (e.type === 'result') {
        const r = e.seg.reward;
        const tally = this.stats.results[e.mode];
        if (tally && e.index >= 0 && e.index < tally.length) tally[e.index]++;
        const sup = e.mode === 'super';
        if (r.super) {
          // 这一格本身不发东西，转盘的状态机会自动接着转超级转盘
          this._notice(e.seg.label, 'super', e.show);
        } else {
          // 没写 points 就拆成一半积分一半硬币（见 prize.js）：积分立刻加，硬币照旧发（小额出币口出、大额直接入账）
          const { points, coins } = splitReward(r);
          if (points) this._addScore(points, sup ? 'super' : 'wheel', e);
          if (coins) this._pay(coins, sup ? 'super' : 'wheel');
          if (r.ball) {
            this.stats.ballsGranted[r.ball]++;
            this.pendingBalls.push({ at: this.sim.time + this.cfg.ballDelay, color: r.ball });
          }
          this._notice(e.seg.label, sup ? 'super' : r.ball || 'normal', e.show);
        }
        // 实体转盘的结果带着洞口的世界坐标（x / y / z），虚拟转盘没有
        this.events.push({ type: 'result', mode: e.mode, index: e.index, seg: e.seg, x: e.x, y: e.y, z: e.z });
      }
    }
    wheel.events.length = 0;
  }

  // ---------- 特殊状态 ----------

  _special(dt) {
    if (this.mode !== 'wheel') {
      this.phaseT += dt;
      if (this.mode === 'red') this._updateRed();
      else this._updateBlue(dt);
    }
    // 等转盘空下来（不在转、不在超级模式）再进场。排着队的特殊状态比排着队的转盘次数优先：
    // 上一个特殊状态刚结束的这一步也要查，免得被转盘抢先开转
    if (this.mode === 'wheel' && this.specialQueue.length && this.wheel.screenFree) {
      this._startSpecial(this.specialQueue.shift());
    }
  }

  _phase(phase) {
    this.phase = phase;
    this.phaseT = 0;
  }

  _startSpecial({ color, spend, force }) {
    if (spend) {
      this.balls[color] -= this.cfg.ballGoal;
      this._reserved[color] -= this.cfg.ballGoal;
    }
    const c = this.cfg[color];
    this.mode = color;
    this._phase('intro');
    this.stats.specials[color]++;
    this._notice(`${c.name}！`, color, c.intro);
    if (color === 'red') {
      this.fever = { shots: c.shots, shotsLeft: c.shots, hits: 0, total: 0, nextAt: 0, doneAt: null };
      this.guardUntil = 0;
      this.sim.setGuards(true);
      this.events.push({ type: 'guard', on: true });
    } else {
      this.slotLeft = c.spins;
      this.slotTotal = 0;
      this._slotForce = force;
    }
    this.events.push({ type: 'special', name: color, phase: 'start' });
  }

  _endSpecial(total) {
    const name = this.mode;
    if (name === 'red') this.guardUntil = this.sim.time + this.cfg.red.guardExtra;
    this.mode = 'wheel';
    this._phase('');
    this.events.push({ type: 'special', name, phase: 'end', total });
  }

  _updateRed() {
    const c = this.cfg.red;
    const f = this.fever;
    if (this.phase === 'intro') {
      if (this.phaseT < c.intro) return;
      this._phase('run');
      f.nextAt = this.sim.time;
      this.events.push({ type: 'special', name: 'red', phase: 'run' });
    } else if (this.phase === 'run') {
      // 连射打完，再等最后一枚走完钉板
      if (f.shotsLeft > 0 || this.sim.time - f.doneAt < c.tail) return;
      this._phase('outro');
      this._notice(f.total > 0 ? `狂热结束 共 +${f.total}${this.unit('red')}` : '狂热结束', 'red', c.outro);
      this.events.push({ type: 'special', name: 'red', phase: 'summary', total: f.total });
    } else if (this.phaseT >= c.outro) {
      this._endSpecial(f.total);
    }
  }

  _updateBlue(dt) {
    const c = this.cfg.blue;
    const slot = this.slot;
    if (this.phase === 'intro') {
      if (this.phaseT < c.intro) return;
      this._phase('run');
      this.events.push({ type: 'special', name: 'blue', phase: 'run' });
      this._slotStart();
    } else if (this.phase === 'run') {
      slot.update(dt);
      for (const e of slot.events) {
        if (e.type === 'tick') {
          this.events.push({ type: 'tick', kind: 'reel' });
        } else if (e.type === 'reelStop') {
          this.events.push({ type: 'reelStop', reel: e.reel, value: e.value });
        } else if (e.type === 'result') {
          // 三个数字的和就是奖励（默认是硬币，见 blue.payAs）；三个一样再乘 tripleMult
          const total = e.sum * (e.triple ? c.tripleMult : 1);
          const u = this.unit('blue');
          this.slotTotal += total;
          if (e.triple) this.stats.slotTriples++;
          this._paySpecial(total, 'blue');
          this._notice(e.triple ? `三连！${e.sum}×${c.tripleMult} = ${total} ${u}` : `合计 ${total} ${u}`, 'blue', c.show);
          this.events.push({ type: 'slotResult', values: e.values, sum: e.sum, triple: e.triple, total });
        }
      }
      slot.events.length = 0;
      if (slot.state !== 'idle') return;
      if (this.slotLeft > 0) {
        this._slotStart();
      } else {
        this._phase('outro');
        this._notice(`老虎机结束 共 ${this.slotTotal} ${this.unit('blue')}`, 'blue', c.outro);
        this.events.push({ type: 'special', name: 'blue', phase: 'summary', total: this.slotTotal });
      }
    } else if (this.phaseT >= c.outro) {
      this._endSpecial(this.slotTotal);
    }
  }

  _slotStart() {
    this.slotLeft--;
    this.stats.slotSpins++;
    this.slot.start(this._slotForce);
    this._slotForce = null; // 调试指定的结果只管第一次
    this.events.push({ type: 'slotStart', left: this.slotLeft });
  }
}
