// 第六关的铁皮靶（打靶）：峡谷两壁的岩架上、谷中的木桩上立着一组靶子。不依赖 three。
//
// 每个靶子 = 一根固定的桩（静态碰撞体）+ 桩顶一个铰链 + 铰链上一块运动学刚体的靶牌：
//   disc    圆靶牌（红白靶心）：薄圆柱，牌面朝着淘金炮
//   can     铁罐：竖着的圆柱
//   cactus  仙人掌剪影：树干 + 两条胳膊（三块薄板）
// 靶牌的局部坐标：+z = 牌面朝向（水平方向上指着炮台），x = 铰链轴，y = 往上。铰链在牌的下沿。
// hang：挂在栈桥上坡那一侧板梁下面的靶牌（铰链在牌的上沿，牌往下垂；被打中往后荡起来，再荡回来）。
//   离炮台最近：炮口压低一点、从桥下面打过去的那几发就打得到。
// 被打中：硬币撞上靶子（这一步速度矢量的突变超过 hitDv，冲量够大）→ 往后倒
//   （绕铰链转到 downAngle，比水平再往下一点，牌上落着的币会顺着滑下去），倒下 downTime 秒后用 riseTime 秒立起来。
//   倒下 / 立起来都是 setNextKinematicRotation 一步步转（运动学刚体，碰到的币会被推开）。
// 打倒一个：events 里放 { type: 'knock', i, x, y, z }；这一轮所有靶子都倒过一次 =「全中」：{ type: 'sweep' }，灯清零重来。
// 静止锁存：靶子附近的币都在峡谷里（coin.feed），核心不会锁它们；靶子转动时它们照常被推。
//
// 几何检查（构造时）：倒下时牌的末端离地面至少 0.15（不会插进地里），立着时牌离炮口至少 1.5。

const DEG = Math.PI / 180;
export const HANG_OUT = 0.55; // 挂靶的吊臂从板梁往炮台那边伸出多远
export const HANG_DROP = 0.22; // 铰链比板梁下沿低多少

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

// 每种靶牌的碰撞形状（局部坐标，铰链在原点），和画面共用
export const TARGET_SHAPES = {
  disc: { h: 0.92, parts: [{ type: 'cyl', r: 0.46, ht: 0.045, c: [0, 0.48, 0] }] },
  can: { h: 0.66, parts: [{ type: 'can', r: 0.27, ht: 0.32, c: [0, 0.33, 0] }] },
  cactus: {
    h: 1.0,
    parts: [
      { type: 'box', h: [0.15, 0.5, 0.05], c: [0, 0.5, 0] },
      { type: 'box', h: [0.1, 0.2, 0.05], c: [-0.3, 0.62, 0] },
      { type: 'box', h: [0.1, 0.17, 0.05], c: [0.3, 0.55, 0] },
      { type: 'box', h: [0.11, 0.06, 0.05], c: [-0.2, 0.42, 0] },
      { type: 'box', h: [0.11, 0.06, 0.05], c: [0.2, 0.39, 0] },
    ],
  },
};

