// 转盘抽奖的状态机。只管「什么时候转、停在哪一格」，不依赖渲染（画面见 screen.js），可以在 Node 里单独跑。
// 由 rules.js 驱动：它决定什么时候排队（enqueue）、什么时候 update，并按 result 事件里的 seg.reward 发奖。
//
// 诚实性：每次转动先在整圈上均匀抽一个停止位置，转盘按这个角度缓停；
// 奖励是停下之后根据「指针实际指着哪一格」反查出来的（indexAt），不是先定奖励再配动画。
// 各格等大，所以等概率。
//
// 角度约定：angle 是转盘逆时针转过的弧度；第 i 格的中心在转盘没转时位于正上方顺时针数第 i 格，
// 指针固定在正上方，所以指针指着的格子 = round(angle / 每格弧度) mod 格数。
//
// 排队多了会加快：队列里等着的次数达到 timing.rush.from 起，转动 / 展示 / 过场的时长逐渐缩短，
// 到 rush.full 次时缩到 rush.scale 倍（按住连投时进筐比转盘转得快，不加快队列会越排越长）。
// 加快只改时长和圈数，停在哪一格照样是均匀抽的。
//
// 状态：
//   idle        待机慢转；队列里有请求就开始
//   spin        转动 → 缓停，停下时产生 result 事件
//   show        展示结果；之后：普通盘转到「超级」格 → superIntro，超级盘 → superOutro，其余 → idle
//   superIntro  屏幕切到超级模式（过场中途把盘面换成超级转盘），结束后自动 spin
//   superOutro  切回普通模式 → idle
//
// 事件（外部读完后清空 events）：
//   { type: 'start', mode }
//   { type: 'tick' }                         指针划过一条格线
//   { type: 'result', mode, index, seg, show } 停下了，按 seg.reward 发奖；show 是结果要展示多久
//   { type: 'mode', mode }                   盘面切换成 normal / super

const TAU = Math.PI * 2;
const mod = (a, n) => ((a % n) + n) % n;
const smooth = (u) => u * u * (3 - 2 * u);

export class Wheel {
  constructor(cfg, rng = Math.random) {
    this.cfg = cfg;
    this.rng = rng;
    this.mode = 'normal'; // 当前显示的是哪张盘面
    this.state = 'idle';
    this.angle = 0;
    this.speed = 0; // 当前角速度（弧度/秒），给表现用
    this.t = 0; // 当前状态已经过的时间
    this.dur = 0; // 当前状态的总时长
    this.queue = []; // 排队中的抽奖请求 { mode, force }
    this.events = [];
    this.result = null; // 最近一次结果 { serial, mode, index, seg }
    this.serial = 0;
    this.ticks = 0; // 累计划过的格线数（渲染层用它触发指针抖动）
    this.physical = false; // 虚拟转盘（实体转盘塔见 ballLottery.js）
    this.superBlend = 0; // 0 普通 → 1 超级，屏幕配色的过渡量
    this.pop = 1; // 盘面缩放（切换盘面时先缩到 0 再弹回来）
    this._force = null;
    this._cell = 0;
  }

  get segments() {
    return this.cfg[this.mode];
  }

  // 还有没有没转完的（用来推迟「硬币用完」的判定）
  get busy() {
    return this.state !== 'idle' || this.queue.length > 0;
  }

  get pending() {
    return this.queue.length;
  }

  // 显示器是不是空着、可以让给特殊状态（红色狂热 / 蓝色老虎机）：没在转，也不在超级模式
  get screenFree() {
    return this.state === 'idle' && this.mode === 'normal';
  }

  // 当前的时长倍率：不排队时是 1，排得越多越小（见文件头的说明）
  get pace() {
    const r = this.cfg.timing.rush;
    if (!r) return 1;
    const u = Math.min(1, Math.max(0, (this.queue.length - r.from + 1) / (r.full - r.from + 1)));
    return 1 - (1 - r.scale) * u;
  }

  // 指针（正上方）此刻指着第几格
  static indexAt(angle, n) {
    return mod(Math.round(angle / (TAU / n)), n);
  }

  // 排一次抽奖。正常玩法只用 enqueue()；mode / force 是给调试入口用的
  enqueue({ mode = 'normal', force = null } = {}) {
    this.queue.push({ mode, force });
  }

