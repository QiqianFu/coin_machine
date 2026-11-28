// 第四关的「奖励规则」配置：巨型赌场轮盘的奖励表。
// 抽奖不在显示器上（screen: 'plain'），而是推币机右边那张水平放着的实体轮盘：硬币从出币口外固定的小篮圈中间掉下去
// → 画面外的储球处放出一个钢珠，顺着送球管滚下来、甩进外圈轨道，转几圈后落进哪一格就发哪一格的奖
// （物理见 src/machines/m4/wheel.js，抽奖流程见 lottery.js）。
//
// 格子：37 格，0 号格是绿色的 0，其余红黑相间。各格等大，实测等概率（node scripts/m4-test.mjs）。
// **格子上写的数字就是实际奖励**，不用下注：
//
// 普通阶段（normal 表，按格号排）：
//   红格写 n → 发 n 枚硬币（不加分）；黑格写 n → 加 n 分（不给硬币）
//   数字小的格子（红 ≤ 2、黑 ≤ 4，盘上数字下面画了一颗小球）再附送一个同色的小球：红格送红球、黑格送黑球
//   绿色 0 → 超级轮盘：转子加速变金，五个发射口同时甩出 5 个球（这次抽奖本身不发东西）
// 超级阶段（super 表）：盘上的数字整体换成 ×superMult 之后的值（画面上换一张金色的格子贴图），落在哪格照样发哪格：
//   红格 = 硬币，黑格 = 积分，不送小球；又落进绿色 0 → 再追加一批 superBalls 个球（连锁）
//   一批里有 combo.need 个以上落进同一种颜色：红 → 额外 combo.coins 枚硬币，黑 → 额外 combo.points 分（同色连击）
//
// 小球：这一关没有蓝球，换成了**黑球**。规则里它还是 'blue'（集齐 3 个进 blue 那个特殊状态），
// 只是用 ballSkin 换了外观和名字。特殊状态也是「红是币、黑是分」：红色狂热进筐发硬币，黑色老虎机的和全部是积分。
import level1 from './level1.wheel.js';

// 欧式轮盘的格子颜色：从 0 开始红黑相间（格号单数红、双数黑）
const colorOf = (k) => (k === 0 ? 'green' : k % 2 === 1 ? 'red' : 'black');
const CN = { red: '红', black: '黑', green: '绿' };
const BALL_OF = { red: 'red', black: 'blue' }; // 格子颜色 → 送哪种小球（规则里的名字）

// 每一格的数字（按格号）：红格是硬币数（18 格，平均约 4.6），黑格是分数（18 格，平均约 9.1），大小数字错开排
const RED_VALUES = [3, 1, 5, 2, 10, 2, 4, 1, 6, 3, 2, 8, 1, 4, 2, 20, 3, 5];
const BLACK_VALUES = [4, 10, 2, 6, 4, 40, 8, 2, 6, 4, 12, 2, 10, 6, 4, 16, 8, 20];
// 数字不超过这个的格子附送一个同色小球（盘上数字下面画一颗小球）
const BALL_UPTO = { red: 2, black: 4 };
const SUPER_MULT = 5;

export const VALUES = Array.from({ length: 37 }, (_, k) => (k === 0 ? 0 : k % 2 === 1 ? RED_VALUES[(k - 1) / 2] : BLACK_VALUES[k / 2 - 1]));

// 一格的奖励：红 = 硬币，黑 = 积分（写了 points，规则层不会再对半拆）
function pay(color, n) {
  return color === 'red' ? { coins: n, points: 0 } : { coins: 0, points: n };
}
const unitOf = (color) => (color === 'red' ? '币' : '分');

function normalSeg(n, k) {
  const color = colorOf(k);
  if (color === 'green') {
    return { num: 0, color, label: '绿色 0！超级轮盘', text: '0', icon: 'star', reward: { super: true } };
  }
  const reward = pay(color, n);
  const ball = n <= BALL_UPTO[color];
  if (ball) reward.ball = BALL_OF[color];
  const base = `${CN[color]} ${n}：+${n}${unitOf(color)}`;
  return {
    num: n,
    color,
    ball, // 盘上画小球标记
    label: ball ? `${base} + ${CN[color]}球` : base,
    plainLabel: base, // 台面上小球太多、不送球时用的文字（lottery.js）
    text: String(n),
    icon: color === 'red' ? 'coins' : 'star',
    reward,
  };
}

function superSeg(n, k) {
  const color = colorOf(k);
  if (color === 'green') {
    return { num: 0, color, label: '超级里的绿 0！再来一批', text: '0', icon: 'crown', reward: { super: true }, jackpot: true };
  }
  const v = n * SUPER_MULT;
  return {
    num: v,
    color,
    label: `超级 ${CN[color]} ${v}：+${v}${unitOf(color)}`,
    text: String(v),
    icon: color === 'red' ? 'coins' : 'star',
    reward: pay(color, v),
    jackpot: v >= 50,
    finale: v >= 100, // 超级里最大的几格（100 / 200）才排终极大奖（src/finale.js 的 onResult），50 ~ 80 只是演出隆重一点
  };
}

export default {
  ...level1,

  screen: 'plain', // 核心的显示器上不画转盘（这一关连核心的显示器也不用，自己另做了一块，见 m4/display.js）
  superName: '超级轮盘',
  superMult: SUPER_MULT,

  timing: {
    ...level1.timing,
    show: 1.6, // 结果横幅停留的秒数（和球在格子里停留的时间 wheel.hold 一致）
    superShow: 1.6,
  },

  // 这一关的 'blue' 小球是黑球：亮面黑。台面上那圈发亮的条纹在 m4/view.js 里贴（核心只管颜色）
  ballSkin: {
    blue: { name: '黑球', color: 0x0c0c12, emissive: 0x20222c, css: '#b9c0d0', cssDeep: '#2a2c36' },
  },
  // 红是币、黑是分：红色狂热进筐发硬币，黑色老虎机的和全部加成积分
  red: { ...level1.red, payAs: 'coins', perBasket: 6 },
  blue: { ...level1.blue, name: '黑色老虎机', payAs: 'points', spins: 3 },

  // 落格的结果小概率附送一个金球（终极大奖的金灯，见 src/finale.js）：只给本身不送球的格子
  goldChance: 0.05,

  // 保险：台面上同一种颜色的小球达到这么多个，落格就先不送球（见 m4/lottery.js）
  ballCap: 24,

  // 超级阶段：几个球同时甩出；同色连击的门槛和奖励（一批里同一种颜色的球数够 need 个）
  superBalls: 5,
  combo: { need: 4, coins: 50, points: 100 },

  normal: VALUES.map(normalSeg),
  super: VALUES.map(superSeg),
};
