// 第五关的抽奖机：硬币雨 + 大奖盘。继承 LotteryBase（接口见 src/lotteryBase.js），不依赖渲染。
//
// 规则层每次进筐调一次 enqueue()，这里负责：
//   · 排队的进筐次数 → 一阵一阵的硬币雨（board.rain）。上一阵雨还没落完（或刚落完不到 comboWindow 秒）就开始下一阵：
//     连击 +1，雨更大、撒得更快、混进球的概率更高（「越下越大」）
//   · 一阵雨落完（rainDone）→ 接到 N 枚就发面值 N 的奖（一半积分一半硬币）：当场拼一个 seg = { label: '接到 N 枚 +x分 +y币', reward: { coins: N } }
//   · 雨里的球被接住 → 篮子就地收走，物理侧（sim.js）让大奖盘上方的储球斗放一个球；这里只发一条「接到球」的横幅
//   · 圆盘上的球落洞（discResult）→ 按 level5.wheel.js 的 super 表发奖（mode 'super'：硬币直接入账）
//     落进「超级暴雨」格（storm）→ 排一阵超大的雨（mega），接到的照样按 super 直接入账
// 圆盘上有球、或者超级暴雨还没下完时，mode = 'super'（机身灯光变金，HUD 显示「圆盘大奖」）。
import { LotteryBase } from '../../lotteryBase.js';
import { prizeLabel } from '../../prize.js';
import { boardToWorld } from './geom.js';

const SWITCH = 0.6; // 灯光在普通 / 超级之间过渡的秒数

export class RainLottery extends LotteryBase {
  constructor(cfg, rng, ext, level) {
    super(cfg, rng);
    this.ext = ext;
    this.level = level;
    this.rainCfg = level.rain;
    this.time = 0;
    this.combo = 0; // 当前连击级数（第一阵雨是 0）
    this.lastStart = -1e9;
    this.lastEnd = -1e9; // 最近一阵普通雨落完的时刻
    this.openNormal = 0; // 还没落完的普通雨
    this.megaQueued = 0; // 排着队的超级暴雨
    this.openMega = 0; // 还没落完的超级暴雨
    this._u = 0;
    this.dur = cfg.timing.show;
    // 给画面用
    this.lastCatch = { n: 0, combo: 0, mega: false, serial: 0 };
  }

  get busy() {
    const ext = this.ext;
    return this.queued > 0 || this.megaQueued > 0 || this.openNormal > 0 || this.openMega > 0 || ext.board.busy || ext.discBusy;
  }

  get pending() {
    return this.queued + this.megaQueued;
  }

  // mode: 'super' 是调试入口（__game.debugSpin('super')）：直接让储球斗往大奖盘放一个球
  enqueue({ mode = 'normal' } = {}) {
    if (mode === 'super') {
      this.ext.launchBall(0);
      return;
    }
    this.queued++;
    this.events.push({ type: 'feed' });
  }

  _startRain(mega) {
    const rc = this.rainCfg;
    const board = this.ext.board;
    let spec;
    if (mega) {
      this.megaQueued--;
      this.openMega++;
      const m = rc.mega;
      spec = { coins: m.coins, ball: this.rng() < m.ballChance, combo: this.combo, mega: true, spawnRate: m.spawnRate };
    } else {
      this.queued--;
      // 连击：上一阵雨还在下（或刚落完），这一阵就更大
      if (this.openNormal > 0 || this.time - this.lastEnd < rc.comboWindow) this.combo = Math.min(rc.maxCombo, this.combo + 1);
      else this.combo = 0;
      this.openNormal++;
      const k = this.combo;
      const chance = Math.min(rc.ballChanceMax, rc.ballChance + rc.ballChancePerCombo * k);
      spec = {
        coins: Math.min(rc.maxCoins, rc.coins + rc.perCombo * k),
        ball: this.rng() < chance,
        combo: k,
        mega: false,
        spawnRate: rc.spawnRate + rc.spawnRatePerCombo * k,
      };
    }
    board.rain(spec);
    this.lastStart = this.time;
    this.events.push({ type: 'start', mode: mega ? 'super' : 'normal' });
  }

