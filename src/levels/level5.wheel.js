// 第五关的「显示器 + 奖励规则」配置。
// 抽奖不在显示器上（screen: 'plain'），是机器两翼的两件实体机关（规则见 src/machines/m5/lottery.js）：
//   硬币掉进推板斜坡上的洞 → 左翼的接币板下一阵硬币雨 → 篮子接到几枚就奖几枚（当场拼出来的奖，不在表里）
//   雨里的球被接住 → 右翼大奖盘上方的储球斗放出一个球，落进哪个洞发哪个奖：下面的 super 表，顺序 = 洞的编号
// 圆盘上落进哪个洞完全由物理决定，各洞等大（实测分布见 scripts/m5-test.mjs disc）。
// 圆盘的奖都算「超级」：硬币直接入账（rules._pay 的 super 来源），小球照常掉到台面上。
// 「超级暴雨」格（storm: true）本身不发东西，而是马上在接币板上下一阵 70 枚的大雨，接到的照样直接入账。
import level1 from './level1.wheel.js';

export default {
  ...level1,

  screen: 'plain', // 显示器上不画转盘，只留背景、结果横幅和「出币中」计数牌
  superName: '圆盘大奖', // 圆盘上有球 / 超级暴雨进行中时 HUD 上显示的状态名

  timing: {
    ...level1.timing,
    show: 1.4,
    superShow: 2.0,
  },

  // 普通阶段没有固定的奖励表（接币的结果是当场拼的）
  normal: [],

  // 大奖盘：10 个洞，全是大奖（数组顺序 = 洞的编号，要和 level5.js 的 disc.tiers[0].holes 对上）
  super: [
    { label: '圆盘 硬币 ×30', text: '×30', icon: 'coins', reward: { coins: 30 } },
    { label: '超级暴雨！', text: '暴雨', icon: 'star', reward: { super: true }, storm: true },
    { label: '圆盘 硬币 ×40 + 红球', text: '40+红', icon: 'ballRed', reward: { coins: 40, ball: 'red' } },
    { label: '圆盘 硬币 ×50', text: '×50', icon: 'coins', reward: { coins: 50 } },
    { label: '圆盘 硬币 ×30', text: '×30', icon: 'coins', reward: { coins: 30 } },
    { label: '超级暴雨！', text: '暴雨', icon: 'star', reward: { super: true }, storm: true },
    { label: '圆盘 硬币 ×40 + 蓝球', text: '40+蓝', icon: 'ballBlue', reward: { coins: 40, ball: 'blue' } },
    { label: '圆盘 硬币 ×80', text: '×80', icon: 'coins', reward: { coins: 80 } },
    { label: '圆盘 硬币 ×60', text: '×60', icon: 'coins', reward: { coins: 60 } },
    { label: '大奖！硬币 ×200', text: '×200', icon: 'crown', reward: { coins: 200 }, jackpot: true },
  ],
};
