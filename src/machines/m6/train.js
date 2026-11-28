// 第六关的矿山小火车 + 横跨峡谷的栈桥。不依赖 three。
//
// 栈桥（静态碰撞体，画面按同一份尺寸画）：两根钢轨（胶囊体）+ 一排枕木（胶囊体，间距 tiePitch，比硬币直径宽得多，
//   币会从缝里掉下去）+ 钢轨下面两道板梁（窄长方体）。全部摩擦 0（Min 合成）、带圆角：落在桥上的币站不住，
//   会从缝里 / 两边滑下去落到谷底。桥两头钻进两边平顶山的隧道口（画面上的石砌桥台）。
// 火车：一个车头 + cars 节敞口矿斗车，每节是一个运动学刚体（车底 + 四壁 + 车架；车头是锅炉 + 驾驶室 + 排障器），
//   沿钢轨（世界 x 方向）走：从左边隧道里出来，减速进站（栈桥正中停 dwell 秒，鸣笛），再加速钻进右边隧道。
//   整列车全进了右边隧道之后，在山里（看不见）传送回左边隧道里，等 interval 秒再出来。
// 进筐：硬币中心在某节矿斗的内腔里（车厢局部坐标）连续 settle 秒 → sim.events 里放 { type: 'basket' }（每枚一次）。
//   这枚币留在斗里跟着车走（车动起来时它靠摩擦被带着走；静止锁存不锁它，见 canyon.js 的 feed）。
// 进金库：车厢整个钻进右边隧道口（portalX 以外）时，斗里的币（以及车顶上、门洞里任何跟着进了隧道的币）被收走：
//   sim.vault.take(coin) 送进金库（满了就正常收走、不进库）。左边隧道口同理（飞进隧道门洞的币）。
// 统计：stats.basket / collected / vaulted / dropped（满了没进库）。
//
// 车厢局部坐标：x 沿行进方向（+x 往右），y 向上（0 = 钢轨顶面），z 横向。

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

export const HOPPER = {
  len: 1.6, // 车厢长（x）
  wid: 1.3, // 车厢宽（z）
  floorY: 0.32, // 车底板顶面（离钢轨顶面）
  floorT: 0.1,
  wallH: 0.62, // 四壁高（从车底板顶面量）
  wallT: 0.08,
};
export const LOCO = { len: 2.3, wid: 1.2 };

