// 第四关：横推轮盘机。物理坐标系和单位同第一关：x 左右，y 向上，z 朝出币口；硬币直径 0.8。
//
// 推币机本体就是第一关的那一台（没有钉板），**从上往下俯视、侧着摆**：相机在机器的 +x 那一侧的高处
// （camera.yaw = 90°，俯角 60°）。画面坐标对照：画面左 = 世界 +z（出币口），画面右 = 世界 −z（背板那截矮墙），
// 画面下 = +x（靠近镜头的那面侧墙），画面上 = −x（远处那面），y 向上（越高在画面上越靠上）。
// 推板在画面里左右推，出币口朝左。
//
// 机器结构：
//   进币轨    一条共用款式的进币轨（machines/common/coinRail.js）：从背板后面的币斗里斜着伸出来，硬币立着顺着它滚到第一层上；
//             整条轨沿机器的宽度方向（世界 x，画面上下）来回滑，硬币就铺开了
//   第一层    核心的推板（世界里前后推，画面里左右推），它右边就是背板那一小截墙：推板往右缩时墙把硬币刮下去
//   第二层    固定的梯形台面，在推板左边；出币口朝左。两条腰上的漏币口一条在画面下边（+x），一条在上边（−x）
//   小篮子    出币口外面固定不动的金色篮圈 + 网兜（出币口沿线的正中间，挂在台面前端面上），有碰撞体：
//             真的落进网兜的硬币算「进筐」，排一次轮盘
//   巨型轮盘  推币机右边（背板后面再往 −z）一张**水平放着**的赌场轮盘，架在一座轮盘台上；球受的是真实的竖直重力
//             （物理在 src/machines/m4/wheel.js）
//   送球管    从画面外（右上方高处的储球的地方）一路往下，在轮盘台边上的灯柱上卡着，最后从盘的右边切向钻进外圈轨道
//   出球槽    电机箱上一红一黑两个玻璃罐，各接一条往下斜的玻璃槽，越过背板的矮墙伸到第一层上方：
//             轮盘发的小球从对应颜色的罐里滚下来，从槽口掉到第一层上（sim.js 接管了核心的 spawnBall('shelf')）
//   控制台    轮盘远侧一座斜面朝着镜头的控制台：上面是标题灯牌和显示屏（m4/display.js）
// 物理扩展在 src/machines/m4/sim.js，画面在 src/machines/m4/view.js，奖励表在 level4.wheel.js。
import level1 from './level1.js';
import simExt from '../machines/m4/sim.js';

const DEG = Math.PI / 180;
// 默认视角：方位角（0 = 正前方，90° = 正侧面）和俯角（度）
const YAW = 90 * DEG;
const PITCH = 60;
// 轮盘在画面上的大小：物理按原尺寸算，摆到机器上时整体缩小（见 geom.js 的 makeFrame）
const WHEEL_SCALE = 0.7;

