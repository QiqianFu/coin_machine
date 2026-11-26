// 第四关的「奖励规则」配置：巨型赌场轮盘的奖励表。
// 抽奖不在显示器上（screen: 'plain'），而是画面右边挂在高背板上的那张实体轮盘：硬币从出币口外固定的小篮圈正上方掉出去
// → 一个球顺着送球管（贴着远侧背板爬上去、从机器上方绕过去）送到轮盘，甩进外圈轨道，转几圈后落进哪一格就发哪一格的奖
// （物理见 src/machines/m4/wheel.js，抽奖流程见 lottery.js）。
//
// 格子：37 格，0 ~ 36，欧式轮盘的排列，红黑相间，0 是绿色。各格等大，实测等概率（node scripts/m4-test.mjs）。
// 押注：玩家用 ← / → 押红或黑（默认押红），落进押中的颜色奖励翻倍（normal 和 super 都算）。
//
// 普通阶段（normal 表，按格号排，0 号格就是绿色 0）：
//   单数 ×2、双数 ×3（押中颜色再 ×2）
//   7、27 号（红）额外给一个红球；17、29 号（黑）额外给一个蓝球（集齐 3 个进红色狂热 / 蓝色老虎机）
//   绿色 0 → 超级轮盘：转子加速变金，五个发射口同时甩出 5 个球（这次抽奖本身不发东西）
// 超级阶段（super 表）：每个球都是大奖，直接入账
//   单数 ×10、双数 ×15（押中颜色再 ×2）；又落进绿色 0 → 大奖 ×100
//   5 个球里有 4 个以上落进押中的颜色：额外「同色连击」×50
//   超级阶段里如果还有普通球落进 0，再追加 superBalls 个球（连锁）
import level1 from './level1.wheel.js';

// 欧式轮盘从 0 开始的排列（格号 k 的数字是 ORDER[k]）
export const ORDER = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
export const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
const BALL_RED = new Set([7, 27]);
const BALL_BLUE = new Set([17, 29]);

const colorOf = (n) => (n === 0 ? 'green' : RED.has(n) ? 'red' : 'black');
const CN = { red: '红', black: '黑', green: '绿' };

function normalSeg(n) {
  const color = colorOf(n);
  if (color === 'green') {
    return { num: 0, color, label: '绿色 0！超级轮盘', text: '0', icon: 'star', reward: { super: true } };
  }
  const odd = n % 2 === 1;
  const coins = odd ? 2 : 3;
  const reward = { coins };
  let extra = '';
  if (BALL_RED.has(n)) {
    reward.ball = 'red';
    extra = ' + 红球';
  } else if (BALL_BLUE.has(n)) {
    reward.ball = 'blue';
    extra = ' + 蓝球';
  }
  return {
    num: n,
    color,
    label: `${CN[color]} ${n} · ${odd ? '单' : '双'}：硬币 ×${coins}${extra}`,
    text: String(n),
    icon: reward.ball ? (reward.ball === 'red' ? 'ballRed' : 'ballBlue') : 'coin',
    reward,
  };
}

function superSeg(n) {
  const color = colorOf(n);
  if (color === 'green') {
    return { num: 0, color, label: '绿色 0！大奖 硬币 ×100', text: '0', icon: 'crown', reward: { coins: 100 }, jackpot: true };
  }
  const odd = n % 2 === 1;
  const coins = odd ? 10 : 15;
  return {
    num: n,
    color,
    label: `超级 ${CN[color]} ${n}：硬币 ×${coins}`,
    text: String(n),
    icon: 'coins',
    reward: { coins },
  };
}

export default {
  ...level1,

  screen: 'plain', // 显示器上不画转盘，抽奖在实体轮盘上
  superName: '超级轮盘',

  timing: {
    ...level1.timing,
    show: 1.6, // 结果横幅停留的秒数（和球在格子里停留的时间 wheel.hold 一致）
    superShow: 1.6,
  },

  // 押注：落进押中的颜色奖励 ×betMult
  bet: { default: 'red', mult: 2 },

  // 超级阶段：几个球同时甩出；同色连击的门槛和奖励
  superBalls: 5,
  combo: { need: 4, coins: 50 },

  normal: ORDER.map(normalSeg),
  super: ORDER.map(superSeg),
};
