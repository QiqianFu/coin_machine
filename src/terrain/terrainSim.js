// 主题地形的物理扩展（第一、二关共用）。关卡配置里写 simExt: terrainSimExt，几何在 cfg.terrain（见 terrain.js）。
// 不依赖 three，能在 Node 里无头跑。接口见 src/machines/README.md。
//
// 做的事：
//   · 建地形的碰撞体：地表三角网格（FIX_INTERNAL_EDGES）、圆石（球）、断崖前左右移动的筐（运动学刚体）。
//   · 出币口（dropCoin）：硬币在出币口（火山口的熔岩泉 / 滑梯口，位置左右来回走）里生成，带着往上 / 往前的初速度
//     冒出来，落到坡顶，之后全是物理算的。出币口被上一枚占着就返回 null。
//   · 奖励的小球（sim.spawnBall(color, 'shelf')）也从出币口出来（排队，口空了才放）；开局的 'bed' 不管。
//   · 坡道状态（coin.feed）：硬币中心在地形范围里（山脚出口后面、高过出口下沿）时，摩擦近乎 0（Max 合成，
//     币-币 = 0、币-石 = 0、币-地表 = 地表的系数）、线性阻尼很大（熔岩 / 水流拖着走，速度有上限）。
//     核心的静止锁存不管 feed 的硬币（停在坡上被锁成固定刚体就永远下不来了）。离开地形时恢复原来的摩擦和阻尼。
//   · 进筐：硬币中心从上往下穿过筐口平面以下 enterDepth，而且水平位置在开口里 → sim.events 里放 'basket'（每枚一次）。
//   · 兜底：坡上几乎不动超过 stuckTime 秒就叫醒、轻推一下（ext.nudges，正常应该是 0）。
import { REST_LATCHED } from '../sim.js';

const quatAxisAngle = (ax, ay, az, a) => {
  const s = Math.sin(a / 2);
  return { x: ax * s, y: ay * s, z: az * s, w: Math.cos(a / 2) };
};

export const TERRAIN_PHYS = {
  friction: 0.04, // 地表的摩擦（硬币在坡上的摩擦就是它）
  rockFriction: 0,
  rockRestitution: 0.35,
  drag: 2.6, // 坡上硬币的线性阻尼
  angDrag: 1.5,
  ballDrag: 2.0,
  hoopRestitution: 0.3,
  enterDepth: 0.05, // 中心低过筐口平面这么多才算进筐
  // 水流 / 熔岩的「翻涌」：坡上的硬币每步受一点左右方向、慢慢变化的力（加速度幅度 turb，重力是 45）。
  // 圆石后面正对着的那个点是不稳定平衡，但阻尼很大时硬币离开得很慢，会被当成卡住；有这一点扰动就自己滑走了
  turb: 2.5,
  turbFreq: 2.2,
  stuckSpeed: 0.12,
  stuckTime: 0.7,
};

