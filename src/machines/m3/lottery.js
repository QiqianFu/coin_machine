// 第三关的抽奖机：把星轮（disc.js）包装成 LotteryBase 的接口，规则层（rules.js）只认这一套。
// 不依赖渲染，可以在 Node 里跑。
//
// 结果不是这里抽的，是球在盘里真滚出来的；这里只负责
//   · 「排一次抽奖」= 往进球管里放一个银球
//   · 把星轮的事件翻译成规则层的事件（feed / start / result / mode），按落坑那一刻外圈的模式查奖励表
//   · 奖励表里规则层不认识的几种特效，在这里当场执行：
//       multi: N   分裂：N 个银球不走进球管（画面上走左边的奖励球管），直接从管口落进盘里（免费再抽 N 次）
//       rain: N    金币雨：N 枚硬币从星轮底下倾泻到推板上（真的硬币，能被推下去）
//       reward.super（普通表里那一格）  进入「流星雨」阶段：外圈换成超级奖励表、反转加速，
//                  闸门暂停，superBalls 个金球接连落进盘里；金球都落完了再回到普通阶段
//       more: N    （超级表里）再加 N 个金球，流星雨延长
// 流星雨阶段落坑的球（包括阶段开始前就在盘里的银球）都按超级表发奖，超级表的奖励无论多少都直接入账。
import { LotteryBase } from '../../lotteryBase.js';

const SWITCH = 0.6; // 机身灯光在普通 / 超级之间过渡的秒数
// 奖励球（分裂球 / 流星球）最早多久之后落进盘里：画面上它们要先从左边那根奖励球管里滚下来（level3.js 的 feed.bonusTime）
const MULTI_DELAY = 0.95;
const SUPER_DELAY = 1.0;

export class DiscLottery extends LotteryBase {
  constructor(disc, cfg, sim, rng) {
    super(cfg, rng);
    this.disc = disc;
    this.sim = sim;
    this.dur = cfg.timing.show;
    this.rainLeft = 0;
    this._rainAt = 0;
    this.superLeft = 0; // 流星雨里还没落坑的金球（含还没落进盘里的）
    for (const name of ['normal', 'super']) {
      if (cfg[name].length !== disc.layout.pockets) throw new Error(`${name} 奖励表的格数（${cfg[name].length}）和外圈的坑数（${disc.layout.pockets}）对不上`);
    }
  }

  get busy() {
    return this.disc.busy || this.rainLeft > 0;
  }

  get pending() {
    return this.disc.pending;
  }

  // 排一次抽奖 = 往进球管里放一个银球。mode: 'super' 是调试入口，直接开始流星雨
  enqueue({ mode = 'normal' } = {}) {
    if (mode === 'super') this._startSuper(this.cfg.superBalls);
    else this.disc.enqueue('silver');
  }

  _startSuper(n) {
    const disc = this.disc;
    if (this.mode !== 'super') {
      this.mode = 'super';
      disc.setTable('super');
      disc.holdGate = true;
      this.events.push({ type: 'mode', mode: 'super' });
    }
    // 接在已经排着的金球后面
    let t0 = SUPER_DELAY;
    for (const e of disc.express) if (e.kind === 'gold') t0 = Math.max(t0, e.at - disc.time + this.cfg.superGap);
    for (let i = 0; i < n; i++) disc.addExpress('gold', t0 + i * this.cfg.superGap);
    this.superLeft += n;
  }

  update(dt) {
    const disc = this.disc;
    const tm = this.cfg.timing;
    for (const e of disc.events) {
      if (e.type === 'feed') {
        this.events.push({ type: 'feed' });
      } else if (e.type === 'release') {
        this.events.push({ type: 'start', mode: 'normal' });
      } else if (e.type === 'result') {
        const table = e.table;
        const seg = this.cfg[table][e.index];
        const show = table === 'super' ? tm.superShow : tm.show;
        this.dur = show;
        this.emitResult(table, e.index, seg, e, show);
        this.result.kind = e.kind;
        if (e.kind === 'gold') this.superLeft--;
        if (seg.multi) for (let i = 0; i < seg.multi; i++) disc.addExpress('silver', MULTI_DELAY + i * 0.35);
        if (seg.rain) this.rainLeft += seg.rain;
        if (seg.more) this._startSuper(seg.more);
        else if (seg.reward.super && table === 'normal') this._startSuper(this.cfg.superBalls);
      }
    }
    disc.events.length = 0;

    // 金币雨：从星轮底下一枚接一枚倒到推板上
    const sim = this.sim;
    if (this.rainLeft > 0 && sim.time >= this._rainAt) {
      this._rain();
      this.rainLeft--;
      this._rainAt = sim.time + this.cfg.rainGap;
    }

    // 流星雨结束：金球全部落坑了
    if (this.mode === 'super' && this.superLeft <= 0) {
      this.superLeft = 0;
      this.mode = 'normal';
      disc.setTable('normal');
      disc.holdGate = false;
      this.events.push({ type: 'mode', mode: 'normal' });
    }
    const target = this.mode === 'super' ? 1 : 0;
    if (this.superBlend !== target) {
      const s = dt / SWITCH;
      this.superBlend = target > this.superBlend ? Math.min(1, this.superBlend + s) : Math.max(0, this.superBlend - s);
    }
    this.state = disc.inPlay > 0 ? 'spin' : 'idle';
  }

  _rain() {
    const sim = this.sim;
    const g = sim.cfg.geo;
    const c = disc0(this.disc);
    const r = sim.rng;
    sim.spawnCoin({
      x: (r() * 2 - 1) * (g.halfW - 1.0),
      y: c.y - this.disc.layout.Rout - 0.4,
      z: g.backWallZ + 0.9 + r() * 1.0,
      vel: { x: (r() * 2 - 1) * 1.5, y: -1, z: 0.5 + r() * 1.5 },
      angvel: { x: (r() - 0.5) * 6, y: (r() - 0.5) * 6, z: (r() - 0.5) * 6 },
    });
  }
}

const disc0 = (disc) => disc.layout.center;
