// 第三关的画面扩展：星轮（竖直大圆盘）、左右发射炮、出币口外的小篮子、盘旋的进球管。
// 只读 sim.ext（machines/m3/sim.js）和星轮（disc.js）的状态，不参与物理。几何来自 disc.layout（和物理共用同一份）。
// 美术只做到「结构清楚、看得懂」：每个坑的颜色 / 奖励画在外圈上，落坑时那一格闪；之后会有专门的美术轮。
import * as THREE from 'three';

const TAU = Math.PI * 2;
const MAX_BALLS = 48;
const Z_AXIS = new THREE.Vector3(0, 0, 1);

// 透明管 / 玻璃：正对着几乎全透，越斜越亮（同 towerView.js）
function glassMaterial(color, a0, a1, power = 2.5) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uA0: { value: a0 }, uA1: { value: a1 }, uPow: { value: power } },
    vertexShader: /* glsl */ `
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalMatrix * normal;
        vV = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uA0;
      uniform float uA1;
      uniform float uPow;
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), uPow);
        gl_FragColor = vec4(uColor * (1.0 + 0.6 * f), mix(uA0, uA1, f));
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
  });
}

// 外圈的贴图：正方形画布上画一个圆环，每个坑一个扇区（底色 + 文字），RingGeometry 的 UV 正好是平面投影。
// 文字的「上」朝向盘心：坑转到最下面时字是正的
function ringTexture(items, Rin, Rout) {
  const S = 1024;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  const k = S / 2 / Rout;
  const c = S / 2;
  const n = items.length;
  const step = TAU / n;
  for (let i = 0; i < n; i++) {
    // 画布 y 向下，所以角度取负
    const a0 = -i * step;
    const a1 = -(i + 1) * step;
    g.beginPath();
    g.arc(c, c, Rout * k, a0, a1, true);
    g.arc(c, c, Rin * k, a1, a0, false);
    g.closePath();
    g.fillStyle = items[i].color || '#888';
    g.fill();
    // 内侧的暗边，看起来像一个坑
    g.lineWidth = 10;
    g.strokeStyle = 'rgba(0,0,0,0.35)';
    g.stroke();
    // 文字
    const am = -(i + 0.5) * step;
    const rm = ((Rin + Rout) / 2) * k;
    g.save();
    g.translate(c + rm * Math.cos(am), c + rm * Math.sin(am));
    g.rotate(am - Math.PI / 2); // 字的「上」朝盘心
    const txt = items[i].text;
    g.font = `bold ${txt.length > 2 ? 34 : 48}px sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineWidth = 7;
    g.strokeStyle = 'rgba(0,0,0,0.7)';
    g.strokeText(txt, 0, 0);
    g.fillStyle = items[i].jackpot ? '#fff6a0' : '#ffffff';
    g.fillText(txt, 0, 0);
    g.restore();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// 盘面背景：深色星空 + 一圈放射纹，中间写名字（半透明，后面的显示器还能透过来一点）
