// 每关开始时的新手教程：内容（一步一页）全在这里，弹窗的 DOM 在 ui.js（ui.showTutorial），
// 什么时候弹、暂停游戏、把「世界坐标的目标」换算成屏幕上的高亮框在 main.js。
//
// 一页的格式：
//   { icon, title, text, touchText?, target? }
//   icon       卡片左上角的小图标：'star' | 'coin' | 'score' | 'basket' | 'wheel' | 'ball' | 'keys' | 'gear' | 'rain' | 'vault' | 'goldball'（ui.js 的 ICONS）
//   text       一两句话，可以用 <b>强调</b> 和 <kbd>键</kbd>（只放自己写的字符串，会当 HTML 插进去）
//   touchText  可选：触屏设备上换成这句（比如「轻触画面投币」）
//   target     可选：高亮画面里的什么东西
//     { el: '#hud-goal-box' }                     界面元素（CSS 选择器）
//     { world: (g) => [{ x, y, z }, ...], pad }   机器上的东西：一组世界坐标，高亮框是它们投到屏幕上的包围框（pad 是外扩的像素）。
//                                                  g 是 main.js 的 Game（g.sim / g.cfg / g.view ...），每帧都会重新算，所以会动的东西（篮筐）高亮框会跟着走
//   没有 target 的页面卡片放在屏幕中间。
//
// 给新关卡加教程：在下面的 LEVEL_PAGES 里加一项 N: (ctx) => ({ inlet?, controls?, machine, ballExtra? })，
//   machine 是「进筐 / 抽奖装置」那几页（放在「推下前沿」后面），controls 是这关特有的操作（放在投币后面），
//   inlet 是「投币」那页高亮的世界坐标函数（不给就用出币口的位置），ballExtra 是「小球」那页末尾补的一句。
//   开头的「目标」「投币」「推下前沿」、后面的「小球」「设置」几页是公共的，自动加上。
//   也可以在 levels/levelN.entry.js 里直接导出 tutorial: (ctx) => [页, ...] 整个替换掉（main.js 优先用它）。
// 看过哪几关记在 localStorage 的 TUTORIAL_KEY 里（JSON 数组，存关卡号）。

import { finaleRulesCfg } from './finale.js';

export const TUTORIAL_KEY = 'coin-pusher.tutorialSeen';

export function tutorialSeen(id) {
  try {
    const list = JSON.parse(localStorage.getItem(TUTORIAL_KEY) || '[]');
    return Array.isArray(list) && list.includes(id);
  } catch {
    return false;
  }
}

export function markTutorialSeen(id) {
  try {
    const list = JSON.parse(localStorage.getItem(TUTORIAL_KEY) || '[]');
    const next = Array.isArray(list) ? list : [];
    if (!next.includes(id)) next.push(id);
    localStorage.setItem(TUTORIAL_KEY, JSON.stringify(next));
  } catch {
    // 存不了就算了（无痕模式），下次再弹一次
  }
}

// ---------- 小工具 ----------

const P = (x, y, z) => ({ x, y, z });
// 以 (cx, cy, cz) 为中心、在 xy 平面里半径 r 的四个点（竖着的盘、屏幕）
const discXY = (cx, cy, cz, r) => [P(cx - r, cy, cz), P(cx + r, cy, cz), P(cx, cy - r, cz), P(cx, cy + r, cz)];
// 水平放着的盘（xz 平面）
const discXZ = (cx, cy, cz, r) => [P(cx - r, cy, cz), P(cx + r, cy, cz), P(cx, cy, cz - r), P(cx, cy, cz + r)];

const unitOf = (wheel, color) => ((wheel[color] && wheel[color].payAs) || (color === 'red' ? 'points' : 'coins')) === 'points' ? '分' : '枚硬币';

// ---------- 公共的几页 ----------

function goalPage({ cfg }) {
  return {
    icon: 'star',
    title: `第 ${cfg.id} 关 · ${cfg.name}`,
    text: `左上角是手里的硬币和积分。攒够 <b>${cfg.rules.goal} 分</b>就过关。`,
    target: { el: '#hud-main' },
  };
}

