// 推板前端的「半斜坡」：跟着推板一起前后动的运动学刚体，斜坡上开着 3 个洞。不依赖渲染。
//
// 剖面（推板前脸往前，局部坐标：原点在推板前脸、台面高度；随推板一起平移，所以原点的世界 z = sim.pusherZ）：
//
//      y=shelfTopY ●───── 推板顶面（核心的推板，不是这里建的）
//                   ╲  斜坡（三角网格，开洞）
//                    ╲
//            y=lowY   ●─┐
//                       │ 竖直挡板（推贴着台面那一两层硬币）
//      y=0 ─────────────┤ 台面
//                       │ 挡板一直伸到台面以下（和推板一样，运动学刚体和静态台面不碰撞）
//          z=0        z=depth
//
// 斜坡、挡板和推板前脸围出一个空腔。硬币从洞里掉进空腔 = 进筐：当场从物理世界里拿掉（机器把它收走）。
// 斜坡的上沿正好接着推板顶面的前沿，从推板上刮下来的硬币直接落到坡上往下滑。
//
// 带洞的斜坡网格：沿 x 分成若干格，每个洞占一格。有洞的格子：格子边界（矩形一圈）和洞的圆周都按「绕洞心的角度」排序，
// 像拉链一样连成三角形（和 roulette.js 的 holedRing 同一个做法）；没洞的格子是普通的长条。相邻格子共用边界上的取样点，
// 重复顶点合并，FIX_INTERNAL_EDGES 才认得出内部棱（NOTES 4.4：拼缝会绊硬币）。

const TAU = Math.PI * 2;