export class Train {
  constructor(sim, cfg, canyon) {
    const R = (this.R = sim.R);
    this.sim = sim;
    this.cfg = cfg;
    const L = canyon.L;
    const br = sim.cfg.canyon.bridge;
    this.deckY = br.deckY;
    this.z = L.wallZ - br.s;
    this.portalX = L.outerW + 0.35; // 隧道口（再往外就在山里了）
    this.events = [];
    this.stats = { basket: 0, collected: 0, vaulted: 0, dropped: 0, trains: 0 };

    // ---------- 栈桥 ----------
    const fixed = sim.world.createRigidBody(R.RigidBodyDesc.fixed());
    const slick = (d) => d.setFriction(0).setFrictionCombineRule(R.CoefficientCombineRule.Min).setRestitution(0.15);
    const X1 = this.portalX + 3.5; // 钢轨伸进隧道里这么远
    const half = cfg.gauge / 2;
    const qz = { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 }; // 胶囊（沿 y）转到沿 x
    const qx = { x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 }; // 转到沿 z
    const railR = 0.06;
    for (const s of [-1, 1]) {
      sim.world.createCollider(slick(R.ColliderDesc.capsule(X1, railR).setRotation(qz).setTranslation(0, this.deckY - railR, this.z + s * half)), fixed);
      // 板梁：钢轨正下方
      sim.world.createCollider(slick(R.ColliderDesc.roundCuboid(X1, cfg.girderH / 2 - 0.03, 0.05, 0.03).setTranslation(0, this.deckY - 0.24 - cfg.girderH / 2, this.z + s * half)), fixed);
    }
    // 护板：栈桥下坡那一侧（靠玩家，+z）一道木板，顶比钢轨高 fascia.h。擦着钢轨飞过去的币会被它拦下、从桥下掉到谷底
    // （没有它的话，币擦着钢轨顶「滑」过去，平着飞到沟口、直接冲上第二层）；从上面越过它的币本来就飞得够高，碰不到钢轨。
    const fa = cfg.fascia;
    this.fascia = fa ? { z: this.z + half + fa.off, y0: this.deckY - 0.24 - cfg.girderH - 0.06, y1: this.deckY + fa.h, t: 0.08 } : null;
    if (this.fascia) {
      const F = this.fascia;
      sim.world.createCollider(
        R.ColliderDesc.roundCuboid(X1, (F.y1 - F.y0) / 2 - 0.03, F.t / 2 - 0.02, 0.02)
          .setTranslation(0, (F.y0 + F.y1) / 2, F.z)
          .setFriction(0.3)
          .setRestitution(0),
        fixed,
      );
      // 托架：从板梁底下伸出去托住护板（胶囊体，和画面一样）
      this.fasciaBrackets = [];
      for (let x = -this.portalX + 0.5; x <= this.portalX - 0.5 + 1e-6; x += 2.7) {
        const y = this.deckY - 0.24 - cfg.girderH - 0.04;
        const z0 = this.z + half;
        sim.world.createCollider(R.ColliderDesc.capsule((F.z - z0) / 2, 0.04).setRotation(qx).setTranslation(x, y, (z0 + F.z) / 2).setFriction(0).setFrictionCombineRule(R.CoefficientCombineRule.Min), fixed);
        this.fasciaBrackets.push({ x, y, z0, z1: F.z });
      }
    }
    this.ties = [];
    const tieR = 0.055;
    const tieHalf = half + 0.14; // 枕木只比钢轨宽一点（挂靶就挂在上坡那根板梁下面，枕木伸出去会挡住打靶的弹道）
    // 枕木左右对称地排（正中两根之间是空的）
    for (let x = cfg.tiePitch / 2 + Math.floor((X1 - 0.4 - cfg.tiePitch / 2) / cfg.tiePitch) * -cfg.tiePitch; x <= X1 - 0.4; x += cfg.tiePitch) {
      sim.world.createCollider(slick(R.ColliderDesc.capsule(tieHalf, tieR).setRotation(qx).setTranslation(x, this.deckY - 2 * railR - tieR, this.z)), fixed);
      this.ties.push(x);
    }
    this.bridge = { X1, half, railR, tieR, tieHalf, girderH: cfg.girderH };

    // ---------- 车厢 ----------
    // 车列：车头在最前（+x 那头），后面拖 cars 节矿斗。offset = 车厢中心离列车「车头最前端」往后的距离
    this.cars = [];
    const H = HOPPER;
    let off = LOCO.len / 2;
    this.cars.push({ kind: 'loco', off, len: LOCO.len });
    off += LOCO.len / 2 + cfg.gap;
    for (let i = 0; i < cfg.cars; i++) {
      off += H.len / 2;
      this.cars.push({ kind: 'hopper', off, len: H.len, index: i });
      off += H.len / 2 + cfg.gap;
    }
    this.length = off - cfg.gap;
    const startX = -X1 + 0.2 + this.length; // 车头最前端的起点（整列都在左边隧道里）
    this.x0 = -this.portalX - 0.6; // 车尾离开左隧道口前不进站
    this.startX = Math.min(startX, -this.portalX - 0.2);
    this.endX = X1 + this.length - 0.5; // 车尾也进了右边隧道很深
    this.stopX = cfg.stopX + this.length / 2; // 停站时车头的位置（列车中心在 stopX）
    this.head = this.startX - 6; // 开局在山里
    this.v = 0;
    this.phase = 'wait'; // wait | in | dwell | out
    this.t = cfg.firstDelay ?? 2;
    this.whistle = 0;
    for (const c of this.cars) {
      const x = this.head - c.off;
      const body = sim.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(x, this.deckY, this.z));
      c.body = body;
      c.x = x;
      c.prevX = x;
      const add = (d, px, py, pz) => sim.world.createCollider(d.setTranslation(px, py, pz).setFriction(0.6).setRestitution(0.05), body);
      if (c.kind === 'hopper') {
        const hl = H.len / 2;
        const hw = H.wid / 2;
        const fy = H.floorY - H.floorT / 2;
        add(R.ColliderDesc.cuboid(hl, H.floorT / 2, hw), 0, fy, 0); // 车底板
        add(R.ColliderDesc.cuboid(hl - 0.12, (H.floorY - H.floorT - 0.06) / 2, hw - 0.18), 0, (H.floorY - H.floorT + 0.06) / 2, 0); // 车架（车底下面，币钻不进去）
        const wy = H.floorY + H.wallH / 2;
        add(R.ColliderDesc.cuboid(H.wallT / 2, H.wallH / 2, hw), hl - H.wallT / 2, wy, 0);
        add(R.ColliderDesc.cuboid(H.wallT / 2, H.wallH / 2, hw), -hl + H.wallT / 2, wy, 0);
        add(R.ColliderDesc.cuboid(hl, H.wallH / 2, H.wallT / 2), 0, wy, hw - H.wallT / 2);
        add(R.ColliderDesc.cuboid(hl, H.wallH / 2, H.wallT / 2), 0, wy, -hw + H.wallT / 2);
      } else {
        // 车头：锅炉（横躺的胶囊）+ 驾驶室（后半截，顶是圆的）+ 车架 + 前面的排障器（斜面，把轨道上的东西拨到两边）
        add(R.ColliderDesc.capsule(0.55, 0.36).setRotation(qz), 0.25, 0.78, 0);
        add(R.ColliderDesc.roundCuboid(0.38, 0.5, 0.5, 0.08), -0.68, 0.98, 0);
        add(R.ColliderDesc.cuboid(1.05, 0.15, 0.5), 0, 0.3, 0);
        add(R.ColliderDesc.cylinder(0.26, 0.11), 0.65, 1.38, 0); // 烟囱
        const cw = [];
        for (const zz of [-0.55, 0.55]) cw.push(1.05, 0.05, zz, 1.05, 0.45, zz);
        cw.push(1.38, 0.05, 0, 1.2, 0.4, 0);
        add(R.ColliderDesc.convexHull(new Float32Array(cw)), 0, 0, 0);
      }
    }
    this.hoppers = this.cars.filter((c) => c.kind === 'hopper');
  }

  // 列车此刻有没有露在峡谷里（画面 / 测试用）
  get visible() {
    return this.head > -this.portalX - 0.2 && this.head - this.length < this.portalX + 0.2;
  }

  // 每步（beforeStep）：推进车速和位置
  beforeStep(dt) {
    const c = this.cfg;
    let v = this.v;
    this.whistle = Math.max(0, this.whistle - dt);
    if (this.phase === 'wait') {
      this.t -= dt;
      if (this.t <= 0) {
        this.phase = 'in';
        this.head = this.startX;
        this.stats.trains++;
        this._teleport();
        v = c.speed;
        this.events.push({ type: 'trainOut' });
      }
    } else if (this.phase === 'in') {
      // 进站：按「到停车点还剩多远」减速（v = √(2·a·d)），离得远就用 speed
      const d = this.stopX - this.head;
      v = Math.min(c.speed, Math.sqrt(Math.max(0, 2 * c.brake * d)));
      if (d < 0.02 || v < 0.05) {
        v = 0;
        this.phase = 'dwell';
        this.t = c.dwell;
        this.whistle = 1.2;
        this.events.push({ type: 'trainStop' });
      }
    } else if (this.phase === 'dwell') {
      v = 0;
      this.t -= dt;
      if (this.t <= 0) {
        this.phase = 'out';
        this.events.push({ type: 'trainGo' });
      }
    } else if (this.phase === 'out') {
      v = Math.min(c.speed, v + c.accel * dt);
      if (this.head >= this.endX) {
        this.phase = 'wait';
        this.t = c.interval[0] + (c.interval[1] - c.interval[0]) * this.sim.rng();
        v = 0;
      }
    }
    this.v = v;
    this.head += v * dt;
    for (const car of this.cars) {
      car.prevX = car.x;
      car.x = this.head - car.off;
      car.body.setNextKinematicTranslation({ x: car.x, y: this.deckY, z: this.z });
    }
  }

  // 列车整列传送到起点（在左边隧道里，看不见）
  _teleport() {
    for (const car of this.cars) {
      car.x = car.prevX = this.head - car.off;
      const p = { x: car.x, y: this.deckY, z: this.z };
      car.body.setTranslation(p, true);
      car.body.setNextKinematicTranslation(p);
    }
  }

  // 这个点在哪节矿斗的内腔里（返回那节车厢，不在就 null）
  hopperAt(p) {
    const H = HOPPER;
    if (Math.abs(p.z - this.z) > H.wid / 2 - H.wallT) return null;
    const ly = p.y - this.deckY;
    if (ly < H.floorY - 0.05 || ly > H.floorY + H.wallH + 0.15) return null;
    for (const car of this.hoppers) if (Math.abs(p.x - car.x) < H.len / 2 - H.wallT) return car;
    return null;
  }

  // 这个点在不在列车的包络里（车厢上、车顶上）
  onTrain(p) {
    if (Math.abs(p.z - this.z) > 0.9 || p.y < this.deckY - 0.1 || p.y > this.deckY + 2.0) return false;
    return p.x < this.head + 0.5 && p.x > this.head - this.length - 0.5;
  }

  // 每步结算之后：进筐判定、进隧道收走（→ 金库）。返回 skip 函数要用的集合
  afterStep(dt) {
    const sim = this.sim;
    const c = this.cfg;
    const coins = sim.coins;
    for (let i = coins.length - 1; i >= 0; i--) {
      const coin = coins[i];
      if (coin.state !== 'live') continue;
      const p = coin.body.translation();
      if (Math.abs(p.z - this.z) > 1.4 || p.y < this.deckY - 0.5) {
        coin.hopper = null;
        continue;
      }
      const car = this.hopperAt(p);
      coin.hopper = car;
      if (car) {
        coin.body.wakeUp();
        coin.hopT = (coin.hopT || 0) + dt;
        if (!coin.basketed && coin.kind === 'coin' && coin.hopT >= c.settle) {
          coin.basketed = true;
          this.stats.basket++;
          sim.events.push({ type: 'basket', coin, x: p.x, y: p.y, z: p.z, car: car.index });
          this.events.push({ type: 'hopper', car: car.index, x: p.x, y: p.y, z: p.z });
        }
      } else coin.hopT = 0;
      if (this.v > 0 && this.onTrain(p)) coin.body.wakeUp();
      // 进了隧道口（左右都算）：收走
      if (Math.abs(p.x) > this.portalX && p.y > this.deckY - 0.4) this._collect(coin, p);
    }
  }

  _collect(coin, p) {
    const sim = this.sim;
    this.stats.collected++;
    const v = sim.vault;
    let vaulted = false;
    if (v && coin.kind === 'coin' && v.take(coin)) vaulted = true; // take 自己从核心世界里删掉
    else sim.removeCoin(coin);
    if (vaulted) this.stats.vaulted++;
    else this.stats.dropped++;
    coin.state = 'carted'; // 不再是台面上的币（脚本用）
    this.events.push({ type: 'cart', vaulted, ball: coin.kind === 'ball', x: p.x, y: p.y, z: p.z });
  }
}
