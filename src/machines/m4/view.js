// 第四关「藏宝岛」的画面扩展（入口 levels/level4.entry.js 的 view）。只读 sim.ext / rules 的状态，不参与物理。
// 几何都来自物理那边（山的高度函数和石唇网格、木滑槽 / 送球管 / 出球槽的路径、wheel.layout 的轮盘剖面、sim.ext.basket 的篮子），
// 看到的和算的一致。
//
// 视角：从上往下俯视（level4.js 的 camera：相机在 +x 一侧的高处，俯角 60°）。画面左 = 世界 +z（出币口），
// 画面右 = −z，画面下 = +x（近处），画面上 = −x（远处）。一张「活的藏宝图」：
//   海和岛    island.js：海面（两层滚动的波纹）、岛（沙滩 / 草地 / 浪花）、棕榈树、礁石、海鸥
//   骷髅岩    推板上游（画面右边）的岩山，中间凿出一道沟（物理就是它，见 mountain.js），山顶洞口里伸出一段左右摆的木滑槽
//             （出币口），远侧的主峰顶上坐着玻璃藏宝箱（金库，核心建的，这里换皮）
//   两级石台  核心画的推币机换皮：第一层（推板）是凿出来的石板、前脸一条刻纹饰带；第二层是木板码头；墙和机壳换成岩石
//   藏宝箱口  出币口外的小篮子（核心的碰撞体不变）：金色篮圈 + 绳网，两边两支火把
//   罗盘轮盘  轮盘（物理不变）换成罗盘 + 船舵：碗里是海图，灯箱圈是方位刻度，外圈伸出八根船舵把手，超级阶段的发射口是黑铁炮
//   沉船      轮盘坐在一条搁浅在沙洲上的沉船甲板上（原来的八角台）；倒下的桅杆斜靠着一面帆，帆上是显示屏和招牌
//   竹管      送球管和出球槽都是开口朝上的半边竹子（俯视看得见里面滚的球），竹竿当支架；红 / 黑小球装在两只朗姆酒桶里
//   灯        一串串彩色灯泡（一个 InstancedMesh，分组追逐）、几支会闪的火把、洞口的两盏灯笼
// 另外在这里动了几样核心画的东西（都只是藏起来 / 换材质，没有改核心文件）：核心的显示器、背板后面的机壳和顶罩、
// 墙顶的灯带藏掉；墙 / 机壳 / 台面 / 推板 / 亚克力换材质；黑球贴发亮的条纹；主光源的阴影范围扩大；
// OrbitControls 的俯角上限放开；金库 / 飘台的材质在第一帧换成木头和黄铜（finale 在画面扩展之后才建）。
//
// 性能：不动的零件按材质合并（每种材质一个网格），所有灯泡是一个 InstancedMesh，贴图只画一次。
import * as THREE from 'three';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CoinRailView } from '../common/coinRailView.js';
import { buildHoopBasket } from '../common/hoopBasketView.js';
import { Display } from './display.js';
import { pocketRingTexture, blackBallTextures } from './textures.js';
import { buildIsland } from './island.js';
import { heightAt } from './mountain.js';
import { plankTexture, stoneTexture, rockTexture, friezeTexture, sailTexture, signTexture, SIGN_W, SIGN_H, compassRingTexture, chartTexture } from './islandTextures.js';

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const MAX_BALLS = 24;
const MAX_MCOINS = 160; // 山上同时最多画多少枚（金库全倒 90 枚 + 投的）
const FLASH_SLOTS = 6;
const UP = new THREE.Vector3(0, 1, 0);
const AXIS_Z = new THREE.Vector3(0, 0, 1);

// 帆（显示屏 + 招牌）的尺寸
const CON = { dispW: 5.6, signW: 7.0, pad: 0.3 };

// 灯泡的几种颜色
const B_WARM = new THREE.Color(1.0, 0.82, 0.48);
const B_PINK = new THREE.Color(1.0, 0.35, 0.65);
const B_CYAN = new THREE.Color(0.3, 0.92, 1.0);
const B_GREEN = new THREE.Color(0.45, 1.0, 0.45);
const B_GOLD = new THREE.Color(1.0, 0.72, 0.16);
const B_RED = new THREE.Color(1.0, 0.2, 0.22);
const B_WHITE = new THREE.Color(1, 1, 1);
const B_SILVER = new THREE.Color(0.85, 0.9, 1.0);
const B_FIRE = new THREE.Color(1.0, 0.55, 0.15);

// ---------- 小工具 ----------

function plain(g) {
  const out = g.index ? g.toNonIndexed() : g;
  if (!out.attributes.normal) out.computeVertexNormals();
  if (!out.attributes.uv) out.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(out.attributes.position.count * 2), 2));
  for (const k of Object.keys(out.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') out.deleteAttribute(k);
  return out;
}

function merge(list) {
  return mergeGeometries(list.map(plain), false);
}

function box(x0, x1, y0, y1, z0, z1) {
  const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0);
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return g;
}

function rod(a, b, r, segs = 8) {
  const d = new THREE.Vector3().subVectors(b, a);
  const g = new THREE.CylinderGeometry(r, r, d.length(), segs, 1, false);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
}

function ring(R, r, center, normal = UP, tubular = 48, radial = 8) {
  const g = new THREE.TorusGeometry(R, r, radial, tubular);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(AXIS_Z, normal));
  g.translate(center.x, center.y, center.z);
  return g;
}

function ball(r, p, w = 14, h = 10) {
  const g = new THREE.SphereGeometry(r, w, h);
  g.translate(p.x, p.y, p.z);
  return g;
}

