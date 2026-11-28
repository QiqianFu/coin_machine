// WebAudio 合成音效，不需要任何音频文件。
export class Sfx {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.lastClink = 0;
    this.lastTick = 0;
    this.lastPayout = 0;
  }

  // 浏览器要求用户交互后才能出声
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.55;
      this.master.connect(this.ctx.destination);
    } else if (this.ctx.state === 'suspended') {
      this.ctx.resume();
    }
  }

  _tone(freq, dur, vol, type = 'sine', delay = 0, slideTo) {
    if (!this.ctx || !this.enabled) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  // 转盘塔：一个钢珠滚进了塔顶的螺旋管
  ballFeed() {
    this._tone(1250, 0.05, 0.1, 'triangle');
    this._tone(820, 0.09, 0.08, 'triangle', 0.06);
  }

  // 金属碰撞：两个不成整数倍的高频分音，快速衰减
  clink(strength) {
    if (!this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;
    if (now - this.lastClink < 0.03) return;
    this.lastClink = now;
    const v = Math.min(1, strength / 14) * 0.22;
    const f = 2300 + Math.random() * 2200;
    this._tone(f, 0.09 + Math.random() * 0.05, v);
    this._tone(f * 1.52, 0.06, v * 0.5);
  }

  drop() {
    this._tone(520, 0.07, 0.12, 'triangle', 0, 360);
  }

  win(value = 1) {
    this._tone(1320, 0.12, 0.16, 'triangle');
    this._tone(1760, 0.18, 0.14, 'triangle', 0.06);
    if (value > 1) this._tone(2640, 0.3, 0.12, 'triangle', 0.13);
  }

  lost() {
    this._tone(180, 0.16, 0.14, 'sine', 0, 90);
  }

  // 硬币穿过篮筐（紧接着转盘开始转）
  basket() {
    [1047, 1568].forEach((f, i) => this._tone(f, 0.16, 0.15, 'triangle', i * 0.06));
  }

  // 转盘的「哒」：指针划过格线。转得快时限制密度，免得糊成一片
  tick() {
    if (!this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;
    if (now - this.lastTick < 0.035) return;
    this.lastTick = now;
    this._tone(1500 + Math.random() * 200, 0.03, 0.11, 'square', 0, 700);
    this._tone(3200, 0.015, 0.05, 'triangle');
  }

  // 转盘起转：一声上滑
  spinStart(isSuper = false) {
    this._tone(isSuper ? 330 : 260, 0.35, 0.1, 'sawtooth', 0, isSuper ? 1320 : 880);
  }

  // 屏幕切到超级模式：一串上行琶音 + 低音铺底
  superEnter() {
    [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => this._tone(f, 0.2, 0.15, 'triangle', i * 0.07));
    this._tone(131, 0.7, 0.12, 'sawtooth', 0, 262);
  }

  // 转盘停下的中奖音。kind: normal 普通奖 | super 转到超级格 | big 超级转盘的奖 | jackpot 大奖
  prize(kind = 'normal') {
    if (kind === 'normal') {
      [1047, 1319, 1568].forEach((f, i) => this._tone(f, 0.2, 0.16, 'triangle', i * 0.08));
    } else if (kind === 'super') {
      [784, 1047, 1319, 1568, 2093].forEach((f, i) => this._tone(f, 0.24, 0.16, 'triangle', i * 0.06));
    } else if (kind === 'big') {
      [784, 988, 1175, 1568, 1976].forEach((f, i) => this._tone(f, 0.28, 0.17, 'triangle', i * 0.09));
      this._tone(196, 0.5, 0.1, 'square', 0);
    } else {
      [784, 988, 1175, 1568, 1175, 1568, 1976, 2349].forEach((f, i) => this._tone(f, 0.32, 0.18, 'triangle', i * 0.1));
      [196, 262, 392].forEach((f, i) => this._tone(f, 0.5, 0.09, 'square', i * 0.25));
    }
  }

  // 奖励硬币从出币口出来的「叮」。left 是还没出的枚数：欠得多时出得快，限制密度，并且越到后面音越高
  payout(left = 0) {
    if (!this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;
    if (now - this.lastPayout < 0.07) return;
    this.lastPayout = now;
    const f = 1568 * Math.pow(2, Math.max(0, 12 - Math.min(left, 12)) / 24); // 最后 12 枚逐枚升半个半音
    this._tone(f, 0.07, 0.1, 'triangle');
    this._tone(f * 2, 0.04, 0.04, 'sine', 0.01);
  }

  // 大奖开始出币：低音滚奏 + 一串上行
  payoutBig() {
    this._tone(98, 1.1, 0.14, 'sawtooth', 0, 196);
    [523, 659, 784, 1047, 1319, 1568, 2093].forEach((f, i) => this._tone(f, 0.18, 0.13, 'triangle', 0.1 + i * 0.07));
  }

  // 抽中的小球掉下来
  ballReward() {
    this._tone(700, 0.25, 0.14, 'sine', 0, 220);
    this._tone(1400, 0.12, 0.08, 'triangle', 0.02, 700);
  }

  // 进入红色 / 蓝色特殊状态
  specialEnter(color) {
    if (color === 'red') {
      // 警报式的两声 + 上行
      [660, 880, 660, 880].forEach((f, i) => this._tone(f, 0.16, 0.14, 'square', i * 0.16));
      [784, 988, 1319, 1760].forEach((f, i) => this._tone(f, 0.2, 0.14, 'triangle', 0.7 + i * 0.07));
      this._tone(110, 0.9, 0.12, 'sawtooth', 0, 220);
    } else {
      // 清亮的下行琶音再上行
      [2093, 1568, 1319, 1047, 1319, 1568, 2093].forEach((f, i) => this._tone(f, 0.22, 0.13, 'sine', i * 0.08));
      this._tone(262, 0.8, 0.08, 'triangle', 0, 523);
    }
  }

  specialEnd() {
    [1568, 1319, 1047, 784].forEach((f, i) => this._tone(f, 0.22, 0.13, 'triangle', i * 0.09));
  }

  // 狂热的免费连射
  feverShot() {
    this._tone(880, 0.08, 0.11, 'square', 0, 440);
  }

  // 狂热期间进筐
  feverHit() {
    [1319, 1760, 2637].forEach((f, i) => this._tone(f, 0.16, 0.16, 'triangle', i * 0.05));
    this._tone(220, 0.25, 0.1, 'square');
  }

  // 老虎机的转轮停下：一声闷响，后面的转轮音高依次升高
  reelStop(i = 0) {
    this._tone(300 + i * 90, 0.12, 0.16, 'square', 0, 150 + i * 45);
    this._tone(1200 + i * 300, 0.08, 0.1, 'triangle');
  }

  // 护栏升起 / 降下
  guard(on) {
    this._tone(on ? 220 : 440, 0.35, 0.09, 'sawtooth', 0, on ? 440 : 220);
  }

  fanfare() {
    [784, 988, 1175, 1568, 1175, 1568].forEach((f, i) => this._tone(f, 0.3, 0.18, 'triangle', i * 0.12));
  }

  // ---------- 终极大奖「金库大奖」----------

  // 熄灯登场：低音往下滑 + 一串上行的铃
  finaleEnter() {
    this._tone(220, 0.9, 0.18, 'sawtooth', 0, 70);
    [523, 659, 784, 1047, 1319].forEach((f, i) => this._tone(f, 0.25, 0.12, 'triangle', 0.5 + i * 0.09));
  }

  // 听牌：鼓点（两拍一组，响几组）
  reach() {
    for (let i = 0; i < 6; i++) {
      this._tone(110, 0.12, 0.25, 'square', i * 0.34, 55);
      this._tone(160, 0.08, 0.12, 'square', i * 0.34 + 0.17, 80);
    }
  }

  // 开闸：金属闸门 + 哗啦一声
  vaultOpen() {
    this._tone(180, 0.3, 0.16, 'square', 0, 90);
    for (let i = 0; i < 10; i++) this._tone(2200 + Math.random() * 2400, 0.08, 0.07, 'sine', 0.1 + i * 0.04);
  }

  // 硬币掉进金库（很轻）
  vaultIn() {
    this._tone(1800 + Math.random() * 600, 0.06, 0.05, 'triangle');
  }
}