export function terrainSimExt(sim) {
  const R = sim.R;
  const world = sim.world;
  const T = sim.layout.terrain;
  const tc = T.cfg;
  const P = { ...TERRAIN_PHYS, ...(tc.phys || {}) };
  const coinR = sim.cfg.coin.radius;
  const Max = R.CoefficientCombineRule.Max;
  const Min = R.CoefficientCombineRule.Min;

  // ---- 地表 ----
  {
    const s = T.surface;
    const desc = R.ColliderDesc.trimesh(new Float32Array(s.vertices), new Uint32Array(s.indices), R.TriMeshFlags.FIX_INTERNAL_EDGES)
      .setFriction(P.friction)
      .setRestitution(0.05);
    world.createCollider(desc);
  }
  // ---- 圆石 ----
  for (const r of T.rocks) {
    world.createCollider(
      R.ColliderDesc.ball(r.r)
        .setTranslation(r.x, r.y, r.z)
        .setFriction(P.rockFriction)
        .setFrictionCombineRule(Min)
        .setRestitution(P.rockRestitution)
        .setRestitutionCombineRule(Max),
    );
  }

  // ---- 筐：一圈胶囊体（圈管）+ 可选的竖直裙边（薄板），挂在一个运动学刚体上 ----
  const hp = T.hoop;
  const hoopBody = world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(hp.xAt(sim.time), hp.y, hp.z));
  {
    const loop = hp.loop;
    for (let i = 0; i < loop.length; i++) {
      const a = loop[i];
      const b = loop[(i + 1) % loop.length];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 1e-4) continue;
      // 胶囊默认沿 y 轴：绕 y × d 转 90° 到线段方向 d
      const q = quatAxisAngle(dz / len, 0, -dx / len, Math.PI / 2);
      const qy = quatAxisAngle(0, 1, 0, Math.atan2(dx, dz)); // 局部 z → 线段方向（裙边的薄板用）
      world.createCollider(
        R.ColliderDesc.capsule(len / 2, hp.tube)
          .setTranslation((a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2)
          .setRotation(q)
          .setFriction(0)
          .setFrictionCombineRule(Min)
          .setRestitution(P.hoopRestitution)
          .setRestitutionCombineRule(Max),
        hoopBody,
      );
      if (hp.skirt) {
        // 裙边：从圈管往下的一圈薄板（熔岩桶的桶壁），外表面和圈管外沿齐平
        const nx = dz / len; // 线段的外法线（圈是逆时针的）
        const nz = -dx / len;
        const th = 0.04;
        const off = hp.tube - th / 2;
        world.createCollider(
          R.ColliderDesc.cuboid(th / 2, hp.skirt / 2, len / 2 + 0.01)
            .setTranslation((a[0] + b[0]) / 2 + nx * off, -hp.skirt / 2, (a[1] + b[1]) / 2 + nz * off)
            .setRotation(qy)
            .setFriction(0)
            .setFrictionCombineRule(Min)
            .setRestitution(0.1),
          hoopBody,
        );
      }
    }
  }
  const hoopState = { x: hp.xAt(sim.time), body: hoopBody };
  const placeHoop = (teleport) => {
    hoopState.x = hp.xAt(sim.time);
    const tr = { x: hoopState.x, y: hp.y, z: hp.z };
    if (teleport) hoopBody.setTranslation(tr, true);
    else hoopBody.setNextKinematicTranslation(tr);
  };
  // 运动学的筐会推硬币：登记给静止锁存（坡上的硬币不锁存，这里只是保险）
  sim.addMover({
    near: (c) => Math.abs(c.cx - hoopState.x) < hp.halfX + 1.2 && Math.abs(c.cz - hp.z) < hp.halfZ + 1.2 && Math.abs(c.cy - hp.y) < 1.5,
  });

  // ---- 坡道状态 ----
  const zone = T.zone;
  const inZone = (p) => p.z < zone.z1 && p.y > zone.y0;
  const enterFeed = (c) => {
    c.feed = true;
    c.stuckT = 0;
    c.tpy = c.body.translation().y;
    c.collider.setFriction(0);
    c.collider.setFrictionCombineRule(Max);
    c.body.setLinearDamping(c.kind === 'ball' ? P.ballDrag : P.drag);
    c.body.setAngularDamping(c.kind === 'ball' ? 4 : P.angDrag);
  };
  const exitFeed = (c) => {
    c.feed = false;
    c.collider.setFriction(sim.friction);
    c.collider.setFrictionCombineRule(R.CoefficientCombineRule.Average);
    c.body.setLinearDamping(c.kind === 'ball' ? 0.1 : 0.02);
    c.body.setAngularDamping(c.kind === 'ball' ? 4 : 0.35);
  };

  // ---- 出币口 ----
  const vent = T.vent;
  const ventPos = () => ({ x: vent.xAt(sim.time), y: vent.y, z: vent.z });
  const ventFree = (p, r) => {
    const d = r + coinR + 0.05;
    for (const c of sim.coins) {
      if (!c.feed) continue;
      const q = c.body.translation();
      if ((q.x - p.x) ** 2 + (q.y - p.y) ** 2 + (q.z - p.z) ** 2 < d * d) return false;
    }
    return true;
  };
  const launch = (p, extra) => {
    const rng = sim.rng;
    const j = 1 + (rng() * 2 - 1) * (vent.jitter ?? 0.1);
    const tilt = (rng() - 0.5) * 0.6;
    const c = sim.spawnCoin({
      x: p.x,
      y: p.y,
      z: p.z,
      vel: { x: (rng() - 0.5) * (vent.spreadX ?? 0.6), y: vent.vy * j, z: vent.vz * j },
      angvel: { x: (rng() - 0.5) * 6, y: (rng() - 0.5) * 2, z: (rng() - 0.5) * 6 },
      rot: quatAxisAngle(1, 0, 0, (vent.pitch ?? 0) + tilt),
      ...extra,
    });
    enterFeed(c);
    return c;
  };
  const balls = []; // 等着从出币口出来的奖励小球

  const ext = {
    nudges: 0,
    hoop: hoopState,
    terrain: T,
    ventPos,

    dropCoin() {
      const p = ventPos();
      if (balls.length || !ventFree(p, coinR)) return null;
      return launch(p);
    },

    outletPos: () => ventPos(),

    beforeStep(dt) {
      placeHoop(false);
      // 翻涌：每枚硬币自己的相位，力的方向在坡面内左右摆
      const A = P.turb * dt;
      if (A > 0) {
        const w = P.turbFreq * Math.PI * 2;
        const t = sim.time;
        for (const c of sim.coins) {
          if (!c.feed) continue;
          const ph = c.id * 2.399;
          const m = c.mass;
          c.body.applyImpulse({ x: m * A * Math.sin(w * t + ph), y: 0, z: m * A * 0.4 * Math.sin(w * 0.7 * t + ph * 1.7) }, true);
        }
      }
    },

    afterLoad() {
      placeHoop(true);
    },

    afterStep(dt) {
      // 排队的奖励小球
      if (balls.length) {
        const p = ventPos();
        if (ventFree(p, sim.cfg.ball.radius)) {
          const color = balls.shift();
          launch(p, { type: color, ball: true });
        }
      }
      const hx = hoopState.x;
      const rimY = hp.y - P.enterDepth;
      const coins = sim.coins;
      for (let i = 0; i < coins.length; i++) {
        const c = coins[i];
        if (c.rest === REST_LATCHED) continue;
        const body = c.body;
        const p = body.translation();
        const z = inZone(p) && c.state === 'live';
        if (z !== !!c.feed) {
          if (z) enterFeed(c);
          else exitFeed(c);
        }
        if (!c.feed) continue;
        // 进筐：从上往下穿过筐口平面，水平位置在开口里
        const py = c.tpy ?? p.y;
        c.tpy = p.y;
        if (c.kind === 'coin' && !c.basketed && py >= rimY && p.y < rimY && hp.inside(p.x - hx, p.z - hp.z)) {
          c.basketed = true;
          sim.events.push({ type: 'basket', coin: c, x: p.x, y: p.y, z: p.z });
        }
        // 兜底：坡上几乎不动
        const v = body.linvel();
        if (v.x * v.x + v.y * v.y + v.z * v.z < P.stuckSpeed * P.stuckSpeed) {
          c.stuckT += dt;
          if (c.stuckT > P.stuckTime && sim.nudgeEnabled) {
            c.stuckT = 0;
            ext.nudges++;
            sim.nudges++;
            sim.lastNudge = { time: sim.time, coin: c, x: p.x, y: p.y, z: p.z, terrain: true };
            const m = body.mass();
            body.wakeUp();
            body.applyImpulse({ x: (sim.rng() - 0.5) * 2 * m, y: 1.5 * m, z: 2.0 * m }, true);
          }
        } else {
          c.stuckT = 0;
        }
      }
    },
  };

  // 奖励小球从出币口出来（开局铺在第二层上的 'bed' 照旧）
  const spawnBall = sim.spawnBall.bind(sim);
  sim.spawnBall = (color = 'red', where = 'shelf') => {
    if (where === 'bed') return spawnBall(color, where);
    balls.push(color);
    return null;
  };
  ext.pendingBalls = balls;
  return ext;
}
