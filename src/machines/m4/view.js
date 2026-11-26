// 第四关「横推轮盘机」的画面扩展（入口 levels/level4.entry.js 的 view）。只读 sim.ext / rules 的状态，不参与物理。
// 几何全部来自物理那边（sim.ext 的侧台 / 滑道 / 送球管，wheel.layout 的轮盘剖面），看到的和算的一致。
//
// 画了这些（相机在机器右侧 +x 往左看，画面左 = +z，画面右 = −z，远处 = −x）：
//   机身      远侧（−x）一面「右高左低」的高背板：左边低（贴着出币口），往右斜着升高，右半截是挂轮盘的塔；
//             塔下面一块底座，轮盘靠一根粗横臂挂在塔上；背板上沿一条霓虹灯带。近侧的墙由核心画成透明亚克力（level4.js 的 look）
//   投币口    推板上方横跨机器纵深的一根横梁 + 沿它来回扫的喷嘴（出币时喷嘴口的灯闪一下）
//   小篮圈    出币口外面固定的金色小篮圈，进筐时闪一下
//   送球管    从篮圈底下出发、沿出币槽底下往远侧走、贴着高背板爬上去、从机器上方绕到轮盘的透明管子，管口有闸门灯
//   巨型轮盘  挂在塔上、斜着朝向镜头的赌场轮盘：碗、外圈轨道、菱形挡块、转子（37 个红黑绿格子 + 数字 +
//             隔片 + 转塔）、玻璃盖板、一圈超级阶段的发射口；盘上的钢珠、落格高亮
//   牌子      背板塔顶的招牌、背板左半截的奖励说明牌、轮盘前下方押注台上的押注牌
import * as THREE from 'three';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';

const TAU = Math.PI * 2;
const MAX_BALLS = 24;
const FLASH_SLOTS = 6;

// 远侧高背板的形状（世界坐标）：x0 ~ x1 是板厚（正面 x1 朝着镜头），profile 是侧面轮廓 [z, y]，
// 左边（+z）低、往右斜着升高，过了 towerZ 就是挂轮盘的塔（高 towerY）；底座从板子往镜头方向伸到 baseX1
const BODY = {
  x0: -8.7,
  x1: -8.05,
  y0: -3.5,
  towerZ: -6.0,
  towerY: 10.6,
  profile: [
    [7.3, -3.5],
    [7.3, 4.0],
    [4.6, 6.0],
    [-4.6, 8.4],
    [-6.0, 10.6],
    [-19.8, 10.6],
    [-19.8, -3.5],
  ],
  housing: { x1: 5.5, y1: 2.6, z0: -8.9, z1: -4.75 },
  baseX1: 5.2,
  baseY1: -2.4,
  baseZ0: -19.8,
  baseZ1: -7.4,
};

const C_RED = '#d2202a';
const C_BLACK = '#15161c';
const C_GREEN = '#0d9a4a';

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function texture(c) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// 一圈 37 格的贴图（给 LatheGeometry 用：u 沿圆周，v 沿剖面从里到外）。
// three 的 LatheGeometry 里 phi 处的点是 (r·sin φ, r·cos φ)，所以盘上方位角 a（从 +x 往 +z 量）对应 u = (π/2 − a) / 2π
function ringTexture(segs, { w = 4096, h = 256, numbers = true, font = 120, numY = 0.5, rot = false } = {}) {
  const c = canvas(w, h);
  const x = c.getContext('2d');
  const n = segs.length;
  const cw = w / n;
  for (let k = 0; k < n; k++) {
    const s = segs[k];
    let u = (0.25 - k / n) % 1;
    if (u < 0) u += 1;
    for (const off of [-w, 0, w]) {
      const cx = u * w + off;
      if (cx < -cw || cx > w + cw) continue;
      x.fillStyle = s.color === 'red' ? C_RED : s.color === 'green' ? C_GREEN : C_BLACK;
      x.fillRect(cx - cw / 2, 0, cw + 1, h);
      // 格子之间的金线
      x.fillStyle = '#e8c060';
      x.fillRect(cx - cw / 2, 0, 3, h);
      if (numbers) {
        x.save();
        x.translate(cx, h * (1 - numY));
        if (rot) x.rotate(Math.PI);
        x.scale(-1, 1); // 贴图在 lathe 上是镜像的，字要反着写
        x.fillStyle = '#fff6dc';
        x.font = `bold ${font}px "Helvetica Neue", Arial, sans-serif`;
        x.textAlign = 'center';
        x.textBaseline = 'middle';
        const txt = String(s.num);
        const sc = Math.min(1, (cw * 0.92) / x.measureText(txt).width);
        x.scale(sc, 1);
        x.fillText(txt, 0, 0);
        x.restore();
      }
    }
  }
  return texture(c);
}

