// 第五关的「显示器 + 奖励规则」配置。
// 抽奖不在显示器上（screen: 'plain'），是机器两翼的两件实体机关（规则见 src/machines/m5/lottery.js）：
//   硬币掉进推板斜坡上的洞 → 左翼的接币板下一阵硬币雨 → 篮子接到几枚就奖几枚（当场拼出来的奖，不在表里）
//   雨里的球被接住 → 右翼大奖盘上方的储球斗放出一个球，落进哪个洞发哪个奖：下面的 super 表，顺序 = 洞的编号
// 圆盘上落进哪个洞完全由物理决定，各洞等大（实测分布见 scripts/m5-test.mjs disc）。
// 圆盘的奖都算「超级」：硬币直接入账（rules._pay 的 super 来源），小球照常掉到台面上。
// 「超级暴雨」格（storm: true）本身不发东西，而是马上在接币板上下一阵 70 枚的大雨，接到的照样直接入账。
// 硬币奖和第一关一样拆成一半积分一半硬币（接币的「接到 N 枚」也拆，见 m5/lottery.js；拆法在 src/prize.js）。
// 红色狂热进筐加分，蓝色老虎机给硬币（沿用第一关的 red.payAs / blue.payAs）。
import level1 from './level1.wheel.js';
import { coinSeg } from '../prize.js';

export default {
  ...level1,

  screen: 'plain', // 显示器上不画转盘，只留背景、结果横幅和「出币中」计数牌
  superName: '圆盘大奖', // 圆盘上有球 / 超级暴雨进行中时 HUD 上显示的状态名

  timing: {
    ...level1.timing,
    show: 1.4,
    superShow: 2.0,
  },

  // 接币的结果（普通阶段）小概率附送一个金球（终极大奖的金灯，见 src/finale.js）
  goldChance: 0.06,

  // 普通阶段没有固定的奖励表（接币的结果是当场拼的）
  normal: [],

  // 大奖盘：10 个洞，全是大奖（数组顺序 = 洞的编号，要和 level5.js 的 disc.tiers[0].holes 对上）
  super: [
    coinSeg(30, 'coins', { prefix: '圆盘 ' }),
    { label: '超级暴雨！', text: '暴雨', icon: 'star', reward: { super: true }, storm: true },
    { ...coinSeg(40, 'ballRed', { prefix: '圆盘 ', ball: 'red' }), label: '圆盘 +20分 +20币 + 红球', text: '20分20币\n+红球' },
    coinSeg(50, 'coins', { prefix: '圆盘 ' }),
    { ...coinSeg(30, 'ballGold', { prefix: '圆盘 ', ball: 'gold' }), label: '圆盘 +15分 +15币 + 金球', text: '15分15币\n+金球' },
    { label: '超级暴雨！', text: '暴雨', icon: 'star', reward: { super: true }, storm: true },
    { ...coinSeg(40, 'ballBlue', { prefix: '圆盘 ', ball: 'blue' }), label: '圆盘 +20分 +20币 + 蓝球', text: '20分20币\n+蓝球' },
    coinSeg(80, 'coins', { prefix: '圆盘 ' }),
    coinSeg(60, 'coins', { prefix: '圆盘 ' }),
    coinSeg(200, 'crown', { jackpot: true }),
  ],
};
