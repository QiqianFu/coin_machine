// 第四关：横推轮盘机。物理坐标系和单位同第一关：x 左右，y 向上，z 朝出币口；硬币直径 0.8。
//
// 推币机本体就是第一关的那一台（没有钉板），只是**斜着摆**：相机在机器的右前方（camera.yaw = 62°，从 +x 偏 +z 的方向看过来），
// 俯角压低到 20°。画面坐标对照：画面左 ≈ 世界 +z（出币口），画面右 ≈ 世界 −z（背板那截矮墙），
// 靠近镜头 ≈ +x，远离镜头 ≈ −x，上 = +y。推板在画面里左右推，出币口朝左下。
//
// 机器结构：
//   进币轨    一条共用款式的进币轨（machines/common/coinRail.js）：从背板后面的币斗里斜着伸出来，硬币立着顺着它滚到第一层上；
//             整条轨沿机器的宽度方向（世界 x）来回滑，硬币就铺开了
//   第一层    核心的推板（世界里前后推，画面里左右推），它右边就是背板那一小截墙：推板往右缩时墙把硬币刮下去
//   第二层    固定的梯形台面，在推板左边；出币口朝左。两条腰上的漏币口一条朝着玩家（+x），一条在远处（−x）
//   小篮圈    出币口外面固定不动的金色篮圈（出币口沿线的正中间）：正好从它中间掉下去的硬币算「进筐」，排一次轮盘
//   巨型轮盘  推币机的正上方、正对镜头的赌场轮盘，靠左右两根立柱架着（物理在 src/machines/m4/wheel.js）
//   送球管    轮盘顶上的储球斗 → 沿着轮盘右上方的外沿一路往下 → 切向钻进盖板、甩进外圈轨道
//   出球梁    第一层正上方横着的一根梁（两头各一个装红球 / 黑球的小玻璃罐）：轮盘送的小球从它下面掉到第一层上
//   显示屏    背景板右肩上一块朝着镜头的横屏：平时是奖励说明，红色狂热 / 黑色老虎机时播对应的画面（m4/display.js）
// 上层的机柜（背景板、立柱、牌子、显示屏）都正对镜头（「舞台」坐标，见 m4/geom.js 的 stageToWorld），推币机斜着放在它前面。
// 物理扩展在 src/machines/m4/sim.js，画面在 src/machines/m4/view.js，奖励表在 level4.wheel.js。
import level1 from './level1.js';
import simExt from '../machines/m4/sim.js';
import { stageToWorld } from '../machines/m4/geom.js';

const DEG = Math.PI / 180;
// 默认视角：方位角（0 = 正前方，90° = 正侧面）和俯角。轮盘和上层机柜都按它正对镜头
const YAW = 62 * DEG;
const PITCH = 20;
// 轮盘在画面上的大小：物理按原尺寸算，摆到机器上时整体缩小（见 geom.js 的 makeFrame）
const WHEEL_SCALE = 0.7;
// 盘心在舞台坐标里的位置（u 画面右，w 朝镜头）
const WHEEL_AT = stageToWorld(YAW, 0.4, 8.3, -9.0);

