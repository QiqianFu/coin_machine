// 终极大奖「金库大奖 VAULT JACKPOT」的规则状态机（五关共用）。由 rules.js 驱动，不依赖 DOM 和 three，能在 Node 里跑。
// 物理侧的玻璃金库在 machines/common/vault.js（sim.vault），画面在 machines/common/finaleView.js。
//
// 进度：三盏灯（lamps.red / blue / gold）。红球、蓝球（第四关是黑球，规则里还是 'blue'）、金球各被推下前沿至少一次，
//   点亮对应的灯；三盏全亮 → 排一次终极大奖，三盏灯熄灭重新攒（飘台上庆祝 celebrate 秒，期间显示全亮）。
//   和「集齐 3 个同色球进特殊模式」互不影响：推下去的红 / 蓝球照样算进那边的计数。
// 另一个触发：超级阶段抽中最大的格子（cfg.onSuper = 'jackpot'：结果是 super 模式、格子带 jackpot、而且真的发奖，
//   reward.super 那种「进下一阶段」的格子不算；格子写了 finale: true / false 的按它的来）。onSuper = false 关掉。
//
// 一次终极大奖（phase）：
//   ''       空闲。排着队（queued > 0）时，等红 / 蓝特殊模式、超级阶段、显示器上的转盘都空下来再开始
//   'intro'  老虎机登场（从上方降下来），全场熄灯
//   'spin'   三个转轴一起转，从左到右依次停。每个转轴停在哪格是在它**开始减速的那一刻**用 RNG 抽的
//            （真老虎机也是这样），减速曲线按「正好停在抽中的那格」算，所以画面上停在哪就是哪。
//            前两个停下来一样 → 「听牌」（reach）：第三个放慢多转 reachExtra 秒，画面上鼓点、灯光脉动
//   'result' 按三个符号查 outcomes：金库倒出多少（pour：柜里硬币数的比例）、「金库时间」的积分倍率（mult）和时长（time）
//   'pour'   金库开闸，硬币沿出币管物理地流到台面上；倍率从这时开始算（时长 = time + 倒币要的大约时间）
//   'outro'  老虎机退场，灯光恢复
// 「金库时间」：推板前沿每掉一枚硬币的积分 ×mult（rules 的 'win' 读 finale.mult）。
//
// 事件（推进 rules.events）：
//   { type: 'lamp', color, lamps, complete }                  点亮了一盏灯；complete = 三盏全亮、排了一次
//   { type: 'finale', phase: 'queued', why: 'lamps' | 'super' | 'debug', queued }
//   { type: 'finale', phase: 'start' | 'spin' | 'reach' | 'pour' | 'end' }
//   { type: 'finale', phase: 'reelStop', reel, symbol }
//   { type: 'finale', phase: 'result', outcome, symbols, n }   n = 要倒出的硬币数
//   { type: 'vaultTime', mult, left } / { type: 'vaultTimeEnd' }

const mod = (a, n) => ((a % n) + n) % n;

