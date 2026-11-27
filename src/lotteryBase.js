// 关卡自定义「抽奖机」的基类（第三关起）。规则层（rules.js）和显示器（screen.js）只认下面这套接口，
// 和 wheel.js 的 Wheel、ballLottery.js 的 BallLottery 是同一套；新关卡的抽奖装置继承它，按需覆盖即可。
// 不依赖渲染，能在 Node 里跑。
//
// 规则层怎么用它：
//   硬币进筐（sim.events 里出现 { type: 'basket' }）→ lottery.enqueue()    排一次抽奖
//   每个物理步 → lottery.update(dt)，然后读 lottery.events（读完清空）：
//     { type: 'start', mode }                               一次抽奖开始了（只用来播音效）
//     { type: 'result', mode, index, seg, show, x, y, z }   出结果了，按 seg.reward 发奖：
//         seg = { label, text, reward }；reward 三选一（可以组合 coins + ball）：
//           { coins: N }             面值 N：自动拆成 ceil(N/2) 分 + floor(N/2) 枚硬币（硬币小额从出币口出，大额直接入账，见 rules._pay）
//           { coins: C, points: P }  写了 points（哪怕是 0）就不拆：P 分 + C 枚硬币（见 src/prize.js）
//           { ball: 'red'|'blue' }   往台面上掉一个小球
//           { super: true }          这一格本身不发东西（表示进入了下一阶段，只显示横幅）
//         mode: 'normal' | 'super'（super 的奖励无论多少都直接入账）；index 是统计用的格号，没有就给 -1；
//         show 是结果横幅停留的秒数；x / y / z 是结果发生处的世界坐标（火花喷在那里），可以不给
//     { type: 'mode', mode }                                进入 / 离开超级阶段（机身灯光变金）
//     { type: 'feed' }                                      可选：一个球 / 一次机会进了排队区（只播音效）
//   lottery.busy     还有没结算完的（排着队的、进行中的）。为真时不会判「硬币用完」
//   lottery.pending  排着队还没开始的次数（HUD 上显示）
//
// seg.reward 不必来自固定的奖励表：比如「接到几枚就发几枚」可以当场拼一个
//   { label: `接到 ${n} 枚 ${prizeLabel({ coins: n })}`, text: `×${n}`, reward: { coins: n } }（prizeLabel 在 src/prize.js）
export class LotteryBase {
  constructor(cfg, rng = Math.random) {
    this.cfg = cfg; // 这一关的 levelN.wheel.js
    this.rng = rng;
    this.physical = true; // 不占显示器：红 / 蓝特殊状态期间照常进行、照常发奖
    this.mode = 'normal'; // 'normal' | 'super'，决定机身灯光的主题
    this.state = 'idle'; // 'idle' | 'spin'（给显示器调亮度用）
    this.superBlend = 0; // 0 → 1：超级阶段的过渡量（机身灯光按它变金）
    // 下面几项只有显示器上的虚拟转盘用得到，自定义装置保持默认值就行
    this.angle = 0;
    this.speed = 0;
    this.pop = 1;
    this.ticks = 0;
    this.dur = 1.2;
    this.result = null; // 最近一次结果 { serial, mode, index, seg }
    this.serial = 0;
    this.dots = [];
    this.events = [];
    this.queued = 0; // 排着队还没开始的次数
  }

  get segments() {
    return this.cfg[this.mode] || [];
  }

  get busy() {
    return this.queued > 0 || this.state !== 'idle';
  }

  get pending() {
    return this.queued;
  }

  // 显示器是不是空着（能让给红 / 蓝特殊状态）
  get screenFree() {
    return true;
  }

  // 排一次抽奖。mode: 'super' 是调试入口（__game.debugSpin('super')）用的，可以不支持
  enqueue({ mode = 'normal' } = {}) {
    this.queued++;
  }

  update(dt) {}

  // 出结果：记下来并通知规则层发奖
  emitResult(mode, index, seg, pos = {}, show = this.dur) {
    this.result = { serial: ++this.serial, mode, index, seg };
    this.events.push({ type: 'result', mode, index, seg, show, x: pos.x, y: pos.y, z: pos.z });
  }
}
