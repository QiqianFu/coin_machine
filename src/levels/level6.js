// 第六关：淘金峡谷 GOLD RUSH CANYON。西部淘金小镇的黄昏，一道红岩峡谷：
//   左边一座高的平顶山（矿洞口、风车、水塔），右边一座矮一些的平顶山（火箭发射架、银行小楼），
//   中间一道下凹的峡谷沟一路斜下来，沟口落在第一层（推板）上。两层台面是在谷底的岩石上凿出来的。
// 推币机本体沿用第一关（两层台面、推板前后伸缩、梯形台面、两腰漏币、正面出币），没有钉板：
//   投币    峡谷顶上矿洞口平台上的淘金炮（machines/m6/cannon.js）。玩家用 ← → 转方向、↑ ↓ 抬高 / 压低，
//           硬币是真刚体，从炮口打出去，在空中受重力和阵风，落进峡谷、顺着谷底滑到第一层。
//           奖励的硬币、红 / 蓝 / 金小球也都从这门炮打出来
//   打靶    峡谷两壁和谷中木桩上立着一组铁皮靶（targets.js）：被硬币打中、冲量够大就往后倒，过几秒自己立起来。
//           打倒一个 +积分；一组全部打倒过一轮 =「全中」，奖一个小球从炮口打出来
//   筐      横跨峡谷的栈桥上跑着矿山小火车（train.js）：车头拖着敞口矿斗车。硬币落进矿斗并留在里面 = 进筐，排一次抽奖；
//           车钻进右山隧道后，斗里的币被收走、运进金库（sim.vault.take）
//   风      峡谷里的阵风（wind.js）：方向和强度每隔一段时间平滑地变，作用在空中的硬币和抽奖的火箭上
//   抽奖    右山发射架点燃一枚烟花火箭（rocket.js，真刚体：一小段推力 + 抛体，受重力和风），撞上峡谷上空
//           那一圈奖品气球里的哪一个，就发哪一个的奖（lottery.js）；「超级」气球 → 超级阶段，连发 5 枚
// 物理和机关在 src/machines/m6/，画面在 src/machines/m6/view.js，奖励表在 level6.wheel.js。
// 坐标系和单位同第一关：x 左右，y 向上，z 朝向玩家；硬币直径 0.8。
import level1 from './level1.js';
import { createM6 } from '../machines/m6/sim.js';

