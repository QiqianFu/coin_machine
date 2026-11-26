// 老虎机（蓝色特殊状态用）的状态机。和 wheel.js 一样只管「什么时候转、停在哪」，不依赖渲染，可以在 Node 里单独跑。
//
// 诚实性：每个转轮各自在整条转轮带上均匀抽一格作为停止位置，转轮缓停到那一格；
// 结果是全部停下之后根据「中线上实际是哪一格」反查出来的（indexAt），不是先定结果再配动画。
// 每格等高，所以等概率；三个转轮互相独立。
//
// 位置约定：pos 是转轮带滚过的格数（只增不减），中线上的格子 = round(pos) mod 格数。
//
// 状态：idle 待机 → spin 转动（转轮从左到右依次停）→ show 展示结果 → idle
// 事件（外部读完后清空 events）：
//   { type: 'start' }
//   { type: 'tick', reel }                               第 reel 个转轮滚过一格
//   { type: 'reelStop', reel, index, value }
//   { type: 'result', indices, values, sum, triple }     全停了。发多少由规则层按 sum / triple 算

const mod = (a, n) => ((a % n) + n) % n;

export class Slot {
  // cfg: { reel: [数字...], spin, reelGap, minTurns, show }；count 是转轮个数
  constructor(cfg, rng = Math.random, count = 3) {
    this.cfg = cfg;
    this.rng = rng;
    this.state = 'idle';
    this.t = 0;
    this.dur = 0;
    this.reels = Array.from({ length: count }, (_, i) => ({
      pos: i * 2 + 1, // 待机时三个转轮错开，别一上来就是三个一样
      p0: 0,
      p1: 0,
      dur: 0,
      stopped: true,
      cell: 0,
    }));
    this.events = [];
    this.result = null; // 最近一次结果 { serial, indices, values, sum, triple }
    this.serial = 0;
  }

  get busy() {
    return this.state !== 'idle';
  }

  // 中线上此刻是第几格
  static indexAt(pos, n) {
    return mod(Math.round(pos), n);
  }

  // 开始转一次。force（[格, 格, 格]，可以含 null）只给调试入口用
  start(force = null) {
    const c = this.cfg;
    const n = c.reel.length;
    this.reels.forEach((r, i) => {
      // 均匀抽停在第几格
      let k = Math.min(n - 1, Math.floor(this.rng() * n));
      if (force && force[i] != null) k = mod(force[i], n);
      r.p0 = r.pos;
      // 从当前位置往前滚若干整圈，再滚到第 k 格正好落在中线上
      r.p1 = (Math.floor(r.pos / n) + 1 + c.minTurns + i) * n + k;
      r.dur = c.spin + i * c.reelGap;
      r.stopped = false;
      r.cell = Math.floor(r.pos + 0.5);
    });
    this.state = 'spin';
    this.t = 0;
    this.events.push({ type: 'start' });
  }

  update(dt) {
    if (this.state === 'spin') {
      this.t += dt;
      const strip = this.cfg.reel;
      let all = true;
      this.reels.forEach((r, i) => {
        if (r.stopped) return;
        const u = Math.min(1, this.t / r.dur);
        r.pos = r.p0 + (r.p1 - r.p0) * (1 - Math.pow(1 - u, 3)); // 三次缓出
        const cell = Math.floor(r.pos + 0.5);
        if (cell !== r.cell) {
          r.cell = cell;
          this.events.push({ type: 'tick', reel: i });
        }
        if (u >= 1) {
          r.pos = r.p1;
          r.stopped = true;
          const index = Slot.indexAt(r.pos, strip.length);
          this.events.push({ type: 'reelStop', reel: i, index, value: strip[index] });
        } else {
          all = false;
        }
      });
      if (all) this._finish();
    } else if (this.state === 'show') {
      this.t += dt;
      if (this.t >= this.dur) this.state = 'idle';
    }
  }

  _finish() {
    const strip = this.cfg.reel;
    // 结果从停下的位置反查：中线上是哪格就是哪格
    const indices = this.reels.map((r) => Slot.indexAt(r.pos, strip.length));
    const values = indices.map((i) => strip[i]);
    const sum = values.reduce((a, b) => a + b, 0);
    const triple = values.every((v) => v === values[0]);
    this.result = { serial: ++this.serial, indices, values, sum, triple };
    this.events.push({ type: 'result', indices, values, sum, triple });
    this.state = 'show';
    this.t = 0;
    this.dur = this.cfg.show;
  }
}
