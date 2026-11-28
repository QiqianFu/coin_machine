// 第二关：双层转盘机。推币机本体和第一关一样（两层台面，第一层会动），
// 左边多了一座「转盘塔」：硬币穿过篮筐，塔顶的螺旋管里就滚出一个球，落进转盘的哪个洞就发哪个奖；
// 第一层盘有一个通洞，掉进去的球会落到第二层盘，那里全是大奖。
// 坐标系和单位同第一关：x 左右，y 向上，z 朝向玩家；硬币直径 0.8。
import level1 from './level1.js';

const DEG = Math.PI / 180;

export default {
  id: 2,
  name: '双层转盘机',
  subtitle: 'TWIN ROULETTE',

  rules: {
    startCoins: 60,
    goal: 700, // 攒够多少积分过关（随手估的，没实测）
    dropCooldown: 0.28,
    startBalls: ['red', 'blue'],
  },

  physics: { ...level1.physics },
  coin: { ...level1.coin },
  ball: { ...level1.ball },

  // 推币机本体：直接沿用第一关的全部尺寸
  geo: { ...level1.geo },

  // ---------- 转盘塔 ----------
  // 物理在 src/roulette.js（文件头有结构说明），奖励表在 level2.wheel.js（normal = 第一层的洞，super = 第二层的洞）
  roulette: {
    center: { x: -8.7, z: -0.9 }, // 塔轴的位置：机器左边，和钉板并排
    gravity: 45,

    // 转盘用的球（银色钢珠，和台面上的红蓝小球不是一回事）
    ball: {
      radius: 0.26,
      friction: 0.5,
      restitution: 0.3,
      linearDamping: 0.3, // 相当于滚动阻力：决定球在盘沿上转几圈才掉下来
      angularDamping: 0.1,
    },
    surface: { friction: 0.5, restitution: 0.3 },

    // 每层盘：盘面是一道 V 形的谷，从碗沿斜下来，谷底在洞心那一圈（半径 ringR），再往里朝轴帽斜上去。
    // 外圈（bandR1 以外）是固定的碗，内圈 bandR0 ~ bandR1 是会转的盘，洞开在盘上。
    // 洞（半径 0.36）比球（0.26）大一圈；相邻两个洞之间只隔 0.1 左右，而且是一道抬高 ridge 的脊，球停不住
    tiers: [
      {
        y: 8.2, // 盘面高度（和篮筐的滑轨差不多高）
        rimR: 2.0, // 碗沿半径
        wallH: 0.7, // 碗沿上的直壁
        bowlAngle: 14 * DEG, // 斜面的坡度
        bandR0: 0.42,
        bandR1: 1.22,
        ringR: 0.82,
        holeR: 0.36,
        ridge: 0.05,
        holes: 6,
        passHole: 5, // 通洞：掉进去不停留，落到第二层（要和 level2.wheel.js 里 super 那一格对上）
        omega: 2.0, // 有球时的转速（弧度/秒）；正负号决定转向
        hubH: 0.3, // 中心锥形轴帽的高度
        funnel: { skirt: 0.5, depth: 1.1, pipeR: 0.36, pipeLen: 0.3 },
      },
      {
        y: 3.9,
        rimR: 2.4,
        wallH: 0.7,
        bowlAngle: 14 * DEG,
        bandR0: 0.75,
        bandR1: 1.55,
        ringR: 1.15,
        holeR: 0.36,
        ridge: 0.05,
        holes: 8,
        omega: -1.7,
        hubH: 0.42,
        funnel: { skirt: 0.5, depth: 1.1, pipeR: 0.36, pipeLen: 0.3 },
      },
    ],

    // 塔顶的进球螺旋管：绕塔轴 turns 圈，末端在第一层盘沿，球逆着盘的转向甩进去
    feed: {
      topY: 14.0,
      turns: 2,
      dir: 1, // 绕行方向，要和第一层盘的转向相反（omega > 0 配 dir = 1）
      endAngle: 0.5 * Math.PI, // 出口在塔的哪个方位（π/2 = 正对玩家）
      gateAt: 0.47, // 闸门在管子全长的这个比例处；闸门以上是排队的地方。0.47 时闸门和排队的球正对玩家
      accel: 9,
      queueSpeed: 6, // 排队时往前滚的速度
      runSpeed: 7, // 放行后的最高速度
      exitSpeed: 7, // 甩进盘里的速度基准值
      jitter: 0.12, // ±12% 随机
    },

    // 第一层漏斗 → 第二层盘沿的下行螺旋管
    chute: {
      turns: 1.25,
      dir: -1,
      endAngle: 0.5 * Math.PI,
      startSpeed: 2.5,
      accel: 6,
      runSpeed: 7,
      exitSpeed: 7.5,
      jitter: 0.12,
    },

    timing: {
      releaseGap: 2.0, // 闸门两次放行的间隔
      rushGap: 0.8, // 排队多了就放得快：等着的球数从 rushFrom 起逐渐缩短，到 rushFull 个时缩到 rushGap
      rushFrom: 2,
      rushFull: 6,
      hold: 1.2, // 球落进洞里后停留多久再放下去
      seat: 0.15, // 被接住后滑到洞心用的时间
      seatDepth: 0.1, // 停在洞里时球心比盘面低多少
      idleOmega: 0.25, // 没球时的转速
      spinAccel: 3, // 转速变化的快慢（弧度/秒²）
      omegaJitter: 0.2, // 每次转起来的转速随机偏 ±20%（让相邻两球的结果互不相关）
      rollTimeout: 20, // 在盘上滚了这么久还没进洞就强制判定（兜底，正常不该触发）
    },
  },

  // 终极大奖：推币机本体和第一关一样，转盘塔在左边，金库 / 飘台 / 老虎机的摆放直接沿用第一关（金库在右边）
  finale: level1.finale,
};
