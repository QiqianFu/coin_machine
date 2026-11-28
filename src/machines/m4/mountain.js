// 第四关「藏宝岛」的山（物理侧，不 import three，能在 Node 里无头跑）。画面在 island.js，尺寸在 level4.js 的 mountain 段。
//
// 结构（世界坐标，推板在 z ∈ [−3.5, 1] 上，山在它的「上游」z < −3.5）：
//   山体      一座不对称的岩山（massif：几个高斯包 + 噪声），中间顺着推板的方向凿出一道沟（groove）：
//             沟底从山顶的洞口（z ≈ headZ）一路往下到悬崖边的石唇（lip，z = lip.z，伸到推板上方 0.6），
//             横截面是「中间低、两边高」的浅碟 + 两侧陡起的岸。看得见的山和碰撞用的山是同一个高度函数 heightAt()
//   出币口    山顶洞口里伸出来的一段木滑槽（共用的 CoinRail：两片木板夹着一条正好一枚硬币厚的缝，硬币立着滚），
//             滑槽绕洞里的枢轴左右来回摆（spout.amp / period），硬币从槽口掉到沟里的位置跟着变（原来那条会滑的进币轨的作用）
//   山上的币  **独立的 Rapier world**（和金库、第二关的转盘塔一样）：沟是一张三角网格，硬币是真刚体，真的顺着沟滑下来。
//             好处：核心的静止锁存管不到这里（坡上的币不会被锁成固定刚体卡死）、核心的背板碰撞体不用拆、
//             scripts/sim-test.mjs 的「异常位置」也不会把正在下山的币算进去
//   石唇      沟底在悬崖边多伸出去一截（cliffZ → lip.z）。这一截在**两个世界里都有**（同一张网格）：
//             硬币中心滑过 lip.z 的那一步，从山的世界里拿掉、在核心世界里原位置原速度生成，接着从石唇边上翻下去落到推板上
//   金库倒币  金库出币管的出口在山顶（level4.js 的 finale.pour），出口在山的区域里，sim.js 把核心的 spawnCoin 包了一层，
//             出口在这里生成的硬币放进山的世界（spawn()），一样顺着沟滑下来
//
// 兜底：山上的硬币几乎不动超过 stuckTime 秒就往下坡推一把（nudges，验收时应该是 0）；
//      跑出山的区域的（escapes，应该是 0）原地交给核心世界。
import { CoinRail } from '../common/coinRail.js';

const DEG = Math.PI / 180;

// ---------- 高度函数（物理和画面共用） ----------

// 一个可复现的平滑噪声（几层正弦叠起来，不用随机数，物理和画面算出来一模一样）
function ridgeNoise(x, z) {
  return (
    0.5 * Math.sin(x * 1.31 + z * 0.73 + 1.7) * Math.cos(z * 1.12 - x * 0.41) +
    0.28 * Math.sin(x * 2.63 - z * 2.11 + 0.4) +
    0.16 * Math.sin(x * 4.9 + z * 3.7 + 2.2) * Math.sin(z * 4.3 - x * 1.9) +
    0.12 * Math.abs(Math.sin(x * 7.3 - z * 5.9 + 0.7)) * Math.sin(z * 8.1 + x * 2.3)
  );
}

// 沟（不含山体）：沟底中线 y = lip.y + slope0·u + curve·u²（u = lip.z − z，往山顶走 u 变大），
// 横截面：|x| ≤ w 是浅碟（中间低 dish），再往外是陡起的岸（bank·(|x|−w)²，和碟子一阶连续）；
// 沟头（z < headZ）往上翘成洞口后面的岩壁
export function grooveHeight(m, x, z) {
  const u = m.lip.z - z;
  const U = m.lip.z - m.headZ;
  const uc = Math.max(0, u);
  let y = m.lip.y + m.slope0 * uc + m.curve * uc * uc;
  const t = Math.min(1, Math.max(0, uc / U));
  const w = m.wLip + (m.wTop - m.wLip) * t;
  const ax = Math.abs(x - (m.axisX || 0));
  if (ax <= w) y += m.dish * (ax / w) * (ax / w);
  else {
    const e = ax - w;
    y += m.dish + ((2 * m.dish) / w) * e + m.bank * e * e;
  }
  if (u > U) y += m.head * (u - U) * (u - U);
  return y;
}