// 斜坡的几何描述（物理和渲染共用）。返回的顶点是推板局部坐标（见文件头）
export function buildApron(cfg, geo) {
  const a = cfg.apron;
  const W = geo.halfW + 0.3; // 和推板一样宽，两侧插进侧墙里，不留缝
  const y1 = geo.shelfTopY;
  const y0 = a.lowY;
  const D = a.depth;
  const L = Math.hypot(D, y1 - y0); // 斜坡沿坡面的长度
  const sin = (y1 - y0) / L;
  const cos = D / L;
  const sc = L / 2; // 洞心在坡面的正中
  const hr = a.holeR;

  // 坡面参数 (x, s)：s 从上沿往下沿量的坡面距离 → 局部三维坐标
  const to3 = (x, s) => [x, y1 - s * sin, s * cos];

  const verts = [];
  const uvs = [];
  const index = new Map();
  const vid = (x, s) => {
    const key = Math.round(x * 1e5) + ',' + Math.round(s * 1e5);
    let i = index.get(key);
    if (i === undefined) {
      i = verts.length / 3;
      verts.push(...to3(x, s));
      uvs.push((x + W) / (2 * W), 1 - s / L);
      index.set(key, i);
    }
    return i;
  };
  const indices = [];
  // 法线要朝上 / 朝前（硬币所在的一侧）：(x, s) 平面里顺时针的三角形映射过去正好朝上（推导见下）
  //   ∂P/∂x = (1,0,0)，∂P/∂s = (0,−sin,cos)，∂P/∂s × ∂P/∂x = (0, cos, sin) 朝上朝前
  const tri = (p, q, r) => {
    const cr = (q.x - p.x) * (r.s - p.s) - (q.s - p.s) * (r.x - p.x);
    if (Math.abs(cr) < 1e-10) return;
    const ip = vid(p.x, p.s);
    const iq = vid(q.x, q.s);
    const ir = vid(r.x, r.s);
    if (ip === iq || iq === ir || ip === ir) return;
    if (cr < 0) indices.push(ip, iq, ir);
    else indices.push(ip, ir, iq);
  };

  // 格子边界上的取样（竖边按 s 取样；两个相邻格子共用同一条竖边，所以取样点一致）
  const SN = 6;
  const sSamples = [];
  for (let k = 0; k <= SN; k++) sSamples.push((k / SN) * L);

  const holes = [...a.holes].sort((p, q) => p - q);
  const cells = []; // { x0, x1, hole }
  let x = -W;
  for (const hx of holes) {
    const c0 = hx - a.cell;
    const c1 = hx + a.cell;
    if (c0 > x + 1e-6) cells.push({ x0: x, x1: c0, hole: null });
    cells.push({ x0: c0, x1: c1, hole: hx });
    x = c1;
  }
  if (x < W - 1e-6) cells.push({ x0: x, x1: W, hole: null });

  for (const c of cells) {
    if (c.hole === null) {
      // 没洞：长条，左右两条竖边用同样的 s 取样
      for (let k = 0; k < SN; k++) {
        const s0 = sSamples[k];
        const s1 = sSamples[k + 1];
        tri({ x: c.x0, s: s0 }, { x: c.x1, s: s0 }, { x: c.x1, s: s1 });
        tri({ x: c.x0, s: s0 }, { x: c.x1, s: s1 }, { x: c.x0, s: s1 });
      }
      continue;
    }
    const hx = c.hole;
    const outer = [];
    const add = (px, ps) => outer.push({ x: px, s: ps, ang: Math.atan2(ps - sc, px - hx) });
    for (const s of sSamples) {
      add(c.x0, s);
      add(c.x1, s);
    }
    const XN = 8; // 上下两条横边各取几段
    for (let j = 1; j < XN; j++) {
      const px = c.x0 + ((c.x1 - c.x0) * j) / XN;
      add(px, 0);
      add(px, L);
    }
    outer.sort((p, q) => p.ang - q.ang);
    const HOLE = 32;
    const inner = [];
    for (let j = 0; j < HOLE; j++) {
      const b = -Math.PI + ((j + 0.5) / HOLE) * TAU;
      inner.push({ x: hx + hr * Math.cos(b), s: sc + hr * Math.sin(b), ang: b });
    }
    const na = outer.length;
    const nb = inner.length;
    const angA = (i) => outer[i % na].ang + (i >= na ? TAU : 0);
    const angB = (j) => inner[j % nb].ang + (j >= nb ? TAU : 0);
    let i = 0;
    let j = 0;
    while (i < na || j < nb) {
      const nextA = i < na ? angA(i + 1) : Infinity;
      const nextB = j < nb ? angB(j + 1) : Infinity;
      if (nextA <= nextB) {
        tri(outer[i % na], outer[(i + 1) % na], inner[j % nb]);
        i++;
      } else {
        tri(inner[j % nb], outer[i % na], inner[(j + 1) % nb]);
        j++;
      }
    }
  }

  return {
    halfW: W,
    topY: y1,
    lowY: y0,
    depth: D,
    plateT: a.plateT,
    slopeLen: L,
    sin,
    cos,
    holeR: hr,
    // 洞心（局部坐标）
    holes: holes.map((hx) => {
      const [px, py, pz] = to3(hx, sc);
      return { x: px, y: py, z: pz };
    }),
    // 斜坡网格（局部坐标，法线朝上朝前）
    mesh: { vertices: verts, indices, uvs },
    // 竖直挡板：局部坐标的盒子（中心 + 半尺寸），前面在 z = depth
    plate: { c: [0, (y0 - 0.5) / 2, D - a.plateT / 2], h: [W, (y0 + 0.5) / 2, a.plateT / 2] },
    // 局部点 (y, z) 到斜坡平面的有符号距离（正 = 在坡面上方 / 前方）
    above(y, z) {
      return (y - y1) * cos + z * sin;
    },
    // 局部点在坡面上的参数 s（沿坡往下）
    sAt(y, z) {
      return (y1 - y) * sin + z * cos;
    },
  };
}

// 物理：建运动学刚体（跟着推板走），登记成会推硬币的部件
export class Apron {
  constructor(sim, cfg) {
    const R = sim.R;
    this.sim = sim;
    this.geo = cfg.geo;
    this.L = buildApron(cfg, cfg.geo);
    const L = this.L;
    this.body = sim.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(0, 0, sim.pusherZ));
    const fr = sim.friction;
    this.slopeCol = sim.world.createCollider(
      R.ColliderDesc.trimesh(new Float32Array(L.mesh.vertices), new Uint32Array(L.mesh.indices), R.TriMeshFlags.FIX_INTERNAL_EDGES)
        .setFriction(fr)
        .setRestitution(0),
      this.body,
    );
    this.plateCol = sim.world.createCollider(
      R.ColliderDesc.cuboid(...L.plate.h).setTranslation(...L.plate.c).setFriction(fr).setRestitution(0),
      this.body,
    );
    // 面板上的摩擦滑杆改的是这张表里的碰撞体（核心的私有字段，只往里加，不改核心）
    if (Array.isArray(sim._frictionColliders)) sim._frictionColliders.push(this.slopeCol, this.plateCol);

    this.captured = 0; // 掉进洞里的硬币数
    this.holeCount = L.holes.map(() => 0);
    this.nudges = 0; // 卡在洞口被轻推的次数（兜底）

