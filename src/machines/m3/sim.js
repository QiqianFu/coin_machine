// 第三关的物理扩展（cfg.simExt）：左右两门发射炮、出币口外的小篮子、星轮（disc.js）。
// 不 import three，能在 Node 里无头跑。接口说明见 src/machines/README.md。
//
// 对外（sim.ext 上能读的）：
//   disc          星轮的物理（Disc）
//   basket        { x, halfOpen, y, z }：篮子此刻的位置（每步更新）
//   lastPort      最近一次开炮的炮口 { side: -1 | 1, x, y, z, t }
//   lottery       规则层创建的抽奖机（createLottery 之后才有）
//   side          下一炮从哪边打：玩家按住方向键 / 指针在左半边就打左边，否则左右轮流
import { Disc } from './disc.js';
import { DiscLottery } from './lottery.js';

export function createM3(sim) {
  const cfg = sim.cfg.m3;
  const disc = new Disc(sim.R, cfg.disc, sim.rng);
  disc.setHz(1 / sim.dt);
  const bk = cfg.basket;
  const lc = cfg.launch;

  const ext = {
    disc,
    basket: { x: 0, halfOpen: bk.halfOpen, y: bk.y, z: bk.z },
    lastPort: null,
    lottery: null,
    side: 1,
    _alt: 1,
    _input: null,

    // 投币口：两门炮之一。玩家有方向偏好就只用那一门（被占着就返回 null 等下一步）；没有就轮流，一门被占就用另一门
    dropCoin() {
      const want = this._wantSide();
      const sides = want ? [want] : [this._alt, -this._alt];
      for (const s of sides) {
        const c = this._fire(s);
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

    _fire(s) {
      const x = s * lc.portX;
      const y = lc.portY;
      const z = lc.portZ;
      for (const c of sim.coins) {
        if (c.state !== 'live') continue;
        const p = c.body.translation();
        if (Math.hypot(p.x - x, p.y - y, p.z - z) < lc.clear) return null;
      }
      const rnd = (r) => r[0] + (r[1] - r[0]) * sim.rng();
      const coin = sim.spawnCoin({
        x,
        y,
        z,
        vel: { x: -s * rnd(lc.speedX), y: rnd(lc.speedY), z: rnd(lc.speedZ) },
        angvel: { x: 0, y: lc.spin * (sim.rng() < 0.5 ? -1 : 1), z: 0 },
      });
      this.lastPort = { side: s, x, y, z, t: sim.time };
      return coin;
    },

    setInput(input) {
      this._input = input;
      const w = this._wantSide();
      this.side = w || this._alt;
    },

    afterStep(dt) {
      // 星轮和硬币互不影响，跟着主模拟一起走
      disc.step(dt);
      // 篮子：沿横杆匀速往返（三角波，按 sim.time 算，开局快照和脚本里都可复现）
      const b = this.basket;
      b.x = ((bk.amp * 2) / Math.PI) * Math.asin(Math.sin((sim.time * 2 * Math.PI) / bk.period));
      // 进筐：从出币口掉下去的那一刻，硬币中心正好在篮口以内
      const n = sim.events.length;
      for (let i = 0; i < n; i++) {
        const e = sim.events[i];
        if (e.type !== 'win' || e.coin.kind !== 'coin' || e.coin.basketed) continue;
        if (Math.abs(e.x - b.x) < b.halfOpen) {
          e.coin.basketed = true;
          sim.events.push({ type: 'basket', coin: e.coin, x: e.x, y: bk.y, z: bk.z });
        }
      }
    },

    createLottery(wheelCfg, rng) {
      this.lottery = new DiscLottery(disc, wheelCfg, sim, rng);
      return this.lottery;
    },

    // 出币火花喷在最近开炮的炮口
    outletPos() {
      const p = this.lastPort;
      if (!p) return { x: lc.portX, y: lc.portY, z: lc.portZ };
      return { x: p.x, y: p.y, z: p.z };
    },
  };
  return ext;
}
