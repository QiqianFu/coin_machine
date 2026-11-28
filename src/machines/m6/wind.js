// 第六关的阵风：峡谷里沿 x（左右）吹的风。不依赖 three。
//
// 风是一个横向加速度 w（世界单位 / 秒²，正 = 往 +x 吹）。每隔 gust 秒（随机，sim.rng）换一个新的目标值，
// 用 ease 秒平滑地变过去（缓入缓出），所以风向袋、风车、风滚草的变化都是连续的。
// 目标值：calmChance 的概率是「几乎无风」（|w| < calm），否则在 [min, max] 里取大小、随机取方向。
// 作用（m6/sim.js 每步调 apply）：
//   空中飞的硬币 / 小球（离坡面 > 0.5）   加速度 w（落点横向漂，「要修正瞄准、但不会打不中」）
//   贴着坡面滑的                         加速度 w × groundK（很小）
//   抽奖的火箭                           加速度 w × rocketK（在火箭自己的世界里，见 rocket.js）
// 脚本里固定风：wind.fix(w)（之后不再变），wind.fix(null) 放开。
export class Wind {
  constructor(cfg, rng) {
    this.cfg = cfg;
    this.rng = rng;
    this.w = 0; // 此刻的风
    this.from = 0;
    this.to = 0;
    this.t = 0; // 这一阵变化走了多久
    this.ease = cfg.ease;
    this.next = cfg.gust[0];
    this.fixed = null;
    this.gusts = 0;
    this._pick(true);
  }

  // 固定风（测试 / 控制台）：fix(3) 往右吹 3；fix(null) 放开
  fix(w) {
    this.fixed = w === null || w === undefined ? null : Number(w);
    if (this.fixed !== null) this.w = this.from = this.to = this.fixed;
  }

  _pick(first = false) {
    const c = this.cfg;
    const r = this.rng;
    let mag;
    if (r() < c.calmChance) mag = r() * c.calm;
    else mag = c.min + (c.max - c.min) * r();
    const dir = r() < 0.5 ? -1 : 1;
    this.from = this.w;
    this.to = first ? 0 : dir * mag;
    this.t = 0;
    this.ease = c.ease * (0.7 + 0.6 * r());
    this.next = c.gust[0] + (c.gust[1] - c.gust[0]) * r();
    this.gusts++;
  }

  step(dt) {
    if (this.fixed !== null) {
      this.w = this.fixed;
      return;
    }
    this.t += dt;
    const u = Math.min(1, this.t / this.ease);
    const k = u * u * (3 - 2 * u);
    // 加一点很小的抖动（真风是一阵一阵的），频率低、幅度只有当前风的一成
    const flutter = 1 + 0.1 * Math.sin(this.t * 2.3) * Math.sin(this.t * 0.9 + 1);
    this.w = (this.from + (this.to - this.from) * k) * flutter;
    if (this.t >= this.next) this._pick();
  }

  // 风的强度 0 ~ 1（画面用：风向袋鼓起来多少、风车转多快）
  get strength() {
    return Math.min(1, Math.abs(this.w) / this.cfg.max);
  }
}
