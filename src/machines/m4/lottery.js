// 第四关的抽奖机：把巨型轮盘（wheel.js 的 CasinoWheel，物理真算）包装成规则层认识的接口（lotteryBase.js）。
// 不依赖渲染，能在 Node 里跑。
//
// 一次抽奖的流程：
//   硬币从篮圈中间掉下去（sim 扩展发 'basket'）→ enqueue()
//   → 画面外的储球处放出一个钢珠，顺着送球管从右上方的高处滚下来，在管口的闸门处排队
//      （管里的球是「摆」的：沿固定路径按速度走，见 geom.js 的 Path）
//   → 闸门放行：球从外圈轨道切向甩进盘里（从这里开始全是物理真算的）
//   → 球落进哪一格（wheel 的 'result'）就按那一格发奖（level4.wheel.js 的 normal 表）：
//      格子上的数字就是奖励：红格 n 枚硬币，黑格 n 分；数字小的格子再附送一个同色小球。不用下注
//   → 落进绿色 0：进入超级阶段。转子加速变金，盘上的数字换成 ×superMult 的值，盘边上 superBalls 个发射口同时甩出一批球，
//      每个球按 super 表发奖（红 = 币、黑 = 分，不送小球）；超级阶段里不管哪个球落进 0 → 再追加一批（连锁）。
//      这批球全部落定后，同一种颜色的球数够 combo.need 个再发一笔「同色连击」（红 = 硬币，黑 = 积分）
//
// 结果的世界坐标（x / y / z）是那一格此刻在世界里的位置，火花和飘字喷在那里。
//
// 给画面读的状态：
//   tubeBalls   [{ x, y, z, spin }] 管子里的球（世界坐标）
//   wheel       轮盘物理（转子转角 angle、盘上的球 balls，局部坐标；画面自己用 ext.frame 换算到世界）
//   superOn     是不是在超级阶段；launchFlash[i] 第 i 个发射口刚发过球的闪光（1 → 0）
//   gateFlash   闸门刚放行的闪光（1 → 0）；feedFlash 储球斗刚放出一个球的闪光（1 → 0）
import { LotteryBase } from '../../lotteryBase.js';

const CN = { red: '红', black: '黑' };

export class CasinoLottery extends LotteryBase {
  constructor(ext, cfg, rng) {
    super(cfg, rng);
    this.ext = ext;
    this.wheel = ext.wheel;
    this.wc = ext.cfg.wheel; // 轮盘的物理配置（level4.js）
    this.scale = ext.frame.scale; // 轮盘摆到世界里的缩放：管里的球按它缩小
    const n = this.wheel.layout.N;
    for (const name of ['normal', 'super']) {
      if (cfg[name].length !== n) throw new Error(`${name} 奖励表有 ${cfg[name].length} 格，轮盘有 ${n} 格`);
    }
    this.dur = cfg.timing.show;
    this.tubeBalls = []; // 管子里的球 { path, s, v, released, x, y, z, spin }
    this.superOn = false;
    this.superLive = 0; // 超级阶段还没落定的球（含还没甩出去的）
    this.superHits = { red: 0, black: 0, green: 0 }; // 这一批里各种颜色落了几个
    this.superCount = 0; // 这一批一共几个球
    this._superLaunchAt = -1;
    this._superToLaunch = 0;
    this._superEndAt = -1;
    this._lastRelease = -1e9;
    this._time = 0;
    this._tmp = {};
    this.launchFlash = new Array(this.wc.launch.superAngles.length).fill(0);
    this.gateFlash = 0;
    this.feedFlash = 0;
  }

  // ---------- 规则层用的接口 ----------

  get busy() {
    return this.queued > 0 || this.tubeBalls.length > 0 || this.wheel.balls.length > 0 || this.superOn;
  }

  get pending() {
    let n = this.queued;
    for (const b of this.tubeBalls) if (!b.released) n++;
    return n;
  }

  // 排一次抽奖。mode: 'super' 是调试入口：直接进超级阶段
  enqueue({ mode = 'normal' } = {}) {
    if (mode === 'super') this._startSuper();
    else this.queued++;
  }

