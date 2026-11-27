// 第三关的物理扩展（cfg.simExt）：左右两条进币轨、出币槽里的接币斗、星轮（disc.js）。
// 不 import three，能在 Node 里无头跑。接口说明见 src/machines/README.md。
//
// 对外（sim.ext 上能读的）：
//   disc          星轮的物理（Disc）
//   rails         [左, 右] 两条进币轨（machines/common/coinRail.js 的 CoinRail；画面读 riders / from / to）
//   basket        { x, halfOpen, y, z, z0, z1 }：接币斗的位置（每步更新；amp = 0 时不动）
//   lastPort      最近一次出币的那条轨 { side: -1 | 1, x, y, z, t }（x / y / z 是轨口）
//   lottery       规则层创建的抽奖机（createLottery 之后才有）
//   side          下一枚从哪边出：玩家按住方向键 / 指针在左半边就走左边，否则左右轮流
import { Disc } from './disc.js';
import { DiscLottery } from './lottery.js';
import { CoinRail } from '../common/coinRail.js';

export function createM3(sim) {
  const cfg = sim.cfg.m3;
  const disc = new Disc(sim.R, cfg.disc, sim.rng);
  disc.setHz(1 / sim.dt);
  const bk = cfg.basket;
  const rc = cfg.rail;

  // 两条进币轨：配置里写的是右边那条，左边镜像
  const rails = [-1, 1].map(
    (s) =>
      new CoinRail(sim, {
        from: { x: s * rc.x0, y: rc.y0, z: rc.z },
        to: { x: s * rc.x1, y: rc.y1, z: rc.z },
        v0: rc.v0,
        accel: rc.accel,
        vmax: rc.vmax[1],
        tip: rc.tip,
        jitter: rc.jitter,
      }),
  );

  const ext = {
    disc,
    rails,
    basket: { x: 0, halfOpen: bk.halfOpen, y: bk.y, z: bk.z, z0: bk.z0, z1: bk.z1 },
    lastPort: null,
    lottery: null,
    side: 1,
    _alt: 1,
    _input: null,

    // 投币口：两条轨之一。玩家有方向偏好就只用那一条（轨口被占着就返回 null 等下一步）；没有就轮流，一条被占就用另一条
    dropCoin() {
      const want = this._wantSide();
      const sides = want ? [want] : [this._alt, -this._alt];
      for (const s of sides) {
        const c = this._feed(s);
        if (c) {
          if (!want) this._alt = -s;
          return c;
        }
      }
      return null;
    },

    _wantSide() {
      const inp = this._input;
      if (!inp) return 0;
      if (inp.left && !inp.right) return -1;
      if (inp.right && !inp.left) return 1;
      if (inp.active && Math.abs(inp.x) > 0.12) return inp.x < 0 ? -1 : 1;
      return 0;
    },

    // 往 s 那一侧的轨上放一枚。返回轨上的「乘客」（规则层会在上面写 src，滚出轨口时带到真硬币上）
    _feed(s) {
      const rail = rails[s < 0 ? 0 : 1];
      const r = rail.drop();
      if (!r) return null;
      // 每枚硬币的出轨速度上限随机：快的落得靠中间，慢的落在轨口下面，硬币不会都堆在同一个地方。
      // vmax 是整条轨共用的，轨上同时最多两三枚，前一枚跟着变一点没关系
      rail.vmax = rc.vmax[0] + (rc.vmax[1] - rc.vmax[0]) * sim.rng();
      const e = rail.exitPos();
      // 核心的脚本（sim-test 等）会读 dropCoin() 返回值的 body / radius，按「刚生成的硬币」对待它。
      // 乘客还不是真硬币，这里给它垫一层：位置报轨口（真硬币就是在那里出现的）。common/coinRail.js 不动
      r.side = s;
      r.radius = sim.cfg.coin.radius;
      r.planar = false;
      r.body = { translation: () => rail.exitPos() };
      this.lastPort = { side: s, x: e.x, y: e.y, z: e.z, t: sim.time };
      return r;
    },

    setInput(input) {
      this._input = input;
      const w = this._wantSide();
      this.side = w || this._alt;
    },

    beforeStep(dt) {
      for (const r of rails) r.step(dt);
    },

    afterStep(dt) {
      // 星轮和硬币互不影响，跟着主模拟一起走
      disc.step(dt);
      // 接币斗：amp > 0 时判定范围匀速往返（三角波，按 sim.time 算，开局快照和脚本里都可复现）；现在 amp = 0，固定在正中间
      const b = this.basket;
      b.x = ((bk.amp * 2) / Math.PI) * Math.asin(Math.sin((sim.time * 2 * Math.PI) / bk.period));
      // 进筐：从出币口掉下去的那一刻，硬币中心正好在斗口以内。
      // 斗前后占满整条出币槽（z0 ~ z1），赢的硬币一定在这个范围里，所以只判左右
      const n = sim.events.length;
      for (let i = 0; i < n; i++) {
        const e = sim.events[i];
        if (e.type !== 'win' || e.coin.kind !== 'coin' || e.coin.basketed) continue;
        if (Math.abs(e.x - b.x) < b.halfOpen) {
          e.coin.basketed = true;
          sim.events.push({ type: 'basket', coin: e.coin, x: e.x, y: bk.y, z: e.z });
        }
      }
    },

    createLottery(wheelCfg, rng) {
      this.lottery = new DiscLottery(disc, wheelCfg, sim, rng);
      return this.lottery;
    },

    // 出币火花喷在最近出币的那条轨的轨口
    outletPos() {
      const p = this.lastPort;
      if (!p) return rails[1].exitPos();
      return { x: p.x, y: p.y, z: p.z };
    },
  };
  return ext;
}