export class Targets {
  constructor(sim, cfg, canyon, cannon) {
    const R = sim.R;
    this.sim = sim;
    this.cfg = cfg;
    const L = canyon.L;
    this.list = [];
    this.events = [];
    this.round = 0;
    this.knocks = 0;
    this.sweeps = 0;
    const fixed = sim.world.createRigidBody(R.RigidBodyDesc.fixed());
    const piv = cannon.pivot;
    const br = sim.cfg.canyon.bridge;
    const zb = L.wallZ - br.s;
    const gauge = sim.cfg.train.gauge;
    cfg.items.forEach((it, i) => {
      const gallows = !!it.gallows;
      const hang = !!it.hang || gallows;
      const shape0 = TARGET_SHAPES[it.kind];
      // 挂靶（hang）：上坡那根板梁下面伸出一根短吊臂（往炮台那边 HANG_OUT），铰链在吊臂头上、比板梁下沿再低 HANG_DROP。
      // 吊臂靶（gallows）：从峡谷崖顶斜伸下来一根木头吊臂，靶牌挂在吊臂头上，牌的下沿离坡面 clear（> 硬币直径）：
      //   坡上滑的币从牌底下过去，坡上没有任何桩（立在坡上的桩会把正对着它滑下来的币兜住）
      const z = hang && !gallows ? zb - gauge / 2 - HANG_OUT : L.wallZ - it.s;
      const ground = L.heightAt(it.x, z);
      let hinge;
      if (gallows) hinge = { x: it.x, y: ground + (it.clear ?? 0.9) + shape0.h, z };
      else if (hang) hinge = { x: it.x, y: br.deckY - 0.24 - sim.cfg.train.girderH - HANG_DROP, z };
      else hinge = { x: it.x, y: ground + it.post, z };
      // 吊臂：铰链 → 崖顶（崖脚外沿再往外一点、高出崖顶 0.4），一根胶囊体
      let arm = null;
      if (gallows) {
        const side = Math.sign(it.x) || 1;
        const s0 = L.wallZ - z;
        const ax = side * (L.outerW + 0.25);
        arm = { a: { x: hinge.x, y: hinge.y + 0.06, z }, b: { x: ax, y: L.floorY(s0) + L.bankY(ax, s0) + 0.95, z } };
        const dx = arm.b.x - arm.a.x;
        const dy = arm.b.y - arm.a.y;
        const len = Math.hypot(dx, dy);
        const ang = Math.atan2(dy, dx) - Math.PI / 2; // 胶囊（沿 y）转到沿 a→b
        sim.world.createCollider(
          R.ColliderDesc.capsule(len / 2, 0.07)
            .setTranslation((arm.a.x + arm.b.x) / 2, (arm.a.y + arm.b.y) / 2, z)
            .setRotation(qAxis(0, 0, 1, ang))
            .setFriction(0.05)
            .setFrictionCombineRule(R.CoefficientCombineRule.Min)
            .setRestitution(0.2),
          fixed,
        );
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
      // 牌面朝向：水平方向上指着炮台（可以再偏 it.turn 度）
      const fx0 = piv.x - it.x;
      const fz0 = piv.z - z;
      const yaw = Math.atan2(fx0, fz0) + (it.turn || 0) * DEG;
      const f = { x: Math.sin(yaw), y: 0, z: Math.cos(yaw) };
      // 局部 +z → f；tilt：牌面往后仰（朝着从高处落下来的弹道），和往后倒是同一个方向
      const tilt = (it.tilt || 0) * DEG;
      const q0 = qMul(qAxis(0, 1, 0, yaw), qAxis(1, 0, 0, -(hang ? -1 : 1) * tilt));
      const shape = TARGET_SHAPES[it.kind];
      // 桩：从地面（往下埋 0.3）到铰链下面一点（挂靶没有桩，铰链挂在板梁上）
      const postR = it.postR ?? 0.09;
      if (!hang && !gallows) {
        const ph = it.post + 0.3;
        sim.world.createCollider(
          R.ColliderDesc.cylinder(ph / 2, postR)
            .setTranslation(hinge.x, hinge.y - 0.04 - ph / 2, hinge.z)
            .setFriction(0.05)
            .setFrictionCombineRule(R.CoefficientCombineRule.Min)
            .setRestitution(0.2),
          fixed,
        );
      }
      const sy = hang ? -1 : 1; // 挂靶的牌往下垂
      const body = sim.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(hinge.x, hinge.y, hinge.z).setRotation(q0));
      for (const p of shape.parts) {
        let d;
        if (p.type === 'cyl') d = R.ColliderDesc.cylinder(p.ht, p.r).setRotation(qAxis(1, 0, 0, Math.PI / 2));
        else if (p.type === 'can') d = R.ColliderDesc.cylinder(p.ht, p.r);
        else d = R.ColliderDesc.cuboid(p.h[0], p.h[1], p.h[2]);
        // 挂着的牌：整块往下挪一个牌高（形状不倒过来：仙人掌的胳膊还是朝上）
        d.setTranslation(p.c[0], hang ? p.c[1] - shape.h : p.c[1], p.c[2]).setFriction(0.05).setFrictionCombineRule(R.CoefficientCombineRule.Min).setRestitution(0.3);
        sim.world.createCollider(d, body);
      }
      const t = {
        i,
        hang,
        gallows,
        arm,
        sy,
        tilt,
        kind: it.kind,
        it,
        hinge,
        yaw,
        f,
        q0,
        body,
        shape,
        ground,
        angle: 0, // 往后倒了多少（弧度，0 = 立着）
        state: 'up', // up | fall | down | rise
        t: 0,
        hit: false, // 这一轮倒过没有（灯）
        flash: 0, // 刚被打中（画面闪一下）
        center: null,
      };
      t.center = this._center(t);
      // 几何检查：倒下时牌的顶端（铰链往后 h）离地面
      const down = this._down(t);
      const tip = this._local(t, { x: 0, y: sy * shape.h, z: 0 }, down);
      const gTip = L.heightAt(tip.x, tip.z);
      if (tip.y - gTip < 0.15 && typeof console !== 'undefined') console.warn(`[m6] 靶子 ${i} 倒下时顶端离地只有 ${(tip.y - gTip).toFixed(2)}`);
      this.list.push(t);
    });
    // 记「撞之前朝牌里的速度」用的临时表
    this._pre = new Map();
  }

