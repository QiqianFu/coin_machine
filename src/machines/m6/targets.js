// 第六关的铁皮靶（打靶）：峡谷里吊着的一组大靶牌。不依赖 three。
//
// 两种挂法（坡上一根桩都没有：立在坡上的桩会兜住正对着它滑下来的币，见 NOTES 22.6）：
//   gallows   吊臂靶：从峡谷崖顶斜伸下来一根木吊臂（静态胶囊体），靶牌挂在吊臂头上，牌底离坡面 clear（> 硬币直径），
//             坡上滑的币从牌底下过去
//   trolley   滑轮靶：一根钢索横跨峡谷（两头锚在崖顶外面，静态胶囊体），靶牌吊在滑轮下面（一根吊杆 drop），
//             滑轮沿钢索在 x0 ~ x1 之间慢慢来回（余弦，period 秒一个来回），会动的靶
// 靶牌的种类（TARGET_SHAPES，碰撞形状和画面共用）：disc 圆靶 / pan 淘金盘 / cactus 仙人掌剪影（can 铁罐没在用）。
// 靶牌的局部坐标：+z = 牌面朝向（水平方向上指着炮台），x = 铰链轴，y = 往上。铰链在牌的上沿（牌往下垂）。
//
// 打中：硬币撞上靶子（这一步速度矢量的突变超过 hitDv，冲量够大）→ 往后荡起来（fallTime 秒荡到 kickAngle），
//   再荡回来、同时转成侧面对着炮台（edge 秒，转 90°）=「灭掉」：侧着的薄牌几乎打不到，画面上灯也灭了。
//   倒下的靶**不会自己立起来**（第二轮：用户说手动瞄准时能对着同一个靶反复刷分）：
//   这一组全部打倒 =「全中」（events 里 { type: 'sweep' }），resetDelay 秒后所有靶子一起转回正面（riseTime 秒），开始下一轮。
// 打倒一个：events 里放 { type: 'knock', i, points, x, y, z }，分数是这个靶自己的 points（没写用 cfg.points.knock）。
// 静止锁存：靶子附近的币都在峡谷里（coin.feed），核心不会锁它们；靶子转动时它们照常被推。

const DEG = Math.PI / 180;

// 四元数小工具
const qMul = (a, b) => ({
  w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
  y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
  z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
});
const qAxis = (x, y, z, a) => {
  const s = Math.sin(a / 2);
  return { x: x * s, y: y * s, z: z * s, w: Math.cos(a / 2) };
};
const rot = (q, v) => {
  // v' = q v q*
  const { x, y, z, w } = q;
  const ix = w * v.x + y * v.z - z * v.y;
  const iy = w * v.y + z * v.x - x * v.z;
  const iz = w * v.z + x * v.y - y * v.x;
  const iw = -x * v.x - y * v.y - z * v.z;
  return { x: ix * w + iw * -x + iy * -z - iz * -y, y: iy * w + iw * -y + iz * -x - ix * -z, z: iz * w + iw * -z + ix * -y - iy * -x };
};

// 每种靶牌的碰撞形状（局部坐标，牌的上沿在 y = 0、往下垂到 −h），和画面共用。r：牌的大小（画面、取景）；
// 打中的判定范围是 r × cfg.hitK（只看牌面上的偏移；擦到牌边只弹开、不倒：靶牌很大，不这样的话乱打也一倒一片）
export const TARGET_SHAPES = {
  disc: { h: 1.5, r: 0.75, parts: [{ type: 'cyl', r: 0.75, ht: 0.05, c: [0, -0.75, 0] }] },
  pan: { h: 1.4, r: 0.7, parts: [{ type: 'cyl', r: 0.7, ht: 0.06, c: [0, -0.7, 0] }] }, // 淘金盘（画面上是带沿的浅盘）
  can: { h: 1.0, r: 0.5, parts: [{ type: 'can', r: 0.38, ht: 0.48, c: [0, -0.5, 0] }] }, // 铁罐（竖着的圆柱；现在没在用：弹道很陡，硬币总砸在罐顶上）
  cactus: {
    h: 1.55,
    r: 0.7,
    parts: [
      { type: 'box', h: [0.23, 0.76, 0.06], c: [0, -0.78, 0] },
      { type: 'box', h: [0.15, 0.3, 0.06], c: [-0.46, -0.6, 0] },
      { type: 'box', h: [0.15, 0.25, 0.06], c: [0.46, -0.69, 0] },
      { type: 'box', h: [0.17, 0.09, 0.06], c: [-0.31, -0.98, 0] },
      { type: 'box', h: [0.17, 0.09, 0.06], c: [0.31, -1.03, 0] },
    ],
  },
};

