// 接币板：机器左翼那块超大的钉子板。不依赖渲染，可以在 Node 里无头跑（scripts/m5-test.mjs）。
//
// 用独立的 Rapier world，坐标是板面的局部坐标：x 横向（-halfW ~ halfW），y 向上（0 = 板底），板面在 z = 0。
// 硬币（竖着的圆柱）和球都锁在板面内运动：只能 x / y 平移、绕 z 转（NOTES 4.2，和第一关钉板里的硬币一样），
// 板里全部无摩擦（NOTES 4.3：有摩擦时两枚硬币会各靠一颗钉子互相顶住，形成拱卡死）。
//
// 硬币雨：rain(spec) 排一阵雨，硬币按 spawnRate 从板顶随机位置撒下来，雨里可能混进一个球。
// 板底有一个篮子（两个筐沿是实体圆柱，运动学刚体），中心穿过两个筐沿之间就算接到。
// 篮子由玩家用方向键操控（← → / A D，见 setControl），没人按键时自己慢慢左右摆。
// 每枚硬币最后都会「结算」：接到（caught）或者从板底掉出去（missed）。一阵雨的东西都结算完了就发 rainDone。
//
// 事件（外部读完后清空 events）：
//   { type: 'rainStart', id, coins, ball, combo, mega }
//   { type: 'catch', id, kind: 'coin' | 'ball', x, y }        接到一枚 / 接到球（板面局部坐标）
//   { type: 'miss', id, kind }
//   { type: 'rainDone', id, caught, total, ball: 'caught' | 'missed' | null, combo, mega, x, y }

const QX90 = { x: Math.SQRT1_2, y: 0, z: 0, w: Math.SQRT1_2 }; // 圆柱轴从 y 转到 z

export class CatchBoard {
  constructor(RAPIER, cfg, rng) {
    this.R = RAPIER;
    this.cfg = cfg; // level5.board
    this.rng = rng;
    this.coinSpec = { radius: 0.4, thickness: 0.115 };
    this.ballR = 0.32;
    this.world = new RAPIER.World({ x: 0, y: -45, z: 0 });
    this.world.numSolverIterations = 6;
    this.time = 0;

    this.items = []; // 板上的东西 { id, rain, kind, body, x, y, angle, stuckT, born }
    this.queue = []; // 还没撒出来的 { rain, kind }
    this.rains = new Map(); // id → { id, left, caught, total, ball, combo, mega }
    this.events = [];
    this.nextId = 1;
    this.nextRain = 1;
    this._spawnAcc = 0;
    this.spawnRate = 9;

    // 篮子
    const bk = cfg.basket;
    this.basketX = 0;
    this.basketV = 0;
    this.control = { mode: 'auto', keys: 0, lastT: -1e9 };
    this._autoPhase = 0;
    this._lastDir = 1; // 最近一次按键的方向

    // 统计（测试用）
    this.stats = { spawned: 0, caught: 0, missed: 0, ballsSpawned: 0, ballsCaught: 0, nudges: 0, forced: 0 };
    this.caughtSerial = 0; // 接到的硬币累计数

    this.pegs = [];
    this._build();
  }

  // 钉子坐标（物理和画面共用）
  static pegLayout(cfg) {
    const pegs = [];
    for (let i = 0; i < cfg.rowCount; i++) {
      const y = cfg.rowTop - i * cfg.rowPitch;
      for (const x of i % 2 ? cfg.rowB : cfg.rowA) pegs.push({ x, y, r: cfg.pegR });
    }
    return pegs;
  }