export default {
  id: 6,
  name: '淘金峡谷',
  subtitle: 'GOLD RUSH CANYON',

  rules: {
    startCoins: 80,
    goal: 1500, // 攒够多少积分过关（随手定的，没实测）
    dropCooldown: 0.26,
    startBalls: ['red', 'blue'],
  },

  physics: { ...level1.physics },
  coin: { ...level1.coin },
  ball: { ...level1.ball },

  geo: {
    ...level1.geo,
    board: false, // 没有钉板（也就没有雨刷、篮筐、前玻璃）
    topY: 14.5, // 机器在这里封顶（看不见的顶盖）：要高过淘金炮的炮口，scripts/sim-test.mjs 的「出生点」才在机器里
  },

  // 核心画的背板和两根高立柱不要（碰撞体还在，后挡板的碰撞体由 canyon.js 换成只到沟口的崖壁），核心招牌也不要
  look: {
    hide: ['backWall', 'channelSideL', 'channelSideR'],
    marquee: false,
    // 显示器：左边平顶山山脚的一块木头广告牌（核心的 look.screen，西部皮肤见 textures.js 的 SCREEN_SKINS.western）
    screen: { x: -9.4, y: 9.0, z: -6.0, ry: 0.42, rx: -0.04, scale: 0.5, skin: 'western', top: 12.5 },
  },

  // ---------- 峡谷沟（物理在 machines/m6/canyon.js，画面在 m6/canyonView.js） ----------
  // s = 离后挡板正面往山里量的距离。剖面：沟口 lipAngle，往上平滑地变陡到 mainAngle（bend 是过渡的 s 范围）。
  // 横截面：谷底半宽从 floorW0（沟口）收到 floorW1（沟头），narrow 是收窄的 s 范围；两边的砂岩坡到 x = ±halfW 抬高
  // bankRiseL / bankRiseR（左高右矮），再往外一小段 70° 的崖脚。
  // 摩擦 friction（Min 合成，砂岩被磨得很光）；顺坡阻力：s > slowFrom 是 drag，下面一段是 lipDrag（出沟口前再加一点速）。
  // bumps.rocks：谷底的碎石包 [x, s, 半径, 高]；minAngle：叠上起伏之后沿沟往下处处至少这么陡（坡上没有坑）。
  // 改了要重新生成开局快照、跑 scripts/m6-test.mjs cannon（各种角度 × 各种风）
  canyon: {
    lipY: 2.1,
    len: 12.5,
    lipAngle: 13,
    mainAngle: 29,
    bend: [0.4, 3.2],
    halfW: 5.2,
    floorW0: 3.1,
    floorW1: 1.55,
    narrow: [1.8, 8.5],
    bankRiseL: 2.6,
    bankRiseR: 2.1,
    friction: 0.06,
    restitution: 0.08,
    slowFrom: 1.8,
    drag: 8,
    lipDrag: 3.5,
    turb: 3.0, // 翻涌：贴着坡面的币每步受的左右摆的加速度（见 canyon.js）
    // 兜底限速：沟口前 capS 以内，比 capV 快的币（被桥 / 靶子擦飞、平着飞下来的）把超出的那部分速度按 capK 衰减，
    // 不会冲过推板直接上第二层（canyon.stats.capped 计数）
    capS: 5.0,
    capV: 6,
    capK: 10,
    minAngle: 6,
    step: 0.25,
    bumps: {
      rocks: [
        [-1.0, 3.4, 0.42, 0.22],
        [1.3, 4.1, 0.45, 0.24],
        [-0.3, 5.3, 0.4, 0.2],
        [-1.6, 9.6, 0.4, 0.2],
        [0.9, 10.2, 0.42, 0.22],
      ],
      ripple: { h: 0.03, k: 3.0 },
    },
    // 栈桥：桥面（钢轨顶）在 deckY，横跨在 s 处；notch 是两边崖脚压低的半宽（s 方向），
    // gap / clear 是两侧看不见的围墙上给火车留的门洞（半宽 / 桥面以上的高度）。桥和火车本身见下面的 train 段
    bridge: { s: 8.6, deckY: 9.7, notch: 1.25, gap: 1.0, clear: 2.2 },
  },

  // ---------- 淘金炮（machines/m6/cannon.js） ----------
  // 转轴在沟头往下 back、离谷底 height 的地方；炮管长 barrel，硬币在炮口变成真硬币，以 speed 打出去。
  // pitch 是俯角（度，往下为正）：↑ / W 抬高 = pitch 变小 = 打得远；↓ / S 压低 = 打得近。yaw 往右（+x）为正，← → / A D。
  // 硬币先在矿洞里的暗管走 feedLen（看不见，速度 feedSpeed，相邻两枚至少隔 gap）
  cannon: {
    back: 0.9,
    height: 5.3, // 炮台是矿洞口一座木头塔台，炮口比栈桥高一截（压低打桥下的挂靶，抬高越过火车）
    barrel: 1.1,
    pitch: 8,
    pitchRange: [-20, 55],
    yaw: 0,
    yawRange: [-36, 36],
    turnSpeed: 26,
    speed: 8.8,
    jitter: 0.03,
    feedLen: 1.2,
    feedSpeed: 6,
    gap: 0.95,
  },

  // ---------- 阵风（machines/m6/wind.js）：横向加速度，正 = 往右吹 ----------
  // 每隔 gust 秒换一个目标，ease 秒平滑过去；calmChance 的概率是几乎无风（< calm），否则大小在 [min, max]。
  // 空中的硬币受 w，贴着坡面的受 w × groundK，火箭受 w × rocketK
  wind: { gust: [5, 9], ease: 2.2, calmChance: 0.2, calm: 0.6, min: 1.5, max: 5.5, groundK: 0.06, rocketK: 1.0 },

  // ---------- 铁皮靶（machines/m6/targets.js） ----------
  // 每个靶子：kind（disc 圆靶 / can 铁罐 / cactus 仙人掌）、在峡谷里的位置（x，s = 离后挡板往山里量）、turn（牌面在「朝着炮台」的基础上再偏几度）。
  //   hang: true      挂在栈桥上坡那根板梁下面（只要 x）
  //   gallows: true   吊臂靶：从崖顶斜伸下来一根木吊臂，靶牌挂在头上、牌底离坡面 clear，坡上没有桩
  //   post: 高        立在坡上的桩靶（代码还在，没在用：正对着桩滑下来的币会停在桩的上坡那一点，见 NOTES 22.6）；tilt 后仰几度
  // 位置让瞄准有意义：两个近的挂在栈桥下面（炮口压得很低、从桥下打过去），另外四个在栈桥下坡那边，
  // 要抬高炮口越过栈桥和火车才够得着，最远的两个（x ±3.4）要抬到头、往两边转到头。
  // hitDv：撞的那一步硬币速度矢量变了这么多才倒（擦边、慢慢滑过来的不算）。
  // 倒下 downAngle 度（比水平再往下一点，牌上的币会滑下去），downTime 秒后用 riseTime 秒立起来
  targets: {
    items: [
      { kind: 'disc', hang: true, x: -1.05 },
      { kind: 'disc', hang: true, x: 1.05 },
      { kind: 'cactus', x: -1.9, s: 6.45, gallows: true, clear: 1.0 },
      { kind: 'can', x: 1.95, s: 6.35, gallows: true, clear: 1.0 },
      { kind: 'disc', x: -3.35, s: 5.85, gallows: true, clear: 0.9 },
      { kind: 'can', x: 3.4, s: 5.75, gallows: true, clear: 0.9 },
    ],
    hitDv: 3.0,
    fallTime: 0.28,
    downAngle: 100,
    hangAngle: 72, // 挂靶往后荡起来的角度
    downTime: 3.5,
    riseTime: 0.7,
    points: { knock: 3, sweep: 15 },
  },

  // ---------- 栈桥 + 矿山小火车（machines/m6/train.js） ----------
  // 栈桥的位置 / 高度在上面 canyon.bridge。gauge 轨距，girderH 钢轨下板梁的高，tiePitch 枕木间距（比硬币直径宽，币会从缝里掉下去）。
  // 列车：车头 + cars 节矿斗，车厢间隔 gap。speed 最高车速，brake 进站减速度，accel 出站加速度，dwell 在栈桥正中（stopX）停几秒，
  // interval 两趟车之间在山里等几秒（随机）。settle：硬币在矿斗里待够这么久才算进筐
  train: {
    gauge: 1.0,
    girderH: 0.42,
    fascia: null, // 下坡那一侧的护板（{ h, off }）：试过，挡住了越过栈桥去打远处靶子的弹道，改用沟口前的兜底限速（canyon.capS / capV）
    tiePitch: 1.35,
    cars: 3,
    gap: 0.3,
    speed: 3.4,
    brake: 2.2,
    accel: 2.0,
    dwell: 1.8,
    stopX: 0,
    interval: [2.5, 5],
    firstDelay: 1.5,
    settle: 0.35,
  },

  // ---------- 火箭打气球（machines/m6/rocket.js + lottery.js） ----------
  // ring：气球圈（圆心 x / y、平面 z、半径 R、个数 n，相邻两个正好相切）；omega 转速范围（弧度 / 秒）：每次发射前在里面重新抽一个、
  //   方向也随机（轮子一会儿正转一会儿反转），一两秒里平滑地变过去，这样相邻两次的结果不相关；超级阶段转速 × superOmega。
  // 火箭：gravity 重力，thrust 推力加速度、burn 推多久，v0 出管速度，drag 线性阻尼，vane 尾翼回正的强度，
  //   launchAngle 发射角（度，0 = 往右、90 = 竖直往上）± angleJitter，fuse 引信时长（随机），windK 风的影响，maxFlight 兜底。
  // pads：发射架上 5 根发射管的位置（da 是这根管的角度偏移），普通阶段只用第 0 根。reinflate：气球炸开后多久重新充好。
  // timing：maxAir 普通阶段同时在天上的最多几枚，gap / rushGap（排队 rushFrom 个以上）相邻两次点火的间隔；
  //   superShots / superGap 超级阶段连发几枚、间隔；superIntro 超级阶段开场（气球圈换表）
  rockets: {
    ring: { x: -1.0, y: 19.6, z: -19.5, R: 5.0, n: 12, omega: [1.0, 2.4], superOmega: 1.25 },
    gravity: 18,
    thrust: 40,
    burn: 0.6,
    v0: 3,
    drag: 0.05,
    vane: 40,
    len: 0.62,
    radius: 0.1,
    launchAngle: 124,
    angleJitter: 4,
    fuse: [0.6, 2.0],
    windK: 1.0,
    maxFlight: 5,
    reinflate: 1.4,
    pads: [
      { x: 5.7, y: 14.0, da: 0 },
      { x: 6.05, y: 14.0, da: -3 },
      { x: 5.35, y: 14.0, da: 3 },
      { x: 6.4, y: 14.0, da: -6 },
      { x: 5.0, y: 14.0, da: 5 },
    ],
    timing: { maxAir: 2, gap: 1.3, rushGap: 0.8, rushFrom: 3, superShots: 5, superGap: 0.6, superIntro: 1.4 },
  },

  simExt: (sim) => createM6(sim),

  // ---------- 终极大奖（见 level1.js 的 finale 段和 NOTES 第 17 节）----------
  // 金库 = 右边平顶山上「银行」小楼里的玻璃金库（小楼在 m6/props.js 的 buildBank，前面敞开、正对镜头）。
  // 进金库：两侧漏掉的币，和火车运进右边隧道的币（train.js 调 sim.vault.take）。提升管不画（lift.hidden）：
  //   藏在右山里一路上去，从银行后墙伸出来的一截矿槽进柜顶的木头进料斗（riser 最后一个点在斗里），从斗底掉进柜子。
  // 开闸：出币管不画（pour.hidden + tube: false），闸门下面在山里往左下走，从右边崖壁上的矿槽口（m6/props.js 的 buildChuteAdit）出来，
  //   落进峡谷、顺谷底滑到第一层（落点在栈桥下坡那边、两侧靶子的上坡，碰不到靶子的桩）。
  // 飘台：左边平顶山上的木台；老虎机：从天上降到右边台地的木台上（m6/view.js 画台子）。皮肤：木板 + 油灯的暖黄
  finale: {
    vault: { x: 8.9, y: 13.75, z: -9.6, w: 2.6, d: 1.3, h: 3.3, capacity: 90, prefill: 40, legs: false },
    lift: {
      speed: 10,
      hidden: true,
      riser: [
        { x: 9.6, y: -4.4, z: -11.3 },
        { x: 9.6, y: 18.6, z: -11.3 },
        { x: 9.3, y: 18.7, z: -10.6 },
        { x: 8.95, y: 18.2, z: -9.65 },
      ],
    },
    pour: {
      hidden: true,
      tube: false,
      route: [
        { x: 8.4, y: 12.0, z: -9.2 },
        { x: 7.2, y: 11.0, z: -8.6 },
        { x: 6.3, y: 10.3, z: -8.25 },
        { x: 5.55, y: 9.75, z: -8.2 },
      ],
      exitSpeed: 2.5,
      spread: 0.5,
      gap: 1.0,
    },
    skin: { body: 0x7a4a26, pattern: 'wood', glow: 0xffa040, neon: 0xffb347, panel: ['#4a2a12', '#1e0e04'], hot: ['#7a4a0a', '#2e1802'], ink: '#ffe0a8', accent: '#ffb347' },
    deck: { x: -9.8, y: 17.1, z: -12.2, scale: 1.05, beam: false },
    slot: { x: 10.0, y: 8.2, z: -4.8, ry: -0.5, scale: 1.25, from: { x: 0, y: 13, z: 0 } },
  },
};