function fieldTexture() {
  const S = 512;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const g = cv.getContext('2d');
  const grd = g.createRadialGradient(S / 2, S / 2, 10, S / 2, S / 2, S / 2);
  grd.addColorStop(0, '#3a1660');
  grd.addColorStop(0.6, '#160a36');
  grd.addColorStop(1, '#05030f');
  g.fillStyle = grd;
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * TAU;
    g.strokeStyle = i % 2 ? 'rgba(255,200,90,0.10)' : 'rgba(120,180,255,0.10)';
    g.lineWidth = 10;
    g.beginPath();
    g.moveTo(S / 2, S / 2);
    g.lineTo(S / 2 + Math.cos(a) * S, S / 2 + Math.sin(a) * S);
    g.stroke();
  }
  let seed = 7;
  const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 160; i++) {
    g.fillStyle = `rgba(255,255,255,${0.2 + r() * 0.6})`;
    g.beginPath();
    g.arc(r() * S, r() * S, 0.6 + r() * 1.6, 0, TAU);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createM3View(ctx) {
  return new M3View(ctx);
}

class M3View {
  constructor({ scene, sim, wheelCfg, mats, view }) {
    this.scene = scene;
    this.sim = sim;
    this.ext = sim.ext;
    this.disc = sim.ext.disc;
    this.cfg = sim.cfg.m3;
    this.wheelCfg = wheelCfg;
    this.mats = mats;
    this.view = view;
    this.time = 0;
    this.flashes = []; // 正在闪的坑 { mesh, t, dur }
    this._m4 = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3();
    this._w = {};
    this._lastPortT = -1;
    this._basketFlash = 0;
    this._gateFlash = 0;

    this._buildDisc();
    this._buildBalls();
    this._buildFeed();
    this._buildLaunchers();
    this._buildBasket();

    const L = this.disc.layout;
    const c = L.center;
    const R = L.Rout + 0.7;
    const h = this.cfg.disc.feed.helix;
    this.framePoints = [
      new THREE.Vector3(-R, c.y, c.z),
      new THREE.Vector3(R, c.y, c.z),
      new THREE.Vector3(0, c.y + R, c.z),
      new THREE.Vector3(h.cx + h.r + 0.4, h.y0, h.cz),
      new THREE.Vector3(h.cx + h.r + 0.4, h.y1, h.cz),
    ];
  }

  // ---------- 星轮 ----------

  _buildDisc() {
    const L = this.disc.layout;
    const c = L.center;
    const dz = L.depth;
    const M = this.mats;
    const root = new THREE.Group();
    root.position.set(c.x, c.y, c.z);
    this.scene.add(root);
    this.root = root;

    // 盘面背板（钉阵那一块）：半透明深色，后面的显示器（结果横幅、老虎机）能透过来
    const field = new THREE.Mesh(
      new THREE.CircleGeometry(L.Rin + 0.05, 96),
      new THREE.MeshBasicMaterial({ map: fieldTexture(), transparent: true, opacity: 0.72, depthWrite: false, toneMapped: false }),
    );
    field.position.z = -dz - 0.02;
    field.renderOrder = 1;
    root.add(field);

    // 外圈（会转）
    const ring = new THREE.Group();
    root.add(ring);
    this.ring = ring;
    const ringGeo = new THREE.RingGeometry(L.Rin, L.Rout, 128, 1);
    this.ringMatN = new THREE.MeshBasicMaterial({ map: ringTexture(this.wheelCfg.normal, L.Rin, L.Rout), toneMapped: false, transparent: true });
    this.ringMatS = new THREE.MeshBasicMaterial({
      map: ringTexture(this.wheelCfg.super, L.Rin, L.Rout),
      toneMapped: false,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const back = new THREE.Mesh(ringGeo, this.ringMatN);
    back.position.z = -dz;
    const backS = new THREE.Mesh(ringGeo, this.ringMatS);
    backS.position.z = -dz + 0.005;
    backS.renderOrder = 2;
    ring.add(back, backS);
    // 坑壁
    const n = L.pockets;
    const divGeo = new THREE.BoxGeometry(L.Rout - L.Rin, L.dividerT, dz * 2);
    const divs = new THREE.InstancedMesh(divGeo, M.chrome, n);
    const tipGeo = new THREE.CylinderGeometry(L.dividerT / 2, L.dividerT / 2, dz * 2, 10);
    tipGeo.rotateX(Math.PI / 2);
    const tips = new THREE.InstancedMesh(tipGeo, M.gold, n);
    for (let k = 0; k < n; k++) {
      const a = k * L.step;
      const rm = (L.Rin + L.Rout) / 2;
      this._q.setFromAxisAngle(Z_AXIS, a);
      divs.setMatrixAt(k, this._m4.compose(this._p.set(rm * Math.cos(a), rm * Math.sin(a), 0), this._q, this._s.set(1, 1, 1)));
      tips.setMatrixAt(k, this._m4.makeTranslation(L.Rin * Math.cos(a), L.Rin * Math.sin(a), 0));
    }
    ring.add(divs, tips);
    // 坑底的外沿（一圈白色的边）
    const rimGeo = new THREE.CylinderGeometry(L.Rout + 0.03, L.Rout + 0.03, dz * 2, 128, 1, true);
    rimGeo.rotateX(Math.PI / 2);
    const rim = new THREE.Mesh(rimGeo, new THREE.MeshStandardMaterial({ color: 0xf4eef6, roughness: 0.4, metalness: 0.1, side: THREE.DoubleSide }));
    ring.add(rim);

    // 落坑高亮：每个坑一块扇形，平时藏着
    this.flashMeshes = [];
    for (let k = 0; k < n; k++) {
      const m = new THREE.Mesh(
        new THREE.RingGeometry(L.Rin, L.Rout, 12, 1, k * L.step, L.step),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
      );
      m.position.z = dz - 0.02;
      m.renderOrder = 7;
      m.visible = false;
      ring.add(m);
      this.flashMeshes.push(m);
    }

    // 外面一圈不转的灯环（白色塑料 + 一圈跑马灯）
    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(L.Rout + 0.38, 0.3, 14, 128),
      new THREE.MeshStandardMaterial({ color: 0xf6e6f0, roughness: 0.45, metalness: 0.05 }),
    );
    root.add(halo);
    const nb = 56;
    this.bulbs = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.1, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
      nb,
    );
    for (let i = 0; i < nb; i++) {
      const a = (i / nb) * TAU;
      this.bulbs.setMatrixAt(i, this._m4.makeTranslation((L.Rout + 0.38) * Math.cos(a), (L.Rout + 0.38) * Math.sin(a), 0.27));
      this.bulbs.setColorAt(i, new THREE.Color(1, 1, 1));
    }
    root.add(this.bulbs);
    this._bulbC = new THREE.Color();

    // 钉子
    const pegGeo = new THREE.CylinderGeometry(1, 1, dz * 2, 12);
    pegGeo.rotateX(Math.PI / 2);
    const pegs = new THREE.InstancedMesh(pegGeo, M.chrome, L.pegs.length);
    const capGeo = new THREE.SphereGeometry(1, 12, 8);
    const caps = new THREE.InstancedMesh(capGeo, new THREE.MeshStandardMaterial({ color: 0xfff4e0, roughness: 0.35 }), L.pegs.length);
    L.pegs.forEach((p, i) => {
      pegs.setMatrixAt(i, this._m4.compose(this._p.set(p.x, p.y, 0), this._q.identity(), this._s.set(p.r, p.r, 1)));
      caps.setMatrixAt(i, this._m4.compose(this._p.set(p.x, p.y, dz - 0.04), this._q.identity(), this._s.set(p.r * 1.9, p.r * 1.9, p.r * 1.2)));
    });
    root.add(pegs, caps);

    // 两个小转盘：3 片扇形叶片，叶片之间的 V 形缺口就是凹口
    const spinColors = [0x2aa8ff, 0x37d07a];
    this.spinners = L.spinners.map((s, i) => {
      const grp = new THREE.Group();
      grp.position.set(s.x, s.y, 0);
      const mat = new THREE.MeshStandardMaterial({ color: spinColors[i % 2], roughness: 0.35, metalness: 0.3 });
      for (const pts of s.lobes) {
        const sh = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
        const g = new THREE.ExtrudeGeometry(sh, { depth: dz * 2, bevelEnabled: false });
        g.translate(0, 0, -dz);
        grp.add(new THREE.Mesh(g, mat));
      }
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, dz * 2 + 0.06, 16), M.gold);
      hub.rotation.x = Math.PI / 2;
      grp.add(hub);
      // 叶片上画一条白边，转起来看得清
      for (const pts of s.lobes) {
        const line = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(pts.slice(1).map(([x, y]) => new THREE.Vector3(x * 0.97, y * 0.97, dz + 0.01))),
          new THREE.LineBasicMaterial({ color: 0xffffff }),
        );
        grp.add(line);
      }
      root.add(grp);
      return grp;
    });

    // 前玻璃
    const glass = new THREE.Mesh(new THREE.CircleGeometry(L.Rout + 0.1, 96), glassMaterial(0xcfe6ff, 0.05, 0.25));
    glass.position.z = dz + 0.03;
    glass.renderOrder = 8;
    root.add(glass);
  }

  // ---------- 球 ----------

  _buildBalls() {
    const r = this.disc.layout.ballR;
    const geo = new THREE.SphereGeometry(r, 20, 14);
    const silver = new THREE.MeshStandardMaterial({ color: 0xe8eef6, roughness: 0.12, metalness: 1.0 });
    const gold = new THREE.MeshStandardMaterial({ color: 0xffc23a, roughness: 0.18, metalness: 1.0, emissive: 0x803000, emissiveIntensity: 0.6 });
    this.silver = new THREE.InstancedMesh(geo, silver, MAX_BALLS);
    this.gold = new THREE.InstancedMesh(geo, gold, MAX_BALLS);
    for (const m of [this.silver, this.gold]) {
      m.count = 0;
      m.frustumCulled = false;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.scene.add(m);
    }
  }

  // ---------- 进球管 ----------

  _buildFeed() {
    const L = this.disc.layout;
    const pts = L.path.points.map((p) => new THREE.Vector3(p.x, p.y, p.z));
    const curve = new THREE.CatmullRomCurve3(pts);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 400, L.ballR + 0.09, 14, false), glassMaterial(0x9fe8ff, 0.06, 0.55));
    tube.renderOrder = 5;
    this.scene.add(tube);
    // 闸门：一圈灯
    const gp = L.path.at(L.gateS);
    this.gate = new THREE.Mesh(
      new THREE.TorusGeometry(L.ballR + 0.13, 0.06, 8, 24),
      new THREE.MeshBasicMaterial({ color: 0xff3020, toneMapped: false }),
    );
    this.gate.position.set(gp.x, gp.y, gp.z);
    this.gate.quaternion.setFromUnitVectors(Z_AXIS, new THREE.Vector3(gp.tx, gp.ty, gp.tz));
    this.scene.add(this.gate);
    // 储球斗：管子起点的玻璃筒，里面堆着几个摆设的银球
    const p0 = L.path.points[0];
    const hop = new THREE.Group();
    hop.position.set(p0.x, p0.y - 0.6, p0.z);
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.55, 1.4, 24, 1, true), glassMaterial(0x9fe8ff, 0.08, 0.6));
    hop.add(cup);
    const deco = new THREE.InstancedMesh(new THREE.SphereGeometry(L.ballR, 14, 10), new THREE.MeshStandardMaterial({ color: 0xe8eef6, roughness: 0.12, metalness: 1 }), 7);
    for (let i = 0; i < 7; i++) {
      const a = i * 2.1;
      deco.setMatrixAt(i, this._m4.makeTranslation(Math.cos(a) * (i ? 0.4 : 0), -0.4 + (i > 3 ? 0.45 : 0), Math.sin(a) * (i ? 0.4 : 0)));
    }
    hop.add(deco);
    this.scene.add(hop);
  }

  // ---------- 左右发射炮 ----------

  _buildLaunchers() {
    const lc = this.cfg.launch;
    const M = this.mats;
    this.cannons = [-1, 1].map((s) => {
      const grp = new THREE.Group();
      const from = new THREE.Vector3(s * 6.8, lc.portY + 1.0, lc.portZ);
      const to = new THREE.Vector3(s * (lc.portX + 0.15), lc.portY, lc.portZ);
      const dir = to.clone().sub(from);
      const len = dir.length();
      const barrel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.52, 0.62, len, 24, 1, true),
        new THREE.MeshStandardMaterial({ color: s < 0 ? 0x2a8cff : 0xff3f9a, roughness: 0.3, metalness: 0.6, side: THREE.DoubleSide }),
      );
      barrel.position.copy(from).add(to).multiplyScalar(0.5);
      barrel.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
      const muzzle = new THREE.Mesh(
        new THREE.TorusGeometry(0.55, 0.08, 10, 28),
        new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }),
      );
      muzzle.position.copy(to);
      muzzle.quaternion.setFromUnitVectors(Z_AXIS, dir.clone().normalize());
      const back = new THREE.Mesh(new THREE.SphereGeometry(0.75, 20, 14), M.chrome);
      back.position.copy(from);
      grp.add(barrel, muzzle, back);
      this.scene.add(grp);
      return { side: s, muzzle, flash: 0 };
    });
  }

  // ---------- 小篮子 ----------

  _buildBasket() {
    const bk = this.cfg.basket;
    const M = this.mats;
    const h = 0.55;
    const r0 = bk.halfOpen + 0.06;
    const grp = new THREE.Group();
    const cup = new THREE.Mesh(
      new THREE.CylinderGeometry(r0, r0 * 0.7, h, 28, 1, true),
      new THREE.MeshStandardMaterial({ color: 0xffd23a, roughness: 0.3, metalness: 0.8, side: THREE.DoubleSide }),
    );
    cup.position.y = -h / 2;
    const lip = new THREE.Mesh(new THREE.TorusGeometry(r0, 0.05, 8, 32), new THREE.MeshBasicMaterial({ color: 0xfff2a0, toneMapped: false }));
    lip.rotation.x = Math.PI / 2;
    this.basketLip = lip;
    const bottom = new THREE.Mesh(new THREE.CircleGeometry(r0 * 0.7, 24), M.dark);
    bottom.rotation.x = -Math.PI / 2;
    bottom.position.y = -h;
    grp.add(cup, lip, bottom);
    this.scene.add(grp);
    this.basket = grp;
    // 横杆（篮子挂在下面滑）
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, (bk.amp + r0 + 0.6) * 2, 10), M.chrome);
    rail.rotation.z = Math.PI / 2;
    rail.position.set(0, bk.y - h - 0.08, bk.z);
    this.scene.add(rail);
  }

  // ---------- 事件 ----------

  onEvent(e) {
    if (e.type === 'result' && e.index >= 0) {
      const mode = e.mode;
      const seg = e.seg;
      const m = this.flashMeshes[e.index];
      m.visible = true;
      m.material.color.set(seg.jackpot || mode === 'super' ? 0xfff0a0 : 0xffffff);
      this.flashes.push({ mesh: m, t: 0, dur: 1.4 });
      if (e.x !== undefined) this.view.burst(e.x, e.y, e.z + 0.5, seg.jackpot ? 40 : 18, seg.jackpot || mode === 'super' ? 0xffd040 : 0xffffff, seg.jackpot ? 6 : 3.5);
    } else if (e.type === 'basket') {
      this._basketFlash = 1;
      const b = this.ext.basket;
      this.view.burst(b.x, b.y + 0.2, b.z, 16, 0xfff080, 3);
    } else if (e.type === 'spinStart') {
      this._gateFlash = 1;
    } else if (e.type === 'wheelMode' && e.mode === 'super') {
      const c = this.disc.layout.center;
      this.view.burst(c.x, c.y + this.disc.layout.Rin, c.z + 0.6, 60, 0xffd040, 7);
    }
  }

  // ---------- 每帧 ----------

  update(dt, rules) {
    this.time += dt;
    const t = this.time;
    const disc = this.disc;
    const L = disc.layout;
    const sb = (rules && rules.superBlend) || 0;

    this.ring.rotation.z = disc.ringAngle;
    this.spinners.forEach((g, i) => (g.rotation.z = disc.spinAngles[i]));
    this.ringMatS.opacity = sb;

    // 跑马灯：普通时彩色慢慢流，流星雨时全金、快闪
    const nb = this.bulbs.count;
    const speed = 6 + 18 * sb;
    for (let i = 0; i < nb; i++) {
      const ph = (i - t * speed) / nb;
      const on = Math.floor(i + t * speed) % 4 === 0;
      const hue = (ph * 2 + 1) % 1;
      this._bulbC.setHSL(hue, 0.9 * (1 - sb), on ? 0.75 : 0.3);
      if (sb > 0) this._bulbC.lerp(new THREE.Color(on ? 0xffe070 : 0x553300), sb);
      this.bulbs.setColorAt(i, this._bulbC);
    }
    this.bulbs.instanceColor.needsUpdate = true;

    // 落坑高亮
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      f.t += dt;
      if (f.t >= f.dur) {
        f.mesh.visible = false;
        this.flashes.splice(i, 1);
      } else {
        f.mesh.material.opacity = (1 - f.t / f.dur) * (0.35 + 0.3 * Math.sin(f.t * 20));
      }
    }

    // 球
    const w = this._w;
    let ns = 0;
    let ng = 0;
    for (const b of disc.balls) {
      if (b.state === 'tube' && b.s < 0) continue; // 还在储球斗里
      disc.worldPos(b, w);
      const sc = b.state === 'drain' ? Math.max(0.01, 1 - b.sink) : 1;
      this._q.setFromAxisAngle(Z_AXIS, -b.roll);
      this._m4.compose(this._p.set(w.x, w.y, w.z), this._q, this._s.set(sc, sc, sc));
      if (b.kind === 'gold') {
        if (ng < MAX_BALLS) this.gold.setMatrixAt(ng++, this._m4);
      } else if (ns < MAX_BALLS) this.silver.setMatrixAt(ns++, this._m4);
    }
    this.silver.count = ns;
    this.gold.count = ng;
    this.silver.instanceMatrix.needsUpdate = true;
    this.gold.instanceMatrix.needsUpdate = true;

    // 闸门：有球在等就红，刚放行就绿
    this._gateFlash = Math.max(0, this._gateFlash - dt * 1.5);
    const waiting = disc.pending > 0;
    this.gate.material.color.setRGB(
      this._gateFlash > 0 ? 0.3 : waiting ? 1 : 0.4,
      this._gateFlash > 0 ? 1 : waiting ? 0.2 : 0.3,
      this._gateFlash > 0 ? 0.4 : 0.1,
    );

    // 炮：下一炮打哪边，那门炮口亮；开炮时闪一下并喷火花
    const lp = this.ext.lastPort;
    if (lp && lp.t !== this._lastPortT) {
      this._lastPortT = lp.t;
      const cn = this.cannons.find((c) => c.side === lp.side);
      if (cn) cn.flash = 1;
    }
    for (const cn of this.cannons) {
      cn.flash = Math.max(0, cn.flash - dt * 4);
      const next = this.ext.side === cn.side ? 1 : 0.25;
      const v = Math.min(1, next + cn.flash);
      cn.muzzle.material.color.setRGB(v, v * (0.85 + 0.15 * cn.flash), v * (0.6 + 0.4 * (1 - cn.flash)));
      cn.muzzle.scale.setScalar(1 + 0.25 * cn.flash);
    }

    // 篮子
    const b = this.ext.basket;
    this.basket.position.set(b.x, b.y, b.z);
    this._basketFlash = Math.max(0, this._basketFlash - dt * 2);
    const bf = this._basketFlash;
    this.basketLip.material.color.setRGB(1, 0.9 + 0.1 * bf, 0.55 + 0.45 * bf);
    this.basket.scale.setScalar(1 + 0.2 * bf);
  }
}
