// 三关共用的「进币轨」（物理侧，不依赖 three）：两片半高的金属片夹着一条正好一枚硬币厚的缝，
// 硬币立着夹在中间，顺着斜轨滚下来，从末端滚出去、倒在台面上。画面在 coinRailView.js。
//
// 轨上的硬币是「摆」的（沿轨道按速度走，不会卡）；滚出轨口的那一刻变成真硬币交给物理引擎：
// 立着、带着沿轨方向的速度和对应的滚动角速度，再加一点侧倾的角速度让它很快倒下。
//
// 用法（在关卡的 simExt 里）：
//   const rail = new CoinRail(sim, { from: { x, y, z }, to: { x, y, z }, ... });
//   dropCoin() { return rail.drop(); }      // 返回「乘客」对象（规则层会在上面写 src），轨口被占着返回 null
//   beforeStep(dt) { rail.step(dt); }       // 要在 world.step 之前调
//   rail.offset.x = ...                      // 可选：整条轨每步平移（比如小幅度左右摆），画面会跟着
//   rail.setEnds(from, to)                   // 可选：运行中改轨道的两端（第五关玩家调角度用）。轨上的硬币保持
//                                            //   离上端的距离 s 不变、跟着轨道一起转；长度变了的话 s 超过新长度的那几枚下一步就出轨。
//                                            //   每调一次 rail.ver 加 1，画面看到它变了就重新摆朝向（画面只转不伸缩，长度别改）
// 画面侧读 rail.riders（轨上的硬币）和 rail.from / to / dir / axis / rot / offset。
export class CoinRail {
  constructor(sim, opt) {
    this.sim = sim;
    this.from = { ...opt.from }; // 轨道上端（硬币出现的地方，通常藏在机身 / 罩子里）
    this.to = { ...opt.to }; // 轨道下端（出口）。两个点都是硬币中心走的线，不是金属片的位置
    this.offset = { x: 0, y: 0, z: 0 }; // 整条轨的平移量，关卡每步可以改
    this.v0 = opt.v0 ?? 2; // 刚出现时的速度
    this.accel = opt.accel ?? 14; // 沿轨的加速度（斜轨上滚动的硬币）
    this.vmax = opt.vmax ?? 7; // 轨上的最高速度，也就是出轨速度的上限
    this.jitter = opt.jitter ?? 0.1; // 出轨速度 ±10% 随机
    this.tip = opt.tip ?? 8; // 出轨时侧倾的角速度（弧度/秒，方向随机）：越大倒得越快
    this.gap = opt.gap ?? sim.cfg.coin.radius * 2 + 0.1; // 轨上相邻两枚硬币的最小间距
    this.dir = { x: 0, y: 0, z: 0 };
    this.axis = { x: 0, y: 0, z: 0 };
    this.rot = { x: 0, y: 0, z: 0, w: 1 };
    this.ver = 0; // setEnds() 调一次加 1
    this._orient();
    this.riders = []; // 轨上的硬币，从前到后：{ s, v, x, y, z, spin, src }
    this.serial = 0;
  }

  // 由 from / to 算长度、方向、硬币的轴和立着的姿态。原地改 dir / axis / rot（别处可能拿着这几个对象的引用）
  _orient() {
    const dx = this.to.x - this.from.x;
    const dy = this.to.y - this.from.y;
    const dz = this.to.z - this.from.z;
    this.len = Math.hypot(dx, dy, dz);
    Object.assign(this.dir, { x: dx / this.len, y: dy / this.len, z: dz / this.len });
    // 硬币的轴（圆柱的局部 y）：水平、垂直于轨道。四元数把 (0,1,0) 转到这根轴上
    const h = Math.hypot(dx, dz) || 1;
    const ax = dz / h; // 轴 = 竖直 × 轨道方向（水平分量）
    const az = -dx / h;
    const s = Math.SQRT1_2;
    Object.assign(this.axis, { x: ax, y: 0, z: az });
    Object.assign(this.rot, { x: az * s, y: 0, z: -ax * s, w: s });
  }

  // 运行中改轨道两端（见文件头）。轨上的硬币当场按新的轨道重新摆位置：每一步转的角度很小，看起来是跟着轨道一起转
  setEnds(from, to) {
    Object.assign(this.from, from);
    Object.assign(this.to, to);
    this._orient();
    this.ver++;
    for (const r of this.riders) this._place(r);
  }

  // 放一枚硬币到轨道上端。轨口还被上一枚占着就返回 null
  drop() {
    const last = this.riders[this.riders.length - 1];
    if (last && last.s < this.gap) return null;
    const r = { id: ++this.serial, s: 0, v: this.v0, x: 0, y: 0, z: 0, spin: 0, src: undefined, kind: 'rider' };
    // 乘客还没有刚体，但调用方（比如 scripts/sim-test.mjs）会把 dropCoin() 的返回值当硬币读，
    // 所以垫一个只读的 body 和几个硬币上常读的字段
    r.radius = this.sim.cfg.coin.radius;
    r.state = 'live';
    r.planar = false;
    r.body = {
      translation: () => ({ x: r.x, y: r.y, z: r.z }),
      linvel: () => ({ x: this.dir.x * r.v, y: this.dir.y * r.v, z: this.dir.z * r.v }),
      rotation: () => this.rot,
      isSleeping: () => false,
    };
    this._place(r);
    this.riders.push(r);
    return r;
  }

  _place(r) {
    r.x = this.from.x + this.offset.x + this.dir.x * r.s;
    r.y = this.from.y + this.offset.y + this.dir.y * r.s;
    r.z = this.from.z + this.offset.z + this.dir.z * r.s;
  }

  // 出口此刻的位置（出币火花喷在这里）
  exitPos() {
    return { x: this.to.x + this.offset.x, y: this.to.y + this.offset.y, z: this.to.z + this.offset.z };
  }

  step(dt) {
    const sim = this.sim;
    const R = sim.cfg.coin.radius;
    const list = this.riders;
    let limit = Infinity;
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      r.v = Math.min(this.vmax, r.v + this.accel * dt);
      let s = r.s + r.v * dt;
      if (s > limit) {
        s = limit;
        r.v = Math.min(r.v, i > 0 ? list[i - 1].v : r.v);
      }
      r.spin += (s - r.s) / R;
      r.s = s;
      limit = s - this.gap;
      this._place(r);
    }
    // 滚出轨口：变成真硬币
    while (list.length && list[0].s >= this.len) {
      const r = list.shift();
      const v = r.v * (1 + (sim.rng() * 2 - 1) * this.jitter);
      const d = this.dir;
      const e = this.exitPos();
      const w = v / R; // 滚动的角速度，绕「竖直 × 前进方向」那根轴
      const tip = (sim.rng() < 0.5 ? -1 : 1) * this.tip;
      const h = Math.hypot(d.x, d.z) || 1;
      const coin = sim.spawnCoin({
        x: e.x,
        y: e.y,
        z: e.z,
        rot: this.rot,
        vel: { x: d.x * v, y: d.y * v, z: d.z * v },
        angvel: { x: this.axis.x * w + (d.x / h) * tip, y: 0, z: this.axis.z * w + (d.z / h) * tip },
      });
      coin.src = r.src; // 规则层写在乘客上的来源（player / bonus / fever）带到真硬币上
    }
  }
}