// 山体本身（不含沟）：几个高斯包 + 噪声
export function massifHeight(m, x, z) {
  let y = m.base;
  // 山身：沿着沟的一整条岩体（顶面比沟底中线高 body.rise，横向是平顶的超高斯，过了 body.back 往后落下去）。
  // 沟就凿在它上面，两边的岸靠它撑住
  const b = m.body;
  if (b) {
    const u = Math.max(0, m.lip.z - z);
    let h = m.lip.y + m.slope0 * u + m.curve * u * u + b.rise - m.base;
    const ex = (x - (m.axisX || 0)) / b.sx;
    h *= Math.exp(-ex * ex * ex * ex);
    if (z < b.back) {
      const ez = (z - b.back) / b.backFall;
      h *= Math.exp(-ez * ez);
    }
    // 过了石唇（推币机两侧）山身落下去，只剩旁边一点岩坡
    if (z > m.lip.z) {
      const ez = (z - m.lip.z) / b.frontFall;
      h *= Math.exp(-ez * ez);
    }
    y += h;
  }
  for (const [px, pz, h, sx, sz] of m.peaks) {
    const dx = (x - px) / sx;
    const dz = (z - pz) / sz;
    y += h * Math.exp(-(dx * dx + dz * dz));
  }
  return y + m.noise * ridgeNoise(x, z);
}

// 看得见、也碰得到的山：山体上凿出沟（两者取低的）
export function heightAt(m, x, z) {
  return Math.min(massifHeight(m, x, z), grooveHeight(m, x, z));
}

// 规则网格的高度场三角网格（[x0, x1] × [z0, z1]，步长 dx / dz）。法线朝上（三角形逆时针，俯视）。
// keep(x, z) 返回 false 的格子不要（画面用它把推币机占的地方挖掉）
export function terrainGrid(m, { x0, x1, z0, z1, dx, dz }, keep = null, height = null) {
  const nx = Math.round((x1 - x0) / dx);
  const nz = Math.round((z1 - z0) / dz);
  const H = height || ((x, z) => heightAt(m, x, z));
  const vertices = [];
  for (let j = 0; j <= nz; j++) {
    const z = z0 + ((z1 - z0) * j) / nz;
    for (let i = 0; i <= nx; i++) {
      const x = x0 + ((x1 - x0) * i) / nx;
      vertices.push(x, H(x, z), z);
    }
  }
  const indices = [];
  const id = (i, j) => j * (nx + 1) + i;
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      if (keep) {
        const cx = x0 + ((x1 - x0) * (i + 0.5)) / nx;
        const cz = z0 + ((z1 - z0) * (j + 0.5)) / nz;
        if (!keep(cx, cz)) continue;
      }
      const a = id(i, j);
      const b = id(i + 1, j);
      const c = id(i, j + 1);
      const d = id(i + 1, j + 1);
      // 俯视看 x 向右、z 向下（朝镜头）：(a, c, b) 和 (b, c, d) 的法线朝 +y
      indices.push(a, c, b, b, c, d);
    }
  }
  return { vertices, indices, nx, nz };
}

// ---------- 出币口：洞里伸出来、左右摆的木滑槽 ----------

// 此刻滑槽的两端（硬币中心走的线）。θ 是摆角（绕竖直轴，0 = 正对推板 +z），往 +x 为正
export function spoutEnds(sp, theta) {
  const p = sp.pivot;
  const cp = Math.cos(sp.pitch * DEG);
  const sp_ = Math.sin(sp.pitch * DEG);
  const d = { x: Math.sin(theta) * cp, y: -sp_, z: Math.cos(theta) * cp };
  return {
    dir: d,
    from: { x: p.x - d.x * sp.back, y: p.y - d.y * sp.back, z: p.z - d.z * sp.back },
    to: { x: p.x + d.x * sp.reach, y: p.y + d.y * sp.reach, z: p.z + d.z * sp.reach },
  };
}

