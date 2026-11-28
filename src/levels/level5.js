// 第五关：硬币暴雨机（主题：雪山 SNOW MOUNTAIN）。一座左右不对称的雪山，两层台面是在山脚的冰里凿出来的；
// 左边是一面冰瀑（接币板），右边是一片冰湖（大奖盘）。
// 推币机本体沿用第一关（两层台面、第一层的推板前后伸缩、梯形台面、两腰漏币、正面出币），但没有钉板：
//   投币    山顶的雪炮（machines/m5/snow.js）：硬币在山体里的暗管里走一段，从炮口打出来，落在背板后面那道
//           中间低的冰沟上，顺着冰沟真的滑下来，从沟口（冰崖顶）飞出去落在推板顶上（第一层）。
//           小额奖励倒回台面、奖励的小球、金库倒出来的币也都从山顶下来。
//           玩家能实时调雪炮：↑ ↓ / W S 抬高 / 压低，Q E 往左 / 往右转（参数见下面的 snow 段）
//   筐      推板前端装着一段跟着推板走的「半斜坡」，坡上并排 3 个只比硬币大一点点的冰洞（半径 0.46，硬币 0.4）。
//           从推板上被刮下来的硬币顺着坡滑到第二层，正好对上洞的会掉进去 → 进筐，下一阵「硬币雨」
//   接币板  左边那面冰瀑（板面的物理不变）。每次进筐，冰瀑顶上雪檐下的冰缝里就滚出一阵硬币雨，
//           玩家用 ← → / A D 操控板底的篮子去接，接到几枚奖几枚；连着进筐，雨会越下越大（连击）
//   圆盘    雨里有概率混进一个银球。接到球 → 篮子把它就地收走，右边冰湖上方的储球斗放出一个球，
//           顺着一段往下的透明管滚进盘里，落进哪个洞发哪个奖（全是大奖；「超级暴雨」格会再下一阵超大的雨，形成连锁）
// 物理和机关在 src/machines/m5/，画面在 src/machines/m5/view.js（雪山本体在 mountain.js），奖励表在 level5.wheel.js。
// 坐标系和单位同第一关：x 左右，y 向上，z 朝向玩家；硬币直径 0.8。
import level1 from './level1.js';
import { createM5 } from '../machines/m5/sim.js';

const DEG = Math.PI / 180;