// 开口朝上的半边竹子：沿曲线扫一个「下半圆 + 两边往上翘一点」的截面（单层面，材质双面）
function halfPipe(curve, r, segs, open = 0.35) {
  const pos = [];
  const uv = [];
  const idx = [];
  const n = 10;
  const T = new THREE.Vector3();
  const side = new THREE.Vector3();
  const down = new THREE.Vector3();
  const p = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    curve.getPointAt(u, p);
    curve.getTangentAt(u, T);
    side.crossVectors(T, UP);
    if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
    side.normalize();
    down.crossVectors(side, T).normalize();
    if (down.y > 0) down.negate();
    for (let k = 0; k <= n; k++) {
      const a = -Math.PI / 2 - open + ((Math.PI + 2 * open) * k) / n;
      const q = p.clone().addScaledVector(down, r * Math.cos(a)).addScaledVector(side, r * Math.sin(a));
      pos.push(q.x, q.y, q.z);
      uv.push(k / n, u * 8);
    }
    if (i < segs) {
      for (let k = 0; k < n; k++) {
        const a = i * (n + 1) + k;
        const b = a + n + 1;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export class M4View {
  // 熄灯时（核心 view.setSpotlight）超级阶段聚光的东西：罗盘轮盘
  get spotFocus() {
    return [this.wheelGroup];
  }

  constructor({ scene, sim, cfg, wheelCfg, mats, view }) {
    this.scene = scene;
    this.sim = sim;
    this.ext = sim.ext;
    this.cfg = cfg;
    this.wheelCfg = wheelCfg;
    this.M = mats;
    this.view = view;
    this.time = 0;
    this.yaw = (cfg.camera && cfg.camera.yaw) || 0;
    this.pitch = ((cfg.camera && cfg.camera.pitch) || 29) * DEG;
    this.framePoints = [];
    this._v = new THREE.Vector3();
    this._m4 = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._s = new THREE.Vector3(1, 1, 1);
    this._c = new THREE.Color();
    this._c2 = new THREE.Color();

    // 画面的三个方向（世界坐标）：右、上（沿视线垂直方向往上）、朝镜头。帆就按它摆
    const sy = Math.sin(this.yaw);
    const cy = Math.cos(this.yaw);
    const p = this.pitch;
    this.scrRight = new THREE.Vector3(cy, 0, -sy);
    this.scrUp = new THREE.Vector3(-Math.sin(p) * sy, Math.cos(p), -Math.sin(p) * cy);
    this.scrOut = new THREE.Vector3(Math.cos(p) * sy, Math.sin(p), Math.cos(p) * cy);
    this.toCam = new THREE.Vector3(sy, 0, cy); // 水平朝镜头

    if (view.controls) {
      view.controls.minPolarAngle = 0.2;
      view.controls.maxPolarAngle = 1.25;
    }

    this.flash = 0;
    this.basketFlash = 0;
    this.chuteFlash = { red: 0, blue: 0 };
    this.railFlash = 0;
    this.themeBlend = 0;
    this.themeColor = new THREE.Color(1, 0.2, 0.25);

    this._buildMaterials();
    this.parts = {};
    this.glassParts = [];
    this.bulbs = []; // 所有灯泡：{ p（世界坐标）, s（大小）, grp, i, n }
    this.flames = []; // 火把的火苗 { mesh, ph }

    this.island = buildIsland({ scene, sim, cfg });
    this.H = this.island.height;
    this._wheelPlacement();
    this._tweakCore();
    this._buildWreck();
    this._buildSail();
    this._buildWheel();
    this._buildTube();
    this._buildSpout();
    this._buildChutes();
    this._buildBasket();
    this._buildTerrace();
    this._finishStatic();
    this._buildBulbs();
    this._buildBalls();
    this._buildLights();
    this._fitShadow();
  }

  addW(key, ...geos) {
    (this.parts[key] || (this.parts[key] = [])).push(...geos);
  }

  addL(key, ...geos) {
    for (const g of geos) g.applyMatrix4(this.wheelMatrix);
    this.addW(key, ...geos);
  }

  addC(key, ...geos) {
    for (const g of geos) g.applyMatrix4(this.conMatrix);
    this.addW(key, ...geos);
  }

  bulb(p, grp, i, n, s = 1) {
    this.bulbs.push({ p, s, grp, i, n });
  }

  // 火把：竹竿 + 顶上一个草编的碗 + 火苗（火苗是单独的网格，每帧抖）
  torch(x, z, h = 1.6, y0 = null) {
    const base = y0 ?? this.H(x, z);
    const top = new THREE.Vector3(x, base + h, z);
    this.addW('bamboo', rod(new THREE.Vector3(x, base - 0.2, z), top, 0.06, 6));
    const cup = new THREE.CylinderGeometry(0.17, 0.1, 0.24, 8, 1, true);
    cup.translate(x, top.y + 0.08, z);
    this.addW('straw', cup);
    const f = new THREE.Mesh(this.flameGeo, this.mat.flame);
    f.position.set(x, top.y + 0.24, z);
    this.scene.add(f);
    this.flames.push({ mesh: f, ph: x * 1.7 + z * 0.9 });
    return top;
  }

  // ---------- 材质 ----------

  _buildMaterials() {
    const std = (o) => new THREE.MeshStandardMaterial(o);
    const lit = (color) => new THREE.MeshBasicMaterial({ color, toneMapped: false });
    const plankDark = plankTexture('dark');
    const plankWarm = plankTexture('warm');
    const bambooMap = plankTexture('sand', { boards: 2, nails: false });
    this.tex = { plankDark, plankWarm };
    this.mat = {
      wood: std({ map: plankWarm, roughness: 0.78, metalness: 0.02 }),
      woodDark: std({ map: plankDark, roughness: 0.82, metalness: 0.02 }),
      bamboo: std({ map: bambooMap, color: 0xd8c070, roughness: 0.55, metalness: 0.05, side: THREE.DoubleSide }),
      bambooRing: std({ color: 0x8a6a2a, roughness: 0.6 }),
      straw: std({ color: 0xb08a48, roughness: 0.95, side: THREE.DoubleSide }),
      iron: std({ color: 0x2a2a30, roughness: 0.45, metalness: 0.85 }),
      rope: std({ color: 0xc8a468, roughness: 0.95 }),
      cloth: std({ map: sailTexture(), roughness: 0.9, side: THREE.DoubleSide }),
      redPaint: std({ color: 0xb8242a, roughness: 0.6, metalness: 0.1 }),
      blackPaint: std({ color: 0x1d1c22, roughness: 0.5, metalness: 0.2 }),
      chrome: std({ color: 0xeef2f6, roughness: 0.14, metalness: 1.0, envMapIntensity: 1.3 }),
      gold: std({ color: 0xffc94a, roughness: 0.2, metalness: 1.0, envMapIntensity: 1.3 }),
      brass: std({ color: 0xd8a040, roughness: 0.3, metalness: 0.9 }),
      rock: this.M.wall, // 换成岩石之后的核心墙面材质（_tweakCore 里改）
      dark: std({ color: 0x0a0708, roughness: 1, metalness: 0 }),
      neonA: lit(0x35e6ff),
      neonB: lit(0xff3fb4),
      neonC: lit(0xffc23a),
      steel: std({ color: 0xf4f6fa, roughness: 0.08, metalness: 1.0, envMapIntensity: 1.5 }),
      flame: new THREE.MeshBasicMaterial({ color: 0xffa030, toneMapped: false, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false }),
    };
    this.neonBase = { neonA: new THREE.Color(0x35e6ff), neonB: new THREE.Color(0xff3fb4), neonC: new THREE.Color(0xffc23a) };
    this.shadowKeys = new Set(['wood', 'woodDark', 'bamboo', 'iron', 'cloth', 'redPaint', 'blackPaint', 'chrome', 'gold', 'brass', 'rope', 'straw']);
    // 火苗：一个上尖下圆的小水滴
    const fg = new THREE.LatheGeometry([0, 0.1, 0.13, 0.12, 0.08, 0.0].map((r, i) => new THREE.Vector2(r, i * 0.09)), 8);
    this.flameGeo = fg;
  }

  // ---------- 轮盘和帆摆在哪 ----------

  _wheelPlacement() {
    const fr = this.ext.frame;
    const W = this.ext.wheel.layout;
    this.wk = fr.scale;
    this.rimL = W.outerR + 1.0;
    this.rimR = this.rimL * fr.scale;
    this.wheelQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(fr.tilt, fr.yaw, 0, 'YXZ'));
    this.wheelMatrix = new THREE.Matrix4().compose(new THREE.Vector3(fr.x, fr.y, fr.z), this.wheelQuat, new THREE.Vector3(fr.scale, fr.scale, fr.scale));
    this.wheelC = new THREE.Vector3(fr.x, fr.y, fr.z);
    this.L = (x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(this.wheelMatrix);
    this.tableTop = fr.y + 0.3 * fr.scale - 0.02; // 甲板：正好托住外壳的下沿
    // 沉船：船宽（世界 x）和船头 / 船尾（世界 z）
    const c = this.wheelC;
    this.hull = { hw: this.rimR + 1.1, stern: c.z + this.rimR + 1.2, bow: c.z - this.rimR - 3.0 };

    // 帆：局部坐标 X = 画面右，Y = 顺着帆往上，Z = 帆的法线（正对镜头）；原点在帆下沿的正中（远侧船舷上）
    const o = new THREE.Vector3(c.x - this.hull.hw + 0.9, this.tableTop + 0.75, c.z + 0.2);
    this.conOrigin = o;
    this.conMatrix = new THREE.Matrix4().makeBasis(this.scrRight, this.scrUp, this.scrOut).setPosition(o);
    this.C = (x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(this.conMatrix);
    this.dispH = (CON.dispW * 592) / 1024;
    this.signH = (CON.signW * SIGN_H) / SIGN_W;
    this.conD = CON.pad + this.dispH + CON.pad * 1.2 + this.signH + CON.pad;
  }

  // ---------- 核心画的东西：藏掉几样、换成岛上的材质 ----------

  _tweakCore() {
    const view = this.view;
    const M = this.M;
    const g = this.cfg.geo;
    const L = this.sim.layout;
    if (view.screen) view.screen.group.visible = false;
    const capY1 = Math.max(g.topY + 0.5, L.ceilY + 0.1);
    const near = (a, b) => Math.abs(a - b) < 0.02;
    const frontFace = new THREE.MeshStandardMaterial({ map: plankTexture('dark', { boards: 3 }), roughness: 0.8 });
    this.scene.traverse((o) => {
      if (!o.isMesh) return;
      const p = o.position;
      if (o.material === M.ledR || o.material === M.ledL) o.visible = false; // 墙顶的灯带：换成自己的灯泡串
      else if (o.material === M.shell && o.parent === this.scene && near(p.z, g.backWallZ - 1.35)) o.visible = false;
      else if (o.material === M.wall && o.parent === this.scene && near(p.y, (g.topY + capY1) / 2) && near(p.z, (g.backWallZ - 1.5 + L.glassZ1 + 0.25) / 2)) o.visible = false;
      else if (o.material === M.payout && o.parent === this.scene && near(p.y, g.topY - 0.03)) o.visible = false;
      // 出币槽前挡板：正面换成木板
      else if (Array.isArray(o.material) && o.material[2] === M.chrome && o.material.length === 6) {
        o.material = [M.wall, M.wall, frontFace, M.wall, frontFace, M.dark];
      }
    });
    // 墙 / 机壳 → 岩石；下半截机身 → 深色的湿岩；第二层 → 木板码头；台面侧面 → 深色木头；亚克力 → 海玻璃
    const rock = rockTexture(31, [120, 104, 88]);
    rock.repeat.set(0.6, 0.6);
    for (const k of ['wall', 'shell']) {
      M[k].map = rock;
      M[k].color.set(k === 'wall' ? 0xb2a290 : 0x8a7c6c);
      M[k].roughness = 0.92;
      M[k].metalness = 0;
      M[k].needsUpdate = true;
    }
    M.dark.color.set(0x2a2320);
    const dock = plankTexture('warm', { boards: 8 });
    dock.repeat.set(1.6, 1.6);
    M.bed.map = dock;
    M.bed.color.set(0xffffff);
    M.bed.roughness = 0.7;
    M.bed.metalness = 0.02;
    M.bed.needsUpdate = true;
    M.bedSide.map = this.tex.plankDark;
    M.bedSide.color.set(0xffffff);
    M.bedSide.metalness = 0.02;
    M.bedSide.roughness = 0.85;
    M.bedSide.needsUpdate = true;
    M.acrylic.color.set(0x6fe8d8);
    M.acrylic.opacity = 0.14;
    M.acrylicEdge.color.set(0x9ffff0);
    // 推板（第一层）：凿出来的石板，前脸一条刻纹饰带
    const pm = view.pusherMesh && view.pusherMesh.material;
    if (Array.isArray(pm)) {
      const st = stoneTexture({ moss: 0.6 });
      st.repeat.set(2.2, 2.2);
      pm[2].map = st;
      pm[2].color.set(0xffffff);
      pm[2].metalness = 0.02;
      pm[2].roughness = 0.88;
      pm[2].needsUpdate = true;
      const side = new THREE.MeshStandardMaterial({ map: stoneTexture({ moss: 0.2, seed: 9 }), roughness: 0.9 });
      const fz = friezeTexture();
      fz.repeat.set(1, 1);
      const front = new THREE.MeshStandardMaterial({ map: fz, roughness: 0.85 });
      view.pusherMesh.material = [side, side, pm[2], side, front, side];
    }

    // 黑球（规则里的 'blue'）：亮面黑 + 赤道上一圈发亮的条纹
    const bm = view.ballMeshes && view.ballMeshes.blue && view.ballMeshes.blue.material;
    if (bm) {
      const t = blackBallTextures();
      bm.map = t.map;
      bm.color.set(0xffffff);
      bm.emissiveMap = t.emissiveMap;
      bm.emissive.set(0xffffff);
      bm.emissiveIntensity = 0.85;
      bm.roughness = 0.12;
      bm.needsUpdate = true;
    }
  }

  // ---------- 沉船：搁浅在沙洲上，甲板托着轮盘 ----------

  _buildWreck() {
    const c = this.wheelC;
    const h = this.hull;
    const top = this.tableTop;
    const sea = this.cfg.island.seaY;
    // 船的俯视轮廓（shape 的 x = 世界 x，y = 世界 z）：船尾平、两舷直、船头尖
    const outline = (k) => {
      const hw = h.hw * k;
      const zs = c.z + (h.stern - c.z) * k;
      const mid = c.z - this.rimR * 0.35;
      const zb = c.z + (h.bow - c.z) * k;
      const pts = [];
      pts.push([c.x + hw * 0.8, zs], [c.x + hw, zs - 0.9 * k]);
      pts.push([c.x + hw, mid]);
      for (let i = 1; i < 8; i++) {
        const t = i / 8;
        pts.push([c.x + hw * Math.cos((t * Math.PI) / 2), mid + (zb - mid) * Math.sin((t * Math.PI) / 2)]);
      }
      pts.push([c.x, zb]);
      for (let i = 7; i >= 1; i--) {
        const t = i / 8;
        pts.push([c.x - hw * Math.cos((t * Math.PI) / 2), mid + (zb - mid) * Math.sin((t * Math.PI) / 2)]);
      }
      pts.push([c.x - hw, mid], [c.x - hw, zs - 0.9 * k], [c.x - hw * 0.8, zs]);
      return pts;
    };
    const shape = (pts) => {
      const s = new THREE.Shape();
      pts.forEach(([x, z], i) => (i ? s.lineTo(x, z) : s.moveTo(x, z)));
      s.closePath();
      return s;
    };
    const circle = (r) => {
      const p = new THREE.Path();
      p.absarc(c.x, c.z, r, 0, TAU, true);
      return p;
    };
    // 船身：甲板（带轮盘的洞）+ 船舷一路垂到水下
    const sh = shape(outline(1));
    sh.holes.push(circle(this.rimR - 0.06));
    const depth = top - (sea - 1.2);
    const hullGeo = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: false, curveSegments: 48 });
    hullGeo.rotateX(Math.PI / 2);
    hullGeo.translate(0, top, 0);
    // UV：甲板按世界尺寸铺木板
    {
      const pos = hullGeo.attributes.position;
      const uv = hullGeo.attributes.uv;
      for (let i = 0; i < pos.count; i++) {
        const y = pos.getY(i);
        if (Math.abs(y - top) < 1e-3) uv.setXY(i, pos.getX(i) / 3, pos.getZ(i) / 3);
        else uv.setXY(i, (pos.getX(i) + pos.getZ(i)) / 3, y / 1.2);
      }
    }
    const hullMesh = new THREE.Mesh(hullGeo, [this.mat.wood, this.mat.woodDark]);
    hullMesh.castShadow = true;
    hullMesh.receiveShadow = true;
    this.scene.add(hullMesh);
    // 船舷的栏杆：外轮廓和缩进去一点的轮廓之间的一圈，高出甲板 0.5
    const rail = shape(outline(1.0));
    const inner = new THREE.Path();
    outline(0.95)
      .reverse()
      .forEach(([x, z], i) => (i ? inner.lineTo(x, z) : inner.moveTo(x, z)));
    rail.holes.push(inner);
    const railGeo = new THREE.ExtrudeGeometry(rail, { depth: 0.5, bevelEnabled: false, curveSegments: 24 });
    railGeo.rotateX(Math.PI / 2);
    railGeo.translate(0, top + 0.5, 0);
    this.addW('woodDark', railGeo);
    // 栏杆顶上一串灯
    const out = outline(0.975);
    const lens = [0];
    for (let i = 1; i <= out.length; i++) {
      const a = out[i - 1];
      const b = out[i % out.length];
      lens.push(lens[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    const total = lens[lens.length - 1];
    const nb = Math.round(total / 0.75);
    let seg = 0;
    for (let i = 0; i < nb; i++) {
      const s = (i / nb) * total;
      while (lens[seg + 1] < s) seg++;
      const a = out[seg];
      const b = out[(seg + 1) % out.length];
      const u = (s - lens[seg]) / (lens[seg + 1] - lens[seg]);
      this.bulb(new THREE.Vector3(a[0] + (b[0] - a[0]) * u, top + 0.6, a[1] + (b[1] - a[1]) * u), 'deck', i, nb, 0.85);
    }
    // 船头的斜桅（一根往前伸的木杆）和船尾的一个木箱 / 一堆金币（装饰）
    const bowTip = new THREE.Vector3(c.x, top + 0.5, h.bow);
    this.addW('wood', rod(bowTip, bowTip.clone().add(new THREE.Vector3(0, 1.2, -2.4)), 0.13, 8));
    for (let k = 0; k < 3; k++) {
      const x0 = c.x + h.hw - 1.9 - k * 0.15;
      const z0 = h.stern - 1.0 - k * 1.15;
      this.addW('woodDark', box(x0 - 0.45, x0 + 0.45, top, top + 0.7 - k * 0.1, z0 - 0.45, z0 + 0.45));
      this.addW('iron', box(x0 - 0.47, x0 + 0.47, top + 0.3, top + 0.38, z0 - 0.47, z0 + 0.47));
    }
    // 取景：船的轮廓
    for (const [x, z] of outline(1).filter((_, i) => i % 3 === 0)) this.framePoints.push(new THREE.Vector3(x, top, z));
  }

  // ---------- 帆：倒下的桅杆斜靠着一面帆，帆上是显示屏和招牌 ----------

  _buildSail() {
    const D = this.conD;
    const W = CON.signW + 0.9;
    // 帆布（比屏幕和招牌大一圈），中间往后鼓一点
    const cloth = new THREE.PlaneGeometry(W, D + 0.8, 8, 6);
    {
      const p = cloth.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i) / (W / 2);
        const y = p.getY(i) / ((D + 0.8) / 2);
        p.setZ(i, -0.35 * (1 - x * x) * (1 - y * y) - 0.08);
      }
      cloth.computeVertexNormals();
      cloth.translate(0, D / 2, 0);
    }
    this.addC('cloth', cloth);
    // 上下两根横桁 + 桅杆（顺着帆往上，脚落在甲板上）
    const yTop = D + 0.45;
    this.addC('wood', rod(new THREE.Vector3(-W / 2 - 0.4, yTop, -0.05), new THREE.Vector3(W / 2 + 0.4, yTop, -0.05), 0.12, 8));
    this.addC('wood', rod(new THREE.Vector3(-W / 2 - 0.2, -0.4, -0.05), new THREE.Vector3(W / 2 + 0.2, -0.4, -0.05), 0.1, 8));
    const footS = (this.tableTop - this.conOrigin.y) / this.scrUp.y; // 桅杆脚：顺着帆往下到甲板的高度
    const mastFoot = this.C(0, footS, -0.45);
    const mastTop = this.C(0, D + 1.9, -0.45);
    this.addW('wood', rod(mastFoot, mastTop, 0.2, 10));
    this.mastTop = mastTop;
    // 两根拉绳：横桁两头到船舷
    for (const s of [-1, 1]) {
      const a = this.C(s * (W / 2 + 0.3), yTop, -0.05);
      const b = new THREE.Vector3(this.conOrigin.x + 1.2, this.tableTop + 0.5, this.wheelC.z - s * (this.hull.hw + 0.4));
      this.addW('rope', rod(a, b, 0.03, 5));
    }
    // 桅顶的旗子（一张小网格，每帧按波浪重摆顶点）
    {
      const fg = new THREE.PlaneGeometry(1.6, 1.0, 8, 4);
      fg.translate(0.8, 0, 0);
      const fm = new THREE.MeshStandardMaterial({ color: 0x15151a, roughness: 0.8, side: THREE.DoubleSide, emissive: 0x000000 });
      const flag = new THREE.Mesh(fg, fm);
      flag.position.copy(mastTop).add(new THREE.Vector3(0, 0.1, 0));
      flag.rotation.y = Math.PI / 2 + 0.3; // 朝 −z 飘（画面右边）
      flag.castShadow = true;
      this.scene.add(flag);
      this.flag = { mesh: flag, base: Float32Array.from(fg.attributes.position.array) };
      // 旗子上一颗金色的罗盘星（贴在旗面上，跟着旗子动的话太麻烦：画成旗子的一部分颜色就够）
    }

    // 显示屏 + 外框（黄铜）+ 一圈灯
    const dw = CON.dispW;
    const dh = this.dispH;
    const dy = CON.pad + dh / 2;
    const frame = (cx, cy, w, h, grp, spacing) => {
      const f = 0.14;
      this.addC('woodDark', box(cx - w / 2 - f, cx + w / 2 + f, cy - h / 2 - f, cy + h / 2 + f, 0, 0.08));
      this.addC(
        'brass',
        box(cx - w / 2 - f, cx + w / 2 + f, cy + h / 2, cy + h / 2 + f, 0, 0.14),
        box(cx - w / 2 - f, cx + w / 2 + f, cy - h / 2 - f, cy - h / 2, 0, 0.14),
        box(cx - w / 2 - f, cx - w / 2, cy - h / 2, cy + h / 2, 0, 0.14),
        box(cx + w / 2, cx + w / 2 + f, cy - h / 2, cy + h / 2, 0, 0.14),
      );
      const pts = [];
      const nx = Math.round(w / spacing);
      const ny = Math.round(h / spacing);
      const e = f / 2;
      for (let i = 0; i <= nx; i++) pts.push([cx - w / 2 + (i / nx) * w, cy + h / 2 + e]);
      for (let i = 1; i < ny; i++) pts.push([cx + w / 2 + e, cy + h / 2 - (i / ny) * h]);
      for (let i = nx; i >= 0; i--) pts.push([cx - w / 2 + (i / nx) * w, cy - h / 2 - e]);
      for (let i = ny - 1; i > 0; i--) pts.push([cx - w / 2 - e, cy - h / 2 + (i / ny) * h]);
      pts.forEach(([a, b], i) => this.bulb(this.C(a, b, 0.18), grp, i, pts.length, 0.75));
    };
    frame(0, dy, dw, dh, 'display', 0.55);
    this.display = new Display({ wheelCfg: this.wheelCfg, width: dw });
    const grp = new THREE.Group();
    grp.matrixAutoUpdate = false;
    grp.matrix.copy(this.conMatrix);
    this.scene.add(grp);
    this.display.group.position.set(0, dy, 0.09);
    grp.add(this.display.group);
    this.displayPos = this.C(0, dy, 0.4);

    // 招牌（木板 + 金字）挂在上面那根横桁下面
    const tw = CON.signW;
    const th = this.signH;
    const ty = CON.pad + dh + CON.pad * 1.2 + th / 2;
    frame(0, ty, tw, th, 'title', 0.5);
    const map = signTexture(this.cfg);
    this.titleMat = new THREE.MeshStandardMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.5, roughness: 0.6, metalness: 0.1 });
    const tm = new THREE.Mesh(new THREE.PlaneGeometry(tw, th), this.titleMat);
    tm.position.set(0, ty, 0.09);
    grp.add(tm);
    for (const s of [-1, 1]) this.addC('rope', rod(new THREE.Vector3(s * tw * 0.4, ty + th / 2 + 0.14, 0.05), new THREE.Vector3(s * tw * 0.36, yTop, -0.02), 0.025, 5));

    for (const [x, y] of [[-W / 2, -0.4], [W / 2, -0.4], [-W / 2, D + 0.8], [W / 2, D + 0.8]]) this.framePoints.push(this.C(x, y, 0));
  }

  // ---------- 罗盘轮盘（物理不变，只换造型） ----------

  _buildWheel() {
    const W = this.ext.wheel.layout;
    const wc = this.cfg.wheel;
    const fr = this.ext.frame;
    const M = this.mat;
    const g = new THREE.Group();
    g.position.set(fr.x, fr.y, fr.z);
    g.quaternion.copy(this.wheelQuat);
    g.scale.setScalar(fr.scale);
    this.wheelGroup = g;
    this.scene.add(g);
    const V2 = (r, y) => new THREE.Vector2(r, y);
    const R1 = this.rimL;
    const lid = W.lidY;

    // 碗：斜坡是一张海图，外圈轨道是黄铜，外沿直壁
    const bp = W.bowlProfile;
    const apMap = chartTexture();
    apMap.repeat.set(4, 1);
    const apron = new THREE.Mesh(
      new THREE.LatheGeometry([V2(bp[1][0], bp[1][1]), V2(bp[2][0], bp[2][1])], 144),
      new THREE.MeshPhysicalMaterial({ map: apMap, roughness: 0.35, metalness: 0.1, clearcoat: 0.8, clearcoatRoughness: 0.15, side: THREE.DoubleSide }),
    );
    apron.receiveShadow = true;
    const track = new THREE.Mesh(
      new THREE.LatheGeometry([V2(bp[2][0], bp[2][1]), V2(bp[3][0], bp[3][1])], 144),
      new THREE.MeshStandardMaterial({ color: 0xe0b060, roughness: 0.2, metalness: 1.0, envMapIntensity: 1.3, side: THREE.DoubleSide }),
    );
    track.receiveShadow = true;
    // 外壳：深色木头
    this.shellMat = new THREE.MeshStandardMaterial({ map: this.tex.plankDark, color: 0xb08860, roughness: 0.6, metalness: 0.1, side: THREE.DoubleSide });
    const shell = new THREE.Mesh(
      merge([
        new THREE.LatheGeometry([V2(bp[3][0], bp[3][1]), V2(bp[4][0], bp[4][1])], 144),
        new THREE.LatheGeometry([V2(0.4, -0.95), V2(W.outerR - 0.5, -0.8), V2(R1, 0.3), V2(R1, lid - 0.1), V2(W.outerR + 0.05, lid - 0.1)], 144),
      ]),
      this.shellMat,
    );
    shell.castShadow = true;
    shell.receiveShadow = true;
    g.add(apron, track, shell);

    // 方位圈（原来的灯箱圈）：深蓝底 + 刻度 + 方位字母，自发光
    const lrMap = compassRingTexture();
    this.lightRingMat = new THREE.MeshStandardMaterial({ map: lrMap, emissive: 0xffffff, emissiveMap: lrMap, emissiveIntensity: 0.55, roughness: 0.35, metalness: 0.1, side: THREE.DoubleSide });
    const lr = new THREE.Mesh(new THREE.LatheGeometry([V2(W.outerR + 0.1, lid + 0.08), V2(R1 - 0.08, lid - 0.04)], 144), this.lightRingMat);
    g.add(lr);
    const side = new THREE.Mesh(new THREE.LatheGeometry([V2(R1 + 0.01, 0.35), V2(R1 + 0.01, lid - 0.12)], 144), this.shellMat);
    g.add(side);
    const NB = 40;
    for (let i = 0; i < NB; i++) {
      const a = ((i + 0.5) / NB) * TAU;
      this.bulb(this.L((W.outerR + 0.52) * Math.cos(a), lid + 0.1, (W.outerR + 0.52) * Math.sin(a)), 'rim', i, NB, 1.0);
    }
    this.addL('brass', ring(R1, 0.11, new THREE.Vector3(0, lid - 0.05, 0), UP, 144, 10), ring(W.outerR + 0.04, 0.07, new THREE.Vector3(0, lid + 0.1, 0), UP, 144, 8), ring(R1 + 0.02, 0.09, new THREE.Vector3(0, 0.32, 0), UP, 144, 8));

    // 船舵的八根把手：从外壳外沿往外伸，末端一个车出来的木柄（不动，转的是里面的转子）
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * TAU + TAU / 16;
      const d = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      const y = lid - 0.35;
      const a0 = d.clone().multiplyScalar(R1 - 0.05).setY(y);
      const a1 = d.clone().multiplyScalar(R1 + 1.25).setY(y);
      const a2 = d.clone().multiplyScalar(R1 + 2.05).setY(y);
      this.addL('wood', rod(a0, a1, 0.16, 10));
      const knob = new THREE.CylinderGeometry(0.2, 0.12, a2.distanceTo(a1), 10);
      knob.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d));
      knob.translate((a1.x + a2.x) / 2, y, (a1.z + a2.z) / 2);
      this.addL('woodDark', knob, ball(0.24, a2));
      this.addL('brass', ring(0.2, 0.05, a1, d, 16, 6));
    }

    // 菱形挡块（黄铜）
    for (const d of W.diamonds) {
      const pts = [];
      for (let i = 0; i < d.points.length; i += 3) pts.push(new THREE.Vector3(d.points[i], d.points[i + 1], d.points[i + 2]));
      this.addL('brass', new ConvexGeometry(pts));
    }

    // 转子
    const rotor = new THREE.Group();
    this.rotor = rotor;
    g.add(rotor);
    const ro = W.rotor;
    const prof = ro.profile;
    const pocketProf = prof.slice(2, 7).map(([r, y]) => V2(r, y));
    const pocketGeo = new THREE.LatheGeometry(pocketProf, 37 * 6);
    const normal = this.wheelCfg.normal;
    const sup = this.wheelCfg.super;
    this.pocketMat = new THREE.MeshStandardMaterial({ map: pocketRingTexture(normal, { font: 80, numY: 0.78, marks: true, ballY: 0.3 }), roughness: 0.3, metalness: 0.25, side: THREE.DoubleSide });
    const pockets = new THREE.Mesh(pocketGeo, this.pocketMat);
    pockets.receiveShadow = true;
    const overlay = (map) =>
      new THREE.MeshStandardMaterial({ map, roughness: 0.3, metalness: 0.25, side: THREE.DoubleSide, transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.superPocketMat = overlay(pocketRingTexture(sup, { font: 80, numY: 0.6, gold: true }));
    this.superPockets = new THREE.Mesh(pocketGeo, this.superPocketMat);
    this.superPockets.visible = false;
    this.superPockets.renderOrder = 3;
    rotor.add(pockets, this.superPockets);
    const slope = (ro.turretH - ro.turretBaseY) / ro.inR;
    const bandR0 = ro.inR - 0.75;
    const bandGeo = new THREE.LatheGeometry([V2(bandR0, ro.turretBaseY + (ro.inR - bandR0) * slope + 0.012), V2(ro.inR - 0.02, ro.turretBaseY + 0.02 * slope + 0.012)], 37 * 6);
    rotor.add(new THREE.Mesh(bandGeo, new THREE.MeshStandardMaterial({ map: pocketRingTexture(normal, { font: 150, numY: 0.5, h: 192 }), roughness: 0.3, metalness: 0.25, side: THREE.DoubleSide })));
    this.superBandMat = overlay(pocketRingTexture(sup, { font: 150, numY: 0.5, h: 192, gold: true }));
    this.superBand = new THREE.Mesh(bandGeo, this.superBandMat);
    this.superBand.visible = false;
    this.superBand.renderOrder = 3;
    rotor.add(this.superBand);
    // 罗盘的指针：黄铜的锥 + 一长一短两根指针（长的一头是红的）
    this.spinnerMat = new THREE.MeshStandardMaterial({ color: 0xffc04a, roughness: 0.22, metalness: 1.0, emissive: 0x000000, envMapIntensity: 1.3, side: THREE.DoubleSide });
    const turretParts = [new THREE.LatheGeometry([V2(0.001, ro.turretH), V2(bandR0, ro.turretBaseY + (ro.inR - bandR0) * slope)], 72)];
    const needle = (len, w, a) => {
      const sh = new THREE.Shape();
      sh.moveTo(0, -w);
      sh.lineTo(len, 0);
      sh.lineTo(0, w);
      sh.lineTo(-len * 0.25, 0);
      sh.closePath();
      const ng = new THREE.ExtrudeGeometry(sh, { depth: 0.1, bevelEnabled: false });
      ng.rotateX(Math.PI / 2);
      ng.rotateY(a);
      ng.translate(0, ro.turretH + 0.12, 0);
      return ng;
    };
    turretParts.push(needle(1.15, 0.18, 0), needle(0.75, 0.14, Math.PI / 2), needle(0.75, 0.14, -Math.PI / 2));
    turretParts.push(ball(0.2, new THREE.Vector3(0, ro.turretH + 0.12, 0)));
    const turret = new THREE.Mesh(merge(turretParts), this.spinnerMat);
    turret.castShadow = true;
    rotor.add(turret);
    const redTip = new THREE.Mesh(needle(1.15, 0.18, Math.PI), new THREE.MeshStandardMaterial({ color: 0xd8262c, roughness: 0.3, metalness: 0.4 }));
    redTip.position.y = 0.002;
    rotor.add(redTip);
    // 隔片
    const fp = ro.fretPoints;
    const fv = [];
    for (let i = 0; i < fp.length; i += 3) fv.push(new THREE.Vector3(fp[i], fp[i + 1], fp[i + 2]));
    const frets = new THREE.InstancedMesh(new ConvexGeometry(fv), M.brass, W.N);
    frets.frustumCulled = false;
    for (let k = 0; k < W.N; k++) {
      this._q.setFromAxisAngle(UP, -(k + 0.5) * W.pitch);
      this._m4.compose(this._v.set(0, 0, 0), this._q, this._s);
      frets.setMatrixAt(k, this._m4);
    }
    rotor.add(frets);
    // 落格高亮
    const p = W.pitch;
    this.flashes = [];
    for (let i = 0; i < FLASH_SLOTS; i++) {
      const geo = new THREE.LatheGeometry(pocketProf.map((v) => V2(v.x, v.y + 0.015)), 6, Math.PI / 2 - p / 2, p);
      const mat = new THREE.MeshBasicMaterial({ color: 0xffe080, transparent: true, opacity: 0, toneMapped: false, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
      const m = new THREE.Mesh(geo, mat);
      m.visible = false;
      m.renderOrder = 8;
      rotor.add(m);
      this.flashes.push({ mesh: m, t: -1, dur: 1 });
    }
    this._flashNext = 0;

    // 玻璃盖板
    const lidMesh = new THREE.Mesh(
      new THREE.CircleGeometry(W.outerR + 0.05, 96),
      new THREE.MeshPhysicalMaterial({ color: 0xd8f0ff, transparent: true, opacity: 0.06, roughness: 0.02, metalness: 0, depthWrite: false, side: THREE.DoubleSide }),
    );
    lidMesh.rotation.x = -Math.PI / 2;
    lidMesh.position.y = lid;
    lidMesh.renderOrder = 7;
    g.add(lidMesh);

    // 超级阶段的发射口：架在方位圈上的黑铁炮，炮口顺着球甩出去的方向；炮口一盏灯，发射时亮
    const n = wc.launch.superAngles.length;
    for (let i = 0; i < n; i++) {
      const a = wc.launch.superAngles[i] * DEG;
      const dir = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
      const c = new THREE.Vector3((W.outerR + 0.5) * Math.cos(a), lid + 0.42, (W.outerR + 0.5) * Math.sin(a)).addScaledVector(dir, -0.35);
      const barrel = new THREE.CylinderGeometry(0.28, 0.4, 1.1, 14);
      barrel.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir));
      barrel.translate(c.x, c.y, c.z);
      const cap = ball(0.42, c.clone().addScaledVector(dir, -0.55), 12, 8);
      this.addL('iron', barrel, cap);
      this.addL('brass', ring(0.32, 0.06, c.clone().addScaledVector(dir, 0.5), dir, 16, 6));
      const tip = c.clone().addScaledVector(dir, 0.6);
      this.bulb(this.L(tip.x, tip.y, tip.z), 'launch', i, n, 1.5);
    }

    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      this.framePoints.push(this.L((R1 + 0.3) * Math.cos(a), lid + 0.5, (R1 + 0.3) * Math.sin(a)));
    }
  }

  // ---------- 送球管：半边竹子，从画面外下来，竹竿撑着，钻进轮盘 ----------

  _buildTube() {
    const wc = this.cfg.wheel;
    const W = this.ext.wheel.layout;
    const k = this.wk;
    const t = this.ext.tube;
    const pts = t.points.map((p) => new THREE.Vector3(p.x, p.y, p.z));
    const curve = new THREE.CatmullRomCurve3(pts);
    const r = (W.ballR + 0.075) * k;
    this.tubeR = r;
    const tubeL = curve.getLength();
    this.addW('bamboo', halfPipe(curve, r + 0.04, Math.round(tubeL * 8), 0.4));
    // 竹节
    const nRing = Math.round(tubeL / 0.9);
    for (let i = 0; i < nRing; i++) {
      const u = (i + 0.5) / nRing;
      this.addW('bambooRing', ring(r + 0.06, 0.03, curve.getPointAt(u).add(new THREE.Vector3(0, -0.02, 0)), curve.getTangentAt(u), 16, 5));
    }
    // 支架：两根交叉的竹竿，顶上用绳子绑着竹管
    t.posts.forEach((pp, j) => {
      const p = new THREE.Vector3(pp.x, pp.y, pp.z);
      let best = 0;
      let bd = Infinity;
      for (let i = 0; i <= 200; i++) {
        const d = curve.getPointAt(i / 200).distanceTo(p);
        if (d < bd) {
          bd = d;
          best = i / 200;
        }
      }
      const c = curve.getPointAt(best);
      const tan = curve.getTangentAt(best);
      const sideV = new THREE.Vector3().crossVectors(tan, UP).normalize();
      for (const s of [-1, 1]) {
        const foot = c.clone().addScaledVector(sideV, s * 1.1);
        foot.y = this.H(foot.x, foot.z) - 0.2;
        const head = c.clone().addScaledVector(sideV, -s * 0.15).add(new THREE.Vector3(0, -r * 0.6, 0));
        this.addW('bamboo', rod(foot, head, 0.07, 6));
      }
      this.addW('rope', ring(r + 0.07, 0.035, c, tan, 16, 5));
      const n = 3;
      for (let i = 0; i < n; i++) {
        const q = c.clone().addScaledVector(sideV, 0.6 * (i - 1)).add(new THREE.Vector3(0, -0.5 - i * 0.6, 0));
        this.bulb(q, 'post', i + j * 3, n, 0.8);
      }
    });
    // 闸门灯（管口往回一点）：有球在等是红的，放行闪绿
    const gu = Math.max(0, 1 - wc.tube.gateBack / tubeL);
    this.gateMat = new THREE.MeshBasicMaterial({ color: 0xff3020, toneMapped: false });
    const gate = new THREE.Mesh(new THREE.TorusGeometry(r + 0.07, 0.05, 8, 24), this.gateMat);
    gate.quaternion.setFromUnitVectors(AXIS_Z, curve.getTangentAt(gu));
    gate.position.copy(curve.getPointAt(gu));
    this.scene.add(gate);
  }

  // ---------- 出币口：山顶洞口里伸出来、左右摆的木滑槽 ----------

  _buildSpout() {
    const mt = this.ext.mountain;
    const sp = this.cfg.mountain.spout;
    const m = this.cfg.mountain;
    // 滑槽本体用共用的 CoinRailView（两片木板夹着硬币），跟着物理那边的摆角转
    const woodPlate = new THREE.MeshStandardMaterial({ map: this.tex.plankWarm, color: 0xd8b080, roughness: 0.7, metalness: 0.02 });
    this.railView = new CoinRailView({ scene: this.scene, view: this.view, mats: this.M, rail: mt.rail, box: false, plateMat: woodPlate, accent: 0xc89038 });
    // 枢轴：一根从岩石里立起来的木桩 + 黄铜的轴套
    const pv = new THREE.Vector3(sp.pivot.x, sp.pivot.y, sp.pivot.z);
    const R = this.cfg.coin.radius;
    const hub = pv.clone().add(new THREE.Vector3(0, -R - 0.06, 0));
    this.addW('woodDark', rod(new THREE.Vector3(pv.x, heightAt(m, pv.x, pv.z) - 0.4, pv.z), hub, 0.2, 10));
    const ax = new THREE.CylinderGeometry(0.3, 0.3, 0.16, 18);
    ax.translate(hub.x, hub.y, hub.z);
    this.addW('brass', ax);
    // 洞口：俯视的镜头看头墙是侧着的，所以洞口画成贴在坡面上的一个黑洞（顺着地面的法线）+ 一圈岩石拱 + 洞里透出来的火光
    const cz = sp.pivot.z - 0.55;
    const cy = heightAt(m, sp.pivot.x, cz) + 0.03;
    const nrm = new THREE.Vector3(0, 0.2, heightAt(m, 0, cz - 0.1) - heightAt(m, 0, cz + 0.1)).normalize(); // 坡面法线（只看 z 方向的坡）
    const lay = (geo) => {
      geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(AXIS_Z, nrm));
      geo.translate(sp.pivot.x, cy, cz);
      return geo;
    };
    const holeGeo = new THREE.CircleGeometry(1.0, 32);
    holeGeo.scale(1.75, 1.0, 1);
    this.scene.add(new THREE.Mesh(lay(holeGeo), this.mat.dark));
    const glowGeo = new THREE.CircleGeometry(1.0, 24);
    glowGeo.scale(1.2, 0.6, 1);
    glowGeo.translate(0, 0, 0.01);
    this.caveGlowMat = new THREE.MeshBasicMaterial({ color: 0xff9a30, transparent: true, opacity: 0.25, toneMapped: false, depthWrite: false, blending: THREE.AdditiveBlending });
    this.scene.add(new THREE.Mesh(lay(glowGeo), this.caveGlowMat));
    // 洞口两边和后面堆几块大石头（俯视看得出是个洞口）
    {
      let sd = 5;
      const rnd = () => ((sd = (sd * 1664525 + 1013904223) >>> 0) / 4294967296);
      for (const [dx, dz, r] of [[-2.1, 0.1, 0.55], [2.1, 0.0, 0.6], [-1.3, -0.8, 0.45], [1.2, -0.85, 0.5]]) {
        const g = new THREE.DodecahedronGeometry(r, 0);
        g.scale(1, 0.8 + rnd() * 0.4, 1);
        g.rotateY(rnd() * TAU);
        const x = sp.pivot.x + dx;
        const z = cz + dz;
        g.translate(x, heightAt(m, x, z) + r * 0.35, z);
        this.addW('rock', g);
      }
    }
    for (const s of [-1, 1]) {
      const x = sp.pivot.x + s * 2.3;
      const z = cz + 0.3;
      const top = this.torch(x, z, 1.5, heightAt(m, x, z) - 0.1);
      this.bulb(top.clone().add(new THREE.Vector3(0, 0.2, 0)), 'cave', s < 0 ? 0 : 1, 2, 1.0);
    }
    this.cavePos = new THREE.Vector3(sp.pivot.x, cy + 0.5, cz + 0.5);
    // 石拱上一圈小灯
    for (let i = 0; i <= 8; i++) {
      const a = (i / 8) * Math.PI;
      const q = new THREE.Vector3(Math.cos(a) * 2.0, Math.sin(a) * 1.4 + 0.42, 0.25);
      q.applyAxisAngle(new THREE.Vector3(1, 0, 0), -0.25);
      this.bulb(q.add(new THREE.Vector3(sp.pivot.x, cy - 0.3, cz - 0.55)), 'cave', i, 9, 0.8);
    }
    // 木滑槽底下再垫一条宽一点的木槽（俯视时看得清楚是一段槽），跟着 railView.frame 转
    {
      const len = mt.rail.len;
      const trough = new THREE.Mesh(merge([box(-0.32, 0.32, -R - 0.14, -R - 0.04, -0.2, len + 0.1), box(-0.32, -0.24, -R - 0.14, -R + 0.22, -0.2, len + 0.1), box(0.24, 0.32, -R - 0.14, -R + 0.22, -0.2, len + 0.1)]), woodPlate);
      trough.castShadow = true;
      this.railView.frame.add(trough);
    }
    // 取景：洞口和槽口能扫到的地方、山的几处高点
    this.framePoints.push(new THREE.Vector3(sp.pivot.x, cy + 1.8, cz), new THREE.Vector3(sp.pivot.x - 3, cy + 1.6, cz), new THREE.Vector3(sp.pivot.x + 3, cy + 1.6, cz));
    for (const [x, z] of [[-5.5, -8.2], [4.6, -7.0], [0, -10.5], [-7.5, -3.0], [6.5, -5.0]]) this.framePoints.push(new THREE.Vector3(x, heightAt(m, x, z), z));
  }

  // ---------- 出球槽：两只朗姆酒桶 + 半边竹子的槽 ----------

  _buildChutes() {
    const cc = this.cfg.chutes;
    const bm = this.view.ballMeshes;
    const r = this.cfg.ball.radius;
    this.chuteLamps = {};
    this.chuteMouth = {};
    const R = cc.jarR;
    for (const [color, ch] of Object.entries(this.ext.chutes)) {
      if (color === 'gold') continue;
      const j = new THREE.Vector3(ch.jar.x, ch.jar.y, ch.jar.z);
      // 酒桶：车出来的腰鼓形 + 三道铁箍 + 一道按球的颜色涂的漆带；桶口敞着，里面露出几个球
      const h = R * 2.1;
      const prof = [];
      for (let i = 0; i <= 8; i++) {
        const y = -h / 2 + (h * i) / 8;
        prof.push(new THREE.Vector2(R * (0.84 + 0.16 * Math.cos((Math.PI * y) / h)), y));
      }
      const barrel = new THREE.LatheGeometry(prof, 24);
      barrel.translate(j.x, j.y, j.z);
      const tex = new THREE.MeshStandardMaterial({ map: plankTexture('warm', { boards: 10, nails: false }), roughness: 0.8 });
      tex.map.rotation = Math.PI / 2;
      tex.map.repeat.set(1, 1.6);
      const bmesh = new THREE.Mesh(barrel, tex);
      bmesh.castShadow = true;
      this.scene.add(bmesh);
      for (const f of [-0.38, 0.38]) this.addW('iron', ring(R * 0.92, 0.035, j.clone().add(new THREE.Vector3(0, f * h, 0)), UP, 28, 6));
      this.addW(color === 'red' ? 'redPaint' : 'blackPaint', ring(R * 1.0, 0.07, j.clone(), UP, 28, 6));
      const lidD = new THREE.CylinderGeometry(R * 0.82, R * 0.82, 0.04, 24);
      lidD.translate(j.x, j.y + h / 2 - 0.25, j.z);
      this.addW('woodDark', lidD);
      const deco = [];
      for (const [dx, dz] of [[-0.2, 0.1], [0.2, -0.08], [0.02, 0.22], [-0.05, -0.22]]) {
        const b = new THREE.SphereGeometry(r * 0.85, 18, 12);
        b.translate(j.x + dx, j.y + h / 2 - 0.25 + r * 0.7, j.z + dz);
        deco.push(b);
      }
      this.scene.add(new THREE.Mesh(merge(deco), bm[color].material));
      // 木架子：四条腿落到地上
      const y0 = j.y - h / 2;
      this.addW('woodDark', box(j.x - R, j.x + R, y0 - 0.12, y0, j.z - R, j.z + R));
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const fx = j.x + sx * R * 0.85;
        const fz = j.z + sz * R * 0.85;
        this.addW('woodDark', rod(new THREE.Vector3(fx, this.H(fx, fz) - 0.3, fz), new THREE.Vector3(fx, y0 - 0.1, fz), 0.07, 6));
      }
      // 竹槽
      const pts = ch.points.map((p) => new THREE.Vector3(p.x, p.y, p.z));
      const curve = new THREE.CatmullRomCurve3(pts);
      this.addW('bamboo', halfPipe(curve, cc.tubeR, 60, 0.35));
      for (const u of [0.15, 0.4, 0.65, 0.88]) this.addW('bambooRing', ring(cc.tubeR + 0.03, 0.03, curve.getPointAt(u), curve.getTangentAt(u), 16, 5));
      // 槽中段一根竹竿撑到地上
      {
        const p = curve.getPointAt(0.45);
        this.addW('bamboo', rod(new THREE.Vector3(p.x, this.H(p.x, p.z) - 0.2, p.z), new THREE.Vector3(p.x, p.y - cc.tubeR, p.z), 0.06, 6));
      }
      // 槽口：黄铜的口圈 + 一盏按球的颜色亮的灯
      const end = curve.getPointAt(1);
      const tan = curve.getTangentAt(1);
      this.addW('brass', ring(cc.tubeR + 0.03, 0.05, end, tan, 24, 8));
      const lampMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 8), lampMat);
      lamp.position.copy(end).add(new THREE.Vector3(0, cc.tubeR + 0.12, 0));
      this.scene.add(lamp);
      this.chuteLamps[color] = lampMat;
      this.chuteMouth[color] = end;
    }
  }

  // ---------- 藏宝箱口（出币口外的小篮子） ----------

  _buildBasket() {
    const bk = this.ext.basket;
    const L = this.sim.layout;
    const hb = buildHoopBasket(bk, { netColor: 0xe0bf86 });
    this.basketMat = hb.hoopMat;
    this.basketGlow = hb.glow;
    this.scene.add(hb.group);
    this.addW('gold', ...hb.mounts);
    // 出币槽前挡板顶上、篮子两侧各一支火把
    const wallY = -1.0;
    for (const s of [-1, 1]) {
      const px = bk.x + s * (bk.A + 0.55);
      const top = this.torch(px, L.trayZ + 0.15, 0.8, wallY);
      this.bulb(top.clone().add(new THREE.Vector3(0, -0.25, 0)), 'basket', s < 0 ? 0 : 1, 2, 1.1);
    }
  }

  // ---------- 石台：两侧墙顶上的一串灯泡（绳子 + 竹竿）、沙滩上的火把、推币机前面的一堆金币 ----------

  _buildTerrace() {
    const g = this.cfg.geo;
    const L = this.sim.layout;
    const W = g.halfW;
    const T = g.sideT;
    const BACK = W + T + 0.3;
    // 推板两侧直墙顶 + 两条腰的漏币槽外壁顶：一根绳子挂一串灯，几根竹竿撑着
    const y = g.sideH + 0.35;
    const lineFor = (s) => [
      new THREE.Vector3(s * (W + T * 0.5), y, g.backWallZ + 0.2),
      new THREE.Vector3(s * (W + T * 0.5), y, g.flareZ0),
      new THREE.Vector3(s * (L.bed.halfW1 + T * 0.5 + 0.1), y, g.bedFrontZ),
    ];
    let k = 0;
    for (const s of [-1, 1]) {
      const pts = lineFor(s);
      for (let i = 0; i + 1 < pts.length; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        this.addW('rope', rod(a, b, 0.025, 4));
        const n = Math.round(a.distanceTo(b) / 0.55);
        for (let j = 0; j < n; j++) this.bulb(a.clone().lerp(b, (j + 0.5) / n).add(new THREE.Vector3(0, -0.06, 0)), 'string', k++, 0, 0.85);
      }
      for (const p of pts) this.addW('bamboo', rod(new THREE.Vector3(p.x, g.sideH - 0.05, p.z), p.clone().add(new THREE.Vector3(0, 0.12, 0)), 0.05, 6));
    }
    for (const b of this.bulbs) if (b.grp === 'string') b.n = k;
    // 沙滩上的几支火把（没有灯光，只有火苗）
    for (const [x, z] of [[-8.2, 3.2], [-8.6, -2.2], [8.4, 4.8], [8.8, -1.6], [-6.4, 9.6], [5.4, 9.8], [8.2, -10.6], [-2.6, -13.2]]) this.torch(x, z, 1.7);
    // 码头（第二层）前面沙滩上的一小堆金币 + 一只半埋的箱子（装饰）
    const pile = [];
    const rnd = (() => {
      let s = 9;
      return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    })();
    const cx = -8.6;
    const cz = 7.6;
    const gy = this.H(cx, cz);
    for (let i = 0; i < 40; i++) {
      const a = rnd() * TAU;
      const rr = Math.sqrt(rnd()) * 0.9;
      const c = new THREE.CylinderGeometry(0.28, 0.28, 0.06, 14);
      c.rotateX((rnd() - 0.5) * 0.8);
      c.rotateZ((rnd() - 0.5) * 0.8);
      c.translate(cx + Math.cos(a) * rr, gy + 0.05 + (0.9 - rr) * 0.45 + rnd() * 0.05, cz + Math.sin(a) * rr);
      pile.push(c);
    }
    this.addW('gold', ...pile);
    this.addW('woodDark', box(cx + 0.4, cx + 1.6, gy - 0.3, gy + 0.55, cz - 1.5, cz - 0.6));
    this.addW('iron', box(cx + 0.38, cx + 1.62, gy + 0.1, gy + 0.2, cz - 1.52, cz - 0.58));
    void BACK;
  }

  // ---------- 合并不动的零件 ----------

  _finishStatic() {
    for (const [key, list] of Object.entries(this.parts)) {
      if (!list.length) continue;
      const m = new THREE.Mesh(merge(list), this.mat[key]);
      if (this.shadowKeys.has(key)) {
        m.castShadow = true;
        m.receiveShadow = true;
      }
      this.scene.add(m);
    }
    this.parts = null;
    this.glassParts = null;
  }

  // ---------- 灯泡：一个 InstancedMesh，每帧逐个改颜色 ----------

  _buildBulbs() {
    const n = this.bulbs.length;
    const mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.1, 10, 7), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), n);
    mesh.frustumCulled = false;
    const q = new THREE.Quaternion();
    this.bulbs.forEach((b, i) => {
      this._m4.compose(b.p, q, this._v.set(b.s, b.s, b.s));
      mesh.setMatrixAt(i, this._m4);
      mesh.setColorAt(i, B_WARM);
    });
    mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.bulbMesh = mesh;
    this.scene.add(mesh);
  }

  // ---------- 球 / 山上的硬币 ----------

  _buildBalls() {
    const R = this.ext.wheel.layout.ballR;
    const geo = new THREE.SphereGeometry(R, 20, 14);
    this.wheelBalls = new THREE.InstancedMesh(geo, this.mat.steel, MAX_BALLS);
    this.wheelBalls.count = 0;
    this.wheelBalls.frustumCulled = false;
    this.wheelBalls.castShadow = true;
    this.wheelGroup.add(this.wheelBalls);
    this.tubeBallMesh = new THREE.InstancedMesh(geo, this.mat.steel, MAX_BALLS);
    this.tubeBallMesh.count = 0;
    this.tubeBallMesh.frustumCulled = false;
    this.scene.add(this.tubeBallMesh);
    const bm = this.view.ballMeshes;
    const bgeo = new THREE.SphereGeometry(this.cfg.ball.radius, 18, 12);
    this.chuteBallMesh = {};
    for (const color of ['red', 'blue', 'gold']) {
      if (!bm[color]) continue;
      const m = new THREE.InstancedMesh(bgeo, bm[color].material, 8);
      m.count = 0;
      m.frustumCulled = false;
      this.scene.add(m);
      this.chuteBallMesh[color] = m;
    }
    // 山上正在往下滑的硬币（山的世界里的真刚体）：和台面上的硬币同一套几何和材质
    const cm = this.view.coinMesh;
    this.mCoins = new THREE.InstancedMesh(cm.geometry, cm.material, MAX_MCOINS);
    this.mCoins.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mCoins.castShadow = true;
    this.mCoins.receiveShadow = true;
    this.mCoins.frustumCulled = false;
    this.mCoins.count = 0;
    this.scene.add(this.mCoins);
  }

  // ---------- 灯光 ----------

  _buildLights() {
    // 黄昏的海岛：主光源偏暖、天光偏青
    const key = this.view.keyLight;
    if (key) {
      // 光从画面左上方（+z、远侧）斜照过来：山的两岸一明一暗，沟和峰看得出高低
      key.color.set(0xffd8a8);
      key.intensity = 2.6;
      key.position.set(-9, 20, 13);
    }
    this.scene.traverse((o) => {
      if (o.isHemisphereLight) {
        o.color.set(0xbfe6ff);
        o.groundColor.set(0x5a4024);
        o.intensity = 0.75;
      }
    });
    // 轮盘正上方的补光
    const lamp = new THREE.PointLight(0xfff0dc, 34, 22, 1.4);
    lamp.position.copy(this.wheelC).add(new THREE.Vector3(1.5, 7, 0));
    // 山顶洞口的火光、出币口的火把光
    const cave = new THREE.PointLight(0xff9a40, 16, 9, 1.6);
    cave.position.copy(this.cavePos).add(new THREE.Vector3(0, 1.2, 1.0));
    const front = new THREE.PointLight(0xffa850, 10, 7, 1.7);
    front.position.set(0, 0.8, this.sim.layout.trayZ + 0.6);
    // 远侧一盏青色的、近侧一盏品红的（颜色每帧跟着霓虹走）
    const left = new THREE.PointLight(0x35e6ff, 18, 20, 1.5);
    left.position.set(-7.5, 4.5, 2.5);
    const right = new THREE.PointLight(0xff3fb4, 16, 18, 1.5);
    right.position.copy(this.wheelC).add(new THREE.Vector3(6.0, 2.5, 2));
    this.scene.add(lamp, cave, front, left, right);
    this.wheelLamp = lamp;
    this.fireLights = [cave, front];
    this.sideLamps = [left, right];
  }

  // 主光源的阴影范围：山、沉船、帆都盖进去
  _fitShadow() {
    const key = this.view.keyLight;
    if (!key) return;
    const cam = key.shadow.camera;
    const f = new THREE.Vector3().subVectors(key.target.position, key.position).normalize();
    const r = new THREE.Vector3().crossVectors(f, UP).normalize();
    const u = new THREE.Vector3().crossVectors(r, f);
    const L = this.sim.layout;
    const c = this.wheelC;
    const h = this.hull;
    const pts = [
      new THREE.Vector3(L.outerHalfW + 2.5, -2, L.trayZ + 2),
      new THREE.Vector3(-L.outerHalfW - 3, -2, L.trayZ + 2),
      new THREE.Vector3(-9, 9, -9),
      new THREE.Vector3(8, 4, -8),
      new THREE.Vector3(c.x + h.hw + 1, -2, h.bow - 1),
      new THREE.Vector3(c.x - h.hw - 1, -2, h.bow - 1),
      this.mastTop,
      this.C(-CON.signW / 2, this.conD, 0),
      this.C(CON.signW / 2, this.conD, 0),
    ];
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    let z1 = -Infinity;
    for (const p of pts) {
      const d = p.clone().sub(key.position);
      x0 = Math.min(x0, d.dot(r));
      x1 = Math.max(x1, d.dot(r));
      y0 = Math.min(y0, d.dot(u));
      y1 = Math.max(y1, d.dot(u));
      z1 = Math.max(z1, d.dot(f));
    }
    cam.left = x0 - 1;
    cam.right = x1 + 1;
    cam.bottom = y0 - 1;
    cam.top = y1 + 1;
    cam.near = 1;
    cam.far = z1 + 6;
    cam.updateProjectionMatrix();
    key.shadow.mapSize.set(4096, 4096);
    key.shadow.normalBias = 0.03;
  }

  // 金库 / 飘台：finale 在画面扩展之后才建，第一帧再换皮（玻璃藏宝箱：木头底座 + 黄铜包角；飘台的台身换成木头）
  _reskinFinale() {
    const fin = this.view.finale;
    if (!fin) return;
    this._finaleDone = true;
    const wood = new THREE.MeshStandardMaterial({ map: this.tex.plankDark, color: 0xd0a070, roughness: 0.75, metalness: 0.05 });
    const brass = this.mat.brass;
    const swap = (grp) =>
      grp.traverse((o) => {
        if (!o.isMesh || Array.isArray(o.material)) return;
        const m = o.material;
        if (!m.isMeshStandardMaterial || m.transparent || m === this.M.gold) return;
        const c = m.color;
        // 紫色 / 深色的漆面 → 木头；镀铬 → 黄铜
        if (m === this.M.chrome) o.material = brass;
        else if (c && c.r < 0.35 && c.g < 0.3 && c.b < 0.45 && !m.map) o.material = wood;
      });
    swap(fin.vault.group);
    if (fin.deck) swap(fin.deck.group);
    // 藏宝箱顶上的四道铁皮箍（沿玻璃柜的立面竖着包下来）
    const g = this.sim.vault.geo;
    const y0 = g.funnelTop;
    const y1 = g.top + 0.05;
    const strap = merge(
      [-0.33, 0.33].flatMap((f) => [
        box(g.x - g.w / 2 - 0.2, g.x + g.w / 2 + 0.2, y1 - 0.02, y1 + 0.06, g.z + f * g.d - 0.06, g.z + f * g.d + 0.06),
        box(g.x + g.w / 2 + 0.12, g.x + g.w / 2 + 0.2, y0, y1, g.z + f * g.d - 0.06, g.z + f * g.d + 0.06),
        box(g.x - g.w / 2 - 0.2, g.x - g.w / 2 - 0.12, y0, y1, g.z + f * g.d - 0.06, g.z + f * g.d + 0.06),
      ]),
    );
    const sm = new THREE.Mesh(strap, brass);
    sm.castShadow = true;
    fin.vault.group.add(sm);
  }

  // ---------- 事件 ----------

  onEvent(e) {
    const view = this.view;
    switch (e.type) {
      case 'basket':
        this.basketFlash = 1;
        this.flash = Math.max(this.flash, 0.35);
        break;
      case 'result': {
        const sup = e.mode === 'super';
        this.flash = Math.max(this.flash, e.seg.jackpot || e.seg.reward.super ? 1.6 : sup ? 1.1 : 0.75);
        if (e.index >= 0) {
          const f = this.flashes[this._flashNext];
          this._flashNext = (this._flashNext + 1) % this.flashes.length;
          const W = this.ext.wheel.layout;
          f.mesh.rotation.y = -e.index * W.pitch;
          f.t = 0;
          f.dur = this.wheelCfg.timing.show;
          f.mesh.material.color.set(sup ? 0xffc23a : e.seg.color === 'red' ? 0xff8090 : e.seg.color === 'green' ? 0x80ffb0 : 0xd0e4ff);
          f.mesh.visible = true;
        }
        break;
      }
      case 'wheelMode':
        if (e.mode === 'super') this.flash = 1.8;
        break;
      case 'special':
        if (e.phase === 'start') {
          this.flash = 1.8;
          const p = this.displayPos;
          view.burst(p.x, p.y, p.z, 70, e.name === 'red' ? 0xff4050 : 0xdfe6ff, 7);
        }
        break;
      case 'slotResult':
        if (e.triple) {
          this.flash = 1.6;
          const p = this.displayPos;
          view.burst(p.x, p.y, p.z, 70, 0xffe27a, 7);
        }
        break;
      case 'payout':
        if (e.credit || e.big) this.flash = Math.max(this.flash, 1.2);
        break;
    }
  }

  // ---------- 每帧 ----------

  update(dt, rules) {
    this.time += dt;
    const t = this.time;
    const ext = this.ext;
    const lot = rules.wheel;
    const sb = lot.superBlend || 0;
    const M = this.mat;
    if (!this._finaleDone) this._reskinFinale();

    const theme = rules.theme;
    const tb = theme === 'red' || theme === 'blue' ? 1 : 0;
    this.themeBlend += (tb - this.themeBlend) * Math.min(1, dt * 4);
    if (tb) this.themeColor.copy(theme === 'red' ? B_RED : B_SILVER);
    const tk = this.themeBlend;
    this.flash = Math.max(0, this.flash - dt * 1.8);
    const fl = Math.min(1, this.flash);
    const spinning = lot.state === 'spin';

    this.island.update(dt, t);

    // 霓虹 / 侧光：呼吸；超级阶段变金；特殊状态染色；中奖时猛亮
    const breathe = (ph) => 0.78 + 0.22 * Math.sin(t * 2.1 + ph);
    let i = 0;
    for (const key of ['neonA', 'neonB', 'neonC']) {
      M[key].color.copy(this.neonBase[key]).lerp(B_GOLD, sb).lerp(this.themeColor, tk * 0.85).multiplyScalar(breathe(i * 2.1) + fl * 0.9);
      i++;
    }
    this.sideLamps[0].color.copy(this.neonBase.neonA).lerp(B_GOLD, sb).lerp(this.themeColor, tk);
    this.sideLamps[1].color.copy(this.neonBase.neonB).lerp(B_GOLD, sb).lerp(this.themeColor, tk);
    this.sideLamps[0].intensity = this.sideLamps[1].intensity = 16 * (0.85 + 0.15 * Math.sin(t * 2.1)) + 26 * fl;
    this.wheelLamp.intensity = 34 + 26 * fl + 10 * sb;
    this.wheelLamp.color.setRGB(1, 0.94, 0.86).lerp(B_GOLD, sb * 0.6);
    // 火把：火苗抖、火光跟着闪
    const flick = (ph) => 0.75 + 0.15 * Math.sin(t * 11 + ph) + 0.1 * Math.sin(t * 23 + ph * 1.7);
    for (const f of this.flames) {
      const k = flick(f.ph);
      f.mesh.scale.set(0.9 + 0.15 * (1 - k), k * 1.3, 0.9 + 0.15 * (1 - k));
    }
    M.flame.color.copy(B_FIRE).lerp(B_GOLD, sb * 0.6).lerp(this.themeColor, tk * 0.4).multiplyScalar(1.1 + fl * 0.6);
    this.fireLights[0].intensity = 16 * flick(0.3) + 10 * fl;
    this.fireLights[1].intensity = 10 * flick(2.1) + 8 * this.basketFlash;
    this.caveGlowMat.opacity = 0.2 + 0.1 * flick(1.1) + 0.5 * this.railFlash;
    // 招牌、方位圈：亮度跟着呼吸，中奖时闪，超级阶段偏金
    this.titleMat.emissiveIntensity = 0.45 + 0.1 * Math.sin(t * 2.6) + 0.5 * fl;
    this.titleMat.emissive.setRGB(1, 1, 1).lerp(B_GOLD, sb * 0.5).lerp(this.themeColor, tk * 0.3);
    this.lightRingMat.emissiveIntensity = 0.5 + 0.12 * Math.sin(t * 3.1) + 0.7 * fl + 0.3 * sb + (spinning ? 0.15 : 0);
    this.lightRingMat.emissive.setRGB(1, 1, 1).lerp(B_GOLD, sb * 0.7).lerp(this.themeColor, tk * 0.5);
    this.shellMat.emissive.copy(B_GOLD).multiplyScalar(sb * 0.25);
    for (const key of ['wood', 'woodDark', 'cloth']) M[key].emissive.copy(B_GOLD).multiplyScalar(sb * (0.12 + 0.05 * Math.sin(t * 9)));

    this._updateBulbs(t, lot, sb, tk, fl, spinning);

    // 旗子：顶点按波浪重摆（离旗杆越远摆得越大）
    {
      const pos = this.flag.mesh.geometry.attributes.position;
      const b = this.flag.base;
      for (let k = 0; k < pos.count; k++) {
        const x = b[k * 3];
        pos.setZ(k, Math.sin(t * 6 - x * 3.2) * 0.14 * x);
      }
      pos.needsUpdate = true;
      this.flag.mesh.material.emissive.copy(B_GOLD).multiplyScalar(sb * 0.4);
    }

    // 出币口的木滑槽：跟着物理那边的摆角转；有硬币滚出槽口时洞口的光闪一下
    this.railView.update(dt);
    if (ext.railKick > 0) {
      this.railFlash = 1;
      ext.railKick = 0;
    }
    this.railFlash = Math.max(0, this.railFlash - dt * 5);

    // 山上的硬币
    {
      const mc = ext.mountain.coins;
      let n = 0;
      for (const c of mc) {
        if (n >= MAX_MCOINS) break;
        const p = c.body.translation();
        const q = c.body.rotation();
        this._m4.compose(this._v.set(p.x, p.y, p.z), this._q.set(q.x, q.y, q.z, q.w), this._s.set(1, 1, 1));
        this.mCoins.setMatrixAt(n++, this._m4);
      }
      this.mCoins.count = n;
      this.mCoins.instanceMatrix.needsUpdate = true;
    }

    // 出球槽：槽里滚的小球、槽口的灯
    const cnt = { red: 0, blue: 0, gold: 0 };
    for (const b of ext.chuteBalls) {
      const m = this.chuteBallMesh[b.color];
      if (!m || cnt[b.color] >= m.instanceMatrix.count) continue;
      this._v.set(b.tz || 0, 0, -(b.tx || 0));
      if (this._v.lengthSq() < 1e-6) this._v.set(1, 0, 0);
      this._q.setFromAxisAngle(this._v.normalize(), b.spin);
      this._m4.compose(this._s.set(b.x, b.y, b.z), this._q, this._v.set(1, 1, 1));
      m.setMatrixAt(cnt[b.color]++, this._m4);
    }
    this._s.set(1, 1, 1);
    if (this.chuteBallMesh.gold) {
      this.chuteBallMesh.gold.count = cnt.gold;
      this.chuteBallMesh.gold.instanceMatrix.needsUpdate = true;
    }
    for (const color of ['red', 'blue']) {
      const m = this.chuteBallMesh[color];
      m.count = cnt[color];
      m.instanceMatrix.needsUpdate = true;
      if (ext.chuteKick[color] > 0) {
        ext.chuteKick[color] = 0;
        this.chuteFlash[color] = 1;
        const p = this.chuteMouth[color];
        this.view.burst(p.x, p.y, p.z + 0.2, 10, color === 'red' ? 0xff5060 : 0xd0d8ff, 2.5);
      }
      this.chuteFlash[color] = Math.max(0, this.chuteFlash[color] - dt * 1.6);
      const lm = this.chuteLamps[color];
      if (color === 'red') lm.color.setRGB(1, 0.18, 0.22);
      else lm.color.setRGB(0.82, 0.88, 1);
      lm.color.multiplyScalar(0.35 + 0.15 * Math.sin(t * 2.4 + (color === 'red' ? 0 : 1.6)) + 1.4 * this.chuteFlash[color] + (cnt[color] ? 0.4 : 0));
    }

    // 藏宝箱口（固定不动，进筐时闪一下）
    this.basketFlash = Math.max(0, this.basketFlash - dt * 1.6);
    this.basketGlow.material.opacity = this.basketFlash * 0.85;
    this.basketMat.emissive.setRGB(1, 0.6, 0.1).multiplyScalar(0.4 + 0.15 * Math.sin(t * 3) + this.basketFlash * 1.6);

    // 闸门灯
    const waiting = lot.tubeBalls && lot.tubeBalls.some((b) => !b.released && b.v === 0);
    if (lot.gateFlash > 0) this.gateMat.color.setRGB(0.3, 1, 0.45);
    else if (waiting) this.gateMat.color.setRGB(1, 0.15 + 0.1 * Math.sin(t * 8), 0.1);
    else this.gateMat.color.setRGB(0.5, 0.32, 0.08);

    // 轮盘
    const wheel = ext.wheel;
    this.rotor.rotation.y = wheel.angle;
    this.spinnerMat.emissive.setRGB(1, 0.6, 0.1).multiplyScalar(sb * (0.5 + 0.35 * Math.sin(t * 10)) + fl * 0.25);
    this.superPockets.visible = this.superBand.visible = sb > 0.01;
    this.superPocketMat.opacity = this.superBandMat.opacity = Math.min(1, sb * 1.2);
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

    this.display.update(dt, rules);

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
    this.wheelBalls.count = n;
    this.wheelBalls.instanceMatrix.needsUpdate = true;
    n = 0;
    this._s.setScalar(this.wk);
    for (const b of lot.tubeBalls || []) {
      if (n >= MAX_BALLS) break;
      this._v.set(b.tz || 0, 0, -(b.tx || 0));
      if (this._v.lengthSq() < 1e-6) this._v.set(1, 0, 0);
      this._q.setFromAxisAngle(this._v.normalize(), b.spin);
      m4.compose(this._v.set(b.x, b.y, b.z), this._q, this._s);
      this.tubeBallMesh.setMatrixAt(n++, m4);
    }
    this._s.set(1, 1, 1);
    this.tubeBallMesh.count = n;
    this.tubeBallMesh.instanceMatrix.needsUpdate = true;
  }

  // 灯泡的花样：平时慢慢追逐，转盘转的时候加快，中奖时全场一起闪，超级阶段变金、特殊状态染色
  _updateBulbs(t, lot, sb, tk, fl, spinning) {
    const mesh = this.bulbMesh;
    const c = this._c;
    const base = this._c2;
    const cyc = [B_WARM, B_PINK, B_CYAN, B_GREEN];
    const blink = Math.floor(t * 9) % 2;
    for (let k = 0; k < this.bulbs.length; k++) {
      const b = this.bulbs[k];
      let on = 0;
      base.copy(B_WARM);
      switch (b.grp) {
        case 'string':
        case 'deck': {
          const sp = b.grp === 'deck' ? (spinning ? 12 : 5) + 9 * sb : 4 + 9 * sb;
          const step = Math.floor(t * sp) * (b.grp === 'deck' ? -1 : 1);
          const d = (((b.i - step) % 4) + 4) % 4;
          on = d === 0 ? 1 : d === 1 ? 0.5 : 0.18;
          base.copy(cyc[b.i % 4]);
          break;
        }
        case 'rim': {
          if (spinning || sb > 0.5) {
            const head = (t * (14 + 10 * sb)) % b.n;
            const d = (((b.i - head) % b.n) + b.n) % b.n;
            on = Math.max(0.12, 1 - d / 9);
          } else on = (b.i + Math.floor(t * 2)) % 2 ? 1 : 0.15;
          break;
        }
        case 'title':
        case 'display': {
          const step = Math.floor(t * 6);
          on = (((b.i + (b.grp === 'title' ? step : -step)) % 3) + 3) % 3 === 0 ? 1 : 0.16;
          base.copy(b.grp === 'title' ? B_WARM : B_CYAN);
          break;
        }
        case 'post':
          on = (((b.i - Math.floor(t * 8)) % 4) + 4) % 4 === 0 ? 1 : 0.15;
          base.copy(B_PINK);
          break;
        case 'cave':
          on = 0.45 + 0.3 * Math.sin(t * 4 + b.i * 0.9) + this.railFlash * 1.2;
          base.copy(B_FIRE);
          break;
        case 'basket':
          on = Math.max(0.3 + 0.7 * ((Math.floor(t * 3) + b.i) % 2), this.basketFlash * 2);
          base.copy(B_GOLD);
          break;
        case 'launch': {
          const f = lot.launchFlash ? lot.launchFlash[b.i] || 0 : 0;
          on = 0.1 + f * 2.2 + sb * (0.5 + 0.4 * Math.sin(t * 7 + b.i * 1.3));
          base.copy(B_GOLD);
          break;
        }
      }
      c.copy(base).lerp(B_GOLD, sb * 0.85).lerp(this.themeColor, tk * 0.7);
      if (fl > 0.02) {
        const pop = fl * (0.6 + 0.4 * blink);
        c.lerp(B_WHITE, pop * 0.6);
        on = Math.max(on, pop);
      }
      c.multiplyScalar(Math.min(1.6, on));
      mesh.setColorAt(k, c);
    }
    mesh.instanceColor.needsUpdate = true;
  }
}

export default function view(ctx) {
  return new M4View(ctx);
}
