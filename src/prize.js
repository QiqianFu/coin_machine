// 抽奖奖励「积分 + 硬币」的拆法和显示文字。规则层（rules.js）、各关的奖励表（levels/levelN.wheel.js）和抽奖机（machines/mN/）共用。
//
// 通关看的是积分（rules.score），不是手里的硬币。抽奖结果的 reward 有两种写法：
//   { coins: N }              没写 points：按「一半积分一半硬币」自动拆，发 ceil(N / 2) 分 + floor(N / 2) 枚硬币。
//                             奇数时多出来的 1 归积分（积分决定过关，偏向积分玩家感觉更好；N = 1 时只给 1 分）
//   { coins: C, points: P }   写了 points（哪怕是 0）：不拆，按写的发 P 分 + C 枚硬币。
//                             例：{ coins: 6, points: 0 } 全给硬币，{ coins: 0, points: 6 } 全给积分
// 两种写法都可以再带 ball / super 等字段，和原来一样。
//
// 不经过这里的奖励：红 / 蓝特殊状态（发成积分还是硬币由 wheelCfg.red.payAs / blue.payAs 决定，见 rules.js）、
// 第三关的「金币雨」（真的硬币倒到推板上，被推下前沿时照样每枚 +1 分）。

// 面值 N → { points, coins }（一半积分一半硬币）
export function prize(n) {
  const points = Math.ceil(n / 2);
  return { points, coins: n - points };
}

// 一个 reward 实际发多少：{ points, coins }。没写 points 就按 prize() 拆
export function splitReward(r = {}) {
  if (r.points !== undefined) return { points: r.points || 0, coins: r.coins || 0 };
  return prize(r.coins || 0);
}

// 格子里的短文字：「5分5币」；sep 可以换成 '\n' 分两行（显示器上的转盘贴图支持多行）
export function prizeText(r, sep = '') {
  const s = splitReward(r);
  const parts = [];
  if (s.points > 0) parts.push(`${s.points}分`);
  if (s.coins > 0) parts.push(`${s.coins}币`);
  return parts.join(sep);
}

// 横幅 / 提示条上的完整文字：「+5分 +5币」
export function prizeLabel(r) {
  const s = splitReward(r);
  const parts = [];
  if (s.points > 0) parts.push(`+${s.points}分`);
  if (s.coins > 0) parts.push(`+${s.coins}币`);
  return parts.join(' ');
}

// 一格「面值 n」的硬币奖，奖励表直接用：{ label, text, icon, reward: { coins: n }, ...extra }（reward 不写 points，由规则层自动拆）
//   label 默认是「+5分 +5币」（jackpot 的格子前面加「大奖！」），extra.prefix 可以换成别的前缀（例如「圆盘 」）
//   text  默认分两行「5分\n5币」；extra.sep 可以换成 '' 写成一行
//   extra.ball 可以顺带送一个小球（reward.ball）
// 想让某一格不按对半拆，直接手写 reward: { coins, points } 和对应的 label / text，或者用 prizeLabel / prizeText 生成文字
export function coinSeg(n, icon, extra = {}) {
  const { prefix = extra.jackpot ? '大奖！' : '', sep = '\n', ball, ...rest } = extra;
  const reward = { coins: n };
  if (ball) reward.ball = ball;
  return { label: `${prefix}${prizeLabel(reward)}`, text: prizeText(reward, sep), icon, reward, ...rest };
}