  _build() {
    const R = this.R;
    const c = this.cfg;
    const W = c.halfW;
    const T = c.wallT;
    const D = 0.3; // 碰撞体在 z 方向的半厚（硬币锁在 z = 0，只要盖住就行）
    const fixed = (desc) => this.world.createCollider(desc.setFriction(0).setFrictionCombineRule(R.CoefficientCombineRule.Min));
    // 两侧墙、顶盖
    fixed(R.ColliderDesc.cuboid(T / 2, c.height / 2 + 1, D).setTranslation(-W - T / 2, c.height / 2 - 1, 0));
    fixed(R.ColliderDesc.cuboid(T / 2, c.height / 2 + 1, D).setTranslation(W + T / 2, c.height / 2 - 1, 0));
    fixed(R.ColliderDesc.cuboid(W + T, 1, D).setTranslation(0, c.height + 1, 0)); // 顶盖做厚一点，雨密的时候被顶上去的硬币穿不过去
    // 钉子
    this.pegs = CatchBoard.pegLayout(c);
    for (const p of this.pegs) {
      this.world.createCollider(
        R.ColliderDesc.cylinder(D, p.r)
          .setTranslation(p.x, p.y, 0)
          .setRotation(QX90)
          .setFriction(0)
          .setFrictionCombineRule(R.CoefficientCombineRule.Min)
          .setRestitution(c.pegRestitution)
          .setRestitutionCombineRule(R.CoefficientCombineRule.Max),
      );
    }
    // 导流斜板：从墙上斜着伸进来，把贴墙落下的硬币拨到篮子够得着的地方
    const df = c.deflector;
    for (const s of [-1, 1]) {
      // 上表面是从墙上 (s·W, topY) 到尖端 (s·tipX, tipY) 的一条线；墙那头再往墙里多伸 0.3，不留缝
      const ux = (s * W - s * df.tipX) / Math.hypot(W - df.tipX, df.topY - df.tipY); // 尖端 → 墙的单位方向
      const uy = (df.topY - df.tipY) / Math.hypot(W - df.tipX, df.topY - df.tipY);
      const ax = s * df.tipX;
      const ay = df.tipY;
      const bx = s * W + ux * 0.3;
      const by = df.topY + uy * 0.3;
      const len = Math.hypot(bx - ax, by - ay);
      const ang = Math.atan2(uy, ux); // 盒子绕 z 的转角
      // 朝上的法线；盒子往法线反方向挪半个厚度，上表面正好落在那条线上
      let nx = -uy;
      let ny = ux;
      if (ny < 0) {
        nx = -nx;
        ny = -ny;
      }
      fixed(
        R.ColliderDesc.cuboid(len / 2, df.t / 2, D)
          .setTranslation((ax + bx) / 2 - (nx * df.t) / 2, (ay + by) / 2 - (ny * df.t) / 2, 0)
          .setRotation({ x: 0, y: 0, z: Math.sin(ang / 2), w: Math.cos(ang / 2) })
          .setRestitution(0.1),
      );
    }
    this.deflectors = [-1, 1].map((s) => ({ x0: s * W, y0: df.topY, x1: s * df.tipX, y1: df.tipY }));

    // 篮子：一个运动学刚体，两个筐沿
    const bk = c.basket;
    this.basketBody = this.world.createRigidBody(R.RigidBodyDesc.kinematicPositionBased().setTranslation(0, bk.y, 0));
    for (const s of [-1, 1]) {
      this.world.createCollider(
        R.ColliderDesc.cylinder(D, bk.rimR)
          .setTranslation(s * bk.halfOpen, 0, 0)
          .setRotation(QX90)
          .setFriction(0)
          .setFrictionCombineRule(R.CoefficientCombineRule.Min)
          .setRestitution(0.3)
          .setRestitutionCombineRule(R.CoefficientCombineRule.Max),
        this.basketBody,
      );
    }
  }

  // ---------- 对外 ----------

  // 排一阵雨：spec = { coins, ball (是否混进球), combo, mega, spawnRate }。返回这阵雨的 id
  rain(spec) {
    const id = this.nextRain++;
    const n = spec.coins;
    const list = [];
    for (let i = 0; i < n; i++) list.push('coin');
    if (spec.ball) list.splice(Math.floor(this.rng() * (n * 0.7)) + Math.floor(n * 0.15), 0, 'ball');
    for (const kind of list) this.queue.push({ rain: id, kind });
    this.rains.set(id, {
      id,
      left: list.length,
      caught: 0,
      total: n,
      ball: spec.ball ? 'pending' : null,
      combo: spec.combo || 0,
      mega: !!spec.mega,
    });
    this.spawnRate = Math.max(this.spawnRate, spec.spawnRate || 9);
    this.events.push({ type: 'rainStart', id, coins: n, ball: !!spec.ball, combo: spec.combo || 0, mega: !!spec.mega });
    return id;
  }

  // 还在撒（队列里还有没撒出来的）
  get spawning() {
    return this.queue.length > 0;
  }