function dropPage(inlet) {
  return {
    icon: 'coin',
    title: '投币',
    text: '按 <kbd>空格</kbd> 投一枚，按住连投；点一下画面也行。',
    touchText: '轻触画面投一枚硬币，拖动可以转视角。',
    target: inlet ? { world: inlet, pad: 26 } : undefined,
  };
}

function edgePage(front) {
  return {
    icon: 'score',
    title: '推下前沿',
    text: '推板把硬币推下前沿：每枚 <b>+1 分 +1 币</b>，硬币回到手里。',
    target: front ? { world: front, pad: 14 } : undefined,
  };
}

function ballPage({ wheel }, extra = '') {
  const skin = wheel.ballSkin || {};
  const red = (skin.red && skin.red.name) || '红球';
  const blue = (skin.blue && skin.blue.name) || '蓝球';
  const g = wheel.ballGoal;
  return {
    icon: 'ball',
    title: '小球和特殊模式',
    text:
      `把小球推下前沿就收集一个。` +
      `集齐 ${g} 个${red} → <b>${wheel.red.name}</b>：免费连射，进筐每枚 +${wheel.red.perBasket}${unitOf(wheel, 'red')}。` +
      `集齐 ${g} 个${blue} → <b>${wheel.blue.name}</b>：免费转 ${wheel.blue.spins} 次，三个数相加给${unitOf(wheel, 'blue') === '分' ? '积分' : '硬币'}。` +
      extra,
    target: { el: '#hud-balls' },
  };
}

// 终极大奖「金库大奖」的两页（五关都有；关卡没有 finale 配置就不加）：金球和三盏灯、玻璃金库和老虎机
function finalePages({ cfg, wheel }) {
  const fin = cfg.finale;
  if (!fin || !fin.vault) return [];
  const skin = wheel.ballSkin || {};
  const blue = (skin.blue && skin.blue.name) || '蓝球';
  // 金库的八个角（几何读物理那边的 sim.vault.geo，和画面是同一份）
  const vaultBox = (g) => {
    const v = g.sim.vault && g.sim.vault.geo;
    if (!v) return [];
    const out = [];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const y of [v.gateY - 0.4, v.top + 0.2]) out.push(P(v.x + (sx * v.w) / 2, y, v.z + (sz * v.d) / 2));
    return out;
  };
  return [
    {
      icon: 'goldball',
      title: '金球和三盏灯',
      text:
        `抽奖偶尔会掉出<b>金球</b>：推下前沿 +${finaleRulesCfg(cfg).goldPoints} 分。` +
        `红球、${blue}、金球<b>各推下去一次</b>，小球栏右边的三盏灯全亮 → <b>金库大奖</b>！`,
      target: { el: '#hud-lamps' },
    },
    {
      icon: 'vault',
      title: `玻璃金库 · ${finaleRulesCfg(cfg).name}`,
      text:
        '两侧漏掉的硬币会被收进<b>金库</b>攒着。金库大奖时全场熄灯、老虎机登场：' +
        '开闸把金库里的硬币倒回台面，一段时间里前沿掉币的积分<b>翻倍</b>。超级阶段抽中最大的格子也会触发。',
      target: { world: vaultBox, pad: 10 },
    },
  ];
}

function settingsPage() {
  return {
    icon: 'gear',
    title: '设置',
    text: '右上角的齿轮：音效、视角、换关、作弊，也能再看一遍教程。祝你玩得开心！',
    target: { el: '#panel-toggle' },
  };
}

// 推币机本体的前沿（第二层梯形台面最宽的那条边）
function frontEdge(g) {
  const geo = g.cfg.geo;
  const w = geo.bedFrontHalfW || 3.6;
  return [P(-w, 0.3, geo.bedFrontZ), P(w, 0.3, geo.bedFrontZ), P(0, -0.6, geo.bedFrontZ + 0.4)];
}