  update(dt) {
    this._time += dt;
    this._stepTube(dt);
    this._stepSuper();
    this._wheelEvents();

    // 灯光 / 状态
    const target = this.superOn ? 1 : 0;
    this.superBlend += Math.max(-dt / 0.6, Math.min(dt / 0.6, target - this.superBlend));
    this.state = this.wheel.balls.length > 0 ? 'spin' : 'idle';
    for (let i = 0; i < this.launchFlash.length; i++) this.launchFlash[i] = Math.max(0, this.launchFlash[i] - dt * 2);
    this.gateFlash = Math.max(0, this.gateFlash - dt * 2.5);
    this.feedFlash = Math.max(0, this.feedFlash - dt * 2.5);
  }

  // ---------- 送球管 ----------

  _stepTube(dt) {
    const tm = this.wc.tube;
    const list = this.tubeBalls;
    const ballR = this.wheel.layout.ballR * this.scale;
    const spacing = ballR * 2 + 0.05;

    // 排着队的：储球斗放出一个球（前一个已经走开了才放）
    if (this.queued > 0 && (list.length === 0 || list[list.length - 1].s >= spacing * 1.5)) {
      this.queued--;
      const path = this.ext.tubePath();
      const b = { path, s: 0, v: tm.speed * 0.4, released: false, x: 0, y: 0, z: 0, spin: 0 };
      path.at(0, b);
      list.push(b);
      this.feedFlash = 1;
      this.events.push({ type: 'feed' });
    }

    // 闸门：超级阶段关着；盘上普通球太多也等一等；排得多就放得快
    const pend = this.pending;
    const u = Math.min(1, Math.max(0, (pend - tm.rushFrom) / Math.max(1, tm.rushFull - tm.rushFrom)));
    const gap = tm.releaseGap + (tm.rushGap - tm.releaseGap) * u;
    let onWheel = 0;
    for (const wb of this.wheel.balls) if (wb.state === 'roll') onWheel++;
    const gateOpen = !this.superOn && onWheel < tm.maxOnWheel && this._time - this._lastRelease >= gap;

    let limit = Infinity;
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      const gateS = b.path.len - tm.gateBack; // 闸门在管口往回 gateBack 处
      if (!b.released && b.s >= gateS - 1e-4 && i === 0 && gateOpen) {
        b.released = true;
        this._lastRelease = this._time;
        this.gateFlash = 1;
      }
      const lim = b.released ? limit : Math.min(limit, gateS);
      b.v = Math.min(tm.speed, b.v + tm.accel * dt);
      let s = b.s + b.v * dt;
      if (s >= lim) {
        s = lim;
        b.v = 0;
      }
      b.spin += (s - b.s) / ballR;
      b.s = s;
      limit = s - spacing;
      b.path.at(s, b);
    }