export const FINALE_DEFAULTS = {
  name: '金库大奖',
  en: 'VAULT JACKPOT',
  goldPoints: 20, // 金球推下前沿给的积分
  onSuper: 'jackpot', // 超级阶段抽中最大格也排一次；false 关掉
  celebrate: 2.5, // 三盏全亮后飘台上庆祝多久（之后熄灯重新攒）

  intro: 2.4, // 老虎机登场
  firstStop: 1.5, // 开转后多久第一个转轴开始减速
  stopGap: 0.45, // 一个转轴停稳后，下一个隔多久开始减速
  reelSpeed: 16, // 转轴转速（格/秒）
  decel: 0.55, // 减速的最短时长（秒）；抽中的格子越远减速越长
  reachExtra: 2.4, // 听牌：第三个转轴放慢多转这么久
  reachSpeed: 6, // 听牌时的转速
  result: 2.8, // 结果展示
  pourMax: 30, // 倒币最多等这么久（兜底）
  outro: 1.8, // 老虎机退场

  // 符号：id、画在转轴上的字、颜色
  symbols: [
    { id: 'seven', text: '7', color: '#ff3048' },
    { id: 'vault', text: '金库', color: '#ffd23a' },
    { id: 'coin', text: '币', color: '#ffb020' },
    { id: 'star', text: '★', color: '#40c8ff' },
    { id: 'bell', text: '铃', color: '#7dff6a' },
  ],
  // 转轴带（三个转轴用同一条，等概率停在任意一格）：7 占 1/10，金库 2/10，币 3/10，★ 2/10，铃 2/10
  strip: ['seven', 'coin', 'star', 'vault', 'coin', 'bell', 'star', 'coin', 'vault', 'bell'],
  // 结果表，从上往下第一条对得上的算：match 是三个一样的符号 id，'pair' = 有两个一样，'none' = 都不一样
  // pour：倒出柜里硬币的比例；mult：金库时间的积分倍率；time：金库时间（秒，另加倒币的时间）
  outcomes: [
    { match: 'seven', pour: 1, mult: 5, time: 25, label: '777！金库全开 积分 ×5' },
    { match: 'vault', pour: 1, mult: 3, time: 22, label: '三个金库！全部倒出 积分 ×3' },
    { match: 'coin', pour: 2 / 3, mult: 3, time: 18, label: '三个金币！倒出 2/3 积分 ×3' },
    { match: 'star', pour: 2 / 3, mult: 2, time: 16, label: '三颗星！倒出 2/3 积分 ×2' },
    { match: 'bell', pour: 2 / 3, mult: 2, time: 16, label: '三个铃！倒出 2/3 积分 ×2' },
    { match: 'pair', pour: 1 / 3, mult: 2, time: 12, label: '对子！倒出 1/3 积分 ×2' },
    { match: 'none', pour: 1 / 3, mult: 2, time: 8, label: '倒出 1/3 积分 ×2' },
  ],
};

// 关卡的 finale 段（levelN.js）里可以写 rules: { ... } 覆盖上面任意一项
export function finaleRulesCfg(levelCfg) {
  const f = (levelCfg && levelCfg.finale) || {};
  return { ...FINALE_DEFAULTS, ...(f.rules || {}), ...(f.onSuper !== undefined ? { onSuper: f.onSuper } : {}) };
}

export class Finale {
  constructor(rules) {
    this.rules = rules;
    this.c = finaleRulesCfg(rules.level);
    this.rng = rules.rng;
    this.lamps = { red: false, blue: false, gold: false };
    this.celebrateUntil = -1; // 三盏全亮的庆祝演出到这个时刻（飘台 / HUD 这时显示全亮）
    this.queued = 0;
    this.phase = '';
    this.phaseT = 0;
    this.count = 0; // 一共开过几次
    const n = this.c.strip.length;
    this.reels = [0, 1, 2].map((i) => ({ pos: i * 3 + 1, speed: 0, state: 'idle', p0: 0, p1: 0, v0: 0, dur: 0, t: 0, index: -1 }));
    this._n = n;
    this.reach = false;
    this.outcome = null; // 最近一次的结果（outcomes 里的一条）
    this.symbolsOut = null;
    this.pourN = 0;
    this.mult = 1; // 当前的积分倍率（金库时间外是 1）
    this.multUntil = 0;
    this.multTotal = 0; // 这一段金库时间的总时长（HUD 画进度用）
    this._stopNext = 0; // 下一个要开始减速的转轴
    this._stopAt = 0;
    this._force = null;
  }

  get sim() {
    return this.rules.sim;
  }

  get active() {
    return this.phase !== '';
  }

  get busy() {
    return this.queued > 0 || this.phase !== '' || !!(this.sim.vault && this.sim.vault.busy);
  }

  // 庆祝期间显示全亮
  get shownLamps() {
    if (this.sim.time < this.celebrateUntil) return { red: true, blue: true, gold: true };
    return this.lamps;
  }

  get celebrating() {
    return this.sim.time < this.celebrateUntil;
  }

  // 金库时间剩余秒数
  get multLeft() {
    return this.mult > 1 ? Math.max(0, this.multUntil - this.sim.time) : 0;
  }

  symbolAt(pos) {
    return this.c.strip[mod(Math.round(pos), this._n)];
  }

  // ---------- 触发 ----------