  update(dt) {
    const tm = this.cfg.timing;
    switch (this.state) {
      case 'idle': {
        this.speed = tm.idleSpeed;
        this.angle += this.speed * dt;
        if (this.queue.length) {
          const req = this.queue.shift();
          if (req.mode === 'super' && this.mode !== 'super') this._enter('superIntro', tm.superIntro * this.pace, req.force);
          else this._startSpin(req.force);
        }
        break;
      }
      case 'spin': {
        this.t += dt;
        const u = Math.min(1, this.t / this.dur);
        const a = this._a0 + (this._a1 - this._a0) * (1 - Math.pow(1 - u, 3)); // 三次缓出
        this.speed = (a - this.angle) / Math.max(dt, 1e-4);
        this.angle = a;
        const cell = Math.floor(a / (TAU / this.segments.length) + 0.5);
        if (cell !== this._cell) {
          this._cell = cell;
          this.ticks++;
          this.events.push({ type: 'tick' });
        }
        if (u >= 1) this._finish();
        break;
      }
      case 'show': {
        this.t += dt;
        if (this.t < this.dur) break;
        const r = this.result;
        if (r.mode === 'normal' && r.seg.reward.super) this._enter('superIntro', tm.superIntro * this.pace, null);
        else if (r.mode === 'super') this._enter('superOutro', tm.superOutro * this.pace, null);
        else this._enter('idle', 0, null);
        break;
      }
      case 'superIntro':
      case 'superOutro': {
        this.t += dt;
        const u = Math.min(1, this.t / this.dur);
        const intro = this.state === 'superIntro';
        this.superBlend = intro ? smooth(u) : 1 - smooth(u);
        // 前半段缩到 0，换盘面，后半段弹回来
        const to = intro ? 'super' : 'normal';
        if (u >= 0.5 && this.mode !== to) {
          this.mode = to;
          this.angle = 0;
          this.events.push({ type: 'mode', mode: to });
        }
        this.pop = u < 0.5 ? 1 - smooth(u * 2) : smooth(u * 2 - 1);
        this.speed = 0;
        if (u >= 1) {
          this.pop = 1;
          if (intro) this._startSpin(this._force);
          else this._enter('idle', 0, null);
        }
        break;
      }
    }
  }

  _enter(state, dur, force) {
    this.state = state;
    this.t = 0;
    this.dur = dur;
    this._force = force;
  }

  _startSpin(force) {
    const tm = this.cfg.timing;
    const n = this.segments.length;
    const seg = TAU / n;
    this.angle = mod(this.angle, TAU);

    // 在整圈上均匀抽停止位置：k 是落在第几格，frac 是格内的相对位置
    const u = this.rng();
    let k = Math.min(n - 1, Math.floor(u * n));
    const frac = u * n - k;
    if (force != null) k = mod(force, n); // 只有调试入口会指定格子
    // 格内位置压到中间 76%，免得停在格线上看不清；每格压缩的比例相同，不改变概率
    const stop = (k - 0.5 + 0.12 + 0.76 * frac) * seg;
    const pace = this.pace;
    const turns = Math.max(1, Math.round((tm.minTurns + Math.floor(this.rng() * (tm.extraTurns + 1))) * pace));

    this._a0 = this.angle;
    this._a1 = Math.ceil(this.angle / TAU) * TAU + turns * TAU + stop;
    this._cell = Math.floor(this.angle / seg + 0.5);
    this._enter('spin', (this.mode === 'super' ? tm.superSpin : tm.spin) * pace, null);
    this.events.push({ type: 'start', mode: this.mode });
  }

  _finish() {
    const tm = this.cfg.timing;
    const segs = this.segments;
    // 结果从停下的角度反查：指针指着哪格就是哪格
    const index = Wheel.indexAt(this.angle, segs.length);
    this.speed = 0;
    this.result = { serial: ++this.serial, mode: this.mode, index, seg: segs[index] };
    const show = (this.mode === 'super' ? tm.superShow : tm.show) * this.pace;
    this.events.push({ type: 'result', mode: this.mode, index, seg: segs[index], show });
    this._enter('show', show, null);
  }
}