    // 出管口：甩进轮盘
    while (list.length && list[0].s >= list[0].path.len - 1e-6) {
      list.shift();
      this._launch(this.wc.launch.angle, 'normal');
      this.events.push({ type: 'start', mode: 'normal' });
    }
  }

  _launch(angle, mode) {
    const lc = this.wc.launch;
    const w = this.wheel;
    // 每次甩球，转子的转速随机偏一点：球从甩出到落格要好几秒，这点偏差累积下来超过好几格，
    // 所以这一球落进哪一格和上一球无关（NOTES 10.2「相邻两球相关」）
    const base = this.superOn ? this.wc.rotor.superOmega : this.wc.rotor.omega;
    w.targetOmega = base * (1 + (this.rng() * 2 - 1) * lc.omegaJitter);
    const speed = lc.speed * (1 + (this.rng() * 2 - 1) * lc.jitter);
    return w.launch(angle, speed, { mode });
  }

  // ---------- 超级阶段 ----------

  // 第 slot 个超级发射口在外圈轨道上的方位（盘的局部坐标）
  // 发射口的位置在 level4.js 的 launch.superAngles 里（度）；slot 带小数 = 在两个发射口之间错开
  superLaunchAngle(slot) {
    const list = this.wc.launch.superAngles;
    const n = list.length;
    const i = Math.floor(slot) % n;
    const f = slot - Math.floor(slot);
    const a = list[i];
    const b = list[(i + 1) % n] + (i + 1 >= n ? 360 : 0);
    return ((a + (b - a) * f) * Math.PI) / 180;
  }

  _startSuper() {
    const n = this.cfg.superBalls;
    if (!this.superOn) {
      this.superOn = true;
      this.mode = 'super';
      this.superHits = { red: 0, black: 0, green: 0 };
      this.superCount = 0;
      this.events.push({ type: 'mode', mode: 'super' });
      this.wheel.targetOmega = this.wc.rotor.superOmega;
    }
    this._superEndAt = -1;
    this.superLive += n;
    this.superCount += n;
    this._superToLaunch += n;
    if (this._superLaunchAt < 0) this._superLaunchAt = this._time + this.wc.launch.superDelay;
  }

  _stepSuper() {
    if (!this.superOn) return;
    if (this._superToLaunch > 0 && this._time >= this._superLaunchAt) {
      // 一圈发射口同时甩出
      const n = this._superToLaunch;
      // 发射口均匀排在外圈轨道上；一批多于发射口数的话，多出来的从同一圈发射口再错开半格甩
      const k = this.launchFlash.length;
      for (let i = 0; i < n; i++) {
        const slot = i % k;
        this.launchFlash[slot] = 1;
        const off = Math.floor(i / k) * 0.5;
        this._launch(this.superLaunchAngle(slot + off), 'super');
      }
      this._superToLaunch = 0;
      this._superLaunchAt = -1;
      this.events.push({ type: 'start', mode: 'super' });
    }
    if (this.superLive <= 0 && this._superToLaunch === 0) {
      if (this._superEndAt < 0) {
        this._superEndAt = this._time + this.wc.launch.superOutro;
        // 同色连击：这一批里同一种颜色（红或黑）的球够数
        const cb = this.cfg.combo;
        const h = this.superHits;
        const color = h.red >= h.black ? 'red' : 'black';
        if (cb && h[color] >= cb.need) {
          // 红是币、黑是分
          const red = color === 'red';
          const n = red ? cb.coins : cb.points;
          const seg = {
            label: `同色连击！${h[color]} 球落${CN[color]}：+${n}${red ? '币' : '分'}`,
            text: String(n),
            icon: 'crown',
            color,
            reward: red ? { coins: n, points: 0 } : { coins: 0, points: n },
            jackpot: true,
            combo: true,
            finale: false, // 同色连击不算「超级里的最大格」，不排终极大奖
          };
          const p = this.ext.frame.toWorld({ x: 0, y: this.wheel.layout.rotor.turretH + 0.5, z: 0 });
          this.emitResult('super', -1, seg, p, this.cfg.timing.superShow);
        }
      } else if (this._time >= this._superEndAt) {
        this.superOn = false;
        this.mode = 'normal';
        this._superEndAt = -1;
        this.wheel.targetOmega = this.wc.rotor.omega;
        this.events.push({ type: 'mode', mode: 'normal' });
      }
    }
  }

  // ---------- 轮盘的结果 ----------

  // 台面上还有几个这种颜色的小球
  _ballsOnBed(type) {
    let n = 0;
    for (const c of this.ext.sim.coins) if (c.kind === 'ball' && c.type === type && c.state === 'live') n++;
    return n;
  }

  _wheelEvents() {
    const w = this.wheel;
    for (const e of w.events) {
      if (e.type !== 'result') continue;
      const mode = e.ball.tag ? e.ball.tag.mode : 'normal';
      let seg = this.cfg[mode][e.index];
      // 保险：台面上同一种颜色的小球已经多到 ballCap 个，这一格就不送球
      // （正常玩台面上稳定在每种二十来个，到不了；核心每种颜色最多只画 40 个）
      if (seg.reward.ball && this._ballsOnBed(seg.reward.ball) >= (this.cfg.ballCap ?? Infinity)) {
        const { ball, ...reward } = seg.reward;
        seg = { ...seg, label: seg.plainLabel || seg.label, reward };
      }
      if (mode === 'super') {
        this.superLive--;
        this.superHits[seg.color]++;
      }
      const lp = w.pocketPos(e.index, this._tmp);
      const p = this.ext.frame.toWorld({ x: lp.x, y: lp.y + 0.3, z: lp.z });
      this.dur = mode === 'super' ? this.cfg.timing.superShow : this.cfg.timing.show;
      this.emitResult(mode, e.index, seg, p, this.dur);
      // 绿色 0（普通表里 super 的那一格）：进超级阶段 / 超级阶段里再追加一批
      if (seg.reward.super) this._startSuper();
    }
    w.events.length = 0;
  }
}