  // 某种球被推下前沿
  light(color) {
    if (!(color in this.lamps)) return;
    const was = this.lamps[color];
    this.lamps[color] = true;
    const complete = this.lamps.red && this.lamps.blue && this.lamps.gold;
    if (!was || complete) this.rules.events.push({ type: 'lamp', color, lamps: { ...this.lamps }, complete });
    if (complete) {
      this.lamps = { red: false, blue: false, gold: false };
      this.celebrateUntil = this.sim.time + this.c.celebrate;
      this.enqueue('lamps');
    }
  }

  // 抽奖结果：超级阶段的最大格也排一次
  onResult(mode, seg) {
    if (!seg || !this.c.onSuper) return false;
    let hit;
    if (seg.finale !== undefined) hit = !!seg.finale;
    else hit = this.c.onSuper === 'jackpot' && mode === 'super' && !!seg.jackpot && !(seg.reward && seg.reward.super);
    if (hit) this.enqueue('super');
    return hit;
  }

  enqueue(why = 'debug', force = null) {
    this.queued++;
    if (force) this._force = force;
    this.rules.stats.finales.queued++;
    this.rules.events.push({ type: 'finale', phase: 'queued', why, queued: this.queued });
  }

  // 能不能开始：红 / 蓝特殊模式、排着队的特殊模式、超级阶段、显示器上正在转的转盘都空下来
  _canStart() {
    const r = this.rules;
    const w = r.wheel;
    if (r.mode !== 'wheel' || r.specialQueue.length) return false;
    if (w.mode === 'super' || w.superBlend > 0.05) return false;
    if (!w.physical && w.state !== 'idle') return false;
    return true;
  }

  // ---------- 每步 ----------

  step(dt) {
    const sim = this.sim;
    // 金库时间
    if (this.mult > 1 && sim.time >= this.multUntil) {
      this.mult = 1;
      this.rules.events.push({ type: 'vaultTimeEnd' });
    }
    if (!this.phase) {
      if (this.queued > 0 && this._canStart()) this._start();
      return;
    }
    this.phaseT += dt;
    const c = this.c;
    switch (this.phase) {
      case 'intro':
        if (this.phaseT >= c.intro) this._spin();
        break;
      case 'spin':
        this._stepReels(dt);
        break;
      case 'result':
        this._stepReels(dt);
        if (this.phaseT >= c.result) this._pour();
        break;
      case 'pour': {
        const v = sim.vault;
        const done = !v || !v.pouring || this.phaseT >= c.pourMax;
        if (done && this.phaseT >= 1.2) this._enter('outro');
        break;
      }
      case 'outro':
        if (this.phaseT >= c.outro) {
          this.phase = '';
          this.phaseT = 0;
          this.rules.events.push({ type: 'finale', phase: 'end' });
        }
        break;
    }
  }

  _enter(phase) {
    this.phase = phase;
    this.phaseT = 0;
    if (phase === 'outro') this.rules.events.push({ type: 'finale', phase: 'outro' });
  }

  _start() {
    this.queued--;
    this.count++;
    this.rules.stats.finales.started++;
    this._enter('intro');
    this.reach = false;
    this.outcome = null;
    this.symbolsOut = null;
    this.rules._notice(`${this.c.name}！`, 'super', this.c.intro);
    this.rules.events.push({ type: 'finale', phase: 'start' });
  }

  _spin() {
    this._enter('spin');
    for (const r of this.reels) {
      r.state = 'spin';
      r.speed = this.c.reelSpeed;
      r.index = -1;
    }
    this._stopNext = 0;
    this._stopAt = this.c.firstStop;
    this.rules.events.push({ type: 'finale', phase: 'spin' });
  }

