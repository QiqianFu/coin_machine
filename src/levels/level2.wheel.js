// 第二关的「显示器 + 奖励规则」配置。
// 和第一关的区别：抽奖不再是显示器上的虚拟转盘，而是机器左边那座实体的「转盘塔」（物理见 src/roulette.js，尺寸见 level2.js）。
//   硬币穿过篮筐 → 塔顶螺旋管放出一个球 → 球在第一层盘上滚，落进哪个洞就发哪个奖（normal 表，顺序 = 洞的编号）
//   落进「通洞」（super: true 那一格）的球不停留，掉到第二层盘 → 落进哪个洞发哪个奖（super 表）
// 落进哪个洞完全由物理决定，各洞等大，实测等概率（node scripts/roulette-test.mjs 900）。
// 显示器平时是第一层盘的俯视图（球的位置实时画在上面），球掉到第二层时切到第二层的俯视图。
// 红色狂热（进筐加分）/ 蓝色老虎机（给硬币）、出币口、奖励出币的节奏都沿用第一关。
// 洞的硬币奖和第一关一样拆成一半积分一半硬币（coinSeg，见 src/prize.js）；第二层的奖硬币部分全部直接入账。
import level1 from './level1.wheel.js';
import { coinSeg } from '../prize.js';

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
    { label: '金球', text: '金球', icon: 'ballGold', reward: { ball: 'gold' } },
    { label: '红色小球', text: '红球', icon: 'ballRed', reward: { ball: 'red' } },
    coinSeg(5, 'coin'),
    { label: '蓝色小球', text: '蓝球', icon: 'ballBlue', reward: { ball: 'blue' } },
    coinSeg(10, 'coins'),
    { label: '掉进第二层！', text: '超级', icon: 'star', reward: { super: true } },
  ],

  // 第二层：8 个洞，全是大奖
  super: [
    coinSeg(15, 'coins'),
    coinSeg(30, 'coins'),
    coinSeg(20, 'coins'),
    coinSeg(50, 'coins'),
    coinSeg(15, 'coins'),
    coinSeg(30, 'coins'),
    coinSeg(20, 'coins'),
    coinSeg(100, 'crown', { jackpot: true }),
  ],
};
