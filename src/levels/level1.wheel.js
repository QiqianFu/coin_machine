// 第一关的「显示器 + 奖励规则」配置：所有奖励数值、节奏都在这里调。
// 规则的实现在 src/rules.js（总状态机）、src/wheel.js（转盘）、src/slot.js（老虎机）；画面在 src/screen.js。
// 整局的数值可以用 node scripts/economy.mjs 跑模拟来看（回报率、过关用时、各奖项触发次数）。
//
// 显示器平时显示普通转盘；硬币穿过篮筐转一次。另外有三种特殊状态：
//   超级转盘    普通转盘转到「超级」格进入，奖励面值 10 ~ 100（一半积分一半硬币）
//   红色狂热    集齐 ballGoal 个红球进入：护栏升起，机器免费连射，进筐不转盘、直接加分（red.payAs）
//   蓝色老虎机  集齐 ballGoal 个蓝球进入：免费转几次老虎机，三个数字加起来是几就出几枚硬币（blue.payAs）
// 通关看积分（level1.js 的 rules.goal）。积分来源：推板前沿每掉下来一枚硬币 +1 分；转盘的奖励一半积分一半硬币
// （原来 N 枚的格子 = ceil(N/2) 分 + floor(N/2) 币，拆法在 src/prize.js；reward 里写了 points 就不拆）；
// 红色狂热进筐直接加分、蓝色老虎机全部给硬币（red.payAs / blue.payAs 可以改）。
// 硬币奖励分两种发法（payout.creditFrom）：小奖从顶部出币口一枚一枚出来，走钉板落下去，
// 和玩家自己投的一样能进筐再中奖；大奖（超级转盘的奖、或者一次不少于 creditFrom 枚硬币）不出币，直接加到玩家手里的硬币数上。
// 硬币奖的格子用 coinSeg(原面值, 图标) 生成：reward 拆成 { score, coins }，格子里分两行写「5分 / 5币」，横幅写「+5分 +5币」
import { coinSeg } from '../prize.js';