  // 倒到底的角度：立着的靶往后倒 downAngle，挂靶往后荡 hangAngle
  _down(t) {
    return t.hang ? this.cfg.hangAngle * DEG : Math.max(30 * DEG, this.cfg.downAngle * DEG - t.tilt);
  }

  // 铰链转 angle 时的朝向（立着的往后倒是绕 x 转 −angle，挂着的往后荡是 +angle：两种都是牌往「背着炮台」那边去）
  _q(t, angle) {
    return qMul(t.q0, qAxis(1, 0, 0, -t.sy * angle));
  }

  // 局部点 → 世界（靶牌倒下 angle 时）
  _local(t, p, angle = t.angle) {
    const q = this._q(t, angle);
    const v = rot(q, p);
    return { x: t.hinge.x + v.x, y: t.hinge.y + v.y, z: t.hinge.z + v.z };
  }

  _center(t) {
    return this._local(t, { x: 0, y: t.sy * t.shape.h * 0.55, z: 0 });
  }

  get allUp() {
    return this.list.every((t) => t.state === 'up');
  }

  // world.step 之前：推进转动；记下靶子附近的币撞之前朝牌里的速度
  beforeStep(dt) {
    const c = this.cfg;
    for (const t of this.list) {
      t.flash = Math.max(0, t.flash - dt * 2);
      let a = t.angle;
      if (t.state === 'fall') {
        t.t += dt;
        const u = Math.min(1, t.t / c.fallTime);
        a = this._down(t) * u * u; // 越倒越快
        if (u >= 1) {
          t.state = 'down';
          t.t = 0;
        }
      } else if (t.state === 'down') {
        t.t += dt;
        if (t.t >= c.downTime) {
          t.state = 'rise';
          t.t = 0;
        }
      } else if (t.state === 'rise') {
        t.t += dt;
        const u = Math.min(1, t.t / c.riseTime);
        a = this._down(t) * (1 - u * u * (3 - 2 * u));
        if (u >= 1) {
          t.state = 'up';
          a = 0;
        }
      }
      if (a !== t.angle) {
        t.angle = a;
        t.body.setNextKinematicRotation(this._q(t, a));
        t.center = this._center(t);
      }
    }
    // 立着的靶子：附近的硬币 / 小球撞之前朝牌里（−f）的速度
    this._pre.clear();
    for (const coin of this.sim.coins) {
      if (coin.state !== 'live') continue;
      const p = coin.body.translation();
      // 离哪个立着的靶子最近就记在哪个名下（两个靶子挨得近时不会记错）
      let best = null;
      let bd = 1.6 * 1.6;
      for (const t of this.list) {
        if (t.state !== 'up') continue;
        const cc = t.center;
        const d = (p.x - cc.x) ** 2 + (p.y - cc.y) ** 2 + (p.z - cc.z) ** 2;
        if (d < bd) {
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
      const side = (p.x - cc.x) * t.f.x + (p.z - cc.z) * t.f.z;
      const above = p.y - cc.y;
      if ((side < -0.1 && above < 0.2) || (p.x - cc.x) ** 2 + (p.y - cc.y) ** 2 + (p.z - cc.z) ** 2 > 1.0) continue;
      this.knock(t, dv);
    }
  }

  knock(t, dv = 0) {
    if (t.state !== 'up') return false;
    t.state = 'fall';
    t.t = 0;
    t.flash = 1;
    this.knocks++;
    const first = !t.hit;
    t.hit = true;
    const cc = t.center;
    this.events.push({ type: 'knock', i: t.i, kind: t.kind, dv, first, x: cc.x, y: cc.y, z: cc.z });
    if (this.list.every((u) => u.hit)) {
      this.sweeps++;
      this.round++;
      for (const u of this.list) u.hit = false;
      this.events.push({ type: 'sweep', x: cc.x, y: cc.y, z: cc.z });
    }
    return true;
  }

  // 这一轮倒过几个（灯）
  get lit() {
    let n = 0;
    for (const t of this.list) if (t.hit) n++;
    return n;
  }
}
