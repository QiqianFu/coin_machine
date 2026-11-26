// 第二关的「抽奖机」：把实体的转盘塔（sim.roulette，物理见 roulette.js）包装成和 Wheel（wheel.js）一样的接口，
// 这样 rules.js 和 screen.js 两种抽奖都能用同一套代码。不依赖渲染，可以在 Node 里跑。
//
// 和 Wheel 的区别：结果不是这里抽的，是球在盘上真滚出来的；这里只负责
//   · 把「排一次抽奖」变成「往塔顶的螺旋管里放一个球」
//   · 把塔的事件翻译成 Wheel 的事件（start / mode / result）
//   · 给显示器提供俯视图要用的状态：现在看哪一层、盘的转角、球的位置
//
// 显示器画的是「当前这一层盘的俯视图」：平时是第一层（mode = 'normal'），有球去了第二层就切到第二层（'super'），
// 第二层的球都走完了再切回来。切换用 SWITCH 秒过渡（superBlend 0 ↔ 1），过渡到一半时换盘面。
//
// 事件（和 Wheel 一样，外部读完后清空 events）：
//   { type: 'start', mode }                           一个球被放行（normal）/ 被甩进第二层（super）
//   { type: 'mode', mode }                            显示器切换了盘面
//   { type: 'result', mode, index, seg, show, x, y, z } 球落进了洞；x / y / z 是洞口的世界坐标
//   { type: 'feed' }                                  一个球进了螺旋管排队

const TAU = Math.PI * 2;
const SWITCH = 0.7; // 显示器在两层之间切换用的秒数
// 俯视图的比例：碗沿的半径是盘面贴图半径的几倍。贴图画到碗沿里面一点为止，球从贴图外面那一圈滚进来
export const RIM_RATIO = 1.1;
const smooth = (u) => u * u * (3 - 2 * u);

export class BallLottery {
  constructor(roulette, cfg) {
    this.roulette = roulette;
    this.cfg = cfg;
    this.physical = true; // 实体抽奖（rules.js / screen.js 用它区分）
    this.mode = 'normal'; // 显示器现在画的是哪一层
    this.state = 'idle'; // idle | spin（当前这一层有球在滚）
    this.angle = 0; // 显示器上盘面的转角（见 update）
    this.speed = 0;
    this.pop = 1; // 盘面缩放（切换时先缩到 0 再弹回来）
    this.superBlend = 0;
    this.ticks = 0;
    this.dur = cfg.timing.show;
    this.result = null; // 最近一次结果 { serial, mode, index, seg }
    this.serial = 0;
    this.events = [];
    this.dots = []; // 当前这一层盘上的球，俯视图坐标（单位 = 盘面贴图的半径）：{ x, y, pocket }
    this._u = 0; // 切换进度：0 = 第一层，1 = 第二层
    const pass = roulette.layout.tiers[0].pass;
    const sup = cfg.normal.findIndex((s) => s.reward.super);
    if (pass !== sup) throw new Error(`通洞对不上：level 里 passHole = ${pass}，奖励表里「超级」是第 ${sup} 格`);
    for (const [name, i] of [['normal', 0], ['super', 1]]) {
      if (cfg[name].length !== roulette.layout.tiers[i].holes.length) throw new Error(`${name} 奖励表的格数和第 ${i + 1} 层的洞数对不上`);
    }
  }

  get segments() {
    return this.cfg[this.mode];
  }

  // 塔里还有球（包括排队的、掉进漏斗还没走完的）
  get busy() {
    return this.roulette.busy;
  }

  get pending() {
    return this.roulette.pending;
  }

  // 显示器是不是空着、可以让给特殊状态：实体转盘不占显示器，随时可以
  get screenFree() {
    return true;
  }

  // 排一次抽奖 = 放一个球。mode: 'super' 是调试用，直接放进第二层；实体转盘没法指定落进哪个洞，force 不管用
  enqueue({ mode = 'normal' } = {}) {
    this.roulette.enqueue({ tier: mode === 'super' ? 1 : 0 });
  }

  update(dt) {
    const rt = this.roulette;
    const tm = this.cfg.timing;

    for (const e of rt.events) {
      if (e.type === 'release') {
        this.events.push({ type: 'start', mode: 'normal' });
      } else if (e.type === 'enter' && e.tier === 1) {
        this.events.push({ type: 'start', mode: 'super' });
      } else if (e.type === 'feed') {
        this.events.push({ type: 'feed' });
      } else if (e.type === 'result') {
        const mode = e.tier === 1 ? 'super' : 'normal';
        const seg = this.cfg[mode][e.index];
        const show = mode === 'super' ? tm.superShow : tm.show;
        this.result = { serial: ++this.serial, mode, index: e.index, seg };
        this.dur = show;
        this.events.push({ type: 'result', mode, index: e.index, seg, show, x: e.x, y: e.y, z: e.z });
      }
    }
    rt.events.length = 0;

    // 有球正往第二层去 / 在第二层上：显示器切到第二层
    let upper = false;
    let lower = false;
    for (const b of rt.balls) {
      if (b.tier === 1 && (b.state === 'chute' || b.state === 'roll' || b.state === 'pocket')) lower = true;
      else if (b.tier === 0 && (b.state === 'roll' || b.state === 'pocket')) upper = true;
    }
    const target = lower ? 1 : 0;
    if (this._u !== target) {
      const step = dt / SWITCH;
      this._u = target > this._u ? Math.min(1, this._u + step) : Math.max(0, this._u - step);
    }
    const u = this._u;
    this.superBlend = smooth(u);
    this.pop = u < 0.5 ? 1 - smooth(u * 2) : smooth(u * 2 - 1);
    const mode = u >= 0.5 ? 'super' : 'normal';
    if (mode !== this.mode) {
      this.mode = mode;
      this.events.push({ type: 'mode', mode });
    }
    const tier = mode === 'super' ? 1 : 0;
    this.state = (tier ? lower : upper) ? 'spin' : 'idle';

    // 俯视图：从上往下看，玩家那一侧（+z）在画面下方。盘上局部角度 φ 的点，在画面上的角度是 a − φ
    // （a 是盘的转角）；盘面贴图第 k 格的中心画在正上方顺时针数第 k 格，所以贴图要转 a − π/2
    const d = rt.discs[tier];
    this.angle = d.angle - Math.PI / 2;
    this.speed = d.omega;

    const t = rt.layout.tiers[tier];
    const c = rt.layout.center;
    const viewR = t.rimR / RIM_RATIO;
    this.dots.length = 0;
    for (const b of rt.balls) {
      if (b.tier !== tier || (b.state !== 'roll' && b.state !== 'pocket')) continue;
      this.dots.push({ x: (b.x - c.x) / viewR, y: -(b.z - c.z) / viewR, pocket: b.state === 'pocket' });
    }
  }

  // 第 index 格此刻在画面上的角度（从 +x 逆时针量），给显示器的高亮用
  screenAngle(index) {
    return this.angle + Math.PI / 2 - (index / this.segments.length) * TAU;
  }
}
