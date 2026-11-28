// 第六关的抽奖机：烟花火箭打奖品气球（物理在 rocket.js 的 RocketRange）。继承 LotteryBase（接口见 src/lotteryBase.js），不依赖渲染。
//
// 规则层每次进筐（硬币落进矿斗）调一次 enqueue()：排一枚火箭（金矿斗的那次排两枚「金火箭」：m6/sim.js 的 basketTags
// 和 sim.events 里的 'basket' 同序，这里每次取一个；金火箭先发，结果横幅前面加「金火箭！」，奖照常发）。这里负责：
//   · 发射节奏：同时在天上的普通火箭不超过 maxAir 枚，相邻两次点火至少隔 gap 秒（排得多了缩到 rushGap）
//   · 火箭撞上第 i 个气球（range 的 pop 事件）→ 按 level6.wheel.js 的 normal[i] 发奖（超级阶段用 super[i]）
//   · 撞上「超级」气球（reward.super）→ 超级阶段：气球圈换成金色的超级奖表、转速变了，发射架 5 根管依次连发
//     superShots 枚（间隔 superGap），每一枚撞上哪个就发 super 表里的哪一格；5 枚都结算完回到普通阶段。
//     超级阶段期间普通的排队等着，超级阶段打中的「超级」格不会再套一层（super 表里没有那一格）。
// mode = 'super' 的那段时间 superBlend 平滑地到 1（机身灯光变金、核心熄灯聚光气球轮）。
import { LotteryBase } from '../../lotteryBase.js';

const SWITCH = 0.7;

export class RocketLottery extends LotteryBase {
  constructor(cfg, rng, ext, level) {
    super(cfg, rng);
    this.ext = ext;
    this.range = ext.range;
    this.lc = level.rockets.timing;
    this.time = 0;
    this.lastLaunch = -1e9;
    this.inAir = 0; // 普通阶段在天上的
    this.superLeft = 0; // 超级阶段还要发几枚
    this.superOpen = 0; // 超级阶段发出去还没结算的
    this.superT = 0; // 超级阶段开场倒计时（转盘换表的过场）
    this.superOn = false;
    this.superFired = 0;
    this.goldQueued = 0; // 排着的里面有几枚是金火箭（排在最前面，先发）
    this._u = 0;
    this.dur = cfg.timing.show;
    this.lastPop = null; // 画面用：最近一次撞上的 { slot, super, serial }
  }

  get busy() {
    return this.queued > 0 || this.inAir > 0 || this.superOn || this.range.busy;
  }

  get pending() {
    return this.queued + this.superLeft;
  }

  // mode 'super' 是调试入口（__game.debugSpin('super')）：直接进超级阶段
  enqueue({ mode = 'normal' } = {}) {
    if (mode === 'super') {
      this._startSuper();
      return;
    }
    // 这次进筐是不是金矿斗（m6/sim.js 的 basketTags，和 sim.events 里的 'basket' 同序）：金火箭 = 多发一枚，两枚都是金色的
    const tag = this.ext.basketTags ? this.ext.basketTags.shift() : null;
    const n = tag && tag.gold ? 2 : 1;
    this.queued += n;
    if (n > 1) this.goldQueued += n;
    this.events.push({ type: 'feed', gold: n > 1 });
  }

  _startSuper() {
    if (this.superOn) {
      this.superLeft += this.lc.superShots;
      return;
    }
    this.superOn = true;
    this.superFired = 0;
    this.superLeft = this.lc.superShots;
    this.superT = this.lc.superIntro;
    this.ringSwitched = false; // 气球圈等天上的普通火箭都结算完再换成超级奖表
  }

  update(dt) {
    this.time += dt;
    const lc = this.lc;
    const range = this.range;
    // ---- 发射 ----
    if (this.superOn) {
      if (!this.ringSwitched) {
        if (this.inAir === 0) {
          this.ringSwitched = true;
          range.setSuper(true);
        }
      } else if (this.superT > 0) this.superT -= dt;
      else if (this.superLeft > 0 && this.time - this.lastLaunch >= lc.superGap) {
        const tube = this.superFired++ % this.range.cfg.pads.length;
        range.launch(tube, { stage: 'super' });
        this.superLeft--;
        this.superOpen++;
        this.lastLaunch = this.time;
        this.events.push({ type: 'start', mode: 'super' });
      }
    } else if (this.queued > 0 && this.inAir < lc.maxAir) {
      const gap = this.queued >= lc.rushFrom ? lc.rushGap : lc.gap;
      // 普通阶段用中间三根管，哪根空着用哪根
      const tube = [0, 1, 2].find((i) => range.tubeFree(i));
      if (this.time - this.lastLaunch >= gap && tube !== undefined) {
        const gold = this.goldQueued > 0;
        if (gold) this.goldQueued--;
        range.launch(tube, { stage: 'normal', gold });
        this.queued--;
        this.inAir++;
        this.lastLaunch = this.time;
        this.events.push({ type: 'start', mode: 'normal' });
      }
    }

    // ---- 结果 ----
    const tm = this.cfg.timing;
    for (const e of range.events) {
      if (e.type !== 'pop') continue;
      const rk = e;
      const sup = rk.super;
      const table = sup ? this.cfg.super : this.cfg.normal;
      const seg = table[e.slot];
      if (sup) this.superOpen = Math.max(0, this.superOpen - 1);
      else this.inAir = Math.max(0, this.inAir - 1);
      this.lastPop = { slot: e.slot, super: sup, serial: (this.lastPop ? this.lastPop.serial : 0) + 1, x: e.x, y: e.y };
      if (!seg) continue;
      this.dur = sup ? tm.superShow : tm.show;
      const shown = e.gold ? { ...seg, label: `金火箭！${seg.label}` } : seg;
      this.emitResult(sup ? 'super' : 'normal', e.slot, shown, { x: e.x, y: e.y, z: e.z + 0.5 }, this.dur);
      if (!sup && seg.reward && seg.reward.super) this._startSuper();
    }
    // 事件留给画面读（ext.range.events 在 m6/sim.js 每步开头清空）

    // 超级阶段结束：5 枚都发完、都结算了
    if (this.superOn && this.ringSwitched && this.superT <= 0 && this.superLeft === 0 && this.superOpen === 0) {
      this.superOn = false;
      range.setSuper(false);
    }

    const target = this.superOn ? 1 : 0;
    if (this._u !== target) {
      const step = dt / SWITCH;
      this._u = target > this._u ? Math.min(1, this._u + step) : Math.max(0, this._u - step);
    }
    this.superBlend = this._u * this._u * (3 - 2 * this._u);
    const mode = this.superOn ? 'super' : 'normal';
    if (mode !== this.mode) {
      this.mode = mode;
      this.events.push({ type: 'mode', mode });
    }
    this.state = this.busy ? 'spin' : 'idle';
  }
}
