// 第六关：淘金峡谷 GOLD RUSH CANYON。西部淘金小镇的黄昏，一道红岩峡谷：
//   左边一座高的平顶山（矿洞口、风车、水塔），右边一座矮一些的平顶山（火箭发射架、银行小楼），
//   中间一道下凹的峡谷沟一路斜下来，沟口落在第一层（推板）上。两层台面是在谷底的岩石上凿出来的。
// 推币机本体沿用第一关（两层台面、推板前后伸缩、梯形台面、两腰漏币、正面出币），没有钉板：
//   投币    峡谷顶上矿洞口平台上的淘金炮（machines/m6/cannon.js）。炮自己左右扫、俯角分档换，玩家只管什么时候开炮（空格 / 点击），
//           硬币是真刚体，从炮口打出去，在空中受重力和阵风，落进峡谷、顺着谷底滑到第一层。
//           奖励的硬币、红 / 蓝 / 金小球也都从这门炮打出来
//   打靶    峡谷里吊着一组大铁皮靶（targets.js：崖顶伸下来的吊臂靶 + 钢索上来回走的滑轮靶）：被硬币打中就荡起来、转成侧面「灭掉」，
//           不会自己立起来；一组全部打倒 =「全中」，奖积分 + 一个小球从炮口打出来，然后一起立起来开始下一轮
//   筐      横跨峡谷的栈桥上跑着矿山小火车（train.js）：不停车，每趟车速、编组都不一样（敞口矿斗 / 带顶的水罐车 / 金矿斗）。
//           币落进敞口矿斗 = 进筐（每节每趟只算第一枚），排一次抽奖；金矿斗 = 金火箭（多发一枚）；
//           车钻进右山隧道后，斗里的币被收走、运进金库（sim.vault.take）
//   风      峡谷里的阵风（wind.js）：方向和强度每隔一段时间平滑地变，作用在空中的硬币和抽奖的火箭上
//   抽奖    左边台地上的发射架点燃一枚烟花火箭（rocket.js，真刚体：一小段推力 + 抛体，受重力和风），撞上旁边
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
  // 默认取景（第二轮）：长焦（视角 fov 度，核心默认 34）+ 俯角 pitch。场景又高又深，长焦让远处的峡谷（炮、栈桥、靶子）
  // 相对近处的推币机放大（m6/view.js 在建画面时改 camera.fov，核心的 frame() 按它取景）
  camera: { pitch: 24, fov: 20 },

  look: {
    hide: ['backWall', 'channelSideL', 'channelSideR'],
    marquee: false,
    // 显示器：左边平顶山山脚的一块木头广告牌（核心的 look.screen，西部皮肤见 textures.js 的 SCREEN_SKINS.western）
    // 第三轮：左边台地让给气球轮，广告牌挪到右边台地（原来老虎机木台的位置）
    screen: { x: 9.6, y: 8.4, z: -5.0, ry: -0.42, rx: -0.04, scale: 0.5, skin: 'western', top: 11.9 },
  },

  // ---------- 峡谷沟（物理在 machines/m6/canyon.js，画面在 m6/canyonView.js） ----------
  // s = 离后挡板正面往山里量的距离。剖面：沟口 lipAngle，往上平滑地变陡到 mainAngle（bend 是过渡的 s 范围）。
  // 横截面：谷底半宽从 floorW0（沟口）收到 floorW1（沟头），narrow 是收窄的 s 范围；两边的砂岩坡到 x = ±halfW 抬高
  // bankRiseL / bankRiseR（左高右矮），再往外一小段 70° 的崖脚。
  // 摩擦 friction（Min 合成，砂岩被磨得很光）；顺坡阻力：s > slowFrom 是 drag，下面一段是 lipDrag（出沟口前再加一点速）。
  // bumps：改前的起伏（碎石包 [x, s, 半径, 高] + 风蚀纹），有 relief 时不用（留着给 m6-slope-probe 的 BASE=1 对比）；minAngle：叠上起伏之后沿沟往下处处至少这么陡（坡上没有坑）。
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
    minAngle: 9,
    step: 0.2,
    // 坡面打磨轮：干河床 / 碎石坡（canyon.js 的 makeRelief，四层叠加；物理网格和画面是同一张）。
    //   steps 岩阶：坎口在 s（沿 x 斜 skew、弯 wave），坎高 h（沿 x 按噪声 0.75 ~ 1.25 倍），坎面宽 w；只往下挖
    //   ridge 冲沟 / 石脊：两组条纹（波长 wave / wave2、斜率 skew / skew2，第二组 × mix），幅度 h × 低频噪声；main 谷底主沟
    //   rocks 大卵石 / 岩包 [x, s, 横向半径, 高]（顺坡方向：下坡一侧 × 1.1、上坡一侧 × 2.1）；fine 细碎起伏（幅度 h、频率 k）
    //   low：这些 s 范围里起伏只许往下挖（上坡那条靶轨 s 7.0 的靶牌离坡面只有 ~1，下坡那条 5.4 也在里面）
    //   lip：沟口淡入的 s 范围（沟口前一段保持光滑，落到推板上的位置照旧铺得开）
    // 改了要重新生成开局快照，跑 m6-test cannon / targets（靶牌离坡面 ≥ 0.9 在 targets 的构造里检查）、scripts/m6-slope-probe.mjs
    relief: {
      lip: [1.5, 2.5],
      low: [[4.9, 7.6]],
      steps: [
        { s: 3.0, h: 0.16, skew: 0.1, w: 0.42 },
        { s: 4.1, h: 0.26, skew: -0.14, w: 0.42 },
        { s: 5.5, h: 0.32, skew: 0.16, w: 0.42 },
        { s: 6.9, h: 0.26, skew: -0.1, w: 0.42 },
        { s: 8.2, h: 0.27, skew: 0.13, w: 0.42 },
        { s: 9.6, h: 0.3, skew: -0.12, w: 0.42 },
        { s: 10.8, h: 0.26, skew: 0.08, w: 0.42 },
      ],
      ridge: { h: 0.2, wave: 1.9, skew: 0.15, wave2: 1.3, skew2: 0.1, mix: 0.25, main: { x: 0.6, k: 0.5, w: 0.55, h: 0.16 } },
      rocks: [
        [-1.9, 2.5, 0.55, 0.32],
        [1.3, 2.9, 0.6, 0.36],
        [3.2, 3.4, 0.6, 0.38],
        [-3.3, 3.7, 0.6, 0.42],
        [-0.6, 3.9, 0.55, 0.4],
        [2.0, 4.3, 0.5, 0.38],
        [-2.3, 4.4, 0.55, 0.4],
        [0.8, 4.9, 0.45, 0.34],
        [-1.0, 8.4, 0.5, 0.4],
        [-2.6, 8.5, 0.6, 0.44],
        [1.3, 8.9, 0.55, 0.42],
        [2.6, 9.4, 0.55, 0.42],
        [-1.5, 9.8, 0.5, 0.38],
        [0.5, 10.2, 0.5, 0.4],
        [-0.3, 11.0, 0.45, 0.3],
      ],
      fine: { h: 0.03, k: 1.6 },
    },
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
  // pitch 是俯角（度，往下为正：越小打得越远），yaw 往右（+x）为正。
  // 炮自己动（auto，玩家只管什么时候开炮）：方向在 ±auto.yaw 之间匀速来回扫，auto.period 秒一个来回；
  //   俯角按 auto.tiers 分两档（第三轮）：0 抬到头（越过上面那条轨道，打下面那条轨道上的靶）、1 压低（打上面那条轨道上的靶，
  //   也正好落进栈桥上的矿斗），每扫到一头换一档（auto.order），ease 秒平滑过去。
  // 硬币先在矿洞里的暗管走 feedLen（看不见，速度 feedSpeed，相邻两枚至少隔 gap）：按下到出炮口只有 0.05 秒，按的时机就是出炮的时机
  cannon: {
    back: 0.9,
    height: 5.3, // 炮台是矿洞口一座木头塔台，炮口比栈桥高一截
    barrel: 1.1,
    pitch: 8,
    pitchRange: [-20, 55],
    yaw: 0,
    yawRange: [-36, 36],
    auto: { yaw: 34, period: 5.6, tiers: [-16, 22], order: [0, 1], ease: 0.5 },
    speed: 8.8,
    jitter: 0.03,
    feedLen: 0.3,
    feedSpeed: 6,
    gap: 0.3,
  },

  // ---------- 阵风（machines/m6/wind.js）：横向加速度，正 = 往右吹 ----------
  // 每隔 gust 秒换一个目标，ease 秒平滑过去；calmChance 的概率是几乎无风（< calm），否则大小在 [min, max]。
  // 空中的硬币受 w × coinK（第二轮：炮自己动，玩家只能挑时机，风吹偏太多就没法「看准了打」，打七折），贴着坡面的受 w × groundK，火箭受 w × rocketK
  wind: { gust: [5, 9], ease: 2.2, calmChance: 0.2, calm: 0.6, min: 1.5, max: 5.5, coinK: 0.7, groundK: 0.06, rocketK: 1.0 },

  // ---------- 打靶场：移动靶（machines/m6/targets.js，第三轮） ----------
  // 两条架空轨道横在栈桥下坡那边，靶子挂在轨道下面的滑车上走（像射击摊的移动靶）：
  //   上坡那条（s 7.0）：中间平、两头往上翘（峡谷两侧的坡比中间高，靶牌要一直离坡面 1 以上），两头斜拉杆吊在崖顶上；
  //     3 块一起慢慢来回走，牌心低（≈ 7.1），炮口压低的那一档（tiers[1]，也是打火车的那档）打它，3 分。
  //     （试过「循环链」：两头钻进崖顶的木棚、在棚里绕回去，左边的棚被气球轮挡住了，靶子像是从气球后面冒出来，改成了往返；
  //     targets.js 里 loop 的代码还在）
  //   下坡那条（s 5.6）：短轨，两头斜拉杆吊在崖顶上，2 块一起来回走、快一点；牌心高（≈ 7.2），炮口抬到头的那一档（tiers[0]）
  //     从上面那条轨道上面飞过去打它，5 分
  // path：轨道在这个竖直平面里的折线 [[x, y], ...]；drop 吊杆长；（loop 模式的 shed：两头木棚的 x 范围、棚顶、进深）；
  // stays.rise：往返短轨的拉杆锚点比崖顶外沿高多少；spacing / margin：往返的靶间距、离轨道两头的余量。
  // 打中（命中体积）：硬币按当前速度再飞 lookahead 秒内穿过牌面、穿过的点离靶心 r × hitK 以内、速度 > hitV → 倒。
  // 倒：往镜头这边翻起来 kickAngle 度（fallTime 秒），再荡回来转成侧面（edgeTime 秒）=「灭掉」；不会自己立起来，
  // 全部打倒 = 全中（+points.sweep 分 + 一个小球），resetDelay 秒后一起转回来（riseTime 秒）
  targets: {
    tracks: [
      {
        s: 7.0,
        mode: 'shuttle',
        path: [[-4.6, 10.9], [-3.9, 10.05], [-2.4, 8.62], [2.4, 8.62], [3.9, 10.05], [4.6, 10.9]],
        stays: { rise: 1.8 },
        speed: 1.0,
        dir: 1,
        spacing: 2.4,
        margin: 0.8,
        drop: 0.6,
        points: 3,
        items: [{ kind: 'disc' }, { kind: 'cactus' }, { kind: 'disc' }],
      },
      {
        // 美术轮：s 5.6 → 5.4、轨道 8.15 → 7.79（抬到头那一档的弹道在这里正好低这么多，命中几何不变）：
        // 和上坡那条轨道在默认视角里拉开，两排靶各自看得清。试过把上坡那条往后挪 0.4、抬高 0.8：
        // 离栈桥下坡那根板梁只剩 0.6（比硬币直径窄），从桥上掉下来的币会卡在板梁和滑车之间
        s: 5.4,
        mode: 'shuttle',
        path: [[-3.1, 7.79], [3.1, 7.79]],
        stays: { rise: 1.6 },
        speed: 1.4,
        dir: -1,
        spacing: 2.5,
        margin: 0.8,
        drop: 0.3,
        points: 5,
        items: [{ kind: 'pan' }, { kind: 'disc' }],
      },
    ],
    hitK: 0.85,
    hitV: 4,
    lookahead: 0.15,
    kickAngle: 75,
    fallTime: 0.22,
    edgeTime: 0.45,
    resetDelay: 1.6,
    riseTime: 0.7,
    points: { knock: 3, sweep: 15 },
  },

  // ---------- 栈桥 + 矿山小火车（machines/m6/train.js） ----------
  // 栈桥的位置 / 高度在上面 canyon.bridge。gauge 轨距，girderH 钢轨下板梁的高，tiePitch 枕木间距（比硬币直径宽，币会从缝里掉下去）。
  // 列车：车头 + 每趟 cars[0] ~ cars[1] 节车厢（间隔 gap），车速在 speed 里抽，不停车一路开过去。
  //   每节是水罐车（带顶，挡币）的概率 tankChance（第一节不会是）；goldChance 的概率把其中一节普通矿斗换成金矿斗。
  // interval 两趟车之间在山里等几秒（随机），firstDelay 开局第一趟。settle：硬币在矿斗里待够这么久才算落进去了
  train: {
    gauge: 1.0,
    girderH: 0.42,
    fascia: null, // 下坡那一侧的护板（{ h, off }）：试过，挡住了越过栈桥去打远处靶子的弹道，改用沟口前的兜底限速（canyon.capS / capV）
    tiePitch: 1.35,
    cars: [3, 5],
    gap: 0.3,
    speed: [2.4, 4.2],
    tankChance: 0.3,
    goldChance: 0.6,
    interval: [2.2, 4.6],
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
    // 第三轮：气球轮从沟头台地（−1, 19.6, −19.5）挪到左边台地上、正对镜头（取景里气球轮不再是最高的东西，主区域放大约 1/3）。
    // 火箭的物理是平面上的，整体平移 + 左右镜像（发射架从气球轮右下换到左下，launchAngle 124 → 56、da 取反）：
    // 相对几何和统计性质不变（风、轮子转向本来就是左右对称的随机），m6-test rocket 重测过
    // 美术轮：再整体平移 (+0.2, −3.9, +4.4)（只平移，不缩放不镜像）：气球轮从台地上挪到台地前面的低台上、离镜头近一点、低一点，
    // 不再挡住栈桥左头的隧道口（原来右边两三个气球正好压在隧道口上）；画面下半部也不空了
    ring: { x: -10.8, y: 8.9, z: -1.5, R: 5.0, n: 12, omega: [1.0, 2.4], superOmega: 1.25 },
    gravity: 18,
    thrust: 40,
    burn: 0.6,
    v0: 3,
    drag: 0.05,
    vane: 40,
    len: 0.62,
    radius: 0.1,
    launchAngle: 56,
    angleJitter: 4,
    fuse: [0.6, 2.0],
    windK: 1.0,
    maxFlight: 5,
    reinflate: 1.4,
    pads: [
      { x: -17.5, y: 3.3, da: 0 },
      { x: -17.85, y: 3.3, da: 3 },
      { x: -17.15, y: 3.3, da: -3 },
      { x: -18.2, y: 3.3, da: 6 },
      { x: -16.8, y: 3.3, da: -5 },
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
    // 第三轮：飘台挪到沟头台地（原来气球轮井架的位置，矿洞口招牌的左后方）；老虎机改成像别的关一样降到推币机上方（右边台地给了广告牌）
    deck: { x: -5.2, y: 14.0, z: -18.8, scale: 1.05, beam: false },
    slot: { x: 0, y: 9.4, z: 0.4, ry: 0, scale: 1.45, from: { x: 0, y: 16, z: 0 }, stage: false },
  },
};