  // 板上还有东西没结算完
  get busy() {
    return this.queue.length > 0 || this.items.length > 0;
  }

  // 第 id 阵雨还有多少没结算
  rainLeft(id) {
    const r = this.rains.get(id);
    return r ? r.left : 0;
  }

  // 玩家操控：只认方向键。input: { left, right }（← → / A D 是否按着）。
  // 松开之后篮子先停在原地，idleAfter 秒没再按才切回自动摆动
  setControl(input, now) {
    const ct = this.control;
    const keys = (input && input.right ? 1 : 0) - (input && input.left ? 1 : 0);
    ct.keys = keys;
    if (keys) {
      ct.mode = 'keys';
      ct.lastT = now;
    } else if (ct.mode === 'keys' && now - ct.lastT > this.cfg.basket.idleAfter) {
      ct.mode = 'auto';
      // 自动摆动的相位从篮子现在的位置接上（保持刚才的运动方向），切回去的时候不会突然掉头
      const k = Math.max(-1, Math.min(1, this.basketX / (this.cfg.basket.range * 0.92)));
      this._autoPhase = this._lastDir < 0 ? Math.PI - Math.asin(k) : Math.asin(k);
    }
  }

  // ---------- 步进 ----------

  step(dt) {
    this.time += dt;
    this.world.timestep = dt;
    this._moveBasket(dt);
    this._spawn(dt);
    this.world.step();
    this._after(dt);
  }

  _moveBasket(dt) {
    const bk = this.cfg.basket;
    const ct = this.control;
    let x = this.basketX;
    if (ct.mode === 'keys') {
      x += ct.keys * bk.keySpeed * dt;
      if (ct.keys) this._lastDir = ct.keys;
    } else {
      // 自动：慢慢左右摆（速度上限 autoSpeed）
      this._autoPhase += (dt * 2 * Math.PI) / bk.autoPeriod;
      const target = bk.range * 0.92 * Math.sin(this._autoPhase);
      const d = target - x;
      const m = bk.autoSpeed * dt;
      x += Math.max(-m, Math.min(m, d));
    }
    x = Math.max(-bk.range, Math.min(bk.range, x));
    this.basketV = (x - this.basketX) / dt;
    this.basketX = x;
    this.basketBody.setNextKinematicTranslation({ x, y: bk.y, z: 0 });
  }

  _spawn(dt) {
    if (!this.queue.length) {
      this._spawnAcc = 0;
      this.spawnRate = 0;
      return;
    }
    this._spawnAcc = Math.min(this._spawnAcc + dt * Math.max(1, this.spawnRate), 3);
    const c = this.cfg;
    let tries = 0;
    while (this._spawnAcc >= 1 && this.queue.length && tries < 6) {
      tries++;
      const q = this.queue[0];
      const r = q.kind === 'ball' ? this.ballR : this.coinSpec.radius;
      const x = (this.rng() * 2 - 1) * (c.spawnHalfW - (r - 0.4));
      const y = c.spawnY;
      if (!this._free(x, y, r)) continue;
      this.queue.shift();
      this._spawnAcc -= 1;
      this._add(q, x, y);
    }
  }

  _free(x, y, r) {
    for (const it of this.items) {
      const d = r + it.r + 0.04;
      if ((it.x - x) ** 2 + (it.y - y) ** 2 < d * d) return false;
    }
    return true;
  }

  _add(q, x, y) {
    const R = this.R;
    const isBall = q.kind === 'ball';
    const bd = R.RigidBodyDesc.dynamic()
      .setTranslation(x, y, 0)
      .setLinvel((this.rng() - 0.5) * 1.6, -1 - this.rng(), 0)
      .setAngvel({ x: 0, y: 0, z: (this.rng() - 0.5) * 6 })
      .setCcdEnabled(true)
      .setLinearDamping(0.02)
      .setAngularDamping(isBall ? 0.5 : 0.35)
      .enabledTranslations(true, true, false)
      .enabledRotations(false, false, true);
    if (!isBall) bd.setRotation(QX90);
    const body = this.world.createRigidBody(bd);
    const shape = isBall
      ? R.ColliderDesc.ball(this.ballR).setDensity(0.6)
      : R.ColliderDesc.cylinder(this.coinSpec.thickness / 2, this.coinSpec.radius);
    this.world.createCollider(
      shape
        .setFriction(0)
        .setFrictionCombineRule(R.CoefficientCombineRule.Max)
        .setRestitution(this.cfg.restitution)
        .setRestitutionCombineRule(R.CoefficientCombineRule.Max),
      body,
    );
    this.items.push({
      id: this.nextId++,
      rain: q.rain,
      kind: q.kind,
      body,
      r: isBall ? this.ballR : this.coinSpec.radius,
      x,
      y,
      py: y,
      angle: 0,
      stuckT: 0,
      born: this.time,
    });
    this.stats.spawned++;
    if (isBall) this.stats.ballsSpawned++;
  }