// 第一、二关：断崖前左右移动的熔岩桶 / 泳圈（主题地形，见 terrain/terrainSim.js）
function movingBasket(g) {
  const hp = g.cfg.terrain.hoop;
  const x = g.sim.ext && g.sim.ext.hoop ? g.sim.ext.hoop.x : hp.x0;
  return [P(x - hp.halfX - 0.3, hp.y + 0.6, hp.z - hp.halfZ), P(x + hp.halfX + 0.3, hp.y - 0.5, hp.z + hp.halfZ)];
}

// 第一、二关：嵌在山上的显示器（cfg.look.screen，按原来那块屏缩放）
function terrainScreen(cfg) {
  const s = cfg.look.screen;
  const k = s.scale ?? 0.5;
  const g = cfg.geo;
  const top = ((s.top ?? g.topY) - g.basket.y) * k;
  const bot = (g.kicker.topY - g.basket.y) * k;
  return () => [P(s.x - 4 * k, s.y + top, s.z), P(s.x + 4 * k, s.y + bot, s.z)];
}

// 第三、四关：出币槽里挂在台面前端面上的小篮子
function hoopBasket(basket) {
  return (g) => {
    const z = g.cfg.geo.bedFrontZ;
    return [P(basket.x - 0.8, basket.y + 0.2, z), P(basket.x + 0.8, basket.y - 0.6, z + 1.2)];
  };
}

// ---------- 各关自己的几页 ----------