export default {
  id: 4,
  name: '横推轮盘机',
  subtitle: 'SIDE SHUFFLE ROULETTE',

  rules: {
    startCoins: 60,
    goal: 1500, // 攒够多少积分过关（随手估的：无头一直按住投币约 3.5 分钟；前沿掉币 +1 分、黑格的数字、黑色老虎机都加分）
    dropCooldown: 0.28,
    startBalls: ['red', 'blue'], // 这一关的 'blue' 换了皮肤，是黑球（level4.wheel.js 的 ballSkin）
  },

  physics: { ...level1.physics },
  coin: { ...level1.coin },
  ball: { ...level1.ball },

  // 推币机本体：第一关的尺寸，去掉钉板。topY 是机器的封顶高度（看不见的顶盖），要高过从上方掉下来的东西
  // 出币槽比第一关深（1.5 → 2.1）：槽里挂着实体的小篮子（basket），篮子前沿到前挡板要留出比硬币直径宽的缝
  geo: { ...level1.geo, board: false, topY: 5.75, trayDepth: 2.1 },

  simExt,

  // 从上往下俯视：相机在机器 +x 那一侧的高处
  camera: { yaw: YAW, pitch: PITCH },

  // 异形机身：近侧（+x，画面下边）的墙画成透明亚克力；背板、背板两侧的立柱、核心的招牌都不要，
  // 这一关自己在 m4/view.js 里画（矮背板 + 背板后面的币斗和进币轨）
  look: {
    acrylic: ['sideR', 'shellR', 'gutterWallR'],
    hide: ['backWall', 'channelSideL', 'channelSideR'],
    marquee: false,
  },

  // ---------- 进币轨 ----------
  // 轨道顺着世界 +z（画面里从右往左）斜着往下：上端在背板后面的币斗里，下端伸过背板、悬在第一层上方。
  // from / to 是硬币中心走的线（y, z）；整条轨沿 x 在 xc ± amp 之间正弦来回滑（周期 period 秒）
  rail: {
    from: { y: 3.75, z: -6.6 },
    to: { y: 2.55, z: -2.85 }, // 背板正面在 z = −3.5，硬币立着出来（半径 0.4），要离开墙面一点
    xc: 0,
    amp: 2.3,
    period: 5.6,
    v0: 2.6,
    accel: 5,
    vmax: 3.4,
    tip: 14, // 出轨时侧倾的角速度：越大倒得越快（node scripts/m4-rail.mjs 可以数立着不倒的硬币）
    carry: 0.7, // 轨道自己滑动的速度带给硬币多少（出轨的硬币顺着滑动方向再飘一点，也更容易倒）
  },

  // 出币口外面的小篮子（实体，见 src/machines/common/hoopBasket.js）：金色的圆角矩形篮圈 + 往下收的网兜，固定在出币口沿线的正中间。
  // 篮圈和网兜都是固定刚体：硬币砸在圈上会弹开 / 顺着圆管滚下去，真的落进网兜（中心沉到管心以下 enterDepth、
  // 而且在网兜里面）才算进筐，进筐后 holdTime 秒收走。篮圈的后边贴着台面的前端面（管心埋进面里 0.02）：
  // 从前沿掉下去的硬币穿过篮圈高度时 z 在 5.55 ~ 6.3，挂在这里前后基本都罩得住，难度主要看左右开口。
  // 篮子前沿（6.65）离出币槽的前挡板（z = 7.6，见 geo.trayDepth）留 0.95 的缝，比硬币直径宽，从外面落下的硬币不会架在篮圈和挡板之间。
  // 内侧净空 1.0 × 0.94（原来的篮圈 1.4 × 1.05），外沿 1.3 × 1.15（前后从台面前端面量起）。
  // 管径、圆角、网兜深浅、摩擦等用 hoopBasket.js 的默认值
  basket: {
    x: 0,
    y: -0.78, // 篮圈管心的高度：在核心的结算线（−0.6）以下，碰到篮子的硬币都已经算过 win
    halfW: 0.45, // 篮圈内侧的半宽（世界 x，画面上下；硬币直径 0.8；原来的判定是 ±0.7；0.5 时进筐率约 15%，用户要求再难一点改成 0.45）
    halfD: 0.47, // 篮圈内侧的半深（世界 z，画面左右）
  },

  // ---------- 出球槽：轮盘发的红球 / 黑球从这里掉到第一层上 ----------
  // 两个玻璃罐坐在电机箱顶上（远侧 x < 0 装红球，近侧 x > 0 装黑球），各接一条往下斜的玻璃槽，越过背板的矮墙。
  // 球在罐里和槽里是「摆」的（沿路径按速度走，speed 是槽里的速度），到槽口（mouth）才变成真的小球，
  // 带着 exitSpeed 的初速度往 +z 掉到第一层上。槽口被上一个球占着时排队（sim.js 的 _stepChutes）
  chutes: {
    red: { jar: { x: -4.35, y: 3.9, z: -7.35 }, mouth: { x: -3.3, y: 2.72, z: -2.95 } },
    blue: { jar: { x: 4.35, y: 3.9, z: -7.35 }, mouth: { x: 3.3, y: 2.72, z: -2.95 } },
    jarR: 0.62, // 罐子的半径
    tubeR: 0.37, // 槽（玻璃管）的半径：球的半径 0.3 再留一点
    speed: 5,
    exitSpeed: 2.2,
    spread: 0.18, // 槽口在 x 上随机偏一点，几个球不会摞在同一个点上
  },

  // ---------- 巨型轮盘 ----------
  // 物理在盘的局部坐标里算（见 src/machines/m4/wheel.js 文件头），frame 决定它在世界里摆在哪、多大。
  // 盘面是水平的（tilt = 0、yaw = 0：盘的局部坐标和世界坐标同向，只是整体缩小 scale 倍），重力就是真实的竖直重力。
  // 盘的局部方位角 a（从局部 +x 往 +z 量）在画面上：0° = 下（朝镜头），90° = 左（朝推币机），180° = 上，−90° = 右；
  // 球顺着 +a 跑，画面上是顺时针
  wheel: {
    frame: { x: 2.0, y: 0.9, z: -14.2, tilt: 0, yaw: 0, scale: WHEEL_SCALE },
    gravity: 45,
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
    // 甩球：angle 是送球管管口在盘上的方位（盘的局部方位角，见上面）。管口在盘的最右边（−90°），
    // 球从远处（画面上方）沿着盘的右沿下来、顺着切向朝镜头甩出去。每次甩球转子的转速随机偏 ±omegaJitter（让相邻两球的结果不相关）
    // 超级阶段：落进 0 之后 superDelay 秒，外圈的一圈发射口同时甩出；全部落定后再停 superOutro 秒回到普通阶段
    // superAngles：超级阶段那一圈发射口的方位（度）。右边那一段（−130° ~ −80°）让给送球管，其余的地方均匀排开
    launch: {
      speed: 20,
      jitter: 0.08,
      angle: -90 * DEG,
      omegaJitter: 0.2,
      superDelay: 0.9,
      superOutro: 1.5,
      superAngles: [-68, -6, 56, 118, 180],
    },
    // 送球管（画面外的储球处 → 管口）：球在管里是沿路径「摆」的，全程往下走。闸门在管口往回 gateBack 处（世界单位）；
    // 两次放行至少隔 releaseGap 秒，排队多了逐渐缩到 rushGap；盘上同时最多 maxOnWheel 个普通球。
    // route 是控制点（盘的局部坐标 x / y / z，y 是离盘面的高度，单位同盘的物理尺寸）：从右上方画面外的高处下来，
    // 斜着越过灯箱圈、钻过玻璃盖板；最后一小段切向直线和管口由 sim.js 按甩球口的位置补上。
    // posts：送球管的支柱卡在 route 的第几个点上（画面里管子不是悬空的）
    tube: {
      speed: 9,
      accel: 14,
      gateBack: 0.5,
      releaseGap: 1.8,
      rushGap: 0.7,
      rushFrom: 2,
      rushFull: 6,
      maxOnWheel: 4,
      route: [
        { x: -13.5, y: 21, z: -7.4 },
        { x: -10.2, y: 13.5, z: -7.2 },
        { x: -7.6, y: 8.0, z: -6.9 },
        { x: -5.4, y: 4.6, z: -6.5 },
        { x: -3.6, y: 2.75, z: -5.85 },
        { x: -2.3, y: 1.7, z: -5.4 },
      ],
      posts: [2, 3],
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