export class Mountain {
  constructor(sim, mc) {
    this.sim = sim;
    this.R = sim.R;
    this.m = mc;
    const R = sim.R;
    const coin = sim.cfg.coin;
    this.coinSpec = coin;

    // ---- 山的世界 ----
    this.world = new R.World({ x: 0, y: -sim.gravity, z: 0 });
    this.world.timestep = sim.dt;
    this.world.numSolverIterations = sim.cfg.physics.solverIterations;
    const ph = mc.phys;
    const grid = terrainGrid(mc, { x0: ph.x0, x1: ph.x1, z0: ph.z0, z1: mc.lip.z, dx: ph.dx, dz: ph.dz });
    this.grid = grid;
    this.world.createCollider(
      R.ColliderDesc.trimesh(new Float32Array(grid.vertices), new Uint32Array(grid.indices), R.TriMeshFlags.FIX_INTERNAL_EDGES)
        .setFriction(mc.friction)
        .setRestitution(0.05),
    );
    // 看不见的顶盖（防止被砸飞的硬币翻出山的区域）
    this.world.createCollider(
      R.ColliderDesc.cuboid((ph.x1 - ph.x0) / 2, 0.2, (mc.lip.z - ph.z0) / 2)
        .setTranslation((ph.x0 + ph.x1) / 2, ph.ceilY + 0.2, (ph.z0 + mc.lip.z) / 2)
        .setFriction(0),
    );

    // ---- 石唇：核心世界里也有同一截（悬崖面 cliffZ 到 lip.z），硬币交接时脚下的东西是一样的 ----
    const lw = ph.lipHalfW;
    const strip = terrainGrid(mc, { x0: -lw, x1: lw, z0: mc.cliffZ, z1: mc.lip.z, dx: ph.dx, dz: (mc.lip.z - mc.cliffZ) / 3 });
    this.lipStrip = strip;
    sim.world.createCollider(
      R.ColliderDesc.trimesh(new Float32Array(strip.vertices), new Uint32Array(strip.indices), R.TriMeshFlags.FIX_INTERNAL_EDGES)
        .setFriction(mc.friction)
        .setRestitution(0.05),
    );
    // 网格下面垫一块实心（只是防止高速硬币穿过一层皮；顶面比网格最低处再低一点）
    let minY = Infinity;
    for (let i = 1; i < strip.vertices.length; i += 3) minY = Math.min(minY, strip.vertices[i]);
    this.lipUnderY = mc.lip.y - mc.lipThick; // 石唇的底面（画面也读它）
    sim.world.createCollider(
      R.ColliderDesc.cuboid(lw, (minY - 0.03 - this.lipUnderY) / 2, (mc.lip.z - mc.cliffZ) / 2)
        .setTranslation(0, (minY - 0.03 + this.lipUnderY) / 2, (mc.cliffZ + mc.lip.z) / 2)
        .setFriction(mc.friction)
        .setRestitution(0),
    );

    // ---- 出币口的木滑槽（共用 CoinRail）。它生成硬币时调的 spawnCoin 接到山的世界里 ----
    const sp = mc.spout;
    this.spout = sp;
    this.theta = 0;
    this.omega = 0;
    const shim = { cfg: sim.cfg, rng: sim.rng, spawnCoin: (o) => this._spawnFromSpout(o) };
    const e0 = spoutEnds(sp, 0);
    this.rail = new CoinRail(shim, { from: e0.from, to: e0.to, v0: sp.v0, accel: sp.accel, vmax: sp.vmax, tip: sp.tip });
    this._swing(sim.time);

    this.coins = []; // 山上的硬币 { id, body, collider, src, value, kind, type, radius, state, stuckT, vault }
    this.serial = 0;
    this.kick = 0; // 刚有硬币从槽口掉出来（画面闪灯，画面自己衰减）
    this.nudges = 0;
    this.escapes = 0;
    this.handed = 0; // 交给核心世界的硬币数（累计）
    this.maxT = 0; // 一枚硬币在山上待得最久的时间
    this._time = 0;
    this.onHand = null; // 交接时的回调（sim.js 用它给规则层 / 画面报事件）
    // 在核心世界里生成硬币（sim.js 把核心原本的 spawnCoin 交给它；核心的 spawnCoin 被包了一层，见 sim.js）
    this.coreSpawn = (o) => sim.spawnCoin(o);
  }

  // 摆角：圆了角的三角波（中间匀速扫过、两头很快折返），落点沿宽度方向铺得比正弦匀
  swingAngle(t) {
    const sp = this.spout;
    const k = sp.sharp ?? 0.96; // 0 = 正弦，越接近 1 越像三角波
    const ph = (t * 2 * Math.PI) / sp.period;
    return (sp.amp * DEG * Math.asin(k * Math.sin(ph))) / Math.asin(k);
  }

  _swing(t) {
    this.theta = this.swingAngle(t);
    this.omega = (this.theta - this.swingAngle(t - 1e-3)) / 1e-3;
    const e = spoutEnds(this.spout, this.theta);
    this.rail.setEnds(e.from, e.to);
  }

  // 槽口此刻的位置
  spoutTip() {
    return this.rail.exitPos();
  }

  // 投币：放一枚到滑槽的上端（洞里面）。上一枚还没让开返回 null
  drop() {
    return this.rail.drop();
  }

