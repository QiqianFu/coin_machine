// 第六关的「显示器 + 奖励规则」配置。
// 抽奖不在显示器上（screen: 'plain'），是峡谷上空那一圈奖品气球（规则见 src/machines/m6/lottery.js）：
//   硬币落进火车的矿斗 → 右山发射架点一枚烟花火箭 → 撞上哪个气球发哪个气球的奖：下面的 normal 表，顺序 = 气球的编号
//   （编号 0 在气球轮圆心的正右边，按轮子转的方向（逆时针）往后排）
//   撞上「超级」气球 → 超级阶段：气球圈换成 super 表（金色）、转速变了，发射架连发 5 枚
// 各气球等大、相邻相切，撞上哪个完全由物理决定（实测分布见 scripts/m6-test.mjs rocket）。
// 硬币奖和第一关一样拆成一半积分一半硬币（拆法在 src/prize.js）；超级表的硬币直接入账。
// 红色狂热进筐加分，蓝色老虎机给硬币（沿用第一关的 red.payAs / blue.payAs）。
import level1 from './level1.wheel.js';
import { coinSeg } from '../prize.js';

export default {
  ...level1,

  screen: 'plain', // 显示器上不画转盘，只留背景、结果横幅和「出币中」计数牌
  superName: '超级气球', // 超级阶段时 HUD 上显示的状态名（作弊按钮也用它）

  timing: {
    ...level1.timing,
    show: 1.3,
    superShow: 1.6,
  },

  goldChance: 0,

  // 普通气球：12 个（数组顺序 = 气球编号）
  normal: [
    coinSeg(4, 'coin'),
    coinSeg(8, 'coins'),
    { label: '红色小球', text: '红球', icon: 'ballRed', reward: { ball: 'red' } },
    coinSeg(6, 'coin'),
    coinSeg(12, 'coins'),
    { label: '金球', text: '金球', icon: 'ballGold', reward: { ball: 'gold' } },
    coinSeg(5, 'coin'),
    { label: '超级气球！', text: '超级', icon: 'star', reward: { super: true } },
    coinSeg(10, 'coins'),
    { label: '蓝色小球', text: '蓝球', icon: 'ballBlue', reward: { ball: 'blue' } },
    coinSeg(3, 'coin'),
    coinSeg(16, 'coins'),
  ],

  // 超级气球：12 个金色的大奖（硬币部分直接入账）；最大的一格 jackpot = 金库大奖的另一个触发（见 src/finale.js）
  super: [
    coinSeg(20, 'coins'),
    coinSeg(30, 'coins'),
    { ...coinSeg(20, 'ballGold', { ball: 'gold' }), label: '+10分 +10币 + 金球', text: '10分10币\n+金球' },
    coinSeg(40, 'coins'),
    coinSeg(25, 'coins'),
    coinSeg(60, 'coins'),
    coinSeg(20, 'coins'),
    coinSeg(150, 'crown', { jackpot: true }),
    coinSeg(30, 'coins'),
    { ...coinSeg(24, 'ballRed', { ball: 'red' }), label: '+12分 +12币 + 红球', text: '12分12币\n+红球' },
    coinSeg(50, 'coins'),
    { ...coinSeg(24, 'ballBlue', { ball: 'blue' }), label: '+12分 +12币 + 蓝球', text: '12分12币\n+蓝球' },
  ],
};
