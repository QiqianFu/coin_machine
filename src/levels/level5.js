// 第五关：硬币暴雨机。
// 推币机本体沿用第一关（两层台面、第一层的推板前后伸缩、梯形台面、两腰漏币、正面出币），但没有钉板：
//   投币    机器后上方一个悬空的「喷嘴」左右自动扫，硬币从喷嘴里平着落到推板顶上（第一层）
//   筐      推板前端装着一段跟着推板走的「半斜坡」，坡上并排 3 个只比硬币大一点的洞。
//           从推板上被刮下来的硬币顺着坡滑到第二层，正好对上洞的会掉进去 → 进筐，下一阵「硬币雨」
//   接币板  机器左边一块超大的钉子板（比主机还高）。每次进筐，板顶就撒下一阵硬币雨，
//           玩家左右操控板底的篮子去接，接到几枚奖几枚；连着进筐，雨会越下越大（连击）
//   圆盘    雨里有概率混进一个银球。接到球 → 球顺着一根横跨整台机器的悬空管道飞到右边的悬空圆盘上，
//           落进哪个洞发哪个奖（全是大奖；「超级暴雨」格会再下一阵超大的雨，形成连锁）
// 物理和机关在 src/machines/m5/，画面在 src/machines/m5/view.js，奖励表在 level5.wheel.js。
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
    goal: 1500,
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
  },

  // ---------- 推板前端的斜坡（跟着推板一起前后动） ----------
  // 剖面（推板前脸往前）：从推板顶面的前沿（y = shelfTopY）斜着下到 y = lowY，再竖直落到台面以下。
  // 斜坡和竖直挡板围出一个空腔，洞就开在斜坡上；掉进洞里的硬币进空腔，当场被机器收走（算进筐）
  apron: {
    depth: 1.0, // 斜坡在 z 方向上的长度（推板前脸 → 竖直挡板的前面）
    lowY: 0.3, // 斜坡下沿的高度（≈ 2.6 枚硬币叠起来）：比它矮的币堆被竖直挡板推，高的被斜坡推
    plateT: 0.12, // 竖直挡板的厚度
    holeR: 0.5, // 洞的半径：硬币半径 0.4，洞只比硬币大一圈
    holes: [-2.4, 0, 2.4], // 三个洞的 x
    cell: 0.8, // 网格划分用：每个洞左右各占这么宽的一格
  },

  // ---------- 投币喷嘴 ----------
  // 悬在推板后上方，左右正弦扫动；硬币在喷嘴口出现，带一点往前的速度平着落到推板顶上
  inlet: {
    y: 3.0,
    z: -3.75,
    amp: 3.1, // 扫动的半幅（x）
    period: 3.6,
    speed: 1.2, // 往前（+z）的初速度
    down: 1.2, // 往下的初速度
    jitter: 0.15,
  },

  // ---------- 接币板（机器左边） ----------
  // 物理在自己的 Rapier world 里，坐标是板面的局部坐标：x 横向（-halfW ~ halfW），y 向上（0 = 板底），板面 z = 0。
  // 硬币和球锁在板面内运动（像第一关钉板里的硬币）。板在世界里的摆放：局部原点放在 origin，绕 y 轴转 yaw（面朝玩家偏向主机）
  board: {
    origin: { x: -13.3, y: -0.6, z: -0.4 },
    yaw: 24 * DEG,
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
      maxSpeed: 13, // 跟手的最高速度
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
    pourMax: 6, // 一阵雨接到不超过这么多枚：从喷嘴灌回台面；再多就直接入账（见 lottery.js）
    ballChance: 0.22, // 一阵雨里混进一个球的概率
    ballChancePerCombo: 0.04,
    ballChanceMax: 0.5,
    mega: { coins: 70, spawnRate: 22, ballChance: 0.6 }, // 圆盘的「超级暴雨」格
  },

  // ---------- 接到的球飞去圆盘的悬空管道 ----------
  transfer: { speed: 16, accel: 30, startSpeed: 3 },

  // ---------- 右边的悬空圆盘（格式同第二关的 roulette 段，物理直接用 src/roulette.js 的 Roulette，只有一层） ----------
  disc: {
    center: { x: 11.8, z: -1.8 },
    gravity: 45,
    ball: { radius: 0.32, friction: 0.5, restitution: 0.3, linearDamping: 0.3, angularDamping: 0.1 },
    surface: { friction: 0.5, restitution: 0.3 },
    tiers: [
      {
        y: 6.2,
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
      topY: 12.0,
      turns: 1.0,
      dir: 1,
      endAngle: 0.5 * Math.PI,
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
};