  update(dt) {
    this.time += dt;
    const ext = this.ext;
    const board = ext.board;
    const rc = this.rainCfg;
    const bc = this.level.board;

    // 开始下一阵雨：上一阵撒完了、并且隔了至少 gap 秒。超级暴雨优先
    if (!board.spawning && this.time - this.lastStart >= rc.gap) {
      if (this.megaQueued > 0) this._startRain(true);
      else if (this.queued > 0) this._startRain(false);
    }

    const tm = this.cfg.timing;
    for (const e of ext.events) {
      if (e.type === 'rainDone') {
        const n = e.caught;
        const pos = boardToWorld(bc, e.x, e.y + 1.2);
        pos.z += 0.3;
        let seg;
        if (e.mega) {
          this.openMega = Math.max(0, this.openMega - 1);
          // reward.coins 是面值：规则层拆成一半积分一半硬币（src/prize.js）
          seg = { label: `超级暴雨 接到 ${n} 枚 ${prizeLabel({ coins: n })}`, text: `×${n}`, icon: 'coins', reward: { coins: n }, rain: 'mega' };
        } else {
          this.openNormal = Math.max(0, this.openNormal - 1);
          this.lastEnd = this.time;
          const combo = e.combo > 0 ? `（${e.combo + 1} 连击）` : '';
          seg = { label: n > 0 ? `接到 ${n} 枚 ${prizeLabel({ coins: n })}${combo}` : `一枚都没接到${combo}`, text: `×${n}`, icon: 'coin', reward: { coins: n }, rain: 'normal' };
        }
        this.lastCatch = { n, combo: e.combo, mega: e.mega, serial: this.lastCatch.serial + 1, total: e.total };
        this.dur = e.mega ? tm.superShow : tm.show;
        // 接得少（不超过 pourMax 枚）：从进币轨倒回台面，和投的币一样能再进洞；接得多：直接入账（按 super 发）。
        // 不这么分的话，满连击的一阵雨能倒回十几二十枚，进洞再下雨，再倒回更多……停不下来
        // （实测 240 秒能下 124 阵雨、停投两分钟都结算不完）。现在每阵雨倒回的硬币平均只能再带出零点几阵雨
        const pour = !e.mega && n <= rc.pourMax;
        this.emitResult(pour ? 'normal' : 'super', -1, seg, pos, this.dur);
      } else if (e.type === 'catch' && e.kind === 'ball') {
        const pos = boardToWorld(bc, e.x, bc.basket.y + 1.2);
        // 这一格本身不发东西，只出一条「超级」横幅
        this.emitResult('super', -1, { label: '接到银球！大奖盘放球', text: '球', icon: 'star', reward: { super: true }, ballCatch: true }, pos, tm.show);
      } else if (e.type === 'discRelease') {
        this.events.push({ type: 'start', mode: 'super' });
      } else if (e.type === 'discResult') {
        const seg = this.cfg.super[e.index];
        if (!seg) continue;
        if (seg.storm) this.megaQueued++;
        this.dur = tm.superShow;
        this.emitResult('super', e.index, seg, { x: e.x, y: e.y + 0.4, z: e.z }, tm.superShow);
      }
    }
    ext.events.length = 0;

    // 超级阶段：圆盘那边有球，或者超级暴雨还没下完
    const sup = ext.discBusy || this.megaQueued > 0 || this.openMega > 0;
    const target = sup ? 1 : 0;
    if (this._u !== target) {
      const step = dt / SWITCH;
      this._u = target > this._u ? Math.min(1, this._u + step) : Math.max(0, this._u - step);
    }
    this.superBlend = this._u * this._u * (3 - 2 * this._u);
    const mode = sup ? 'super' : 'normal';
    if (mode !== this.mode) {
      this.mode = mode;
      this.events.push({ type: 'mode', mode });
    }
    this.state = this.busy ? 'spin' : 'idle';
  }
}
