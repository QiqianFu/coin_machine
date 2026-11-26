// 第二关的「显示器 + 奖励规则」配置。
// 和第一关的区别：抽奖不再是显示器上的虚拟转盘，而是机器左边那座实体的「转盘塔」（物理见 src/roulette.js，尺寸见 level2.js）。
//   硬币穿过篮筐 → 塔顶螺旋管放出一个球 → 球在第一层盘上滚，落进哪个洞就发哪个奖（normal 表，顺序 = 洞的编号）
//   落进「通洞」（super: true 那一格）的球不停留，掉到第二层盘 → 落进哪个洞发哪个奖（super 表）
// 落进哪个洞完全由物理决定，各洞等大，实测等概率（node scripts/roulette-test.mjs 900）。
// 显示器平时是第一层盘的俯视图（球的位置实时画在上面），球掉到第二层时切到第二层的俯视图。
// 红色狂热 / 蓝色老虎机、出币口、奖励出币的节奏都沿用第一关。
import level1 from './level1.wheel.js';

export default {
  ...level1,

  superName: '超级大奖', // 球在第二层时 HUD 上显示的状态名

  timing: {
    ...level1.timing,
    show: 1.2, // 结果横幅 / 高亮停留的秒数（和球在洞里停留的时间 roulette.timing.hold 一致）
    superShow: 1.2,
  },

  // 第一层：6 个洞。恰好 1 个是通洞，位置要和 level2.js 的 tiers[0].passHole 对上（现在是 5 号）
  normal: [
    { label: '硬币 ×3', text: '×3', icon: 'coin', reward: { coins: 3 } },
    { label: '红色小球', text: '红球', icon: 'ballRed', reward: { ball: 'red' } },
    { label: '硬币 ×5', text: '×5', icon: 'coin', reward: { coins: 5 } },
    { label: '蓝色小球', text: '蓝球', icon: 'ballBlue', reward: { ball: 'blue' } },
    { label: '硬币 ×10', text: '×10', icon: 'coins', reward: { coins: 10 } },
    { label: '掉进第二层！', text: '超级', icon: 'star', reward: { super: true } },
  ],

  // 第二层：8 个洞，全是大奖
  super: [
    { label: '硬币 ×15', text: '×15', icon: 'coins', reward: { coins: 15 } },
    { label: '硬币 ×30', text: '×30', icon: 'coins', reward: { coins: 30 } },
    { label: '硬币 ×20', text: '×20', icon: 'coins', reward: { coins: 20 } },
    { label: '硬币 ×50', text: '×50', icon: 'coins', reward: { coins: 50 } },
    { label: '硬币 ×15', text: '×15', icon: 'coins', reward: { coins: 15 } },
    { label: '硬币 ×30', text: '×30', icon: 'coins', reward: { coins: 30 } },
    { label: '硬币 ×20', text: '×20', icon: 'coins', reward: { coins: 20 } },
    { label: '大奖！硬币 ×100', text: '×100', icon: 'crown', reward: { coins: 100 }, jackpot: true },
  ],
};
