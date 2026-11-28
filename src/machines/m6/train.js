// 第六关的矿山小火车 + 横跨峡谷的栈桥。不依赖 three。
//
// 栈桥（静态碰撞体，画面按同一份尺寸画）：两根钢轨（胶囊体）+ 一排枕木（胶囊体，间距 tiePitch，比硬币直径宽得多，
//   币会从缝里掉下去）+ 钢轨下面两道板梁（窄长方体）。全部摩擦 0（Min 合成）、带圆角：落在桥上的币站不住，
//   会从缝里 / 两边滑下去落到谷底。桥两头钻进两边平顶山的隧道口（画面上的石砌桥台）。
// 火车（第二轮：不在桥上停，一路开过去；每趟的车速和编组都不一样）：
//   一个车头 + 每趟 cars[0] ~ cars[1] 节车厢，车速在 speed[0] ~ speed[1] 里抽（随机数都用 sim.rng）。车厢三种：
//     hopper  普通敞口矿斗：币落进去 = 进筐
//     tank    水罐车（带顶）：一个横躺的圆罐，币打上去会弹开，纯粹挡路（每节 tankChance 的概率，一趟最多 TANK_MAX 节）
//     gold    金矿斗：更小、镶金边、发光，一趟最多一节（goldChance 的概率带）；落进去的那次进筐 = 金火箭（lottery.js 多发一枚）
//   每种车厢在构造时建好一个池子（运动学刚体），这一趟用到的排成一列从左边隧道开出来，用不到的停在山里很远的地方。
//   整列车全进了右边隧道之后，在山里（看不见）传送回左边隧道里，等 interval 秒再出来。
// 进筐：硬币中心在某节矿斗的内腔里（车厢局部坐标）连续 settle 秒算「落进去了」。**每节矿斗每趟只算一次进筐**（第一枚，
//   car.scored）：sim.events 里放 { type: 'basket', gold }；同一节里后来的币照样跟车走、进金库，但不再排抽奖。
//   这枚币留在斗里跟着车走（车动起来时它靠摩擦被带着走；静止锁存不锁它，见 canyon.js 的 feed）。
// 进金库：车厢整个钻进右边隧道口（portalX 以外）时，斗里的币（以及车顶上、门洞里任何跟着进了隧道的币）被收走：
//   sim.vault.take(coin) 送进金库（满了就正常收走、不进库）。左边隧道口同理（飞进隧道门洞的币）。
// 统计：stats.basket（进筐次数）/ gold（其中金矿斗）/ inHopper（落进斗里的币，含不排抽奖的）/ collected / vaulted /
//   dropped（满了没进库）/ trains。
//
// 车厢局部坐标：x 沿行进方向（+x 往右），y 向上（0 = 钢轨顶面），z 横向。

