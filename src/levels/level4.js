// 第四关：横推轮盘机。物理坐标系和单位同第一关：x 左右，y 向上，z 朝出币口；硬币直径 0.8。
//
// 推币机本体就是第一关的那一台（没有钉板），只是**侧着摆**：相机转到机器的右侧（camera.yaw = π/2，从 +x 往 −x 看）。
// 画面坐标对照：画面左 = 世界 +z，画面右 = 世界 −z，靠近镜头 = +x，远离镜头 = −x，上 = +y。
//
// 机器结构（两层）：
//   投币口    画面右上方、横跨机器纵深的一根横梁，喷嘴沿横梁来回扫（世界 x 方向，画面里是远近），
//             硬币平躺着直接落到第一层上
//   第一层    核心的推板（世界里前后推，画面里左右推），它右边就是背板那一小截墙：推板往右缩时墙把硬币刮下去
//   第二层    固定的梯形台面，在推板左边；出币口朝左。两条腰上的漏币口一条朝着玩家（+x），一条在远处（−x）
//   小篮圈    出币口外面固定不动的金色小篮圈（出币口沿线的正中间）：正好从它上方掉出去的硬币算「进筐」，排一次轮盘
//   巨型轮盘  画面右边、挂在远侧高背板上的赌场轮盘，盘面斜着朝向镜头（物理在 src/machines/m4/wheel.js）
// 机身是不对称的异形体：远侧（−x）立着一面「右高左低」的高背板，右半截是挂轮盘的塔；近侧的墙画成透明亚克力。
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

  // 推币机本体：第一关的尺寸，去掉钉板。没有钉板，背板只留一小截墙（topY 也是机器的封顶高度，投币口要在它下面）
  geo: { ...level1.geo, board: false, topY: 4.6 },

  simExt,

  // 侧着看：相机在机器右侧（+x）往左看
  camera: { yaw: Math.PI / 2 },

  // 异形机身：近侧（+x，挡在镜头前）的墙画成透明亚克力；核心的招牌不要（招牌挂在远侧的高背板上，见 m4/view.js）
  look: {
    acrylic: ['sideR', 'shellR', 'gutterWallR', 'channelSideR'],
    marquee: false,
  },

  // ---------- 投币口 ----------
  // 喷嘴口在推板顶面（y = 1.0）上方 2 处，z 在背板（−3.5）和推板缩到最后时的前沿（−1.0）之间，
  // 沿 x 在 xc ± amp 之间正弦来回扫，硬币落在推板上铺开
  inlet: {
    y: 3.0,
    z: -2.45,
    zJitter: 0.25,
    xc: 0,
    amp: 3.0,
    period: 3.6,
    speed: 0.5, // 往出币口那边（+z，画面左）的初速度
    down: 1.2, // 往下的初速度
    jitter: 0.15,
  },

  // 出币口外面的小篮圈：固定在出币口沿线（x 方向）的正中间（纯判定 + 画面，没有碰撞体）
  // 篮圈离出币口前沿留出一截（z 往外放）：相机在出币口的斜后方，贴得太近会被台面前沿挡住
  basket: {
    x: 0,
    y: -0.7,
    z: 6.5, // 篮圈的中心（出币口前沿 z = 5.5，出币槽前挡板 z = 7.0）
    halfW: 0.6, // 判定的半宽：硬币中心在这个范围里掉出出币口就算进筐
  },

  // ---------- 巨型轮盘 ----------
  // 物理在盘的局部坐标里算（见 src/machines/m4/wheel.js 文件头），frame 决定它在世界里摆在哪、斜多少
  wheel: {
    frame: {
      // 盘心的世界坐标：背板后面（−z，画面右边）、偏远侧（−x），挂在远侧高背板的塔上
      x: -2.0,
      y: 4.6,
      z: -13.4,
      tilt: 40 * DEG, // 盘面朝镜头斜立的角度（球感觉到的重力只斜 physTilt，见 wheel.js）
      yaw: Math.PI / 2, // 再绕竖直轴转到朝 +x（镜头）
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
    // 送球管（篮圈 → 管口）：球在管里是沿路径「摆」的。闸门在管口往回 gateBack 处；
    // 两次放行至少隔 releaseGap 秒，排队多了逐渐缩到 rushGap；盘上同时最多 maxOnWheel 个普通球。
    // route 是中间的控制点（世界坐标）：篮圈底下 → 出币槽底下往远侧滚 → 顺着远侧高背板的斜上沿爬上去 → 从背板那截墙上方绕到轮盘；
    // 头尾两段（篮圈、管口前的一小段切向直线）由 sim.js 按篮圈和甩球口的位置补上
    tube: {
      speed: 8,
      accel: 10,
      gateBack: 0.7,
      releaseGap: 1.8,
      rushGap: 0.8,
      rushFrom: 2,
      rushFull: 6,
      maxOnWheel: 3,
      route: [
        { x: -2.0, y: -1.6, z: 6.4 },
        { x: -6.4, y: -1.6, z: 6.4 },
        { x: -7.5, y: -0.6, z: 6.5 },
        { x: -7.55, y: 2.6, z: 6.7 },
        { x: -7.55, y: 4.9, z: 4.6 },
        { x: -7.55, y: 7.2, z: -3.4 },
        { x: -5.0, y: 8.0, z: -5.6 },
        { x: -1.0, y: 6.4, z: -6.8 },
      ],
    },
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