export default {
  id: 5,
  name: '硬币暴雨机',
  subtitle: 'COIN STORM',

  rules: {
    startCoins: 80,
    goal: 1200, // 攒够多少积分过关（随手估的，没实测）
    dropCooldown: 0.26,
    startBalls: ['red', 'blue'],
  },

  physics: { ...level1.physics },
  coin: { ...level1.coin },
  ball: { ...level1.ball },

  geo: {
    ...level1.geo,
    board: false, // 没有钉板（也就没有雨刷、篮筐、前玻璃）
    // 推板整体往后挪 1：推板前面装了 1.0 深的斜坡，斜坡前沿的活动范围（-1 ~ 1）和第一关推板前脸一样
    backWallZ: -4.3,
    pusherCenterZ: -1.0,
    // 背板只留到显示器的顶：原来放钉板的那一大截不要了（核心的显示器占 kicker.topY − 0.05 ~ topY，宽 2 × halfW）。
    // 显示器下沿抬到 3.7，它和推板之间那一条留给进币轨；显示器本身 8 × 7.6，红色狂热 / 蓝色老虎机的版面刚好排得下。
    // 整台机器越矮，取景时主机在画面里就越大，所以这里不多留
    topY: 11.3,
    kicker: { ...level1.geo.kicker, topY: 3.75 },
  },

  // 核心画的背板和两根高立柱不要（碰撞体还在），招牌也不要：机身由 machines/m5/view.js 自己画
  look: { hide: ['backWall', 'channelSideL', 'channelSideR'], marquee: false },

  // ---------- 推板前端的斜坡（跟着推板一起前后动） ----------
  // 剖面（推板前脸往前）：从推板顶面的前沿（y = shelfTopY）斜着下到 y = lowY，再竖直落到台面以下。
  // 斜坡和竖直挡板围出一个空腔，洞就开在斜坡上；掉进洞里的硬币进空腔，当场被机器收走（算进筐）
  apron: {
    depth: 1.0, // 斜坡在 z 方向上的长度（推板前脸 → 竖直挡板的前面）
    lowY: 0.3, // 斜坡下沿的高度（≈ 2.6 枚硬币叠起来）：比它矮的币堆被竖直挡板推，高的被斜坡推
    plateT: 0.12, // 竖直挡板的厚度
    // 洞的半径：硬币半径 0.4，洞只比硬币大一点点（用户要求加难度，从 0.5 缩到 0.46）。
    // 实测（默认角度连投 90 秒）：0.5 时约 13% 的投币进洞，0.46 约 6~9%，0.45 约 4~5%；都没有卡在洞口的（洞口轻推 0 次）。
    // 画面（套筒、洞口发光圈、斜坡贴图）和判定都按这个数算；改了要重新生成开局快照
    holeR: 0.46,
    holes: [-2.4, 0, 2.4], // 三个洞的 x
    cell: 0.8, // 网格划分用：每个洞左右各占这么宽的一格
  },

  // ---------- 雪山：冰沟 + 山顶的雪炮（物理在 machines/m5/snow.js，画面在 machines/m5/mountain.js） ----------
  // 背板后面是一座左右不对称的雪山，中间凹下去一道「冰沟」，从山顶一路下到后挡板（冰崖）顶上，硬币从沟口飞出去落到推板上（第一层）。
  // s = 离后挡板正面往山里量的水平距离。沟的剖面：沟口 lipAngle，往上平滑地变陡到 mainAngle（bend 是过渡的 s 范围）。
  // 横截面：|x| < floorHalfW 是平的沟底，往外按 bankX 取样的冰坡越来越陡（到 x = 5.2 抬高 bankRise），把币往中间收。
  // 冰面摩擦 friction（Min 合成，几乎是光的）。s > snowFrom 是粉雪区：硬币的线性阻尼 = drag，速度有上限（不会冲得太快，也不会停）。
  // 改了这一段要重新生成开局快照，再跑 m5-test holes 看各个角度有没有卡在坡上（坡上轻推）、直接掉到第二层的
  snow: {
    lipY: 2.1, // 沟口（冰崖顶）的高度：比推板顶面高 1.1，推板上的币堆再高也翻不回沟里
    len: 8.6,
    lipAngle: 12,
    mainAngle: 32,
    bend: [0.4, 3.0],
    floorHalfW: 3.0,
    bankX: [3.5, 4.0, 4.6, 5.2],
    bankRise: 2.2,
    friction: 0.05,
    snowFrom: 2.2,
    drag: 6.0,
    iceDrag: 1.5,
    // 山顶的雪炮：转轴在沟顶往下 back、离坡面 height 的地方；炮管长 barrel，硬币在炮口变成真硬币，以 speed 打出去。
    // pitch 是俯角（度，往下为正）：↑ / W 抬高 = pitch 变小 = 打得远，↓ / S 压低 = 打得近；yaw 往右（+x）为正，Q 左 E 右。
    // 硬币先在山体里的暗管里走 feedLen（看不见，速度 feedSpeed，相邻两枚至少隔 gap）
    cannon: {
      back: 0.7,
      height: 1.0,
      barrel: 1.2, // 画面上的炮身按 1.35 倍放大，喷口正好在这里（mountain.js）
      pitch: 10,
      pitchRange: [-10, 30],
      yaw: 0,
      yawRange: [-22, 22],
      turnSpeed: 20,
      speed: 6,
      jitter: 0.06,
      feedLen: 1.2,
      feedSpeed: 6,
      gap: 0.95,
    },
  },

  // ---------- 接币板（机器左翼） ----------
  // 物理在自己的 Rapier world 里，坐标是板面的局部坐标：x 横向（-halfW ~ halfW），y 向上（0 = 板底），板面 z = 0。
  // 硬币和球锁在板面内运动（像第一关钉板里的硬币）。板在世界里的摆放：局部原点放在 origin，绕 y 轴转 yaw（面朝玩家偏向主机）。
  // 整块板像三联屏的左翼一样往里折 20°，右边柱的外沿在 (−7.85, −4.3)，和主机之间隔着一根落地的折页柱。
  // 板比主机的台面低一大截（板底在 y = −4.9）：17 高的板要是和台面齐平，整台机器太高，取景后主机会很小；
  // 往下沉又得往外挪，不然板的右下角（篮子走到最右边时）会被主机的左前角挡住
  board: {
    origin: { x: -12.6, y: -4.0, z: -2.57 },
    yaw: 20 * DEG,
    halfW: 4.55,
    height: 17.0, // 顶盖的高度
    wallT: 0.4,
    pegR: 0.08,
    pegRestitution: 0.35,
    // 钉子：两种排交替（同第一关的推法，按半宽 4.55 重排）。A 排 6 颗，最外侧到墙净空 1.22；
    // B 排 5 颗 + 两颗贴墙钉。任意两颗钉子净空 ≥ 1.0（> 直径 0.8），没有单币死角
    rowTop: 14.9,
    rowPitch: 0.95,
    rowCount: 12,
    rowA: [-3.25, -1.95, -0.65, 0.65, 1.95, 3.25],
    rowB: [-4.47, -2.6, -1.3, 0, 1.3, 2.6, 4.47],
    // 板底两侧的导流斜板：把贴墙落下的硬币往里拨，落到篮子够得着的范围
    deflector: { topY: 3.35, tipX: 3.15, tipY: 2.4, t: 0.12 },
    // 篮子：两个筐沿是实体（圆柱），中间靠位置判定
    basket: {
      y: 1.3,
      halfOpen: 0.98, // 内侧净宽 2 × (0.98 − 0.07) = 1.82 ≈ 2.3 个直径
      rimR: 0.07,
      range: 3.3, // 篮子中心能到的 |x|
      keySpeed: 8, // 方向键移动的速度
      autoSpeed: 2.4, // 没人操控时自动摆动的最高速度
      autoPeriod: 5.5,
      idleAfter: 2.0, // 这么久没操作就切回自动摆动
    },
    spawnY: 16.1, // 硬币雨从这个高度撒下来
    spawnHalfW: 4.1,
    restitution: 0.12,
    stuckTime: 1.0, // 卡住超过这么久轻推一下（兜底）
    lifeMax: 20, // 一枚硬币在板上最多待这么久（兜底）
  },

  // ---------- 硬币雨 ----------
  rain: {
    coins: 10, // 第一阵雨的硬币数
    perCombo: 5, // 连击每多一级多这么多
    maxCoins: 45,
    comboWindow: 1.5, // 上一阵雨的硬币还在板上、或者落完不到这么久就开始了下一阵：连击 +1
    maxCombo: 8,
    spawnRate: 9, // 每秒撒多少枚（随连击加快）
    spawnRatePerCombo: 2,
    gap: 0.5, // 两阵雨开始的最小间隔
    pourMax: 6, // 一阵雨接到不超过这么多枚：从进币轨倒回台面；再多就直接入账（见 lottery.js）
    ballChance: 0.22, // 一阵雨里混进一个球的概率
    ballChancePerCombo: 0.04,
    ballChanceMax: 0.5,
    mega: { coins: 70, spawnRate: 22, ballChance: 0.6 }, // 圆盘的「超级暴雨」格
  },

  // ---------- 接到球之后 ----------
  // 篮子把球就地收走（画面上有「接到了」的反馈），隔 delay 秒，大奖盘上方的储球斗放出一个球
  transfer: { delay: 0.8 },

  // ---------- 右翼的大奖盘（格式同第二关的 roulette 段，物理直接用 src/roulette.js 的 Roulette，只有一层） ----------
  // 盘装在右翼灯牌前面的立柱上。进球管只有半圈：从灯牌上的储球斗（盘的后方）出来，绕过外侧一路往下，到盘的正前方甩进去
  disc: {
    center: { x: 11.2, z: 1.28 }, // 右翼灯牌正中往外 4.1（见 machines/m5/cabinet.js）
    gravity: 45,
    ball: { radius: 0.32, friction: 0.5, restitution: 0.3, linearDamping: 0.3, angularDamping: 0.1 },
    surface: { friction: 0.5, restitution: 0.3 },
    tiers: [
      {
        y: 3.2,
        rimR: 3.1,
        wallH: 0.8,
        bowlAngle: 14 * DEG,
        bandR0: 1.15,
        bandR1: 2.25,
        ringR: 1.7,
        holeR: 0.44,
        ridge: 0.06,
        holes: 10,
        omega: 1.6,
        hubH: 0.5,
        funnel: { skirt: 0.5, depth: 1.2, pipeR: 0.44, pipeLen: 0.3 },
      },
    ],
    feed: {
      topY: 6.9,
      turns: 0.5,
      dir: 1,
      endAngle: 110 * DEG, // 管口朝着右翼灯牌的法线方向（正对玩家偏主机一点）
      gateAt: 0.4,
      accel: 9,
      queueSpeed: 6,
      runSpeed: 8,
      exitSpeed: 8,
      jitter: 0.12,
    },
    timing: {
      releaseGap: 1.6,
      rushGap: 0.8,
      rushFrom: 2,
      rushFull: 6,
      hold: 1.4,
      seat: 0.15,
      seatDepth: 0.12,
      idleOmega: 0.25,
      spinAccel: 3,
      omegaJitter: 0.2,
      rollTimeout: 20,
    },
  },

  simExt: (sim) => createM5(sim),

  // ---------- 终极大奖（见 level1.js 的 finale 段和 NOTES 第 17 节）----------
  // 金库冻在雪山右肩的冰块里；提升管从右肩背后的山体里升上来，从顶上弯进柜顶；
  // 出币管从柜底往左绕到冰沟的最上端（雪炮右边），硬币在那里变成真刚体，顺着冰沟滑下来落到推板上（和投的币同一条路）
  finale: {
    vault: { x: 6.5, y: 9.7, z: -9.6, w: 2.6, d: 1.3, h: 3.3, capacity: 90, prefill: 40 },
    lift: {
      riser: [
        { x: 8.1, y: -4.4, z: -9.0 },
        { x: 8.1, y: 13.9, z: -9.2 },
        { x: 7.7, y: 14.5, z: -9.5 },
        { x: 6.9, y: 14.5, z: -9.6 },
        { x: 6.5, y: 13.9, z: -9.6 },
      ],
    },
    pour: {
      route: [
        { x: 6.4, y: 8.3, z: -10.2 },
        { x: 5.2, y: 8.2, z: -11.7 },
        { x: 3.4, y: 8.05, z: -12.5 },
        { x: 2.4, y: 7.85, z: -12.2 },
        { x: 1.8, y: 7.55, z: -11.5 },
      ],
      exitSpeed: 5,
      spread: 2.0,
    },
    deck: { x: -6.2, y: 15.6, z: -11.5, scale: 1.1 },
    slot: { x: 0, y: 7.6, z: 0.6, ry: 0, scale: 1.5, from: { x: 0, y: 14, z: 0 } },
  },
};