  _stepReels(dt) {
    const c = this.c;
    const n = this._n;
    for (let i = 0; i < 3; i++) {
      const r = this.reels[i];
      if (r.state === 'spin' || r.state === 'reach') {
        // 听牌时慢下来（平滑过渡到 reachSpeed）
        const want = r.state === 'reach' ? c.reachSpeed : c.reelSpeed;
        r.speed += (want - r.speed) * Math.min(1, dt * 3);
        r.pos += r.speed * dt;
      } else if (r.state === 'stopping') {
        r.t += dt;
        const u = Math.min(1, r.t / r.dur);
        r.pos = r.p0 + (r.p1 - r.p0) * (1 - Math.pow(1 - u, 3)); // 三次缓出：起始速度正好是减速前的转速
        if (u >= 1) {
          r.pos = r.p1;
          r.state = 'stopped';
          r.speed = 0;
          const sym = this.symbolAt(r.pos);
          this.rules.events.push({ type: 'finale', phase: 'reelStop', reel: i, symbol: sym });
          this._afterStop(i);
        }
      }
    }
    // 轮到下一个转轴开始减速
    if (this.phase === 'spin' && this._stopNext < 3 && this.phaseT >= this._stopAt) {
      const i = this._stopNext;
      const r = this.reels[i];
      if (r.state === 'spin' || r.state === 'reach') {
        // 现在才抽它停在哪一格（真老虎机也是转轴停下的时候才定）
        let k = Math.min(n - 1, Math.floor(this.rng() * n));
        if (this._force && this._force[i] != null) k = mod(this._force[i], n);
        const v = Math.max(1, r.speed);
        const minD = (v * c.decel) / 3; // 三次缓出走过的距离 = 初速 × 时长 / 3
        let p1 = Math.ceil(r.pos + minD);
        p1 += mod(k - p1, n);
        r.p0 = r.pos;
        r.p1 = p1;
        r.dur = (3 * (p1 - r.pos)) / v;
        r.t = 0;
        r.state = 'stopping';
        r.index = k;
        this._stopNext++;
        this._stopAt = Infinity; // 等它停稳再排下一个
      }
    }
  }

  _afterStop(i) {
    const c = this.c;
    if (i === 0) {
      this._stopAt = this.phaseT + c.stopGap;
    } else if (i === 1) {
      const a = this.symbolAt(this.reels[0].pos);
      const b = this.symbolAt(this.reels[1].pos);
      this._stopAt = this.phaseT + c.stopGap;
      if (a === b) {
        // 听牌：第三个转轴放慢、多转一会儿
        this.reach = true;
        this.reels[2].state = 'reach';
        this._stopAt += c.reachExtra;
        this.rules.stats.finales.reach++;
        this.rules.events.push({ type: 'finale', phase: 'reach', symbol: a });
      }
    } else {
      this._result();
    }
  }

  _result() {
    const syms = this.reels.map((r) => this.symbolAt(r.pos));
    this._force = null;
    const triple = syms[0] === syms[1] && syms[1] === syms[2];
    const pair = !triple && (syms[0] === syms[1] || syms[1] === syms[2] || syms[0] === syms[2]);
    const key = triple ? syms[0] : pair ? 'pair' : 'none';
    const list = this.c.outcomes;
    const oc = list.find((o) => o.match === key) || list.find((o) => o.match === (triple ? 'pair' : 'none')) || list[list.length - 1];
    this.outcome = oc;
    this.symbolsOut = syms;
    const v = this.sim.vault;
    const have = v ? v.count : 0;
    this.pourN = Math.min(have, Math.round(have * oc.pour));
    this._enter('result');
    this.rules.stats.finales.results[key] = (this.rules.stats.finales.results[key] || 0) + 1;
    this.rules._notice(oc.label, 'super', this.c.result);
    this.rules.events.push({ type: 'finale', phase: 'result', outcome: oc, symbols: syms, n: this.pourN, key });
  }

  _pour() {
    const sim = this.sim;
    const oc = this.outcome;
    const v = sim.vault;
    const n = v ? v.open(this.pourN) : 0;
    this.pourN = n;
    this.rules.stats.finales.poured += n;
    // 金库时间：倍率从开闸算起，时长另加倒币大约要的时间（每秒约 8 枚）
    const dur = oc.time + n / 8;
    this.mult = Math.max(this.mult > 1 && this.multUntil > sim.time ? this.mult : 1, oc.mult);
    this.multUntil = sim.time + dur;
    this.multTotal = dur;
    this._enter('pour');
    this.rules.events.push({ type: 'finale', phase: 'pour', n });
    this.rules.events.push({ type: 'vaultTime', mult: this.mult, left: dur });
  }
}
