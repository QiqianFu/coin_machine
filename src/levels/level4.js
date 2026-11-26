// 第四关：横推轮盘机。坐标系和单位同第一关：x 左右，y 向上，z 朝向玩家；硬币直径 0.8。
//
// 机器结构（推币机本体沿用第一关的尺寸，但没有钉板）：
//   投币滑道  硬币出现在机器里右上方一条斜滑道的顶上，顺着滑道往右滑，撞到右墙后落到「侧台」上
//   侧台      机器右侧高一层的平台（压在推板上方），自己左右往复运动。右边就是机器的右墙：
//             侧台往右缩进墙里时，墙把台上的硬币挡住，侧台从它们下面抽走，挤到左边沿的硬币就掉下去
//   推币机本体  侧台掉下来的硬币落到推板 / 台面上，和第一关一样被推到出币口
//   小篮子    出币口外面一个来回移动的小篮子：正好从它上方掉出去的硬币算「进筐」，排一次轮盘
//   巨型轮盘  机器右边悬空斜立的一张赌场轮盘（物理在 src/machines/m4/wheel.js）
// 物理扩展在 src/machines/m4/sim.js，画面在 src/machines/m4/view.js，奖励表在 level4.wheel.js。
import level1 from './level1.js';
import simExt from '../machines/m4/sim.js';

const DEG = Math.PI / 180;

export default {
  id: 4,
  name: '横推轮盘机',
  subtitle: 'SIDE SHUFFLE ROULETTE',

  rules: {
    startCoins: 60,
    goal: 1000,
    dropCooldown: 0.28,
    startBalls: ['red', 'blue'],
  },

  physics: { ...level1.physics },
  coin: { ...level1.coin },
  ball: { ...level1.ball },

  // 推币机本体：第一关的尺寸，去掉钉板
  // sideH（前半段侧墙高度）比第一关高 0.4：侧台和上面的币堆比第一关的第一层高，墙也跟着高一点
  geo: { ...level1.geo, board: false, sideH: 3.6 },

  simExt,

  // ---------- 侧台（机器右侧高一层、左右往复的平台）----------
  deck: {
    // 台面顶面高度。推板顶面是 1.0，台面底下留 1.2 的空：侧台掉下来的硬币集中落在推板上的一条带里，
    // 实测那里能堆到 6~7 层（约 1.85），台面再低就会压着这堆硬币来回蹭
    topY: 2.35,
    thick: 0.15,
    z0: -3.48, // 台面的前后范围：后边贴着背板（z = -3.5）
    z1: -0.15,
    wallX: 4.0, // 右墙（就是机器右侧的墙）的内侧面
    // 左边沿的位置：xc + amp·sin(2πt/period)，在 [-1.0, 1.8] 之间来回。台面往右一直伸进墙里（看不见的那段）
    xc: 0.4,
    amp: 1.4,
    period: 3.8,
    friction: 0.32,
    // 前边的一道矮玻璃栏（固定不动，台面从它下面滑过）：台上的硬币只能从左边沿掉下去
    railH: 0.55,
    railGap: 0.03, // 玻璃栏下沿离台面的缝（比硬币厚度 0.115 小得多）
  },

  // 投币滑道：从左上往右下，硬币平躺着出现在顶端
  ramp: {
    x0: 0.3, // 顶端
    y0: 4.4,
    x1: 2.9, // 末端：离右墙 1.1（比硬币直径宽，硬币一定能从滑道末端和墙之间掉下去，不会被卡在两者之间）
    y1: 3.7, // 坡度约 15°；末端离侧台台面 1.35，台上的币堆碰不到滑道
    z: -1.8, // 滑道中线
    halfW: 0.55, // 槽的半宽（两侧有矮挡板）
    friction: 0.15,
    speed: 1.0, // 硬币出现时顺着滑道的初速度
  },


  // 出币口外面的小篮子：在出币口正下方左右来回（纯判定 + 画面，没有碰撞体）
  basket: {
    y: -1.0,
    z: 6.0, // 篮子的中心（出币口前沿 z = 5.5）
    halfW: 0.6, // 判定的半宽：硬币中心在这个范围里掉出出币口就算进筐
    amp: 4.2,
    period: 5.6,
  },

  // ---------- 巨型轮盘 ----------
  // 物理在盘的局部坐标里算（见 src/machines/m4/wheel.js 文件头），frame 决定它在世界里摆在哪、斜多少
  wheel: {
    frame: {
      x: 13.2, // 盘心的世界坐标：机器右边
      y: 6.2,
      z: -1.2,
      tilt: 40 * DEG, // 画面上盘面朝玩家斜立的角度（球感觉到的重力只斜 physTilt，见 wheel.js）
    },
    gravity: 45,
    physTilt: 4 * DEG, // 「有一点倾斜」：重力在盘面里朝玩家那边的分量
    pockets: 37,
    ball: { radius: 0.24, friction: 0.3, restitution: 0.35, linearDamping: 0.22, angularDamping: 0.8 },
    surface: { friction: 0.3, restitution: 0.3 },
    fretFriction: 0.2,
    fretRestitution: 0.4,
    diamondRestitution: 0.5,
    // 转子：格子的内外半径、谷底半径；谷底往里 / 往外抬起的高度；转塔；隔片
    rotor: {
      inR: 3.2,
      valleyR: 3.55,
      outR: 3.92,
      innerRise: 0.16,
      outerRise: 0.12,
      turretBaseY: 0.45,
      turretH: 1.3,
      fretTopY: 0.3,
      fretT: 0.05,
      fretOutR: 3.74, // 隔片的外端（比外沿 outR 短，外沿一圈是光滑斜面，见 wheel.js）
      settleSlack: 0.06, // 判定落格：球心低于 球半径 + 这个值
      omega: 0.9, // 平时的转速（弧度/秒）；和球反着转
      superOmega: 1.6, // 超级阶段的转速
      spinAccel: 2,
    },
    apron: { step: 0.1, outR: 5.0, angle: 16 * DEG, diamonds: 8, diamondR: 4.45, diamondLen: 0.42, diamondW: 0.2, diamondH: 0.16 },
    track: { angle: 40 * DEG, wallR: 5.5 },
    lidY: 1.6,
    // 甩球：angle 是送球管管口在盘上的方位（盘的局部坐标）；每次甩球转子的转速随机偏 ±omegaJitter（让相邻两球的结果不相关）
    // 超级阶段：落进 0 之后 superDelay 秒，外圈的一圈发射口同时甩出；全部落定后再停 superOutro 秒回到普通阶段
    launch: { speed: 20, jitter: 0.08, angle: 200 * DEG, omegaJitter: 0.2, superDelay: 0.9, superOutro: 1.5 },
    // 送球管（篮子 → 管口）：球在管里是沿路径「摆」的。闸门在管口往回 gateBack 处；
    // 两次放行至少隔 releaseGap 秒，排队多了逐渐缩到 rushGap；盘上同时最多 maxOnWheel 个普通球
    tube: { speed: 8, accel: 10, gateBack: 0.7, releaseGap: 1.8, rushGap: 0.8, rushFrom: 2, rushFull: 6, maxOnWheel: 3 },
    settleSpeed: 0.6, // 相对转子低于这个速度……
    settleT: 0.25, // ……持续这么久，算落格
    nudgeAfter: 1.0,
    maxSpeed: 26, // 球速上限（保险，正常甩出去是 20）
    rollTimeout: 25,
    hold: 1.6, // 落格后在格子里停留多久
    seat: 0.2,
    sinkTime: 0.4,
  },
};