export default {
  ballGoal: 3, // 集齐几个同色小球进入对应的特殊状态（集齐后扣掉这么多，可以再集）

  // 显示器排版用：钉子的排布（要和 level1.js 的 pegRows 对上）。屏幕上的文字和数字都摆在两排钉子之间的空当里
  layout: {
    firstRow: 1.15, // 篮筐滑轨到上 / 下第一排钉子的距离
    rowPitch: 0.95, // 再往外每排的间距
  },

  // ---------- 出币口 ----------
  // 玩家投币、奖励出币、狂热连射共用顶部的一个出口，谁等得久谁先出（轮流），不会互相饿死
  outlet: {
    gap: 0.15, // 相邻两枚（不管是谁的）至少隔这么久：硬币出射速度 5.5，0.15 秒正好让出一个直径
    maxCoins: 600, // 场上硬币达到这个数就暂停奖励出币，等掉下去一些再继续（渲染上限是 700）
  },

  // 奖励出币的节奏：欠得少时一枚一枚慢慢出，欠得多时越出越快（大奖要有「哗哗往外喷」的气势）
  payout: {
    creditFrom: 15, // 一次奖励的硬币（拆分后真正要发的硬币数）不少于这么多枚（或者是超级奖）就不从出币口出，直接入账
    delay: 0.4, // 结果出来到第一枚出币的延迟
    gapSlow: 0.3, // 剩余不多于 slowBelow 枚时的间隔
    slowBelow: 6,
    gapFast: 0.15, // 剩余不少于 fastFrom 枚时的间隔（中间线性过渡）；不会小于 outlet.gap
    fastFrom: 30,
    bigFrom: 30, // 一次奖励不少于这么多枚算「大奖」，只影响表现（音效、火花）
  },

  ballDelay: 0.5, // 抽中小球到小球掉下来的延迟
  // 抽奖结果小概率附送一个金球（只给真的发奖、本身不送球的格子；0 = 不送）。第一关的转盘上有专门的金球格，这里不送
  goldChance: 0,
  overDelay: 9, // 没币了之后再等这么久没动静才算「硬币用完」

  // ---------- 转盘 ----------
  // 各格等大、等概率，指针停在哪一格就发哪一格的奖励。数组顺序就是转盘上从正上方开始顺时针的顺序。
  // 每一格的字段：
  //   label  结果横幅 / 提示条上显示的完整文字
  //   text   画在转盘格子里的短文字
  //   icon   格子里的图标：coin | coins | ballRed | ballBlue | ballGold | star | crown
  //   reward 奖励内容（三选一；coins 可以和 ball 组合）：
  //     coins: N           面值 N：自动拆成 ceil(N/2) 分 + floor(N/2) 枚硬币（硬币小额从出币口出，大额直接入账）。
  //                        一般用 coinSeg(N, 图标) 生成整格（label / text 跟着拆好的数写）
  //     coins: C, points: P  写了 points（哪怕是 0）就不拆：P 分 + C 枚硬币
  //     ball: 'red'|'blue'|'gold' 往第一层掉一个小球（小球比钉板的缝宽，走不了钉板）。
  //                        金球不触发特殊模式：推下前沿给 finale.goldPoints 分，并点亮终极大奖「金库大奖」的金灯（见 src/finale.js）
  //     super: true        进入超级转盘（只用在普通转盘里，而且只能有一格）
  //   jackpot: true 只影响表现（配色、音效更隆重）
  timing: {
    spin: 2.8, // 普通转盘从起转到停下的秒数
    superSpin: 3.4,
    show: 1.3, // 停下后展示结果的秒数（之后才轮到队列里的下一次）
    superShow: 2.2,
    superIntro: 1.2, // 屏幕切换到超级模式的过场
    superOutro: 0.7,
    minTurns: 3, // 每次至少转的整圈数
    extraTurns: 2, // 再随机加 0 ~ extraTurns 圈
    idleSpeed: 0.12, // 待机时慢慢自转的角速度（弧度/秒）
    // 排队多了就加快：等着的次数从 from 起，上面这些时长（和圈数）逐渐缩短，到 full 次时缩到 scale 倍。
    // 按住连投时大约每 2.6 秒进一次筐，正常转一次要 4 秒多，不加快的话队列会越排越长
    rush: { from: 2, full: 6, scale: 0.4 },
  },

  // 普通转盘：8 格，恰好 1 格是「超级转盘」
  normal: [
    coinSeg(2, 'coin'),
    coinSeg(5, 'coin'),
    { label: '红色小球', text: '红球', icon: 'ballRed', reward: { ball: 'red' } },
    { label: '金球', text: '金球', icon: 'ballGold', reward: { ball: 'gold' } },
    coinSeg(10, 'coins'),
    { label: '蓝色小球', text: '蓝球', icon: 'ballBlue', reward: { ball: 'blue' } },
    coinSeg(3, 'coin'),
    { label: '超级转盘', text: '超级', icon: 'star', reward: { super: true } },
  ],

  // 超级转盘：8 格，全是面值 10 起步的大数（拆完是 5 分 + 5 币起步），硬币部分全部直接入账
  super: [
    coinSeg(10, 'coins'),
    coinSeg(20, 'coins'),
    coinSeg(15, 'coins'),
    coinSeg(30, 'coins'),
    coinSeg(10, 'coins'),
    coinSeg(50, 'coins'),
    coinSeg(20, 'coins'),
    coinSeg(100, 'crown', { jackpot: true }),
  ],

  // ---------- 红色狂热（集齐红球）----------
  // 护栏升起（两侧不漏币），机器免费连射 shots 枚；狂热期间硬币进筐不转转盘，每进一枚直接发 perBasket（payAs = 'points' 时是积分、不出币）。
  // 连射的硬币本身照样走钉板落到台面上，从前沿掉下来也照样 +1 分 +1 币。
  // 免费射出的、玩家自己投的、奖励出的硬币进筐都算（玩家可以趁机多投、瞄准篮筐）。
  red: {
    name: '红色狂热',
    payAs: 'points', // 进筐的奖励发成什么：'points' 积分（不出币）| 'coins' 硬币（和其它奖励一样小额出币口出、大额直接入账）
    intro: 1.6, // 进场过场（护栏在这时升起）
    shots: 10, // 免费连射的枚数
    gap: 0.7, // 连射间隔
    // 每次进筐直接发的分数（或枚数，看 payAs）。要比「转一次普通转盘的平均所得」高一点，
    // 这样狂热期间玩家自己多投几枚是划算的（否则最优玩法反而是停手等狂热结束）
    perBasket: 10,
    tail: 2.8, // 最后一枚射出后再等这么久（让它走完钉板）才结束
    outro: 2.0, // 结算画面
    guardExtra: 8, // 狂热结束后护栏再多留的秒数
  },

  // ---------- 蓝色老虎机（集齐蓝球）----------
  // 免费转 spins 次。每个转轮等概率停在 reel 里的一格，停在哪格就是哪格（和转盘一样先定位置再反查）；
  // 三个数字加起来是几就发几枚（payAs = 'coins'：全部是硬币，不加分）；三个一样再乘 tripleMult。
  blue: {
    name: '蓝色老虎机',
    payAs: 'coins', // 老虎机的和发成什么：'coins' 硬币 | 'points' 积分
    intro: 1.6,
    spins: 2,
    reel: [2, 3, 5, 2, 3, 8, 2, 3], // 转轮带上的数字，按滚过中线的先后顺序（三个转轮用同一条）；最大的那个画成金色
    tripleMult: 3,
    spin: 1.5, // 第一个转轮从起转到停下的秒数
    reelGap: 0.7, // 后面每个转轮比前一个晚停这么久
    minTurns: 2, // 每个转轮至少转的整圈数（后面的转轮每个多转 1 圈）
    show: 1.8, // 每次停下后展示结果的秒数
    outro: 1.6,
  },
};