export default {
  id: 4,
  name: '横推轮盘机',
  subtitle: 'SIDE SHUFFLE ROULETTE',

  rules: {
    startCoins: 60,
    goal: 1000,
    dropCooldown: 0.28,
    startBalls: ['red', 'blue'], // 这一关的 'blue' 换了皮肤，是黑球（level4.wheel.js 的 ballSkin）
  },

  physics: { ...level1.physics },
  coin: { ...level1.coin },
  ball: { ...level1.ball },

  // 推币机本体：第一关的尺寸，去掉钉板。topY 是机器的封顶高度（看不见的顶盖）：
  // 奖励的小球是从第一层上方 4.4 以内的高处掉下来的（球顶最高到 5.7），顶盖要高过它
  // （以前是 4.6，小球有一半会卡在顶盖上面下不来）
  geo: { ...level1.geo, board: false, topY: 5.75 },

  simExt,

  // 斜着看：相机在机器右前方，俯角压低
  camera: { yaw: YAW, pitch: PITCH },

  // 异形机身：近侧（+x，挡在镜头前）的墙画成透明亚克力；背板、背板两侧的立柱、核心的招牌都不要，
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

  // 出币口外面的小篮圈：固定在出币口沿线（x 方向）的正中间（纯判定 + 画面，没有碰撞体）。
  // 篮圈是个长圆形，前后（z）几乎占满出币口到出币槽前挡板之间的缝（5.5 ~ 7.0），
  // 所以「硬币中心的 x 在 ±halfW 以内掉出出币口」和「从篮圈中间掉下去」是一回事
  basket: {
    x: 0,
    y: -0.62, // 篮圈的高度（核心在硬币中心掉到 −0.6 时判赢，正好是穿过篮圈的那一刻）
    z: 6.25,
    halfW: 0.7, // 判定的半宽，也是画出来的篮圈内侧的半宽
    halfD: 0.6, // 篮圈前后方向的半深（只影响画面）
  },

  // ---------- 巨型轮盘 ----------
  // 物理在盘的局部坐标里算（见 src/machines/m4/wheel.js 文件头），frame 决定它在世界里摆在哪、朝哪、多大
  wheel: {
    frame: {
      x: WHEEL_AT.x,
      y: WHEEL_AT.y,
      z: WHEEL_AT.z,
      tilt: (90 - PITCH) * DEG, // 盘面立起来、往后仰一个俯角：正对镜头（球感觉到的重力只斜 physTilt，见 wheel.js）
      yaw: YAW,
      scale: WHEEL_SCALE,
    },
    gravity: 45,
    physTilt: 4 * DEG, // 「有一点倾斜」：重力在盘面里朝盘的低处（画面下方）的分量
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
    // 甩球：angle 是送球管管口在盘上的方位（盘的局部坐标：0° = 画面右，−90° = 画面上方，球顺时针跑）。
    // 管口在右上方，球从上面下来、顺着切向往右下甩出去。每次甩球转子的转速随机偏 ±omegaJitter（让相邻两球的结果不相关）
    // 超级阶段：落进 0 之后 superDelay 秒，外圈的一圈发射口同时甩出；全部落定后再停 superOutro 秒回到普通阶段
    // superAngles：超级阶段那一圈发射口的方位（度）。右上方那一段（−100° ~ −30°）让给储球斗和送球管，其余的地方均匀排开
    launch: {
      speed: 20,
      jitter: 0.08,
      angle: -35 * DEG,
      omegaJitter: 0.2,
      superDelay: 0.9,
      superOutro: 1.5,
      superAngles: [2, 59, 116, 173, 230],
    },
    // 储球斗：架在轮盘顶上的玻璃球罐（盘的局部极坐标：方位角 a（度）、半径 r、离盘面的高度 y；radius 也是盘的局部单位）
    hopper: { a: -97, r: 7.42, y: 1.5, radius: 0.85 },
    // 送球管（储球斗 → 管口）：球在管里是沿路径「摆」的，全程往下走。闸门在管口往回 gateBack 处（世界单位）；
    // 两次放行至少隔 releaseGap 秒，排队多了逐渐缩到 rushGap；盘上同时最多 maxOnWheel 个普通球。
    // route 是控制点（盘的局部极坐标，同上）：从储球斗底下出来，贴着轮盘右上方的外沿往下绕，再斜着钻过盖板；
    // 最后一小段切向直线和管口由 sim.js 按甩球口的位置补上
    tube: {
      speed: 6,
      accel: 9,
      gateBack: 0.5,
      releaseGap: 1.8,
      rushGap: 0.8,
      rushFrom: 2,
      rushFull: 6,
      maxOnWheel: 3,
      route: [
        { a: -93, r: 6.78, y: 1.85 },
        { a: -80, r: 6.72, y: 2.25 },
        { a: -67, r: 6.5, y: 2.35 },
        { a: -57, r: 6.05, y: 2.15 },
        { a: -51.5, r: 5.68, y: 1.7 },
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