  _spawnFromSpout(o) {
    const c = this.spawn(o);
    // 滑槽自己在摆：槽口的切向速度带一部分给硬币（落点跟着散开）
    const sp = this.spout;
    const k = sp.carry * this.omega * sp.reach * Math.cos(sp.pitch * DEG);
    const v = c.body.linvel();
    c.body.setLinvel({ x: v.x + k * Math.cos(this.theta), y: v.y, z: v.z - k * Math.sin(this.theta) }, true);
    this.kick = 1;
    return c;
  }

  // 在山的世界里生成一枚硬币（参数同 sim.spawnCoin；只有普通硬币）
  spawn({ x, y, z, vel, angvel, rot }) {
    const R = this.R;
    const spec = this.coinSpec;
    const m = this.m;
    const bd = R.RigidBodyDesc.dynamic()
      .setTranslation(x, y, z)
      .setCcdEnabled(true)
      .setLinearDamping(m.linearDamping)
      .setAngularDamping(m.angularDamping);
    if (rot) bd.setRotation(rot);
    if (vel) bd.setLinvel(vel.x, vel.y, vel.z);
    if (angvel) bd.setAngvel(angvel);
    const body = this.world.createRigidBody(bd);
    const collider = this.world.createCollider(
      R.ColliderDesc.cylinder(spec.thickness / 2, spec.radius)
        .setFriction(this.sim.friction)
        .setRestitution(this.sim.restitution)
        .setRestitutionCombineRule(R.CoefficientCombineRule.Max),
      body,
    );
    const c = { id: ++this.serial, body, collider, kind: 'coin', type: 'gold', value: 1, radius: spec.radius, state: 'live', src: undefined, stuckT: 0, t: 0 };
    this.coins.push(c);
    return c;
  }

  // 每步：摆滑槽 → 滑槽里的硬币往下走（滚出槽口的变成山上的真硬币）→ 山的世界走一步 → 滑过石唇的交给核心世界
  step(dt) {
    const sim = this.sim;
    this._time += dt;
    this._swing(sim.time);
    this.rail.step(dt);
    if (!this.coins.length) return;
    this.world.step();
    const m = this.m;
    const ph = m.phys;
    for (let i = this.coins.length - 1; i >= 0; i--) {
      const c = this.coins[i];
      c.t += dt;
      const p = c.body.translation();
      const out = p.x < ph.x0 + 0.2 || p.x > ph.x1 - 0.2 || p.z < ph.z0 + 0.2 || p.y < m.lip.y - 1.2 || !Number.isFinite(p.y);
      if (p.z >= m.lip.z || out) {
        if (out) this.escapes++;
        this._handOver(c, i, out);
        continue;
      }
      // 兜底：几乎不动太久了，往下坡推一把（正常情况下坡度保证它停不住）
      const v = c.body.linvel();
      if (v.x * v.x + v.y * v.y + v.z * v.z < 0.04) {
        c.stuckT += dt;
        if (c.stuckT > m.stuckTime) {
          c.stuckT = 0;
          this.nudges++;
          this.lastNudge = { x: p.x, y: p.y, z: p.z, t: sim.time };
          const k = c.body.mass();
          c.body.applyImpulse({ x: (sim.rng() - 0.5) * 0.8 * k, y: 1.2 * k, z: 1.6 * k }, true);
        }
      } else c.stuckT = 0;
    }
  }

  // 交给核心世界：原位置、原姿态、原速度
  _handOver(c, i, out) {
    const p = c.body.translation();
    const q = c.body.rotation();
    const v = c.body.linvel();
    const w = c.body.angvel();
    this.world.removeRigidBody(c.body);
    this.coins[i] = this.coins[this.coins.length - 1];
    this.coins.pop();
    this.maxT = Math.max(this.maxT, c.t);
    let pos = { x: p.x, y: p.y, z: p.z };
    if (out) pos = { x: Math.max(-3, Math.min(3, p.x)), y: this.m.lip.y + 0.3, z: this.m.lip.z + 0.1 };
    const nc = this.coreSpawn({ x: pos.x, y: pos.y, z: pos.z, rot: { x: q.x, y: q.y, z: q.z, w: q.w }, vel: { x: v.x, y: v.y, z: v.z }, angvel: { x: w.x, y: w.y, z: w.z } });
    nc.src = c.src;
    this.handed++;
    if (this.onHand) this.onHand(nc, c);
  }

  get busy() {
    return this.coins.length > 0 || this.rail.riders.length > 0;
  }
}