const LEVEL_PAGES = {
  1: ({ cfg }) => ({
    machine: [
      {
        icon: 'basket',
        title: '熔岩桶',
        text: '硬币从火山口的熔岩坩埚里冒出来，顺着熔岩沟滑下去。断崖上挂着一只左右移动的熔岩桶：硬币从崖边掉进桶里 → <b>抽奖一次</b>。',
        target: { world: movingBasket, pad: 18 },
      },
      {
        icon: 'wheel',
        title: '转盘',
        text: '左边石碑上的屏幕转一次转盘，奖励一半积分一半硬币。转到「超级」进<b>超级转盘</b>，奖励更大。',
        target: { world: terrainScreen(cfg), pad: 8 },
      },
    ],
  }),

  2: ({ cfg }) => {
    const r = cfg.roulette;
    const c = r.center;
    const t0 = r.tiers[0];
    const t1 = r.tiers[1];
    return {
      machine: [
        {
          icon: 'basket',
          title: '进筐',
          text: '硬币从滑梯口冲出来顺着滑道滑下去。跳水台下面漂着一个左右移动的泳圈：硬币从台边掉进圈里，左边的滑梯塔就放出<b>一个球</b>。',
          target: { world: movingBasket, pad: 18 },
        },
        {
          icon: 'wheel',
          title: '漩涡池',
          text: '球顺着螺旋滑梯冲进漩涡池，落进哪个洞就奖哪个洞：积分 + 硬币，或者红球 / 蓝球。右边的屏幕上也看得到。',
          target: { world: () => discXZ(c.x, t0.y, c.z, t0.rimR + 0.3), pad: 14 },
        },
        {
          icon: 'star',
          title: '第二层',
          text: '落进紫色的洞，球会掉到<b>第二层漩涡池</b>：那里全是大奖。',
          target: { world: () => discXZ(c.x, t1.y, c.z, t1.rimR + 0.3), pad: 14 },
        },
      ],
    };
  },

  3: ({ cfg }) => {
    const m = cfg.m3;
    const d = m.disc.center;
    const sl = m.slides;
    // 两条滑梯：起点（售票亭）和终点（出口），点取的是配置里的控制点，不用等物理建好
    const ends = (sc) => {
      const pts = sc.points.map(([x, y, z]) => P(x, y, z));
      if (sc.spiral) pts.push(P(sc.spiral.cx, sc.spiral.y0 + 3.6, sc.spiral.cz), P(sc.spiral.cx - sc.spiral.r, sc.spiral.y0 - 6, sc.spiral.cz));
      return pts;
    };
    const exits = () => [sl.left, sl.right].map((sc) => sc.points[sc.points.length - 1]).flatMap(([x, y, z]) => [P(x, y + 0.4, z), P(x, y - 0.6, z)]);
    return {
      inlet: exits,
      controls: [
        {
          icon: 'keys',
          title: '选滑梯',
          text: '硬币从两座游乐设施顶上的售票亭出来，顺着滑梯滑到推板上：左边是高塔的螺旋滑梯，右边是波浪滑梯。按住 <kbd>←</kbd> <kbd>→</kbd>（或鼠标停在画面左 / 右半边）选走哪条；不选就轮流。',
          touchText: '硬币从两座游乐设施顶上滑下来，默认左右轮流。手指停在画面左 / 右半边可以选那一边的滑梯。',
          target: { world: () => [...ends(sl.left), ...ends(sl.right)], pad: 10 },
        },
      ],
      machine: [
        {
          icon: 'basket',
          title: '小篮子',
          text: '出币槽正中挂着一个小篮子。推下前沿的硬币掉进去 → <b>抽奖一次</b>。',
          target: { world: hoopBasket(m.basket), pad: 16 },
        },
        {
          icon: 'wheel',
          title: '摩天轮',
          text: '银球从摩天轮顶上落下，在钉阵里弹来弹去，落进外圈哪个轿厢就奖哪个：积分硬币、小球、分裂、金币雨。',
          target: { world: () => discXY(d.x, d.y, d.z, 4.9), pad: 6 },
        },
        {
          icon: 'star',
          title: '流星雨',
          text: '落进「流星」轿厢 → 外圈翻成大奖，<b>5 颗金球</b>接连落下。',
          target: { world: () => discXY(d.x, d.y, d.z, 4.9), pad: 6 },
        },
      ],
    };
  },

  4: ({ cfg, wheel }) => {
    const f = cfg.wheel.frame;
    const R = 5.0 * (f.scale || 1);
    return {
      controls: [
        {
          icon: 'coin',
          title: '山顶的出币口',
          text: '投的硬币从岩山山顶的洞里出来：洞口那段木滑槽自己左右摆，硬币顺着山沟滑下来，从悬崖边掉到第一层。挑好时机再投。',
          target: {
            world: (g) => {
              const m = cfg.mountain;
              const sp = m.spout;
              const e = g.sim.ext.mountain.spoutTip();
              return [P(sp.pivot.x - 2.4, sp.pivot.y + 0.8, sp.pivot.z - 0.6), P(sp.pivot.x + 2.4, sp.pivot.y + 0.8, sp.pivot.z - 0.6), P(e.x, e.y - 0.5, e.z), P(-m.wLip, m.lip.y, m.lip.z), P(m.wLip, m.lip.y, m.lip.z)];
            },
            pad: 12,
          },
        },
      ],
      machine: [
        {
          icon: 'basket',
          title: '藏宝箱口',
          text: '码头前沿外面挂着一个藏宝箱口（小篮子）。硬币掉进去 → 一颗钢珠顺着竹管滚进沉船上的<b>罗盘轮盘</b>。',
          target: { world: hoopBasket(cfg.basket), pad: 16 },
        },
        {
          icon: 'wheel',
          title: '罗盘轮盘',
          text: '格子上的数字就是奖励：<b>红格 = 硬币</b>，<b>黑格 = 积分</b>。数字小的格子还送同色小球（从两只朗姆酒桶里滚出来）。',
          target: { world: () => discXZ(f.x, f.y, f.z, R), pad: 6 },
        },
        {
          icon: 'star',
          title: '绿色 0',
          text: `落进绿色 0 → <b>超级轮盘</b>：${wheel.superBalls} 球齐发，数字 ×${wheel.superMult}。`,
          target: { world: () => discXZ(f.x, f.y, f.z, R), pad: 6 },
        },
      ],
      ballExtra: '',
    };
  },

  5: ({ cfg }) => {
    const ap = cfg.apron;
    const bd = cfg.board;
    const dc = cfg.disc;
    const hy = (ap.lowY + cfg.geo.kicker.topY) / 2;
    return {
      controls: [
        {
          icon: 'keys',
          title: '调山顶的雪炮',
          text: '硬币从山顶的雪炮打出来，在坑坑洼洼的雪道上颠着滑到推板上。雪炮自己左右摆；按住 <kbd>Q</kbd><kbd>E</kbd> 接管方向，松开后绕着新方向摆。<kbd>↑</kbd><kbd>↓</kbd> 抬高 / 压低：打远越过雪包、打近撞进雪包。',
          touchText: '硬币从山顶的雪炮打出来，在坑坑洼洼的雪道上颠着滑到推板上。雪炮自己左右摆，挑好时机轻触投币。',
          target: {
            world: (g) => {
              const c = g.sim.ext.cannon;
              const p = c.pivot;
              const L = g.sim.ext.slope.L;
              return [P(p.x - 1.2, p.y + 1.0, p.z), P(p.x + 1.2, p.y + 1.0, p.z), P(-3, L.lipY, L.wallZ), P(3, L.lipY, L.wallZ)];
            },
            pad: 10,
          },
        },
      ],
      machine: [
        {
          icon: 'basket',
          title: '斜坡上的冰洞',
          text: '推板前端斜坡上有 3 个冰洞。硬币掉进洞 → 左边的冰瀑<b>下一阵硬币雨</b>。',
          target: {
            world: (g) => {
              const z = g.sim.pusherZ ?? -0.5;
              const x0 = ap.holes[0];
              const x1 = ap.holes[ap.holes.length - 1];
              return [P(x0 - 0.6, hy, z + 0.5), P(x1 + 0.6, hy, z + 0.5), P(0, ap.lowY, z + ap.depth)];
            },
            pad: 16,
          },
        },
        {
          icon: 'rain',
          title: '接硬币雨',
          text: '硬币雨从冰瀑顶上的冰缝里滚下来。按 <kbd>←</kbd> <kbd>→</kbd> 移动篮子接（不按会自己摆）。接到几枚奖几枚，一半积分一半硬币。',
          touchText: '篮子会自己左右摆着接硬币。接到几枚奖几枚，一半积分一半硬币。',
          target: {
            world: () => {
              const o = bd.origin;
              const c = Math.cos(bd.yaw);
              const s = Math.sin(bd.yaw);
              const at = (lx, ly) => P(o.x + lx * c, o.y + ly, o.z - lx * s);
              return [at(-bd.halfW, 0.6), at(bd.halfW, 0.6), at(-bd.halfW, bd.height * 0.62), at(bd.halfW, bd.height * 0.62)];
            },
            pad: 4,
          },
        },
        {
          icon: 'wheel',
          title: '大奖盘',
          text: '雨里有时会掉银球，接住它 → 右边冰湖上的<b>大奖盘</b>放一个球，落进哪格奖哪格。',
          target: { world: () => discXZ(dc.center.x, dc.tiers[0].y, dc.center.z, dc.tiers[0].rimR + 0.3), pad: 10 },
        },
      ],
    };
  },
};

