// 第四关的「奖励规则」配置：巨型赌场轮盘的奖励表。
// 抽奖不在显示器上（screen: 'plain'），而是推币机正上方那张实体轮盘：硬币从出币口外固定的小篮圈中间掉下去
// → 轮盘顶上的储球斗放出一个钢珠，顺着送球管滚下来、甩进外圈轨道，转几圈后落进哪一格就发哪一格的奖
// （物理见 src/machines/m4/wheel.js，抽奖流程见 lottery.js）。
//
// 格子：37 格，0 ~ 36，欧式轮盘的排列，红黑相间，0 是绿色。各格等大，实测等概率（node scripts/m4-test.mjs）。
// **不用下注**，落进什么颜色就送什么颜色的小球：
//
// 普通阶段（normal 表，按格号排，0 号格就是绿色 0）：
//   红格 → 硬币（单数 ×2、双数 ×3）+ 一个红球
//   黑格 → 硬币（单数 ×2、双数 ×3）+ 一个黑球
//   绿色 0 → 超级轮盘：转子加速变金，五个发射口同时甩出 5 个球（这次抽奖本身不发东西）
// 超级阶段（super 表）：每个球都是大奖，直接入账，不送小球
//   单数 ×10、双数 ×15；又落进绿色 0 → 大奖 ×100
//   一批 5 个球里有 4 个以上落进同一种颜色（红或黑）：额外「同色连击」×50
//   超级阶段里如果还有普通球落进 0，再追加 superBalls 个球（连锁）
//
// 小球：这一关没有蓝球，换成了**黑球**。规则里它还是 'blue'（集齐 3 个进 blue 那个特殊状态），
// 只是用 ballSkin 换了外观和名字；特殊状态也跟着改名叫「黑色老虎机」。
import level1 from './level1.wheel.js';

// 欧式轮盘从 0 开始的排列（格号 k 的数字是 ORDER[k]）
export const ORDER = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
export const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

const colorOf = (n) => (n === 0 ? 'green' : RED.has(n) ? 'red' : 'black');
const CN = { red: '红', black: '黑', green: '绿' };
// 格子颜色 → 送哪种小球（规则里的名字）
const BALL_OF = { red: 'red', black: 'blue' };

function normalSeg(n) {
  const color = colorOf(n);
  if (color === 'green') {
    return { num: 0, color, label: '绿色 0！超级轮盘', text: '0', icon: 'star', reward: { super: true } };
  }
  const odd = n % 2 === 1;
  const coins = odd ? 2 : 3;
  return {
    num: n,
    color,
    label: `${CN[color]} ${n}：硬币 ×${coins} + ${CN[color]}球`,
    text: `${CN[color]} ${n}`,
    icon: color === 'red' ? 'ballRed' : 'ballBlue',
    reward: { coins, ball: BALL_OF[color] },
  };
}

function superSeg(n) {
  const color = colorOf(n);
  if (color === 'green') {
    return { num: 0, color, label: '绿色 0！大奖 硬币 ×100', text: '×100', icon: 'crown', reward: { coins: 100 }, jackpot: true };
  }
  const odd = n % 2 === 1;
  const coins = odd ? 10 : 15;
  return {
    num: n,
    color,
    label: `超级 ${CN[color]} ${n}：硬币 ×${coins}`,
    text: `×${coins}`,
    icon: 'coins',
    reward: { coins },
  };
}

export default {
  ...level1,

  screen: 'plain', // 核心的显示器上不画转盘（这一关连核心的显示器也不用，自己另做了一块朝着镜头的，见 m4/display.js）
  superName: '超级轮盘',

  timing: {
    ...level1.timing,
    show: 1.6, // 结果横幅停留的秒数（和球在格子里停留的时间 wheel.hold 一致）
    superShow: 1.6,
  },

  // 这一关的 'blue' 小球是黑球：亮面黑。台面上那圈发亮的条纹在 m4/view.js 里贴（核心只管颜色）
  ballSkin: {
    blue: { name: '黑球', color: 0x0c0c12, emissive: 0x20222c, css: '#b9c0d0', cssDeep: '#2a2c36' },
  },
  blue: { ...level1.blue, name: '黑色老虎机' },

  // 保险：台面上同一种颜色的小球达到这么多个，落格就先只给硬币（见 m4/lottery.js）
  ballCap: 28,

  // 超级阶段：几个球同时甩出；同色连击的门槛和奖励（一批里同一种颜色的球数够 need 个）
  superBalls: 5,
  combo: { need: 4, coins: 50 },

  normal: ORDER.map(normalSeg),
  super: ORDER.map(superSeg),
};
