// 第三关的「奖励规则」配置。抽奖装置是推板上方那面竖直的大圆盘「星轮」（物理见 src/machines/m3/disc.js，尺寸见 level3.js）：
//   硬币从出币口正好掉进出币槽正中的接币斗 → 机顶右边的储球斗放一个银球进管子 → 球从盘顶落下，穿过钉阵和两个小转盘，
//   落进外圈哪个坑就发哪个坑的奖（normal 表，数组顺序 = 坑的编号，沿外圈逆时针数）。
// 落进哪个坑完全由物理决定，各坑等宽，实测等概率（node scripts/m3-test.mjs 400）。
// 显示器上不画转盘（screen: 'plain'），只留结果横幅；红色狂热 / 蓝色老虎机、出币口的节奏都沿用第一关。
//
// 每一格除了核心认识的 reward（coins / ball / super），还可以带这一关自己的特效（machines/m3/lottery.js 执行）：
//   multi: N   分裂：N 个银球直接从管口落进盘里（免费再抽 N 次）
//   rain: N    金币雨：N 枚硬币从星轮底下倒到推板上
//   more: N    （超级表）流星雨再加 N 个金球
// 普通表里 reward.super 那一格 = 进入「流星雨」：外圈翻成超级表、反转加速，superBalls 个金球接连落进盘里，
// 金球都落完了才翻回来。超级表的奖励无论多少都直接入账。
// color 是这一格在外圈上的底色（画面用）。
import level1 from './level1.wheel.js';

export default {
  ...level1,
  screen: 'plain',
  superName: '流星雨', // HUD 上显示的状态名

  superBalls: 5, // 流星雨的金球数
  superGap: 0.5, // 金球之间的间隔（秒）
  rainGap: 0.07, // 金币雨每枚之间的间隔

  timing: {
    ...level1.timing,
    show: 1.3, // 结果横幅停留的秒数（和球在坑里停留的时间 m3.disc.timing.hold 一致）
    superShow: 1.3,
  },

  // 16 个坑（顺序 = 沿外圈逆时针）
  normal: [
    { label: '硬币 ×2', text: '×2', icon: 'coin', color: '#2f7cf6', reward: { coins: 2 } },
    { label: '红色小球', text: '红球', icon: 'ballRed', color: '#e8344a', reward: { ball: 'red' } },
    { label: '硬币 ×5', text: '×5', icon: 'coin', color: '#22b35e', reward: { coins: 5 } },
    { label: '分裂！再来 2 球', text: '分裂', icon: 'star', color: '#9b4dff', reward: {}, multi: 2 },
    { label: '硬币 ×3', text: '×3', icon: 'coin', color: '#f0b320', reward: { coins: 3 } },
    { label: '蓝色小球', text: '蓝球', icon: 'ballBlue', color: '#1f9be0', reward: { ball: 'blue' } },
    { label: '硬币 ×10', text: '×10', icon: 'coins', color: '#22b35e', reward: { coins: 10 } },
    { label: '金币雨 ×12', text: '金币雨', icon: 'coins', color: '#ff7a1a', reward: {}, rain: 12 },
    { label: '流星雨！', text: '流星', icon: 'crown', color: '#ffd21f', reward: { super: true }, jackpot: true },
    { label: '硬币 ×2', text: '×2', icon: 'coin', color: '#2f7cf6', reward: { coins: 2 } },
    { label: '红色小球', text: '红球', icon: 'ballRed', color: '#e8344a', reward: { ball: 'red' } },
    { label: '硬币 ×5', text: '×5', icon: 'coin', color: '#22b35e', reward: { coins: 5 } },
    { label: '分裂！再来 2 球', text: '分裂', icon: 'star', color: '#9b4dff', reward: {}, multi: 2 },
    { label: '硬币 ×3', text: '×3', icon: 'coin', color: '#f0b320', reward: { coins: 3 } },
    { label: '蓝色小球', text: '蓝球', icon: 'ballBlue', color: '#1f9be0', reward: { ball: 'blue' } },
    { label: '硬币 ×8', text: '×8', icon: 'coins', color: '#22b35e', reward: { coins: 8 } },
  ],

  // 流星雨阶段：外圈翻过来，全是大奖
  super: [
    { label: '硬币 ×10', text: '×10', icon: 'coins', color: '#c98a12', reward: { coins: 10 } },
    { label: '硬币 ×20', text: '×20', icon: 'coins', color: '#e0a21c', reward: { coins: 20 } },
    { label: '硬币 ×15', text: '×15', icon: 'coins', color: '#c98a12', reward: { coins: 15 } },
    { label: '流星 +3！', text: '+3球', icon: 'star', color: '#ff4fd8', reward: { super: true }, more: 3 },
    { label: '硬币 ×30', text: '×30', icon: 'coins', color: '#e0a21c', reward: { coins: 30 } },
    { label: '硬币 ×10', text: '×10', icon: 'coins', color: '#c98a12', reward: { coins: 10 } },
    { label: '金币雨 ×30', text: '金币雨', icon: 'coins', color: '#ff7a1a', reward: { coins: 10 }, rain: 30 },
    { label: '硬币 ×20', text: '×20', icon: 'coins', color: '#e0a21c', reward: { coins: 20 } },
    { label: '大奖！硬币 ×100', text: '×100', icon: 'crown', color: '#ff2d2d', reward: { coins: 100 }, jackpot: true },
    { label: '硬币 ×15', text: '×15', icon: 'coins', color: '#c98a12', reward: { coins: 15 } },
    { label: '硬币 ×50', text: '×50', icon: 'coins', color: '#e0a21c', reward: { coins: 50 } },
    { label: '流星 +3！', text: '+3球', icon: 'star', color: '#ff4fd8', reward: { super: true }, more: 3 },
    { label: '硬币 ×20', text: '×20', icon: 'coins', color: '#e0a21c', reward: { coins: 20 } },
    { label: '硬币 ×10', text: '×10', icon: 'coins', color: '#c98a12', reward: { coins: 10 } },
    { label: '硬币 ×30', text: '×30', icon: 'coins', color: '#e0a21c', reward: { coins: 30 } },
    { label: '硬币 ×25', text: '×25', icon: 'coins', color: '#c98a12', reward: { coins: 25 } },
  ],
};