// 第六关淘金峡谷（写在 LEVEL_PAGES 外面，下面挂进去）
LEVEL_PAGES[6] = ({ cfg }) => {
  const tg = cfg.targets;
  const rk = cfg.rockets;
  const ring = rk.ring;
  const ringBox = () => discXY(ring.x, ring.y, ring.z, ring.R + 1.4);
  return {
    // 投币那页高亮淘金炮
    inlet: (g) => {
      const p = g.sim.ext.cannon.pivot;
      return [P(p.x - 1.4, p.y + 0.9, p.z), P(p.x + 1.4, p.y + 0.9, p.z), P(p.x - 1.4, p.y - 1.4, p.z), P(p.x + 1.4, p.y - 1.4, p.z)];
    },
    controls: [
      {
        icon: 'keys',
        title: '淘金炮自己会转',
        text: '硬币从峡谷顶上的淘金炮打出来。炮<b>自己左右来回扫</b>，每扫到头换一档高低（高的一档打下面那条轨道的靶，低的一档打上面那条和火车）。金色虚线是<b>这一刻开炮</b>会飞的路线（不算风）：等它扫过靶子或矿斗的那一下，按 <kbd>空格</kbd> 开炮。',
        touchText: '硬币从峡谷顶上的淘金炮打出来。炮<b>自己左右来回扫</b>，每扫到头换一档高低。金色虚线是这一刻开炮会飞的路线（不算风）：等它扫过靶子或矿斗的那一下，轻触画面开炮。',
        target: {
          world: (g) => {
            const c = g.sim.ext.cannon;
            const e = c.exitPos();
            return [P(c.pivot.x - 1.3, c.pivot.y + 0.8, c.pivot.z), P(c.pivot.x + 1.3, c.pivot.y + 0.8, c.pivot.z), P(e.x, e.y - 3, e.z + 3)];
          },
          pad: 10,
        },
      },
      {
        icon: 'star',
        title: '风向袋',
        text: '峡谷里一阵一阵地刮风，空中的硬币和火箭会被吹偏。看<b>红白风向袋</b>：指向哪边就往哪边吹，越平风越大。风大的时候，等虚线稍微偏到上风那边再开炮。',
        target: {
          world: (g) => {
            const s = (g.view.ext && g.view.ext.sockPos) || P(7.4, 10, -5.6);
            return [P(s.x - 0.4, s.y - 0.6, s.z), P(s.x + 1.9, s.y + 0.4, s.z), P(s.x - 1.9, s.y + 0.4, s.z)];
          },
          pad: 22,
        },
      },
    ],
    machine: [
      {
        icon: 'score',
        title: '打靶',
        text: `栈桥下面横着两条架空轨道，${tg.tracks.reduce((n, t) => n + t.items.length, 0)} 块发光的靶牌挂在滑车上来回走（上面那条 ${tg.tracks[0].points} 分、下面那条快一点 ${tg.tracks[1].points} 分）。硬币打中靶心，靶牌就翻起来、转成侧面、灯灭，<b>不会自己立起来</b>。<b>全部打倒 = 全中</b>：+${tg.points.sweep} 分，炮口再打出一个小球，然后靶子一起立起来开下一轮。`,
        target: {
          world: (g) => g.sim.ext.targets.list.map((t) => P(t.center.x, t.center.y, t.center.z)),
          pad: 14,
        },
      },
      {
        icon: 'basket',
        title: '打进矿斗',
        text: '矿山小火车一趟趟开过栈桥，不停车，每趟快慢、编组都不一样。硬币落进<b>敞口矿斗</b> = 进筐，点一枚火箭；<b>每节每趟只算第一枚</b>（进过的那节会亮起来、冒金光，换下一节打）。绿色<b>水罐车</b>有顶，币会弹开；带金边的<b>金矿斗</b>小一圈，打进去 = <b>金火箭</b>，一次点两枚。斗里的币都被运进金库。',
        target: {
          world: (g) => {
            const t = g.sim.ext.train;
            return [P(-5, t.deckY - 0.5, t.z), P(5, t.deckY + 1.8, t.z), P(0, t.deckY + 1.8, t.z + 1)];
          },
          pad: 8,
        },
      },
      {
        icon: 'wheel',
        title: '火箭打气球',
        text: '每进一次筐，发射架点一枚烟花火箭（金矿斗是两枚金火箭）。火箭撞上哪个<b>奖品气球</b>就发哪个的奖（一半积分一半硬币，也有红 / 蓝 / 金球）。风也会吹偏火箭。',
        target: { world: ringBox, pad: 6 },
      },
      {
        icon: 'star',
        title: '超级气球',
        text: `撞上金色的「超级」气球 → 气球圈换成金色大奖、发射架<b>连发 ${rk.timing.superShots} 枚</b>。最大的那格会触发金库大奖。`,
        target: { world: ringBox, pad: 6 },
      },
    ],
    ballExtra: '',
  };
};

// 某一关的全部教程页。ctx = { cfg, wheel, inlet? }，inlet 是投币口的世界坐标函数（main.js 给）
export function tutorialPages(ctx) {
  const { cfg } = ctx;
  const mk = LEVEL_PAGES[cfg.id];
  const lv = mk ? mk(ctx) : {};
  return [
    goalPage(ctx),
    dropPage(lv.inlet || ctx.inlet),
    ...(lv.controls || []),
    edgePage(frontEdge),
    ...(lv.machine || []),
    ballPage(ctx, lv.ballExtra || ''),
    ...finalePages(ctx),
    settingsPage(),
  ];
}