export const HOPPER = {
  len: 1.6, // 车厢长（x）
  wid: 1.3, // 车厢宽（z）
  floorY: 0.32, // 车底板顶面（离钢轨顶面）
  floorT: 0.1,
  wallH: 0.62, // 四壁高（从车底板顶面量）
  wallT: 0.08,
};
// 金矿斗：小一圈（内腔 1.04 × 0.86，硬币直径 0.8 刚放得下），四壁矮一点
export const GOLD_HOPPER = { len: 1.2, wid: 1.02, floorY: 0.32, floorT: 0.1, wallH: 0.5, wallT: 0.08 };
// 水罐车：车架 + 横躺的圆罐（胶囊体，摩擦很小，币打上去滑下去）
export const TANK = { len: 1.9, wid: 1.2, r: 0.5, cy: 0.92 };
export const LOCO = { len: 2.3, wid: 1.2 };
const TANK_MAX = 2;
const PARK_X = -80; // 用不到的车厢停在这里（山里很远，碰不到任何东西）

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
    this.stats = { basket: 0, gold: 0, inHopper: 0, collected: 0, vaulted: 0, dropped: 0, trains: 0 };

    // ---------- 栈桥 ----------
    const fixed = sim.world.createRigidBody(R.RigidBodyDesc.fixed());
    const slick = (d) => d.setFriction(0).setFrictionCombineRule(R.CoefficientCombineRule.Min).setRestitution(0.15);
    const X1 = this.portalX + 3.5; // 钢轨伸进隧道里这么远
    this.X1 = X1;
    const half = cfg.gauge / 2;
    const qz = { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 }; // 胶囊（沿 y）转到沿 x
    const qx = { x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 }; // 转到沿 z
    const railR = 0.06;
    for (const s of [-1, 1]) {
      sim.world.createCollider(slick(R.ColliderDesc.capsule(X1, railR).setRotation(qz).setTranslation(0, this.deckY - railR, this.z + s * half)), fixed);
      // 板梁：钢轨正下方
      sim.world.createCollider(slick(R.ColliderDesc.roundCuboid(X1, cfg.girderH / 2 - 0.03, 0.05, 0.03).setTranslation(0, this.deckY - 0.24 - cfg.girderH / 2, this.z + s * half)), fixed);
    }
    // 护板（可选，现在关着）：栈桥下坡那一侧（靠玩家，+z）一道木板，顶比钢轨高 fascia.h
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
    const tieHalf = half + 0.14; // 枕木只比钢轨宽一点
    // 枕木左右对称地排（正中两根之间是空的）
    for (let x = cfg.tiePitch / 2 + Math.floor((X1 - 0.4 - cfg.tiePitch / 2) / cfg.tiePitch) * -cfg.tiePitch; x <= X1 - 0.4; x += cfg.tiePitch) {
      sim.world.createCollider(slick(R.ColliderDesc.capsule(tieHalf, tieR).setRotation(qx).setTranslation(x, this.deckY - 2 * railR - tieR, this.z)), fixed);
      this.ties.push(x);
    }
    this.bridge = { X1, half, railR, tieR, tieHalf, girderH: cfg.girderH };

    // ---------- 车厢 ----------
    // 池子：车头 1 个、普通矿斗 cars[1] 个、水罐车 TANK_MAX 个、金矿斗 1 个。每趟从池子里取，排成一列
    this.pool = [];
    this.loco = this._makeCar('loco');
    for (let i = 0; i < cfg.cars[1]; i++) this._makeCar('hopper');
    for (let i = 0; i < TANK_MAX; i++) this._makeCar('tank');
    this._makeCar('gold');
    this.cars = []; // 这一趟的车列（车头在最前）
    this.hoppers = []; // 这一趟的敞口矿斗（普通 + 金）
    this.kinds = [];
    this.trip = 0;
    this.length = 0;
    this.speed = 0;
    this.forceKinds = null; // 测试用：固定下一趟的编组（['hopper', 'tank', 'gold', ...]）
    this.forceSpeed = null;
    this.v = 0;
    this.phase = 'wait'; // wait | run
    this.t = cfg.firstDelay ?? 2;
    this._compose(true);
    this.head = this.startX - 6; // 开局在山里
  }

  // 建一节车厢（运动学刚体 + 碰撞体），放进池子，停在山里
  _makeCar(kind) {
    const sim = this.sim;
    const R = this.R;
    const qz = { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 };
    const body = sim.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(PARK_X, this.deckY, this.z));
    const car = { kind, body, x: PARK_X, prevX: PARK_X, off: 0, len: 0, index: -1, scored: false, scoredAt: -1, used: false, dim: null };
    const add = (d, px, py, pz, fr = 0.6) => sim.world.createCollider(d.setTranslation(px, py, pz).setFriction(fr).setRestitution(0.05), body);
    if (kind === 'hopper' || kind === 'gold') {
      const H = kind === 'gold' ? GOLD_HOPPER : HOPPER;
      car.dim = H;
      car.len = H.len;
      const hl = H.len / 2;
      const hw = H.wid / 2;
      add(R.ColliderDesc.cuboid(hl, H.floorT / 2, hw), 0, H.floorY - H.floorT / 2, 0); // 车底板
      add(R.ColliderDesc.cuboid(hl - 0.12, (H.floorY - H.floorT - 0.06) / 2, hw - 0.18), 0, (H.floorY - H.floorT + 0.06) / 2, 0); // 车架（车底下面，币钻不进去）
      const wy = H.floorY + H.wallH / 2;
      add(R.ColliderDesc.cuboid(H.wallT / 2, H.wallH / 2, hw), hl - H.wallT / 2, wy, 0);
      add(R.ColliderDesc.cuboid(H.wallT / 2, H.wallH / 2, hw), -hl + H.wallT / 2, wy, 0);
      add(R.ColliderDesc.cuboid(hl, H.wallH / 2, H.wallT / 2), 0, wy, hw - H.wallT / 2);
      add(R.ColliderDesc.cuboid(hl, H.wallH / 2, H.wallT / 2), 0, wy, -hw + H.wallT / 2);
    } else if (kind === 'tank') {
      const T = TANK;
      car.len = T.len;
      add(R.ColliderDesc.cuboid(T.len / 2 - 0.05, 0.12, 0.5), 0, 0.3, 0); // 车架
      add(R.ColliderDesc.cuboid(T.len / 2 - 0.3, (T.cy - 0.42) / 2, 0.28), 0, (T.cy + 0.42) / 2, 0); // 罐座（罐和车架之间实心，币钻不进去）
      add(R.ColliderDesc.capsule(T.len / 2 - T.r - 0.02, T.r).setRotation(qz), 0, T.cy, 0, 0.08); // 罐身（滑）
      add(R.ColliderDesc.cylinder(0.1, 0.16), 0, T.cy + T.r + 0.04, 0, 0.08); // 罐顶的加水口
    } else {
      // 车头：锅炉（横躺的胶囊）+ 驾驶室（后半截，顶是圆的）+ 车架 + 前面的排障器（斜面，把轨道上的东西拨到两边）
      car.len = LOCO.len;
      add(R.ColliderDesc.capsule(0.55, 0.36).setRotation(qz), 0.25, 0.78, 0);
      add(R.ColliderDesc.roundCuboid(0.38, 0.5, 0.5, 0.08), -0.68, 0.98, 0);
      add(R.ColliderDesc.cuboid(1.05, 0.15, 0.5), 0, 0.3, 0);
      add(R.ColliderDesc.cylinder(0.26, 0.11), 0.65, 1.38, 0); // 烟囱
      const cw = [];
      for (const zz of [-0.55, 0.55]) cw.push(1.05, 0.05, zz, 1.05, 0.45, zz);
      cw.push(1.38, 0.05, 0, 1.2, 0.4, 0);
      add(R.ColliderDesc.convexHull(new Float32Array(cw)), 0, 0, 0);
    }
    this.pool.push(car);
    return car;
  }

  // 排这一趟的车列（在左边隧道里，看不见）：车速、节数、每节的种类都按 sim.rng 抽。
  // first：开局那一趟（固定编组 矿斗 / 水罐 / 矿斗 / 金矿斗、中等车速，开局快照和测试可复现）
  _compose(first = false) {
    const c = this.cfg;
    const rng = this.sim.rng;
    for (const car of this.pool) {
      car.used = false;
      car.scored = false;
      car.scoredAt = -1;
      car.index = -1;
    }
    let kinds = [];
    if (this.forceKinds) kinds = this.forceKinds.slice();
    else if (first) kinds = ['hopper', 'tank', 'hopper', 'gold'];
    else {
      const n = c.cars[0] + Math.floor(rng() * (c.cars[1] - c.cars[0] + 1));
      let tanks = 0;
      for (let i = 0; i < n; i++) {
        const tank = i > 0 && tanks < TANK_MAX && rng() < c.tankChance;
        if (tank) tanks++;
        kinds.push(tank ? 'tank' : 'hopper');
      }
      // 金矿斗：替换一节普通矿斗（不放在第一节，免得总是紧跟车头；至少留一节普通的）
      if (rng() < c.goldChance) {
        const idx = [];
        for (let i = 1; i < n; i++) if (kinds[i] === 'hopper') idx.push(i);
        if (idx.length && kinds.filter((k) => k === 'hopper').length > 1) kinds[idx[Math.floor(rng() * idx.length)]] = 'gold';
      }
    }
    this.kinds = kinds;
    this.speed = this.forceSpeed ?? (first ? (c.speed[0] + c.speed[1]) / 2 : c.speed[0] + (c.speed[1] - c.speed[0]) * rng());
    // 车列：车头在最前（+x 那头）。off = 车厢中心离列车「车头最前端」往后的距离
    this.cars = [this.loco];
    this.loco.used = true;
    let off = LOCO.len / 2;
    this.loco.off = off;
    off += LOCO.len / 2 + c.gap;
    let hi = 0;
    for (const k of kinds) {
      const car = this.pool.find((q) => q.kind === k && !q.used);
      if (!car) continue;
      car.used = true;
      off += car.len / 2;
      car.off = off;
      off += car.len / 2 + c.gap;
      if (k !== 'tank') car.index = hi++;
      this.cars.push(car);
    }
    this.hoppers = this.cars.filter((q) => q.kind === 'hopper' || q.kind === 'gold');
    this.length = off - c.gap;
    this.startX = -this.portalX - 0.2; // 车头最前端的起点（整列都在左边隧道里）
    this.endX = this.X1 + this.length - 0.5; // 车尾也进了右边隧道很深
    this.head = this.startX;
    // 没用到的车厢停回山里
    for (const car of this.pool) {
      if (car.used) continue;
      car.x = car.prevX = PARK_X;
      const p = { x: PARK_X, y: this.deckY, z: this.z };
      car.body.setTranslation(p, true);
      car.body.setNextKinematicTranslation(p);
    }
  }

  // 列车此刻有没有露在峡谷里（画面 / 测试用）
  get visible() {
    return this.phase === 'run' && this.head > -this.portalX - 0.2 && this.head - this.length < this.portalX + 0.2;
  }

  // 每步（beforeStep）：推进位置（车在桥上不停，匀速开过去）
  beforeStep(dt) {
    let v = 0;
    if (this.phase === 'wait') {
      this.t -= dt;
      if (this.t <= 0) {
        this.trip++;
        this._compose(this.trip === 1);
        this.phase = 'run';
        this.stats.trains++;
        this._teleport();
        v = this.speed;
        this.events.push({ type: 'trainOut', kinds: this.kinds.slice(), speed: this.speed });
      }
    } else if (this.phase === 'run') {
      v = this.speed;
      if (this.head >= this.endX) {
        this.phase = 'wait';
        const c = this.cfg;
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

  // 这个点在哪节敞口矿斗（普通 / 金）的内腔里（返回那节车厢，不在就 null）
  hopperAt(p) {
    const dz = Math.abs(p.z - this.z);
    const ly = p.y - this.deckY;
    for (const car of this.hoppers) {
      const H = car.dim;
      if (dz > H.wid / 2 - H.wallT) continue;
      if (ly < H.floorY - 0.05 || ly > H.floorY + H.wallH + 0.15) continue;
      if (Math.abs(p.x - car.x) < H.len / 2 - H.wallT) return car;
    }
    return null;
  }

  // 这个点在不在列车的包络里（车厢上、车顶上）
  onTrain(p) {
    if (this.phase !== 'run') return false;
    if (Math.abs(p.z - this.z) > 0.9 || p.y < this.deckY - 0.1 || p.y > this.deckY + 2.0) return false;
    return p.x < this.head + 0.5 && p.x > this.head - this.length - 0.5;
  }

  // 每步结算之后：进筐判定、进隧道收走（→ 金库）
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
          // 落进去了。这节这一趟的第一枚 = 进筐（排一次抽奖）；后来的照样跟车运进金库，不再排抽奖
          coin.basketed = true;
          this.stats.inHopper++;
          const gold = car.kind === 'gold';
          const scored = !car.scored;
          if (scored) {
            car.scored = true;
            car.scoredAt = sim.time;
            this.stats.basket++;
            if (gold) this.stats.gold++;
            sim.events.push({ type: 'basket', coin, gold, x: p.x, y: p.y, z: p.z, car: car.index });
          }
          this.events.push({ type: 'hopper', car: car.index, kind: car.kind, gold, scored, x: p.x, y: p.y, z: p.z });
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