    // 静止锁存：锁定的硬币是固定刚体，和运动学刚体不碰撞，所以斜坡碰到之前要把它叫醒（README / NOTES 4.5）。
    // 斜坡最前面在推板前脸往前 depth 处，宁可多算一点
    sim.addMover({
      near: (c) => {
        if (!sim._pusherMoved) return false;
        const zf = Math.max(sim.pusherZ, sim._prevPusherZ) + L.depth;
        const m = 0.08 + 2 * Math.abs(sim.pusherZ - sim._prevPusherZ);
        return c.cz - c.radius - m < zf;
      },
    });
  }

  beforeStep() {
    this.body.setNextKinematicTranslation({ x: 0, y: 0, z: this.sim.pusherZ });
  }

  afterLoad() {
    this.body.setTranslation({ x: 0, y: 0, z: this.sim.pusherZ }, true);
  }

  // 每步结算之后：找掉进空腔的硬币 → 进筐
  afterStep(dt) {
    const sim = this.sim;
    const L = this.L;
    const z0 = sim.pusherZ;
    const coins = sim.coins;
    for (let i = coins.length - 1; i >= 0; i--) {
      const c = coins[i];
      if (c.state !== 'live' || c.kind !== 'coin' || c.rest === 2) continue;
      const p = c.body.translation();
      const lz = p.z - z0;
      if (lz < -0.05 || lz > L.depth + 0.1 || p.y > L.topY + 0.6 || p.y < -0.4) continue;
      const d = L.above(p.y, lz);
      // 洞口：中心已经陷进洞里（低于坡面）却卡在洞沿上不动的，轻推一下（兜底，正常应该是 0）。
      // 中心在洞的范围内、但还在坡面以上的不算：那是平躺在坡上、被前面的币堆托住的，物理上本来就该停住
      const s = L.sAt(p.y, lz);
      let near = -1;
      for (let k = 0; k < L.holes.length; k++) {
        const h = L.holes[k];
        if ((p.x - h.x) ** 2 + (s - L.slopeLen / 2) ** 2 < L.holeR * L.holeR) near = k;
      }
      if (d < -0.12 && lz < L.depth - L.plateT) {
        // 中心已经沉到坡面以下、在空腔里：进筐。只有从洞里才进得来
        let k = near;
        if (k < 0) {
          // 没在洞的正下方（已经掉深了）：算最近的那个洞
          let bd = Infinity;
          for (let q = 0; q < L.holes.length; q++) {
            const dd = Math.abs(p.x - L.holes[q].x);
            if (dd < bd) {
              bd = dd;
              k = q;
            }
          }
        }
        this._capture(c, i, p, k);
        continue;
      }
      if (near >= 0 && d < 0) {
        const v = c.body.linvel();
        if (v.x * v.x + v.y * v.y + (v.z - (sim.pusherZ - sim._prevPusherZ) / dt) ** 2 < 0.02) {
          c.holeT = (c.holeT || 0) + dt;
          if (c.holeT > 0.6) {
            c.holeT = 0;
            this.nudges++;
            if (globalThis.M5DEBUG) {
              const q = c.body.rotation();
              const ay = 1 - 2 * (q.x * q.x + q.z * q.z);
              console.log(`[洞口] t=${sim.time.toFixed(2)} 洞${near} dx=${(p.x - L.holes[near].x).toFixed(2)} ds=${(s - L.slopeLen / 2).toFixed(2)} d=${d.toFixed(3)} lz=${lz.toFixed(2)} y=${p.y.toFixed(2)} 轴y=${ay.toFixed(2)} pz=${sim.pusherZ.toFixed(2)}`);
            }
            const m = c.body.mass();
            c.body.applyImpulse({ x: (sim.rng() - 0.5) * 0.6 * m, y: -1.2 * m, z: -0.4 * m }, true);
          }
        } else {
          c.holeT = 0;
        }
      }
    }
  }

  _capture(c, i, p, k) {
    const sim = this.sim;
    const h = this.L.holes[k];
    c.state = 'hole';
    sim.events.push({ type: 'basket', coin: c, x: h.x, y: h.y + 0.2, z: sim.pusherZ + h.z + 0.2, hole: k });
    sim.world.removeRigidBody(c.body);
    const coins = sim.coins;
    coins[i] = coins[coins.length - 1];
    coins.pop();
    this.captured++;
    this.holeCount[k]++;
  }

  // 局部 → 世界（给画面 / 测试用）
  worldZ(lz) {
    return this.sim.pusherZ + lz;
  }
}