// 文字牌（canvas → 平面）
function textPlate(w, h, draw) {
  const c = canvas(w, h);
  const ctx = c.getContext('2d');
  draw(ctx, w, h);
  const t = texture(c);
  return { canvas: c, ctx, tex: t, redraw: (fn) => { ctx.clearRect(0, 0, w, h); fn(ctx, w, h); t.needsUpdate = true; } };
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export class M4View {
  constructor({ scene, sim, cfg, wheelCfg, mats, view }) {
    this.scene = scene;
    this.sim = sim;
    this.ext = sim.ext;
    this.cfg = cfg;
    this.wheelCfg = wheelCfg;
    this.M = mats;
    this.view = view;
    this.time = 0;
    this.basketFlash = 0;
    this.framePoints = [];
    this._v = new THREE.Vector3();
    this._m4 = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._s = new THREE.Vector3(1, 1, 1);

    this.lit = (color) => new THREE.MeshBasicMaterial({ color, toneMapped: false });
    this._buildBody();
    this._buildInlet();
    this._buildBasket();
    this._buildTube();
    this._buildWheel();
    this._buildSigns();
    this._buildBalls();
  }

  // ---------- 异形机身：远侧的高背板 + 挂轮盘的塔 + 底座 ----------

  _buildBody() {
    const M = this.M;
    const fr = this.ext.frame;
    const B = BODY;
    // 背板的侧面轮廓（世界的 z, y）：左边（+z，出币口那头）低，往右斜着升高，右半截是塔
    const prof = B.profile;
    const sh = new THREE.Shape();
    // Shape 的 x = −z（geometry.rotateY(π/2) 之后 shape 的 x 正好转到世界 −z，拉伸方向转到世界 +x）
    prof.forEach(([z, y], i) => (i ? sh.lineTo(-z, y) : sh.moveTo(-z, y)));
    sh.closePath();
    const geo = new THREE.ExtrudeGeometry(sh, { depth: B.x1 - B.x0, bevelEnabled: false });
    geo.rotateY(Math.PI / 2);
    this.bodyMat = new THREE.MeshStandardMaterial({ color: 0x241338, roughness: 0.5, metalness: 0.45 });
    const board = new THREE.Mesh(geo, this.bodyMat);
    board.position.x = B.x0;
    board.castShadow = true;
    board.receiveShadow = true;
    this.scene.add(board);
    // 背板上沿的霓虹灯带（跟着核心的左侧灯带一起变色）
    const top = prof.filter(([, y]) => y > B.y0 + 0.1).map(([z, y]) => new THREE.Vector3(B.x1 + 0.04, y - 0.12, z));
    const path = new THREE.CurvePath();
    for (let i = 0; i + 1 < top.length; i++) path.add(new THREE.LineCurve3(top[i], top[i + 1]));
    const neon = new THREE.Mesh(new THREE.TubeGeometry(path, 120, 0.07, 8, false), M.ledL);
    this.scene.add(neon);
    // 背板正面一道竖着的分隔灯条（左边是机器、右边是塔）
    const sep = new THREE.Mesh(new THREE.BoxGeometry(0.06, B.towerY - B.y0 - 1.4, 0.1), M.ledR);
    sep.position.set(B.x1 + 0.03, (B.towerY + B.y0) / 2 - 0.7, B.towerZ - 0.3);
    this.scene.add(sep);

    // 塔下面的底座：从背板一直伸到轮盘前下方（押注台立在它上面）
    const base = new THREE.Mesh(new THREE.BoxGeometry(B.baseX1 - B.x0, B.baseY1 - B.y0, B.baseZ1 - B.baseZ0), this.bodyMat);
    base.position.set((B.x0 + B.baseX1) / 2, (B.y0 + B.baseY1) / 2, (B.baseZ0 + B.baseZ1) / 2);
    base.receiveShadow = true;
    this.scene.add(base);
    const baseLed = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, B.baseZ1 - B.baseZ0 - 0.2), M.ledR);
    baseLed.position.set(B.baseX1 + 0.02, B.baseY1 - 0.1, (B.baseZ0 + B.baseZ1) / 2);
    this.scene.add(baseLed);

    // 推板的电机箱：推板的后半截在背板后面伸出来，侧着看会露出来，用一个箱子罩住（左边贴着背板那截墙）
    const H = B.housing;
    const housing = new THREE.Mesh(new THREE.BoxGeometry(H.x1 - B.x0, H.y1 - B.y0, H.z1 - H.z0), this.bodyMat);
    housing.position.set((B.x0 + H.x1) / 2, (B.y0 + H.y1) / 2, (H.z0 + H.z1) / 2);
    housing.castShadow = true;
    housing.receiveShadow = true;
    this.scene.add(housing);
    const hLed = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, H.z1 - H.z0 - 0.2), M.ledL);
    hLed.position.set(H.x1 + 0.02, H.y1 - 0.12, (H.z0 + H.z1) / 2);
    this.scene.add(hLed);

    // 挂轮盘的横臂：从塔上水平伸出来，接到轮盘背面的中心
    const back = fr.toWorld({ x: 0, y: -0.9, z: 0 });
    const armLen = back.x - B.x1 + 0.3;
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.7, armLen, 24), M.chrome);
    arm.rotation.z = Math.PI / 2;
    arm.position.set(B.x1 + armLen / 2 - 0.15, back.y, back.z);
    arm.castShadow = true;
    this.scene.add(arm);
    const flange = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 0.2, 32), M.gold);
    flange.rotation.z = Math.PI / 2;
    flange.position.set(B.x1 + 0.1, back.y, back.z);
    this.scene.add(flange);

    // 轮盘前面的补光
    const lamp = new THREE.PointLight(0xfff0dc, 30, 22, 1.4);
    const lp = fr.toWorld({ x: 0, y: 7, z: 2 });
    lamp.position.set(lp.x, lp.y, lp.z);
    this.scene.add(lamp);

    // 取景：背板的轮廓
    for (const [z, y] of prof) this.framePoints.push(new THREE.Vector3(B.x1, Math.max(-2.5, y), z));
    this.framePoints.push(new THREE.Vector3(B.baseX1, -2.5, B.baseZ0), new THREE.Vector3(B.baseX1, -2.5, B.baseZ1));
  }

  // ---------- 投币口：横梁 + 来回扫的喷嘴 ----------

  _buildInlet() {
    const M = this.M;
    const n = this.cfg.inlet;
    const beamY = n.y + 0.75;
    const x0 = BODY.x1;
    const x1 = this.cfg.geo.halfW + this.cfg.geo.sideT + 0.3;
    const beam = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 0.18, 0.3), M.chrome);
    beam.position.set((x0 + x1) / 2, beamY, n.z);
    beam.castShadow = true;
    this.scene.add(beam);
    // 近侧的一根立柱（落在亚克力侧墙顶上）
    const sideH = this.cfg.geo.sideH;
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.2, beamY - sideH, 0.2), M.chrome);
    post.position.set(x1 - 0.2, (beamY + sideH) / 2, n.z);
    this.scene.add(post);
    // 喷嘴：挂在横梁下面的金色漏斗 + 口上一圈灯
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.46, 0.55, 24), M.gold);
    body.position.y = beamY - n.y - 0.35;
    const carriage = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.22, 0.5), M.wall);
    carriage.position.y = beamY - n.y;
    this.nozzleMat = this.lit(0xffc23a);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.05, 8, 24), this.nozzleMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = beamY - n.y - 0.63;
    g.add(body, carriage, ring);
    g.position.set(this.ext.nozzleX, n.y, n.z);
    this.nozzle = g;
    this.scene.add(g);
    this.nozzleFlash = 0;
  }

  // ---------- 小篮圈（固定在出币口外面） ----------

  _buildBasket() {
    const bk = this.cfg.basket;
    this.basketMat = new THREE.MeshStandardMaterial({ color: 0xffc94a, roughness: 0.25, metalness: 1, emissive: 0x000000 });
    const g = new THREE.Group();
    const hoop = new THREE.Mesh(new THREE.TorusGeometry(bk.halfW, 0.09, 10, 40), this.basketMat);
    hoop.rotation.x = Math.PI / 2;
    g.add(hoop);
    // 篮网：上宽下窄的一圈细线
    const net = new THREE.Mesh(
      new THREE.CylinderGeometry(bk.halfW, bk.halfW * 0.55, 0.45, 20, 3, true),
      new THREE.MeshBasicMaterial({ color: 0xfff2c0, wireframe: true, transparent: true, opacity: 0.55 }),
    );
    net.position.y = -0.22;
    g.add(net);
    this.basketGlow = new THREE.Mesh(
      new THREE.CircleGeometry(bk.halfW * 0.95, 32),
      new THREE.MeshBasicMaterial({ color: 0xffd060, transparent: true, opacity: 0, toneMapped: false, depthWrite: false }),
    );
    this.basketGlow.rotation.x = -Math.PI / 2;
    g.add(this.basketGlow);
    g.position.set(bk.x, bk.y, bk.z);
    this.scene.add(g);
  }

  // ---------- 送球管 ----------

  _buildTube() {
    const t = this.ext.tube;
    const pts = t.points.map((p) => new THREE.Vector3(p.x, p.y, p.z));
    const curve = new THREE.CatmullRomCurve3(pts);
    const r = this.ext.wheel.layout.ballR + 0.08;
    const glass = new THREE.MeshPhysicalMaterial({
      color: 0xbfe6ff,
      transparent: true,
      opacity: 0.22,
      roughness: 0.05,
      metalness: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 320, r, 14, false), glass);
    tube.renderOrder = 6;
    this.scene.add(tube);
    // 管上的一圈圈金环（看得出管子的走向）
    const ringGeo = new THREE.TorusGeometry(r + 0.02, 0.025, 6, 20);
    const n = 40;
    const rings = new THREE.InstancedMesh(ringGeo, this.M.gold, n);
    const up = new THREE.Vector3(0, 0, 1);
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n;
      const p = curve.getPointAt(u);
      const tg = curve.getTangentAt(u);
      this._q.setFromUnitVectors(up, tg);
      this._m4.compose(p, this._q, this._s);
      rings.setMatrixAt(i, this._m4);
    }
    this.scene.add(rings);
    // 闸门灯（管口往回一点）
    const gu = Math.max(0, 1 - this.cfg.wheel.tube.gateBack / curve.getLength());
    this.gateMat = this.lit(0xff3020);
    const gate = new THREE.Mesh(new THREE.TorusGeometry(r + 0.06, 0.06, 8, 24), this.gateMat);
    gate.quaternion.setFromUnitVectors(up, curve.getTangentAt(gu));
    gate.position.copy(curve.getPointAt(gu));
    this.scene.add(gate);
    for (let i = 0; i < pts.length; i += 6) this.framePoints.push(new THREE.Vector3(pts[i].x, Math.max(-2.5, pts[i].y), pts[i].z));
  }

  // ---------- 巨型轮盘 ----------

  _buildWheel() {
    const W = this.ext.wheel.layout;
    const wc = this.cfg.wheel;
    const fr = this.ext.frame;
    const M = this.M;
    const segs = this.wheelCfg.normal;
    const g = new THREE.Group();
    g.position.set(fr.x, fr.y, fr.z);
    g.rotation.set(fr.tilt, fr.yaw, 0, 'YXZ'); // 先绕 x 斜立 tilt、再绕 y 转 yaw，和 geom.js 的 makeFrame 一致
    this.wheelGroup = g;
    this.scene.add(g);
    const V2 = (r, y) => new THREE.Vector2(r, y);

    // 碗：斜坡（深色木纹感）+ 外圈轨道（镀铬）+ 外沿直壁
    const bp = W.bowlProfile;
    const wood = new THREE.MeshStandardMaterial({ color: 0x5a2a14, roughness: 0.45, metalness: 0.15, side: THREE.DoubleSide });
    const apron = new THREE.Mesh(new THREE.LatheGeometry([V2(bp[1][0], bp[1][1]), V2(bp[2][0], bp[2][1])], 160), wood);
    const trackMat = new THREE.MeshStandardMaterial({ color: 0xd8dde6, roughness: 0.2, metalness: 0.9, side: THREE.DoubleSide });
    const track = new THREE.Mesh(new THREE.LatheGeometry([V2(bp[2][0], bp[2][1]), V2(bp[3][0], bp[3][1])], 160), trackMat);
    const wall = new THREE.Mesh(
      new THREE.LatheGeometry([V2(bp[3][0], bp[3][1]), V2(bp[4][0], bp[4][1])], 160),
      new THREE.MeshStandardMaterial({ color: 0x3a1a0c, roughness: 0.5, metalness: 0.2, side: THREE.DoubleSide }),
    );
    // 外壳：碗的背面（从外沿往下包到盘底）
    const shell = new THREE.Mesh(
      new THREE.LatheGeometry([V2(0.5, -0.9), V2(W.outerR - 0.4, -0.7), V2(W.outerR + 0.25, 0.1), V2(W.outerR + 0.25, W.lidY + 0.05)], 160),
      new THREE.MeshStandardMaterial({ color: 0x2a1208, roughness: 0.4, metalness: 0.3, side: THREE.DoubleSide }),
    );
    g.add(apron, track, wall, shell);
    // 外沿顶上的金圈 + 一圈跑马灯
    const rim = new THREE.Mesh(new THREE.TorusGeometry(W.outerR + 0.12, 0.12, 12, 160), M.gold);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = W.lidY + 0.05;
    g.add(rim);
    const NB = 48;
    const bulbGeo = new THREE.SphereGeometry(0.09, 10, 8);
    this.rimBulbMats = [this.lit(0xffffff), this.lit(0xffffff)];
    for (let k = 0; k < 2; k++) {
      const inst = new THREE.InstancedMesh(bulbGeo, this.rimBulbMats[k], NB / 2);
      for (let i = 0; i < NB / 2; i++) {
        const a = ((i * 2 + k) / NB) * TAU;
        this._m4.makeTranslation((W.outerR + 0.12) * Math.cos(a), W.lidY + 0.2, (W.outerR + 0.12) * Math.sin(a));
        inst.setMatrixAt(i, this._m4);
      }
      g.add(inst);
    }
    // 底下一圈发光的「反重力」光环：整张轮盘没有支架，悬在空中
    this.haloMat = new THREE.MeshBasicMaterial({ color: 0x40e0ff, transparent: true, opacity: 0.35, toneMapped: false, depthWrite: false, side: THREE.DoubleSide });
    const halo = new THREE.Mesh(new THREE.RingGeometry(W.outerR - 0.8, W.outerR + 0.6, 96), this.haloMat);
    halo.rotation.x = -Math.PI / 2;
    halo.position.y = -1.3;
    g.add(halo);

    // 菱形挡块
    for (const d of W.diamonds) {
      const pts = [];
      for (let i = 0; i < d.points.length; i += 3) pts.push(new THREE.Vector3(d.points[i], d.points[i + 1], d.points[i + 2]));
      const m = new THREE.Mesh(new ConvexGeometry(pts), M.gold);
      g.add(m);
    }

    // 转子
    const rotor = new THREE.Group();
    this.rotor = rotor;
    g.add(rotor);
    const ro = W.rotor;
    const prof = ro.profile;
    // 格子底：带红黑绿格子和数字的贴图（剖面从内壁脚到外沿）
    const pocketProf = prof.slice(2, 7).map(([r, y]) => V2(r, y));
    this.pocketMat = new THREE.MeshStandardMaterial({ map: ringTexture(segs, { font: 70, numY: 0.82 }), roughness: 0.35, metalness: 0.2, side: THREE.DoubleSide });
    rotor.add(new THREE.Mesh(new THREE.LatheGeometry(pocketProf, 37 * 6), this.pocketMat));
    // 转塔（镀铬锥）+ 塔上一圈大号数字环
    const turretMat = new THREE.MeshStandardMaterial({ color: 0x8a5a2a, roughness: 0.3, metalness: 0.6, side: THREE.DoubleSide });
    rotor.add(new THREE.Mesh(new THREE.LatheGeometry([V2(0.001, ro.turretH), V2(ro.inR, ro.turretBaseY)], 96), turretMat));
    const slope = (ro.turretH - ro.turretBaseY) / ro.inR;
    const bandR0 = ro.inR - 0.75;
    const band = new THREE.Mesh(
      new THREE.LatheGeometry([V2(bandR0, ro.turretBaseY + (ro.inR - bandR0) * slope + 0.012), V2(ro.inR - 0.02, ro.turretBaseY + 0.02 * slope + 0.012)], 37 * 6),
      new THREE.MeshStandardMaterial({ map: ringTexture(segs, { font: 150, numY: 0.5, h: 192 }), roughness: 0.35, metalness: 0.2, side: THREE.DoubleSide }),
    );
    rotor.add(band);
    // 塔顶的十字把手
    this.spinnerMat = new THREE.MeshStandardMaterial({ color: 0xffc94a, roughness: 0.2, metalness: 1, emissive: 0x000000 });
    for (const a of [0, Math.PI / 2]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.1, 0.12), this.spinnerMat);
      bar.position.y = ro.turretH + 0.05;
      bar.rotation.y = a;
      rotor.add(bar);
    }
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 12), this.spinnerMat);
    knob.position.y = ro.turretH + 0.12;
    rotor.add(knob);
    // 隔片（和物理一样的凸包、一样的位置）
    const fp = ro.fretPoints;
    const fv = [];
    for (let i = 0; i < fp.length; i += 3) fv.push(new THREE.Vector3(fp[i], fp[i + 1], fp[i + 2]));
    const frets = new THREE.InstancedMesh(new ConvexGeometry(fv), M.chrome, W.N);
    const Y = new THREE.Vector3(0, 1, 0);
    for (let k = 0; k < W.N; k++) {
      this._q.setFromAxisAngle(Y, -(k + 0.5) * W.pitch);
      this._m4.compose(new THREE.Vector3(), this._q, this._s);
      frets.setMatrixAt(k, this._m4);
    }
    rotor.add(frets);
    // 落格高亮：几个扇形光片，跟着转子转
    const p = W.pitch;
    this.flashes = [];
    for (let i = 0; i < FLASH_SLOTS; i++) {
      const geo = new THREE.LatheGeometry(pocketProf.map((v) => V2(v.x, v.y + 0.015)), 6, Math.PI / 2 - p / 2, p);
      const mat = new THREE.MeshBasicMaterial({ color: 0xffe080, transparent: true, opacity: 0, toneMapped: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
      const m = new THREE.Mesh(geo, mat);
      m.visible = false;
      rotor.add(m);
      this.flashes.push({ mesh: m, t: -1, dur: 1 });
    }
    this._flashNext = 0;

    // 玻璃盖板
    const lid = new THREE.Mesh(
      new THREE.CircleGeometry(W.outerR + 0.25, 96),
      new THREE.MeshPhysicalMaterial({ color: 0xd8f0ff, transparent: true, opacity: 0.07, roughness: 0.02, metalness: 0, depthWrite: false, side: THREE.DoubleSide }),
    );
    lid.rotation.x = -Math.PI / 2;
    lid.position.y = W.lidY;
    lid.renderOrder = 7;
    g.add(lid);

    // 甩球口：普通的那个在送球管管口；超级阶段的一圈发射口（金色炮管，发射时亮）
    const n = this.wheelCfg.superBalls;
    this.launcherMats = [];
    for (let i = 0; i < n; i++) {
      const a = wc.launch.angle + ((i + 0.5) / n) * TAU;
      const mat = new THREE.MeshStandardMaterial({ color: 0xffc94a, roughness: 0.25, metalness: 1, emissive: 0xff8020, emissiveIntensity: 0 });
      this.launcherMats.push(mat);
      const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.4, 1.0, 16, 1, true), mat);
      // 炮管顺着球甩出去的方向（切向），架在直壁外面、盖板上方
      const dir = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
      barrel.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      barrel.position.set((W.outerR + 0.25) * Math.cos(a) - dir.x * 0.4, W.lidY + 0.45, (W.outerR + 0.25) * Math.sin(a) - dir.z * 0.4);
      g.add(barrel);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.42, 14, 10), mat);
      cap.position.copy(barrel.position).addScaledVector(dir, -0.5);
      g.add(cap);
    }

    // 取景：盘的外沿
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      const w = fr.toWorld({ x: (W.outerR + 0.6) * Math.cos(a), y: W.lidY + 0.5, z: (W.outerR + 0.6) * Math.sin(a) });
      this.framePoints.push(new THREE.Vector3(w.x, w.y, w.z));
      const b = fr.toWorld({ x: (W.outerR + 0.6) * Math.cos(a), y: -1.3, z: (W.outerR + 0.6) * Math.sin(a) });
      this.framePoints.push(new THREE.Vector3(b.x, Math.max(-2.5, b.y), b.z));
    }
  }

  // ---------- 牌子：押注 + 奖励说明 ----------

  _buildSigns() {
    const fr = this.ext.frame;
    const plate = (tex, w, h) =>
      new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false, depthWrite: false }));
    const B = BODY;
    // 所有牌子都朝着镜头（+x）：PlaneGeometry 本来朝 +z，rotation.set(rx, π/2, 0, 'YXZ') 先往后仰 rx 再转到朝 +x
    const face = (m, x, y, z, lean = 0) => {
      m.position.set(x, y, z);
      m.rotation.set(-lean, Math.PI / 2, 0, 'YXZ');
      this.scene.add(m);
    };
    // 招牌：塔顶，轮盘的正上方
    const title = textPlate(1024, 230, (x, w, h) => {
      roundRect(x, 6, 6, w - 12, h - 12, 36);
      x.fillStyle = 'rgba(30,8,40,0.92)';
      x.fill();
      x.lineWidth = 8;
      x.strokeStyle = '#ffc94a';
      x.stroke();
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      x.fillStyle = '#ffe9b0';
      x.font = 'bold 104px "PingFang SC", "Microsoft YaHei", sans-serif';
      x.fillText(`第 ${this.cfg.id} 关 · ${this.cfg.name}`, w / 2, 92);
      x.fillStyle = '#7fe8ff';
      x.font = 'bold 46px "Helvetica Neue", Arial, sans-serif';
      x.fillText(this.cfg.subtitle || '', w / 2, 180);
    });
    const tw = 8.4;
    const tm = plate(title.tex, tw, tw * (230 / 1024));
    const ty = B.towerY - 1.1;
    face(tm, B.x1 + 0.03, ty, fr.z);
    this.framePoints.push(new THREE.Vector3(B.x1, ty + 1, fr.z - tw / 2), new THREE.Vector3(B.x1, ty + 1, fr.z + tw / 2));

    // 押注牌：轮盘前下方、底座上的押注台（往后仰着，像一块操作面板）
    this.betSign = textPlate(1024, 300, (x, w, h) => this._drawBet(x, w, h, 'red'));
    this._shownBet = 'red';
    const bs = plate(this.betSign.tex, 6.2, 1.8);
    const bx = B.baseX1 - 0.9;
    const by = 0.1;
    const bz = fr.z;
    face(bs, bx, by, bz, 0.55);
    const desk = new THREE.Mesh(new THREE.BoxGeometry(0.25, 2.0, 6.5), this.bodyMat);
    desk.position.set(bx - 0.18, by, bz);
    desk.rotation.z = 0.55;
    this.scene.add(desk);
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.5, by - B.baseY1, 3), this.M.wall);
    leg.position.set(bx - 0.4, (by + B.baseY1) / 2, bz);
    this.scene.add(leg);
    this.framePoints.push(new THREE.Vector3(bx, by - 0.9, bz - 3.1), new THREE.Vector3(bx, by - 0.9, bz + 3.1));
    const info = textPlate(1024, 360, (x, w, h) => {
      roundRect(x, 6, 6, w - 12, h - 12, 28);
      x.fillStyle = 'rgba(18,10,30,0.85)';
      x.fill();
      x.lineWidth = 6;
      x.strokeStyle = '#ffc94a';
      x.stroke();
      x.fillStyle = '#fff2cc';
      x.textAlign = 'center';
      x.font = 'bold 54px "PingFang SC", "Microsoft YaHei", sans-serif';
      x.fillText('单 ×2　双 ×3　押中颜色 ×2', w / 2, 82);
      x.font = 'bold 46px "PingFang SC", "Microsoft YaHei", sans-serif';
      x.fillStyle = '#ff8a8a';
      x.fillText('7 · 27 红球', w * 0.28, 160);
      x.fillStyle = '#8ab8ff';
      x.fillText('17 · 29 蓝球', w * 0.72, 160);
      x.fillStyle = '#5effa0';
      x.fillText('绿 0 → 超级轮盘：5 球齐发！', w / 2, 236);
      x.fillStyle = '#ffd966';
      x.font = 'bold 40px "PingFang SC", "Microsoft YaHei", sans-serif';
      x.fillText('超级：单 ×10 双 ×15，0 = ×100，4 球同色 +50', w / 2, 306);
    });
    // 奖励说明牌：背板左半截（机器上方），在送球管下面
    const im = plate(info.tex, 5.6, 1.97);
    face(im, B.x1 + 0.03, 4.3, 0.6);
  }

  _drawBet(x, w, h, bet) {
    roundRect(x, 6, 6, w - 12, h - 12, 40);
    x.fillStyle = 'rgba(16,8,24,0.88)';
    x.fill();
    x.lineWidth = 8;
    x.strokeStyle = '#ffc94a';
    x.stroke();
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.font = 'bold 64px "PingFang SC", "Microsoft YaHei", sans-serif';
    x.fillStyle = '#ffe9b0';
    x.fillText('押注', w / 2, 70);
    const box = (cx, label, color, on) => {
      roundRect(x, cx - 200, 120, 400, 150, 30);
      x.fillStyle = on ? color : 'rgba(255,255,255,0.08)';
      x.fill();
      x.lineWidth = on ? 10 : 4;
      x.strokeStyle = on ? '#fff3c0' : 'rgba(255,255,255,0.3)';
      x.stroke();
      x.fillStyle = on ? '#ffffff' : 'rgba(255,255,255,0.45)';
      x.font = 'bold 92px "PingFang SC", "Microsoft YaHei", sans-serif';
      x.fillText(label, cx, 198);
    };
    box(w * 0.27, '← 红', C_RED, bet === 'red');
    box(w * 0.73, '黑 →', '#33343c', bet === 'black');
  }

  // ---------- 球 ----------

  _buildBalls() {
    const geo = new THREE.SphereGeometry(this.ext.wheel.layout.ballR, 20, 14);
    const mat = new THREE.MeshStandardMaterial({ color: 0xf4f6fa, roughness: 0.08, metalness: 1 });
    // 盘上的球在轮盘的局部坐标里画（挂在 wheelGroup 下）；管里的球在世界坐标里画
    this.wheelBalls = new THREE.InstancedMesh(geo, mat, MAX_BALLS);
    this.wheelBalls.count = 0;
    this.wheelGroup.add(this.wheelBalls);
    this.tubeBallMesh = new THREE.InstancedMesh(geo, mat, MAX_BALLS);
    this.tubeBallMesh.count = 0;
    this.scene.add(this.tubeBallMesh);
  }

  // ---------- 事件 ----------

  onEvent(e) {
    if (e.type === 'basket') {
      this.basketFlash = 1;
    } else if (e.type === 'result' && e.index >= 0) {
      const f = this.flashes[this._flashNext];
      this._flashNext = (this._flashNext + 1) % this.flashes.length;
      const W = this.ext.wheel.layout;
      f.mesh.rotation.y = -e.index * W.pitch; // 光片画在 0 号格上；rotation.y = a 会把方位角减去 a，所以转 −index·pitch
      f.t = 0;
      f.dur = this.wheelCfg.timing.show;
      f.mesh.material.color.set(e.mode === 'super' ? 0xffc23a : e.seg.betHit ? 0xfff0a0 : 0xa0e8ff);
      f.mesh.visible = true;
    }
  }

  // ---------- 每帧 ----------

  update(dt, rules) {
    this.time += dt;
    const t = this.time;
    const ext = this.ext;
    const lot = rules.wheel;
    const sb = lot.superBlend || 0;

    // 投币喷嘴：跟着物理那边的位置走，出币时口上的灯闪一下
    this.nozzle.position.x = ext.nozzleX;
    if (ext.nozzleKick > 0) {
      this.nozzleFlash = 1;
      ext.nozzleKick = 0;
    }
    this.nozzleFlash = Math.max(0, this.nozzleFlash - dt * 5);
    this.nozzleMat.color.setRGB(1, 0.76, 0.23).multiplyScalar(0.5 + 0.3 * Math.sin(t * 3) ** 2 + 1.4 * this.nozzleFlash);

    // 小篮圈（固定不动，进筐时闪一下）
    this.basketFlash = Math.max(0, this.basketFlash - dt * 1.6);
    this.basketGlow.material.opacity = this.basketFlash * 0.9;
    this.basketMat.emissive.setRGB(1, 0.6, 0.1).multiplyScalar(0.35 + 0.1 * Math.sin(t * 3) + this.basketFlash * 1.5);

    // 闸门灯：有球在等是红的，刚放行闪绿
    const waiting = lot.tubeBalls && lot.tubeBalls.some((b) => !b.released && b.v === 0);
    if (lot.gateFlash > 0) this.gateMat.color.setRGB(0.3, 1, 0.45);
    else if (waiting) this.gateMat.color.setRGB(1, 0.15 + 0.1 * Math.sin(t * 8), 0.1);
    else this.gateMat.color.setRGB(0.5, 0.32, 0.08);

    // 轮盘：转子转角、超级阶段变金
    const wheel = ext.wheel;
    this.rotor.rotation.y = wheel.angle;
    this.spinnerMat.emissive.setRGB(1, 0.6, 0.1).multiplyScalar(sb * (0.6 + 0.4 * Math.sin(t * 10)));
    this.pocketMat.color.setRGB(1, 1, 1).lerp(new THREE.Color(1, 0.86, 0.5), sb * 0.5);
    this.haloMat.color.setRGB(0.25, 0.88, 1).lerp(new THREE.Color(1, 0.75, 0.2), sb);
    this.haloMat.opacity = 0.25 + 0.12 * Math.sin(t * 2) + 0.2 * sb;
    const rate = lot.state === 'spin' ? 8 : 2;
    const ph = Math.floor(t * (rate + 8 * sb)) % 2;
    const bulb = new THREE.Color(1, 0.85, 0.55).lerp(new THREE.Color(1, 0.7, 0.15), sb);
    this.rimBulbMats[0].color.copy(bulb).multiplyScalar(ph ? 1 : 0.2);
    this.rimBulbMats[1].color.copy(bulb).multiplyScalar(ph ? 0.2 : 1);
    for (let i = 0; i < this.launcherMats.length; i++) {
      const f = lot.launchFlash ? lot.launchFlash[i] : 0;
      this.launcherMats[i].emissiveIntensity = f * 3 + sb * (0.3 + 0.3 * Math.sin(t * 6 + i));
    }
    // 落格高亮
    for (const f of this.flashes) {
      if (f.t < 0) continue;
      f.t += dt;
      if (f.t > f.dur + 0.4) {
        f.t = -1;
        f.mesh.visible = false;
        continue;
      }
      const a = f.t > f.dur ? 1 - (f.t - f.dur) / 0.4 : Math.min(1, f.t / 0.15);
      f.mesh.material.opacity = a * (0.55 + 0.3 * Math.sin(f.t * 18));
    }

    // 押注牌
    if (lot.bet && lot.bet !== this._shownBet) {
      this._shownBet = lot.bet;
      this.betSign.redraw((x, w, h) => this._drawBet(x, w, h, lot.bet));
    }

    // 球：盘上的（局部坐标）
    const m4 = this._m4;
    let n = 0;
    for (const b of wheel.balls) {
      if (n >= MAX_BALLS) break;
      this._q.set(b.qx, b.qy, b.qz, b.qw);
      const s = 1 - (b.sink || 0) * 0.6;
      this._s.set(s, s, s);
      m4.compose(this._v.set(b.x, b.y, b.z), this._q, this._s);
      this.wheelBalls.setMatrixAt(n++, m4);
    }
    this._s.set(1, 1, 1);
    this.wheelBalls.count = n;
    this.wheelBalls.instanceMatrix.needsUpdate = true;
    // 管里的（世界坐标）
    n = 0;
    for (const b of lot.tubeBalls || []) {
      if (n >= MAX_BALLS) break;
      // 滚动轴：水平面里垂直于管子走向
      this._v.set(b.tz || 0, 0, -(b.tx || 0));
      if (this._v.lengthSq() < 1e-6) this._v.set(1, 0, 0);
      this._q.setFromAxisAngle(this._v.normalize(), b.spin);
      m4.compose(this._v.set(b.x, b.y, b.z), this._q, this._s);
      this.tubeBallMesh.setMatrixAt(n++, m4);
    }
    this.tubeBallMesh.count = n;
    this.tubeBallMesh.instanceMatrix.needsUpdate = true;
  }
}

export default function view(ctx) {
  return new M4View(ctx);
}