export class Targets {
  constructor(sim, cfg, canyon, cannon) {
    const R = sim.R;
    this.sim = sim;
    this.cfg = cfg;
    const L = canyon.L;
    this.L = L;
    this.list = [];
    this.events = [];
    this.round = 0;
    this.knocks = 0;
    this.sweeps = 0;
    this.resetT = 0; // 全中之后倒计时，到 0 一起立起来
    this.time = 0;
    this.cables = [];
    const fixed = sim.world.createRigidBody(R.RigidBodyDesc.fixed());
    const piv = cannon.pivot;
    this.pivot = piv;
    const slick = (d) => d.setFriction(0.05).setFrictionCombineRule(R.CoefficientCombineRule.Min).setRestitution(0.2);
    cfg.items.forEach((it, i) => {
      const shape = TARGET_SHAPES[it.kind];
      const z = L.wallZ - it.s;
      let hinge;
      let arm = null;
      let trolley = null;
      if (it.trolley) {
        // 滑轮靶：钢索横跨峡谷（两头锚在崖顶外沿再往外一点），滑轮挂在钢索下面 0.12，吊杆 drop，牌挂在吊杆头上
        const tr = it.trolley;
        const ax = L.outerW + 0.4;
        const cy = tr.cableY;
        const cable = { y: cy, z, x0: -ax, x1: ax };
        this.cables.push(cable);
        sim.world.createCollider(slick(R.ColliderDesc.capsule(ax, 0.05).setRotation(qAxis(0, 0, 1, Math.PI / 2)).setTranslation(0, cy, z)), fixed);
        trolley = { ...tr, cable, phase: tr.phase ?? 0 };
        hinge = { x: (tr.x0 + tr.x1) / 2, y: cy - 0.12, z };
      } else {
        // 吊臂靶：铰链在牌的上沿，牌底离坡面 clear
        const ground = L.heightAt(it.x, z);
        hinge = { x: it.x, y: ground + (it.clear ?? 0.95) + shape.h, z };
        // 吊臂：铰链 → 崖顶（崖脚外沿再往外一点、高出崖顶 0.95），一根胶囊体
        const side = Math.sign(it.x) || 1;
        const s0 = it.s;
        const ax = side * (L.outerW + 0.25);
        arm = { a: { x: hinge.x, y: hinge.y + 0.06, z }, b: { x: ax, y: L.floorY(s0) + L.bankY(ax, s0) + 0.95, z } };
        const dx = arm.b.x - arm.a.x;
        const dy = arm.b.y - arm.a.y;
        const len = Math.hypot(dx, dy);
        const ang = Math.atan2(dy, dx) - Math.PI / 2; // 胶囊（沿 y）转到沿 a→b
        sim.world.createCollider(slick(R.ColliderDesc.capsule(len / 2, 0.07).setTranslation((arm.a.x + arm.b.x) / 2, (arm.a.y + arm.b.y) / 2, z).setRotation(qAxis(0, 0, 1, ang))), fixed);
        // 吊臂下面整段离坡面的最小距离（构造时检查，太近会夹币）
        let minGap = Infinity;
        for (let k = 1; k < 20; k++) {
          const u = k / 20;
          const px = arm.a.x + dx * u;
          minGap = Math.min(minGap, arm.a.y + dy * u - 0.07 - L.heightAt(px, z));
        }
        arm.minGap = minGap;
        if (minGap < 1.0 && typeof console !== 'undefined') console.warn(`[m6] 靶子 ${i} 的吊臂离坡面最近只有 ${minGap.toFixed(2)}`);
      }
      const drop = it.trolley ? it.trolley.drop : 0; // 吊杆长（滑轮靶）
      // 牌面朝向：水平方向上指着炮台（可以再偏 it.turn 度）。会动的靶按轨道中点算一次（不跟着转）
      const yaw = Math.atan2(piv.x - hinge.x, piv.z - hinge.z) + (it.turn || 0) * DEG;
      // 后仰 tilt：牌面往上仰、对着从高处落下来的弹道（牌底往炮台那边翘）。弹道很陡（落下来约 70°），
      // 竖直的牌会先被硬币的边砸到上沿；仰一点，「瞄准线穿过靶心」才真的打在靶心上
      const tilt = (it.tilt ?? cfg.tilt ?? 0) * DEG;
      const f = { x: Math.sin(yaw) * Math.cos(tilt), y: Math.sin(tilt), z: Math.cos(yaw) * Math.cos(tilt) }; // 牌面法线（立着时）
      const q0 = qAxis(0, 1, 0, yaw);
      const body = sim.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(hinge.x, hinge.y, hinge.z).setRotation(q0));
      // 牌在刚体局部坐标里：绕牌的上沿（吊杆头，(0, −drop, 0)）后仰 tilt（吊杆本身不仰）
      const qt = qAxis(1, 0, 0, -tilt);
      for (const p of shape.parts) {
        let d;
        let qr = qt;
        if (p.type === 'cyl') qr = qMul(qt, qAxis(1, 0, 0, Math.PI / 2));
        if (p.type === 'cyl') d = R.ColliderDesc.cylinder(p.ht, p.r);
        else if (p.type === 'can') d = R.ColliderDesc.cylinder(p.ht, p.r);
        else d = R.ColliderDesc.cuboid(p.h[0], p.h[1], p.h[2]);
        const c = rot(qt, { x: p.c[0], y: p.c[1], z: p.c[2] });
        d.setTranslation(c.x, c.y - drop, c.z).setRotation(qr).setFriction(0.05).setFrictionCombineRule(R.CoefficientCombineRule.Min).setRestitution(0.3);
        sim.world.createCollider(d, body);
      }
      if (drop > 0) sim.world.createCollider(slick(R.ColliderDesc.capsule(drop / 2, 0.035).setTranslation(0, -drop / 2, 0)), body);
      const t = {
        i,
        kind: it.kind,
        it,
        points: it.points ?? cfg.points.knock,
        gallows: !it.trolley,
        trolley,
        arm,
        drop,
        hinge,
        yaw,
        f,
        q0,
        qt,
        tilt,
        body,
        shape,
        angle: 0, // 往后荡了多少（弧度）
        turn: 0, // 转成侧面的角度（弧度，0 = 正对炮台，π/2 = 侧着 =「灭掉」）
        state: 'up', // up | fall | down | rise
        t: 0,
        hit: false, // 这一轮倒过没有（灯）
        flash: 0, // 刚被打中（画面闪一下）
        center: null,
      };
      if (trolley) this._trolleyPos(t, 0);
      t.center = this._center(t);
      // 几何检查：牌底离地面（滑轮靶按轨道两头和中间查）
      const xs = trolley ? [trolley.x0, (trolley.x0 + trolley.x1) / 2, trolley.x1] : [hinge.x];
      for (const x of xs) {
        const bottom = hinge.y - drop - shape.h;
        const gap = bottom - L.heightAt(x, z);
        if (gap < 0.9 && typeof console !== 'undefined') console.warn(`[m6] 靶子 ${i} 在 x=${x.toFixed(2)} 牌底离地只有 ${gap.toFixed(2)}`);
      }
      this.list.push(t);
    });
    // 记「撞之前的速度」用的临时表
    this._pre = new Map();
  }

  // 滑轮靶在时刻 time 的位置（余弦往返）
  _trolleyPos(t, time) {
    const tr = t.trolley;
    const u = 0.5 - 0.5 * Math.cos(((time / tr.period) * 2 + tr.phase) * Math.PI);
    t.hinge.x = tr.x0 + (tr.x1 - tr.x0) * u;
  }

  // 刚体（铰链）的朝向：先转 turn（绕竖直轴，侧过去），再往后荡 angle（绕牌自己的 x 轴，牌往「背着炮台」那边荡起来）。
  // 牌的后仰 tilt 在刚体局部坐标里（见构造），不在这里
  _q(t, angle = t.angle, turn = t.turn) {
    return qMul(qMul(t.q0, qAxis(0, 1, 0, turn)), qAxis(1, 0, 0, angle));
  }

  // 局部点 → 世界
  _local(t, p, angle = t.angle, turn = t.turn) {
    const v = rot(this._q(t, angle, turn), p);
    return { x: t.hinge.x + v.x, y: t.hinge.y + v.y, z: t.hinge.z + v.z };
  }

  // 靶心：牌的上沿往下半个牌高（按后仰转过）
  _center(t) {
    const c = rot(t.qt, { x: 0, y: -t.shape.h * 0.5, z: 0 });
    return this._local(t, { x: c.x, y: c.y - t.drop, z: c.z });
  }

  get allUp() {
    return this.list.every((t) => t.state === 'up');
  }

  // 还立着（亮着）的靶
  get upCount() {
    let n = 0;
    for (const t of this.list) if (t.state === 'up') n++;
    return n;
  }

  // world.step 之前：推进转动和滑轮；记下靶子附近的币撞之前的速度
  beforeStep(dt) {
    const c = this.cfg;
    this.time += dt;
    // 全中之后的倒计时：到了所有靶子一起立起来
    if (this.resetT > 0) {
      this.resetT -= dt;
      if (this.resetT <= 0) {
        for (const t of this.list) {
          if (t.state === 'down') {
            t.state = 'rise';
            t.t = 0;
          }
        }
        this.events.push({ type: 'reset', round: this.round });
      }
    }
    const kick0 = c.kickAngle * DEG;
    for (const t of this.list) {
      t.flash = Math.max(0, t.flash - dt * 2);
      let a = t.angle;
      let tu = t.turn;
      if (t.state === 'fall') {
        // 先往后荡到 kick，再荡回来并转成侧面
        t.t += dt;
        const u1 = Math.min(1, t.t / c.fallTime);
        const u2 = Math.min(1, Math.max(0, (t.t - c.fallTime) / c.edgeTime));
        const s2 = u2 * u2 * (3 - 2 * u2);
        const kick = t.it.kick !== undefined ? t.it.kick * DEG : kick0; // 滑轮靶吊杆长，荡小一点（不扫到旁边的靶）
        a = kick * (u2 > 0 ? 1 - s2 : u1 * (2 - u1));
        tu = (Math.PI / 2) * s2;
        if (u2 >= 1) {
          t.state = 'down';
          t.t = 0;
          a = 0;
          tu = Math.PI / 2;
        }
      } else if (t.state === 'rise') {
        t.t += dt;
        const u = Math.min(1, t.t / c.riseTime);
        tu = (Math.PI / 2) * (1 - u * u * (3 - 2 * u));
        if (u >= 1) {
          t.state = 'up';
          tu = 0;
        }
      }
      let moved = false;
      if (t.trolley) {
        const x0 = t.hinge.x;
        this._trolleyPos(t, this.time);
        if (t.hinge.x !== x0) {
          t.body.setNextKinematicTranslation(t.hinge);
          moved = true;
        }
      }
      if (a !== t.angle || tu !== t.turn) {
        t.angle = a;
        t.turn = tu;
        t.body.setNextKinematicRotation(this._q(t));
        moved = true;
      }
      if (moved) t.center = this._center(t);
    }
    // 立着的靶子：附近的硬币 / 小球撞之前的速度
    this._pre.clear();
    for (const coin of this.sim.coins) {
      if (coin.state !== 'live') continue;
      const p = coin.body.translation();
      // 离哪个立着的靶子最近就记在哪个名下（两个靶子挨得近时不会记错）
      let best = null;
      let bd = Infinity;
      for (const t of this.list) {
        if (t.state !== 'up') continue;
        const cc = t.center;
        const d = (p.x - cc.x) ** 2 + (p.y - cc.y) ** 2 + (p.z - cc.z) ** 2;
        const lim = t.shape.r + 1.0;
        if (d < lim * lim && d < bd) {
          bd = d;
          best = t;
        }
      }
      if (best) {
        const v = coin.body.linvel();
        this._pre.set(coin, { t: best, vx: v.x, vy: v.y, vz: v.z });
      }
    }
  }

  // 每步结算之后：这一步速度突变（撞上了靶子，冲量够大）→ 倒。
  // 看的是整个速度矢量的变化（弹道落下来得很陡，常常是砸在靶子顶上 / 斜着撞上去的），减掉这一步重力本身带来的变化；
  // 而且币要在靶子炮台那一侧或者上面（从背后蹭到的不算）、离靶心不远
  afterStep(dt = 1 / 120) {
    const c = this.cfg;
    const gdv = this.sim.gravity * dt;
    for (const [coin, pre] of this._pre) {
      const t = pre.t;
      if (t.state !== 'up' || coin.state !== 'live') continue;
      const v = coin.body.linvel();
      const dv = Math.hypot(v.x - pre.vx, v.y - pre.vy + gdv, v.z - pre.vz);
      if (dv < c.hitDv) continue;
      const p = coin.body.translation();
      const cc = t.center;
      const f = t.f;
      const side = (p.x - cc.x) * f.x + (p.y - cc.y) * f.y + (p.z - cc.z) * f.z; // 在牌面前面多远（炮台那一侧为正）
      // 离靶心多远：只看牌面上的偏移（去掉垂直牌面的那一截：硬币常常是侧着边撞上去的，中心离牌面差不多一个半径）
      const dx = p.x - cc.x - side * f.x;
      const dy = p.y - cc.y - side * f.y;
      const dz = p.z - cc.z - side * f.z;
      const lim = t.shape.r * this.cfg.hitK;
      if (side < -0.1 || side > 0.75 || dx * dx + dy * dy + dz * dz > lim * lim) continue;
      this.knock(t, dv);
    }
  }

  knock(t, dv = 0) {
    if (t.state !== 'up') return false;
    t.state = 'fall';
    t.t = 0;
    t.flash = 1;
    t.hit = true;
    this.knocks++;
    const cc = t.center;
    this.events.push({ type: 'knock', i: t.i, kind: t.kind, points: t.points, dv, x: cc.x, y: cc.y, z: cc.z });
    if (this.list.every((u) => u.hit)) {
      this.sweeps++;
      this.round++;
      for (const u of this.list) u.hit = false;
      this.resetT = this.cfg.resetDelay;
      this.events.push({ type: 'sweep', x: cc.x, y: cc.y, z: cc.z });
    }
    return true;
  }

  // 这一轮打倒了几个（灯）。全中之后、立起来之前算全亮
  get lit() {
    if (this.resetT > 0) return this.list.length;
    let n = 0;
    for (const t of this.list) if (t.hit) n++;
    return n;
  }
}