  _after(dt) {
    const c = this.cfg;
    const bk = c.basket;
    const inner = bk.halfOpen - bk.rimR;
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      const b = it.body;
      const p = b.translation();
      const q = b.rotation();
      // 兜底：雨很密时，刚撒下来的硬币偶尔会被下面的顶得往上蹿，按回顶盖以下（同核心钉板的做法）
      if (p.y > c.height - it.r - 0.01) {
        b.setTranslation({ x: p.x, y: c.height - it.r - 0.03, z: 0 }, true);
        const v = b.linvel();
        if (v.y > 0) b.setLinvel({ x: v.x, y: 0, z: 0 }, true);
        p.y = c.height - it.r - 0.03;
      }
      it.x = p.x;
      it.y = p.y;
      // 绕 z 的转角（硬币先绕 x 转了 90°，再绕世界 z 转：q = qz(θ)·qx(90°)，θ 可以从 q 里直接读出来）
      it.angle = 2 * Math.atan2(q.z + q.y, q.w + q.x);

      let outcome = null;
      // 中心从上往下穿过篮子那条线，并且在两个筐沿之间：接到
      if (it.py > bk.y && p.y <= bk.y && Math.abs(p.x - this.basketX) < inner) outcome = 'caught';
      else if (p.y < -0.8) outcome = 'missed';
      it.py = p.y;

      if (!outcome) {
        // 兜底：卡在钉子 / 筐沿上不动了，轻推一下
        const v = b.linvel();
        if (v.x * v.x + v.y * v.y < 0.04) {
          it.stuckT += dt;
          if (it.stuckT > c.stuckTime) {
            it.stuckT = 0;
            this.stats.nudges++;
            if (globalThis.M5DEBUG) console.log(`[板上卡住] t=${this.time.toFixed(2)} ${it.kind} x=${p.x.toFixed(2)} y=${p.y.toFixed(2)} 篮子=${this.basketX.toFixed(2)} 板上 ${this.items.length}`);
            const m = b.mass();
            b.applyImpulse({ x: (this.rng() - 0.5) * 3 * m, y: 2.0 * m, z: 0 }, true);
          }
        } else {
          it.stuckT = 0;
        }
        // 兜底：在板上待得太久（不应该发生）
        if (this.time - it.born > c.lifeMax) {
          this.stats.forced++;
          outcome = 'missed';
        }
      }
      if (!outcome) continue;

      this.world.removeRigidBody(b);
      this.items[i] = this.items[this.items.length - 1];
      this.items.pop();
      const rain = this.rains.get(it.rain);
      if (outcome === 'caught') {
        if (it.kind === 'ball') {
          this.stats.ballsCaught++;
          if (rain) rain.ball = 'caught';
        } else {
          this.stats.caught++;
          this.caughtSerial++;
          if (rain) rain.caught++;
        }
        this.events.push({ type: 'catch', id: it.rain, kind: it.kind, x: p.x, y: p.y });
      } else {
        if (it.kind === 'ball') {
          if (rain) rain.ball = 'missed';
        } else this.stats.missed++;
        this.events.push({ type: 'miss', id: it.rain, kind: it.kind });
      }
      if (rain) {
        rain.left--;
        if (rain.left <= 0) {
          this.rains.delete(rain.id);
          this.events.push({
            type: 'rainDone',
            id: rain.id,
            caught: rain.caught,
            total: rain.total,
            ball: rain.ball,
            combo: rain.combo,
            mega: rain.mega,
            x: this.basketX,
            y: bk.y,
          });
        }
      }
    }
  }
}
