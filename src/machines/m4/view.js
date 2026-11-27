// 第四关「横推轮盘机」的画面扩展（入口 levels/level4.entry.js 的 view）。只读 sim.ext / rules 的状态，不参与物理。
// 几何都来自物理那边（sim.ext 的进币轨 / 送球管 / 出球槽，wheel.layout 的轮盘剖面，cfg.basket 的篮圈），看到的和算的一致。
//
// 视角：从上往下俯视（level4.js 的 camera：相机在机器 +x 那一侧的高处，俯角 60°）。画面左 = 世界 +z（出币口），
// 画面右 = −z，画面下 = +x（近处），画面上 = −x（远处）。整个画面分两栏：
//   左栏      推币机本体（核心画的）：出币口和小篮圈在最左边，推板在中间左右推，背板的矮墙和进币轨在右边
//   右栏      巨型轮盘：水平放在一座八角轮盘台上（靠近镜头那一半），远侧是一座斜面朝着镜头的控制台
//             （标题灯牌 + 显示屏）；送球管从右上方画面外的高处下来，两根灯柱卡着它，从盘的右边钻进盖板
//
// 画了这些：
//   地台      一整块很大的地毯（画面外也铺满），推币机脚下一圈橙色裙边 + 霓虹 + 一圈追逐灯
//   轮盘台    八角形的台身（菱形格贴面 + 金边 + 霓虹圈 + 一圈灯泡），轮盘坐在上面
//   巨型轮盘  外壳、灯箱圈 + 一圈灯泡、外圈轨道、菱形挡块、转子（37 个红黑绿格子 + 数字 + 隔片 + 转塔）、
//             玻璃盖板、一圈超级阶段的发射口；盘上的钢珠、落格高亮。超级阶段格子贴图换成 ×倍数之后的金色那张
//   送球管    从画面外下来的玻璃管 + 金环 + 两根带灯的支柱 + 管口的闸门灯
//   控制台    斜面正对镜头：显示屏（display.js）+ 标题灯牌（只写英文名和关号），四周一圈灯泡
//   机尾      背板那截矮墙（刮币的）、推板电机箱、电机箱上面的两根导轨和进币轨的滑车；
//             进币轨本身用共用的 CoinRailView（两片半高的金属片夹着硬币），上端加了一个跟着走的币斗
//   出球槽    电机箱上一红一黑两个玻璃罐 + 两条往下斜的玻璃槽（越过矮墙），槽里滚的小球、槽口的灯
//   小篮圈    出币口外面固定的金色篮圈 + 网兜 + 两根支脚，进筐时闪一下
// 另外在这里动了几样核心画的东西（都只是藏起来 / 换贴图，没有改核心文件）：
//   核心的显示器、背板后面的机壳和顶罩、近侧墙顶上的品红灯带、背板立柱上的竖灯带藏掉；
//   黑球（规则里的 'blue'）贴上一圈发亮的条纹；主光源的阴影范围扩大到能盖住轮盘和控制台；
//   OrbitControls 的俯角上限放开（核心默认最多俯视 58°）。
//
// 性能：不动的零件按材质合并（每种材质一个网格），所有灯泡是一个 InstancedMesh（逐个改颜色），贴图只画一次。
import * as THREE from 'three';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CoinRailView } from '../common/coinRailView.js';
import { Display } from './display.js';
import {
  floorTexture,
  panelTexture,
  pocketRingTexture,
  lightRingTexture,
  apronTexture,
  titleStripTexture,
  TITLE_W,
  TITLE_H,
  blackBallTextures,
} from './textures.js';

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const MAX_BALLS = 24;
const FLASH_SLOTS = 6;
const UP = new THREE.Vector3(0, 1, 0);
const AXIS_Z = new THREE.Vector3(0, 0, 1);

const FLOOR_Y = -3.56; // 地台顶面：比核心下半截机身的顶面（−3.5）低一点点，免得两个面叠在一起闪
// 轮盘台和控制台的尺寸（世界单位）
const TABLE = { gap: 0.35, plinth: 0.85, plinthH: 0.5 }; // 台身比灯箱圈大出 gap；底座再大出 plinth
const CON = {
  back: 1.15, // 控制台的前沿离轮盘灯箱圈外沿多远（往远处）
  shift: 0.9, // 控制台中心比盘心往画面左边（+z）挪多少，右边让给送球管
  frontY: 1.2, // 前沿（斜面下沿）的高度
  width: 7.6, // 沿画面横向的宽度
  dispW: 5.6, // 显示屏的宽
  titleW: 7.0, // 标题灯牌的宽
  pad: 0.3,
};

// 灯泡的几种颜色
const B_WARM = new THREE.Color(1.0, 0.86, 0.55);
const B_PINK = new THREE.Color(1.0, 0.35, 0.75);
const B_CYAN = new THREE.Color(0.3, 0.92, 1.0);
const B_GOLD = new THREE.Color(1.0, 0.72, 0.16);
const B_RED = new THREE.Color(1.0, 0.2, 0.22);
const B_WHITE = new THREE.Color(1, 1, 1);
const B_SILVER = new THREE.Color(0.85, 0.9, 1.0);

// ---------- 小工具 ----------

// 透明的管子 / 玻璃：正对着看几乎全透，越斜越亮（圆管和球罐的轮廓自然就出来了）
function glassMaterial(color, a0, a1, power) {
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

// 合并之前把几何体统一成「不带索引、只有 position / normal / uv」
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

// 盒子。tile > 0：贴图按世界尺寸平铺（一个贴图单位 = tile），花纹在大小不同的面上疏密一致
function box(x0, x1, y0, y1, z0, z1, tile = 0) {
  const w = x1 - x0;
  const h = y1 - y0;
  const d = z1 - z0;
  const g = new THREE.BoxGeometry(w, h, d);
  if (tile) {
    const uv = g.attributes.uv;
    const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]]; // 六个面：±x、±y、±z
    for (let f = 0; f < 6; f++) {
      for (let i = 0; i < 4; i++) {
        const k = f * 4 + i;
        uv.setXY(k, (uv.getX(k) * dims[f][0]) / tile, (uv.getY(k) * dims[f][1]) / tile);
      }
    }
  }
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return g;
}

// 把几何体的 uv 整体放大（平铺贴图用）
function scaleUV(g, su, sv) {
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
  return g;
}

// 两点之间的一根圆杆
function rod(a, b, r, segs = 8) {
  const d = new THREE.Vector3().subVectors(b, a);
  const g = new THREE.CylinderGeometry(r, r, d.length(), segs, 1, false);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
}

// 圆环：圆心 center，环面的法线 normal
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

// 圆角长方形的一圈点（在 xz 平面里，中心在原点）
function roundRectLoop(a, b, r, n = 6) {
  const pts = [];
  const corners = [[a - r, b - r, 0], [-(a - r), b - r, Math.PI / 2], [-(a - r), -(b - r), Math.PI], [a - r, -(b - r), Math.PI * 1.5]];
  for (const [cx, cz, a0] of corners) {
    for (let i = 0; i <= n; i++) {
      const t = a0 + (i / n) * (Math.PI / 2);
      pts.push(new THREE.Vector3(cx + Math.cos(t) * r, 0, cz + Math.sin(t) * r));
    }
  }
  return pts;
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
    this.yaw = (cfg.camera && cfg.camera.yaw) || 0;
    this.pitch = ((cfg.camera && cfg.camera.pitch) || 29) * DEG;
    this.framePoints = [];
    this._v = new THREE.Vector3();
    this._m4 = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._s = new THREE.Vector3(1, 1, 1);
    this._c = new THREE.Color();
    this._c2 = new THREE.Color();

    // 画面的三个方向（世界坐标）：右、上（沿视线垂直方向往上）、朝镜头。控制台的斜面就按它摆
    const sy = Math.sin(this.yaw);
    const cy = Math.cos(this.yaw);
    const p = this.pitch;
    this.scrRight = new THREE.Vector3(cy, 0, -sy);
    this.scrUp = new THREE.Vector3(-Math.sin(p) * sy, Math.cos(p), -Math.sin(p) * cy);
    this.scrOut = new THREE.Vector3(Math.cos(p) * sy, Math.sin(p), Math.cos(p) * cy);
    this.toCam = new THREE.Vector3(sy, 0, cy); // 水平朝镜头

    // 俯视：核心的 OrbitControls 默认最多俯视约 58°，这一关的默认视角就是 60°，放开一点
    if (view.controls) {
      view.controls.minPolarAngle = 0.2;
      view.controls.maxPolarAngle = 1.25;
    }

    // 灯光的全局状态
    this.flash = 0; // 中奖时全场闪一下（1 → 0）
    this.basketFlash = 0;
    this.chuteFlash = { red: 0, blue: 0 }; // 出球槽口刚掉出一个小球
    this.railFlash = 0;
    this.themeBlend = 0;
    this.themeColor = new THREE.Color(1, 0.2, 0.25);

    this._buildMaterials();
    // 不动的零件先按材质攒起来（世界坐标），最后每种材质合并成一个网格
    this.parts = {};
    this.glassParts = [];
    this.bulbs = []; // 所有灯泡：{ p（世界坐标）, s（大小）, grp, i, n }

    this._wheelPlacement();
    this._tweakCore();
    this._buildFloor();
    this._buildTable();
    this._buildConsole();
    this._buildWheel();
    this._buildTube();
    this._buildBackEnd();
    this._buildTrim();
    this._buildRail();
    this._buildChutes();
    this._buildBasket();
    this._finishStatic();
    this._buildBulbs();
    this._buildBalls();
    this._buildLights();
    this._fitShadow();
  }

  // 往某种材质的零件堆里加几何体。addW：已经是世界坐标；addL：轮盘的局部坐标；addC：控制台斜面的局部坐标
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

  // ---------- 材质 ----------

  _buildMaterials() {
    const std = (o) => new THREE.MeshStandardMaterial(o);
    const lit = (color) => new THREE.MeshBasicMaterial({ color, toneMapped: false });
    const pat = (kind, o = {}) => std({ map: panelTexture(kind), roughness: 0.42, metalness: 0.25, ...o });
    this.mat = {
      purple: std({ color: 0x3a1672, roughness: 0.38, metalness: 0.45 }),
      teal: std({ color: 0x0f9aa6, roughness: 0.34, metalness: 0.5 }),
      red: std({ color: 0xc8182c, roughness: 0.32, metalness: 0.4 }),
      orange: std({ color: 0xff8a1e, roughness: 0.36, metalness: 0.35 }),
      dark: std({ color: 0x15121f, roughness: 0.5, metalness: 0.5 }),
      check: pat('check'),
      stripe: pat('stripe', { roughness: 0.35 }),
      chevron: pat('chevron', { metalness: 0.4 }),
      chrome: std({ color: 0xeef2f6, roughness: 0.14, metalness: 1.0, envMapIntensity: 1.3 }),
      gold: std({ color: 0xffc94a, roughness: 0.2, metalness: 1.0, envMapIntensity: 1.3 }),
      // 三路霓虹：青、品红、金（超级阶段全部变金，红 / 黑特殊状态染成对应的颜色）
      neonA: lit(0x35e6ff),
      neonB: lit(0xff3fb4),
      neonC: lit(0xffc23a),
      glass: glassMaterial(0xd8f2ff, 0.13, 0.85, 1.8),
      steel: std({ color: 0xf4f6fa, roughness: 0.08, metalness: 1.0, envMapIntensity: 1.5 }),
    };
    this.neonBase = { neonA: new THREE.Color(0x35e6ff), neonB: new THREE.Color(0xff3fb4), neonC: new THREE.Color(0xffc23a) };
    // 会投影 / 接收阴影的材质
    this.shadowKeys = new Set(['purple', 'teal', 'red', 'orange', 'dark', 'check', 'stripe', 'chevron', 'chrome', 'gold']);
  }

  // ---------- 轮盘和控制台摆在哪（先算出来，别的东西都跟着它们走） ----------

  _wheelPlacement() {
    const fr = this.ext.frame;
    const W = this.ext.wheel.layout;
    this.wk = fr.scale;
    this.rimL = W.outerR + 1.0; // 灯箱圈的外半径（盘的局部单位）
    this.rimR = this.rimL * fr.scale; // 画面上轮盘的半径（世界单位）
    this.wheelQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(fr.tilt, fr.yaw, 0, 'YXZ'));
    this.wheelMatrix = new THREE.Matrix4().compose(new THREE.Vector3(fr.x, fr.y, fr.z), this.wheelQuat, new THREE.Vector3(fr.scale, fr.scale, fr.scale));
    this.wheelNormal = new THREE.Vector3(0, 1, 0).applyQuaternion(this.wheelQuat);
    this.wheelC = new THREE.Vector3(fr.x, fr.y, fr.z);
    // 盘的局部坐标 → 世界
    this.L = (x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(this.wheelMatrix);
    // 轮盘台：台面（世界 y）正好托住外壳的下沿（外壳的直壁从局部 y = 0.3 开始）
    this.tableTop = fr.y + 0.3 * fr.scale - 0.02;
    this.tableR = this.rimR + TABLE.gap;

    // 控制台：斜面的局部坐标 X = 画面右，Y = 顺着斜面往上，Z = 斜面法线（正对镜头）；原点在斜面下沿的正中
    const o = this.wheelC.clone()
      .addScaledVector(this.toCam, -(this.tableR + CON.back))
      .addScaledVector(this.scrRight, -CON.shift);
    o.y = CON.frontY;
    this.conOrigin = o;
    this.conMatrix = new THREE.Matrix4().makeBasis(this.scrRight, this.scrUp, this.scrOut).setPosition(o);
    this.C = (x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(this.conMatrix);
    this.dispH = (CON.dispW * 592) / 1024;
    this.titleH = (CON.titleW * TITLE_H) / TITLE_W;
    this.conD = CON.pad + this.dispH + CON.pad * 1.2 + this.titleH + CON.pad; // 斜面的长度
  }

  // ---------- 核心画的东西：藏掉几样、给黑球贴条纹 ----------

  _tweakCore() {
    const view = this.view;
    const M = this.M;
    const g = this.cfg.geo;
    const L = this.sim.layout;
    // 核心的显示器贴在背板上，这一关没有那块背板：藏掉，这一关用自己的（display.js）
    if (view.screen) view.screen.group.visible = false;
    const capY1 = Math.max(g.topY + 0.5, L.ceilY + 0.1);
    const near = (a, b) => Math.abs(a - b) < 0.02;
    this.scene.traverse((o) => {
      if (!o.isMesh) return;
      const p = o.position;
      // 近侧（+x）墙顶上的品红灯带横在台面前面；背板两侧立柱上的竖灯带（立柱已经不画了）
      if (o.material === M.ledR) o.visible = false;
      else if (o.material === M.ledL && o.parent === this.scene && near(p.z, L.glassZ1 + 0.02)) o.visible = false;
      // 背板后面的机壳、顶罩和罩子下沿的灯条：这一关的背板只留一截矮墙，后面是敞开的币斗和进币轨
      else if (o.material === M.shell && o.parent === this.scene && near(p.z, g.backWallZ - 1.35)) o.visible = false;
      else if (o.material === M.wall && o.parent === this.scene && near(p.y, (g.topY + capY1) / 2) && near(p.z, (g.backWallZ - 1.5 + L.glassZ1 + 0.25) / 2)) o.visible = false;
      else if (o.material === M.payout && o.parent === this.scene && near(p.y, g.topY - 0.03)) o.visible = false;
    });

    // 黑球（规则里的 'blue'）：亮面黑 + 赤道上一圈发亮的条纹，在金色币堆里一眼能认出来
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

  // ---------- 地台：一整块很大的地毯，画面外也铺满 ----------

  _buildFloor() {
    const S = 140;
    const map = floorTexture();
    map.repeat.set(S / 3.2, S / 3.2);
    const geo = new THREE.PlaneGeometry(S, S);
    geo.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map, roughness: 0.5, metalness: 0.3, envMapIntensity: 0.7 }));
    m.position.set(0, FLOOR_Y, -6);
    m.receiveShadow = true;
    this.scene.add(m);
  }

  // ---------- 轮盘台：八角形的台身，轮盘坐在上面 ----------

  _buildTable() {
    const c = this.wheelC;
    const R = this.tableR;
    const top = this.tableTop;
    const y0 = FLOOR_Y;
    const P = TABLE;
    // 只要侧面、不要顶底的盖子：盖子会横穿到轮盘的碗里去
    const oct = (r0, r1, ya, yb, tile = 0) => {
      const g = new THREE.CylinderGeometry(r1, r0, yb - ya, 8, 1, true);
      g.rotateY(Math.PI / 8);
      if (tile) scaleUV(g, (TAU * r0) / tile, (yb - ya) / tile);
      g.translate(c.x, (ya + yb) / 2, c.z);
      return g;
    };
    // 底座 + 金边、台身（菱形格贴面）、台顶下面一圈收进去的腰（深色）+ 台顶的金边
    this.addW('dark', oct(R + P.plinth, R + P.plinth - 0.1, y0, y0 + P.plinthH));
    this.addW('gold', oct(R + P.plinth - 0.05, R + P.plinth - 0.12, y0 + P.plinthH, y0 + P.plinthH + 0.1));
    this.addW('check', oct(R - 0.1, R, y0 + P.plinthH + 0.1, top - 0.55, 1.3));
    this.addW('purple', oct(R, R + 0.25, top - 0.55, top - 0.12));
    this.addW('gold', oct(R + 0.25, R + 0.25, top - 0.12, top));
    // 台面：盘外壳外面那一圈八角形的环（中间空着，让给轮盘）；底座的顶面也是一圈环
    const deck = (rIn, rOut, y) => {
      const g = new THREE.RingGeometry(rIn, rOut, 8, 1, Math.PI / 8 + Math.PI / 2);
      g.rotateX(-Math.PI / 2);
      g.translate(c.x, y, c.z);
      return g;
    };
    this.addW('purple', deck(this.rimR - 0.1, R + 0.25, top));
    this.addW('dark', deck(R - 0.1, R + P.plinth, y0 + P.plinthH));
    this.addW('gold', deck(R - 0.1, R + P.plinth - 0.05, y0 + P.plinthH + 0.1));
    // 台身上一圈霓虹 + 一圈灯泡（八条边，每条边上几盏）
    const ny = y0 + P.plinthH + 0.35;
    // 八角形的第 k 个棱：CylinderGeometry 的顶点在 (r·sin θ, r·cos θ)，转过 π/8 之后棱在 θ = π/8 + k·π/4
    const corner = (k, r, y) => {
      const a = Math.PI / 8 + (k / 8) * TAU;
      return new THREE.Vector3(c.x + r * Math.sin(a), y, c.z + r * Math.cos(a));
    };
    for (let k = 0; k < 8; k++) {
      const a = corner(k, R + 0.02, ny);
      const b = corner(k + 1, R + 0.02, ny);
      this.addW(k % 2 ? 'neonA' : 'neonB', rod(a, b, 0.05, 6));
    }
    const per = 6;
    for (let k = 0; k < 8; k++) {
      const a = corner(k, R + 0.32, top - 0.33);
      const b = corner(k + 1, R + 0.32, top - 0.33);
      for (let i = 0; i < per; i++) this.bulb(a.clone().lerp(b, (i + 0.5) / per), 'table', k * per + i, 8 * per, 0.9);
    }
    // 取景：台子靠镜头那一侧的底（不低于 −2.5）
    for (let k = 0; k < 8; k++) this.framePoints.push(corner(k, R + P.plinth, -2.5));
  }

  // ---------- 控制台：轮盘远侧，斜面正对镜头；上面是显示屏和标题灯牌 ----------

  _buildConsole() {
    const W = CON.width;
    const D = this.conD;
    const p = this.pitch;
    // 台身：侧面看是个梯形（前面一道竖直的脸，上面是斜面，后面落到地上），沿画面横向拉伸
    // 剖面坐标 (s, y)：s 是水平朝镜头的距离（前沿 s = 0），y 是世界高度
    const fy = CON.frontY;
    const backS = -D * Math.sin(p);
    const topY = fy + D * Math.cos(p);
    const sh = new THREE.Shape();
    sh.moveTo(0.25, FLOOR_Y);
    sh.lineTo(0.25, fy - 0.25);
    sh.lineTo(0, fy);
    sh.lineTo(backS, topY);
    sh.lineTo(backS - 0.5, topY - 0.3);
    sh.lineTo(backS - 0.5, FLOOR_Y);
    sh.closePath();
    const body = new THREE.ExtrudeGeometry(sh, { depth: W, bevelEnabled: false });
    body.translate(0, 0, -W / 2);
    // 剖面的 x → 水平朝镜头，y → 竖直，拉伸方向 → 画面左（保持右手系）
    const o = this.conOrigin;
    const m = new THREE.Matrix4().makeBasis(this.toCam, UP, this.scrRight.clone().negate()).setPosition(new THREE.Vector3(o.x, 0, o.z));
    body.applyMatrix4(m);
    this.addW('purple', body);
    // 前脸：人字纹贴面；两侧的金边
    const face = box(-W / 2, W / 2, FLOOR_Y + 0.3, fy - 0.35, 0, 0.02, 1.1);
    face.applyMatrix4(new THREE.Matrix4().makeBasis(this.scrRight, UP, this.toCam).setPosition(new THREE.Vector3(o.x, 0, o.z).addScaledVector(this.toCam, 0.26)));
    this.addW('chevron', face);
    // 斜面的边框（金）+ 斜面底下一条霓虹
    const t = 0.16;
    this.addC(
      'gold',
      box(-W / 2 - t, W / 2 + t, -t, 0, -0.05, 0.12),
      box(-W / 2 - t, W / 2 + t, D, D + t, -0.05, 0.12),
      box(-W / 2 - t, -W / 2, 0, D, -0.05, 0.12),
      box(W / 2, W / 2 + t, 0, D, -0.05, 0.12),
    );
    this.addC('dark', box(-W / 2, W / 2, 0, D, -0.06, 0.005));
    this.addC('neonA', box(-W / 2, W / 2, -0.32, -0.26, 0.0, 0.06));

    // 显示屏 + 外框
    const dw = CON.dispW;
    const dh = this.dispH;
    const dy = CON.pad + dh / 2;
    const frame = (cx, cy, w, h, grp, spacing) => {
      const f = 0.14;
      this.addC('dark', box(cx - w / 2 - f, cx + w / 2 + f, cy - h / 2 - f, cy + h / 2 + f, 0, 0.08));
      this.addC(
        'gold',
        box(cx - w / 2 - f, cx + w / 2 + f, cy + h / 2, cy + h / 2 + f, 0, 0.16),
        box(cx - w / 2 - f, cx + w / 2 + f, cy - h / 2 - f, cy - h / 2, 0, 0.16),
        box(cx - w / 2 - f, cx - w / 2, cy - h / 2, cy + h / 2, 0, 0.16),
        box(cx + w / 2, cx + w / 2 + f, cy - h / 2, cy + h / 2, 0, 0.16),
      );
      const pts = [];
      const nx = Math.round(w / spacing);
      const ny = Math.round(h / spacing);
      const e = f / 2;
      for (let i = 0; i <= nx; i++) pts.push([cx - w / 2 + (i / nx) * w, cy + h / 2 + e]);
      for (let i = 1; i < ny; i++) pts.push([cx + w / 2 + e, cy + h / 2 - (i / ny) * h]);
      for (let i = nx; i >= 0; i--) pts.push([cx - w / 2 + (i / nx) * w, cy - h / 2 - e]);
      for (let i = ny - 1; i > 0; i--) pts.push([cx - w / 2 - e, cy - h / 2 + (i / ny) * h]);
      pts.forEach(([a, b], i) => this.bulb(this.C(a, b, 0.2), grp, i, pts.length, 0.75));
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

    // 标题灯牌（只写英文名和关号）
    const tw = CON.titleW;
    const th = this.titleH;
    const ty = CON.pad + dh + CON.pad * 1.2 + th / 2;
    frame(0, ty, tw, th, 'title', 0.5);
    const map = titleStripTexture(this.cfg);
    this.titleMat = new THREE.MeshStandardMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.9, roughness: 0.5, metalness: 0.1 });
    const tm = new THREE.Mesh(new THREE.PlaneGeometry(tw, th), this.titleMat);
    tm.position.set(0, ty, 0.09);
    grp.add(tm);

    // 两侧各一根带尖顶的立柱，像机柜的门框
    for (const s of [-1, 1]) {
      const x = s * (W / 2 + 0.45);
      const base = this.C(x, 0, 0).addScaledVector(this.toCam, -0.2);
      const topP = this.C(x, D, 0);
      const colTop = Math.max(topP.y, base.y) + 0.7;
      const foot = new THREE.Vector3(base.x, FLOOR_Y, base.z);
      const head = new THREE.Vector3(base.x, colTop, base.z).addScaledVector(this.toCam, -1.4);
      this.addW('chevron', rod(foot.clone().addScaledVector(this.toCam, -0.7), head, 0.32, 4));
      const cone = new THREE.CylinderGeometry(0, 0.55, 0.8, 4);
      cone.rotateY(Math.PI / 4);
      cone.translate(head.x, head.y + 0.4, head.z);
      this.addW('orange', cone);
      this.addW('gold', ball(0.2, new THREE.Vector3(head.x, head.y + 0.92, head.z)));
      this.bulb(new THREE.Vector3(head.x, head.y + 0.1, head.z).addScaledVector(this.toCam, 0.36), 'title', s < 0 ? 0 : 7, 14, 1.4);
      this.framePoints.push(new THREE.Vector3(head.x, head.y + 1.1, head.z));
    }

    // 取景：斜面的四个角
    for (const [x, y] of [[-W / 2, 0], [W / 2, 0], [-W / 2, D + 0.3], [W / 2, D + 0.3]]) this.framePoints.push(this.C(x, y, 0));
  }

  // ---------- 巨型轮盘 ----------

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
    const R1 = this.rimL; // 灯箱圈的外半径
    const lid = W.lidY;

    // 碗：斜坡（深红漆面 + 放射金线）+ 外圈轨道（镀铬）+ 外沿直壁
    const bp = W.bowlProfile;
    const apMap = apronTexture();
    apMap.repeat.set(4, 1);
    const apron = new THREE.Mesh(
      new THREE.LatheGeometry([V2(bp[1][0], bp[1][1]), V2(bp[2][0], bp[2][1])], 144),
      new THREE.MeshPhysicalMaterial({ map: apMap, roughness: 0.3, metalness: 0.2, clearcoat: 0.8, clearcoatRoughness: 0.15, side: THREE.DoubleSide }),
    );
    apron.receiveShadow = true;
    const track = new THREE.Mesh(
      new THREE.LatheGeometry([V2(bp[2][0], bp[2][1]), V2(bp[3][0], bp[3][1])], 144),
      new THREE.MeshStandardMaterial({ color: 0xe2e6ee, roughness: 0.16, metalness: 1.0, envMapIntensity: 1.4, side: THREE.DoubleSide }),
    );
    track.receiveShadow = true;
    // 外壳：直壁 + 灯箱圈下面的托盘 + 盘底（一个网格）
    this.shellMat = new THREE.MeshStandardMaterial({ color: 0x2c0f58, roughness: 0.32, metalness: 0.55, side: THREE.DoubleSide });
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

    // 灯箱圈：直壁外面一圈彩色的亚克力片（自发光），上面排一圈灯泡
    const lrMap = lightRingTexture(18);
    this.lightRingMat = new THREE.MeshStandardMaterial({ map: lrMap, emissive: 0xffffff, emissiveMap: lrMap, emissiveIntensity: 0.55, roughness: 0.35, metalness: 0.1, side: THREE.DoubleSide });
    const lr = new THREE.Mesh(new THREE.LatheGeometry([V2(W.outerR + 0.1, lid + 0.08), V2(R1 - 0.08, lid - 0.04)], 144), this.lightRingMat);
    g.add(lr);
    // 外壳的侧面（灯箱圈下面那一圈直壁）也是灯箱：从斜上方看得见
    const side = new THREE.Mesh(new THREE.LatheGeometry([V2(R1 + 0.01, 0.35), V2(R1 + 0.01, lid - 0.12)], 144), this.lightRingMat);
    g.add(side);
    const NB = 40;
    for (let i = 0; i < NB; i++) {
      const a = ((i + 0.5) / NB) * TAU;
      this.bulb(this.L((W.outerR + 0.52) * Math.cos(a), lid + 0.1, (W.outerR + 0.52) * Math.sin(a)), 'rim', i, NB, 1.0);
    }
    // 金圈：灯箱圈的里外两道边
    this.addL('gold', ring(R1, 0.11, new THREE.Vector3(0, lid - 0.05, 0), UP, 144, 10), ring(W.outerR + 0.04, 0.07, new THREE.Vector3(0, lid + 0.1, 0), UP, 144, 8), ring(R1 + 0.02, 0.09, new THREE.Vector3(0, 0.32, 0), UP, 144, 8));

    // 菱形挡块
    for (const d of W.diamonds) {
      const pts = [];
      for (let i = 0; i < d.points.length; i += 3) pts.push(new THREE.Vector3(d.points[i], d.points[i + 1], d.points[i + 2]));
      this.addL('gold', new ConvexGeometry(pts));
    }

    // 转子
    const rotor = new THREE.Group();
    this.rotor = rotor;
    g.add(rotor);
    const ro = W.rotor;
    const prof = ro.profile;
    // 格子底：带红黑绿格子和数字的贴图（剖面从内壁脚到外沿）。数字就是这一格实际发的数（红 = 币、黑 = 分），
    // 送小球的格子数字里侧画一颗小球。超级阶段盖上一层 ×倍数之后的金色贴图（不透明度跟着 superBlend 淡入）
    const pocketProf = prof.slice(2, 7).map(([r, y]) => V2(r, y));
    const pocketGeo = new THREE.LatheGeometry(pocketProf, 37 * 6);
    const normal = this.wheelCfg.normal;
    const sup = this.wheelCfg.super;
    this.pocketMat = new THREE.MeshStandardMaterial({ map: pocketRingTexture(normal, { font: 80, numY: 0.78, marks: true, ballY: 0.3 }), roughness: 0.3, metalness: 0.25, side: THREE.DoubleSide });
    const pockets = new THREE.Mesh(pocketGeo, this.pocketMat);
    pockets.receiveShadow = true;
    const overlay = (map) =>
      new THREE.MeshStandardMaterial({
        map,
        roughness: 0.3,
        metalness: 0.25,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      });
    this.superPocketMat = overlay(pocketRingTexture(sup, { font: 80, numY: 0.6, gold: true }));
    this.superPockets = new THREE.Mesh(pocketGeo, this.superPocketMat);
    this.superPockets.visible = false;
    this.superPockets.renderOrder = 3;
    rotor.add(pockets, this.superPockets);
    // 转塔上一圈大号数字环（同样有超级阶段那一张）
    const slope = (ro.turretH - ro.turretBaseY) / ro.inR;
    const bandR0 = ro.inR - 0.75;
    const bandGeo = new THREE.LatheGeometry([V2(bandR0, ro.turretBaseY + (ro.inR - bandR0) * slope + 0.012), V2(ro.inR - 0.02, ro.turretBaseY + 0.02 * slope + 0.012)], 37 * 6);
    rotor.add(new THREE.Mesh(bandGeo, new THREE.MeshStandardMaterial({ map: pocketRingTexture(normal, { font: 150, numY: 0.5, h: 192 }), roughness: 0.3, metalness: 0.25, side: THREE.DoubleSide })));
    this.superBandMat = overlay(pocketRingTexture(sup, { font: 150, numY: 0.5, h: 192, gold: true }));
    this.superBand = new THREE.Mesh(bandGeo, this.superBandMat);
    this.superBand.visible = false;
    this.superBand.renderOrder = 3;
    rotor.add(this.superBand);
    // 转塔（金色的锥）+ 塔顶的十字把手（一个网格；超级阶段会发光）
    this.spinnerMat = new THREE.MeshStandardMaterial({ color: 0xffc04a, roughness: 0.22, metalness: 1.0, emissive: 0x000000, envMapIntensity: 1.3, side: THREE.DoubleSide });
    const turretParts = [new THREE.LatheGeometry([V2(0.001, ro.turretH), V2(bandR0, ro.turretBaseY + (ro.inR - bandR0) * slope)], 72)];
    for (const a of [0, Math.PI / 2]) {
      const bar = new THREE.BoxGeometry(1.7, 0.12, 0.14);
      bar.rotateY(a);
      bar.translate(0, ro.turretH + 0.06, 0);
      turretParts.push(bar);
    }
    for (const [x, z] of [[0.85, 0], [-0.85, 0], [0, 0.85], [0, -0.85], [0, 0]]) turretParts.push(ball(x || z ? 0.13 : 0.22, new THREE.Vector3(x, ro.turretH + 0.12, z)));
    const turret = new THREE.Mesh(merge(turretParts), this.spinnerMat);
    turret.castShadow = true;
    rotor.add(turret);
    // 隔片（和物理一样的凸包、一样的位置）
    const fp = ro.fretPoints;
    const fv = [];
    for (let i = 0; i < fp.length; i += 3) fv.push(new THREE.Vector3(fp[i], fp[i + 1], fp[i + 2]));
    const frets = new THREE.InstancedMesh(new ConvexGeometry(fv), M.chrome, W.N);
    frets.frustumCulled = false;
    for (let k = 0; k < W.N; k++) {
      this._q.setFromAxisAngle(UP, -(k + 0.5) * W.pitch);
      this._m4.compose(this._v.set(0, 0, 0), this._q, this._s);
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

    // 超级阶段的一圈发射口：架在灯箱圈上的金色炮管，炮口顺着球甩出去的方向（切向）；炮口各有一盏灯，发射时亮
    const n = wc.launch.superAngles.length;
    for (let i = 0; i < n; i++) {
      const a = wc.launch.superAngles[i] * DEG;
      const dir = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
      const c = new THREE.Vector3((W.outerR + 0.5) * Math.cos(a), lid + 0.42, (W.outerR + 0.5) * Math.sin(a)).addScaledVector(dir, -0.35);
      const barrel = new THREE.CylinderGeometry(0.3, 0.38, 1.0, 14);
      barrel.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir));
      barrel.translate(c.x, c.y, c.z);
      const cap = ball(0.4, c.clone().addScaledVector(dir, -0.5), 12, 8);
      this.addL('gold', barrel, cap);
      const tip = c.clone().addScaledVector(dir, 0.56);
      this.bulb(this.L(tip.x, tip.y, tip.z), 'launch', i, n, 1.5);
    }

    // 取景：盘的外沿
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      this.framePoints.push(this.L((R1 + 0.3) * Math.cos(a), lid + 0.5, (R1 + 0.3) * Math.sin(a)));
    }
  }

  // ---------- 送球管：从画面外下来，两根灯柱卡着，钻进盘里 ----------

  _buildTube() {
    const wc = this.cfg.wheel;
    const W = this.ext.wheel.layout;
    const k = this.wk;
    const t = this.ext.tube;
    const pts = t.points.map((p) => new THREE.Vector3(p.x, p.y, p.z));
    const curve = new THREE.CatmullRomCurve3(pts);
    const r = (W.ballR + 0.075) * k;
    this.tubeR = r;
    this.glassParts.push(new THREE.TubeGeometry(curve, 220, r, 12, false));

    // 管上的金环（看得出管子的走向）
    const tubeL = curve.getLength();
    const nRing = Math.round(tubeL / 1.1);
    for (let i = 0; i < nRing; i++) {
      const u = (i + 0.5) / nRing;
      this.addW('gold', ring(r + 0.015, 0.02, curve.getPointAt(u), curve.getTangentAt(u), 20, 6));
    }
    // 支柱：从地上立起来，顶上一个卡箍抱住管子；柱身一串灯
    t.posts.forEach((pp, j) => {
      const p = new THREE.Vector3(pp.x, pp.y, pp.z);
      // 卡箍抱在管子上离这个控制点最近的地方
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
      const foot = new THREE.Vector3(c.x, FLOOR_Y, c.z).addScaledVector(this.toCam, -0.6);
      const head = new THREE.Vector3(c.x, c.y - r - 0.05, c.z).addScaledVector(this.toCam, -0.6);
      this.addW('chevron', rod(foot, head, 0.2, 4));
      this.addW('dark', box(foot.x - 0.45, foot.x + 0.45, FLOOR_Y, FLOOR_Y + 0.35, foot.z - 0.45, foot.z + 0.45));
      this.addW('gold', box(foot.x - 0.5, foot.x + 0.5, FLOOR_Y + 0.35, FLOOR_Y + 0.42, foot.z - 0.5, foot.z + 0.5));
      this.addW('chrome', rod(head, c, 0.06, 8));
      this.addW('gold', ring(r + 0.04, 0.05, c, tan, 20, 6), ball(0.14, head));
      const n = Math.max(3, Math.round((head.y - FLOOR_Y) / 0.8));
      for (let i = 0; i < n; i++) {
        const q = foot.clone().lerp(head, (i + 0.6) / (n + 0.4)).addScaledVector(this.toCam, 0.22);
        this.bulb(q, 'post', i + j * 3, n, 0.8);
      }
    });

    // 闸门灯（管口往回一点）：有球在等是红的，放行闪绿
    const gu = Math.max(0, 1 - wc.tube.gateBack / tubeL);
    this.gateMat = new THREE.MeshBasicMaterial({ color: 0xff3020, toneMapped: false });
    const gate = new THREE.Mesh(new THREE.TorusGeometry(r + 0.05, 0.05, 8, 24), this.gateMat);
    gate.quaternion.setFromUnitVectors(AXIS_Z, curve.getTangentAt(gu));
    gate.position.copy(curve.getPointAt(gu));
    this.scene.add(gate);
  }

  // ---------- 机尾：背板的矮墙、电机箱、进币轨的导轨 ----------

  _buildBackEnd() {
    const g = this.cfg.geo;
    const W = g.halfW;
    const BACK = W + g.sideT + 0.3;
    const bz = g.backWallZ;
    const shelf = g.shelfTopY;
    const top = 1.95; // 矮墙和电机箱顶面的高度
    this.backTop = top;
    // 刮币的矮墙（背板只画这一截；再往上是敞开的，进币轨从上面伸过来）：红白斜条 + 顶上一道金边 + 一条霓虹
    this.addW('stripe', box(-W, W, shelf, top, bz - 0.4, bz, 0.9));
    this.addW('gold', box(-W, W, top, top + 0.07, bz - 0.45, bz));
    this.addW('neonC', box(-W + 0.2, W - 0.2, top + 0.07, top + 0.12, bz - 0.2, bz - 0.1));
    // 推板的电机箱：推板的后半截在矮墙后面伸出来。两侧直墙之间盖一块顶板，再往后是一个整箱
    this.addW('teal', box(-W, W, top - 0.2, top, g.bedBackZ, bz - 0.4));
    this.addW('check', box(-BACK, BACK, FLOOR_Y, top, -8.3, g.bedBackZ, 1.3));
    this.addW('gold', box(-BACK - 0.04, BACK + 0.04, top, top + 0.08, -8.34, g.bedBackZ + 0.04));
    this.addW('teal', box(-BACK + 0.5, BACK - 0.5, top + 0.08, top + 0.2, -8.0, g.bedBackZ - 0.3));
    this.addW('neonB', box(BACK, BACK + 0.05, top - 0.5, top - 0.38, -8.2, g.bedBackZ - 0.1), box(-BACK + 0.3, BACK - 0.3, top - 0.5, top - 0.38, -8.36, -8.3));
    // 进币轨的两根导轨：横在两侧直墙之间，滑车骑在上面左右走
    const rc = this.cfg.rail;
    this.railRods = [bz - 1.0, bz - 2.0];
    this.railRodY = 2.5;
    for (const z of this.railRods) {
      this.addW('chrome', rod(new THREE.Vector3(-W, this.railRodY, z), new THREE.Vector3(W, this.railRodY, z), 0.075, 12));
      for (const s of [-1, 1]) {
        const fl = new THREE.CylinderGeometry(0.18, 0.18, 0.1, 16);
        fl.rotateZ(Math.PI / 2);
        fl.translate(s * (W - 0.05), this.railRodY, z);
        this.addW('gold', fl);
        // 导轨两头的支座：立在电机箱的顶板上
        this.addW('gold', box(s * (W - 0.05) - 0.1, s * (W - 0.05) + 0.1, top, this.railRodY, z - 0.1, z + 0.1));
      }
    }
    // 滑动范围两头的限位块
    for (const s of [-1, 1]) {
      const x = rc.xc + s * (rc.amp + 0.55);
      this.addW('orange', box(x - 0.08, x + 0.08, this.railRodY - 0.16, this.railRodY + 0.16, this.railRods[1] - 0.14, this.railRods[0] + 0.14));
    }
  }

  // ---------- 推币机本体的装饰：远侧墙的贴面、墙顶的压条、脚下一圈底座 + 一圈追逐灯 ----------
  // 核心画的机身是一色的黑，这里只往上贴东西（都很薄，不改变硬币碰得到的形状）
  _buildTrim() {
    const g = this.cfg.geo;
    const L = this.sim.layout;
    const W = g.halfW;
    const T = g.sideT;
    const BACK = W + T + 0.3;
    const bed = L.bed;
    // 远侧（−x）直墙朝里的一面：人字纹贴面；墙顶一道青色的压条 + 金边
    this.addW('chevron', box(-W, -W + 0.015, 0, g.sideH, g.backWallZ, g.flareZ0, 1.0));
    this.addW('teal', box(-BACK, -W - 0.3, g.sideH, g.sideH + 0.06, g.bedBackZ, g.flareZ0));
    this.addW('gold', box(-BACK - 0.03, -BACK + 0.05, g.sideH - 0.25, g.sideH + 0.1, g.bedBackZ, g.flareZ0));
    // 远侧漏币槽外壁朝里的一面：斜着的，同样贴一层
    {
      const u = [-Math.sin(bed.flareAngle), Math.cos(bed.flareAngle)];
      const p0 = [-(W + T), g.flareZ0];
      const p1 = [-(bed.halfW1 + T), bed.frontZ];
      const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      const geo = box(-0.008, 0.008, 0.45, g.sideH, -len / 2, len / 2, 1.0);
      geo.rotateY(Math.atan2(u[0], u[1]));
      // 往槽里（+x 那一侧）挪出半个厚度
      geo.translate((p0[0] + p1[0]) / 2 + 0.012, 0, (p0[1] + p1[1]) / 2);
      this.addW('chevron', geo);
    }
    // 脚下一圈底座：跟着机身的俯视轮廓往外放一圈，橙色的裙边 + 顶上一条霓虹 + 一圈灯泡
    const OUT = L.outerHalfW;
    const FRONT = L.trayZ + 0.3;
    const back = -8.3;
    const ring = (d) => [
      [-BACK - d, back - d],
      [BACK + d, back - d],
      [BACK + d, bed.flareZ0 + d * 0.3],
      [OUT + d, bed.frontZ + d * 0.3],
      [OUT + d, FRONT + d],
      [-OUT - d, FRONT + d],
      [-OUT - d, bed.frontZ + d * 0.3],
      [-BACK - d, bed.flareZ0 + d * 0.3],
    ];
    const sh = new THREE.Shape();
    ring(0.32).forEach(([x, z], i) => (i ? sh.lineTo(x, z) : sh.moveTo(x, z)));
    sh.closePath();
    const hole = new THREE.Path();
    ring(-0.05).forEach(([x, z], i) => (i ? hole.lineTo(x, z) : hole.moveTo(x, z)));
    hole.closePath();
    sh.holes.push(hole);
    const skirtH = 0.75;
    const skirt = new THREE.ExtrudeGeometry(sh, { depth: skirtH, bevelEnabled: false });
    skirt.rotateX(Math.PI / 2); // 轮廓的 y → 世界 z，拉伸方向 → 世界 −y
    skirt.translate(0, FLOOR_Y + skirtH, 0);
    this.addW('orange', skirt);
    const edge = ring(0.2);
    const y = FLOOR_Y + skirtH + 0.03;
    for (let i = 0; i < edge.length; i++) {
      const a = edge[i];
      const b = edge[(i + 1) % edge.length];
      this.addW(a[0] + b[0] > 0.1 ? 'neonB' : a[0] + b[0] < -0.1 ? 'neonA' : 'neonC', rod(new THREE.Vector3(a[0], y, a[1]), new THREE.Vector3(b[0], y, b[1]), 0.05, 6));
    }
    // 裙边外侧一圈灯泡（沿轮廓等距，追逐）
    const out = ring(0.34);
    const lens = [0];
    for (let i = 1; i <= out.length; i++) {
      const a = out[i - 1];
      const b = out[i % out.length];
      lens.push(lens[i - 1] + Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    const total = lens[lens.length - 1];
    const nb = Math.round(total / 0.7);
    let seg = 0;
    for (let i = 0; i < nb; i++) {
      const s = (i / nb) * total;
      while (lens[seg + 1] < s) seg++;
      const a = out[seg];
      const b = out[(seg + 1) % out.length];
      const u = (s - lens[seg]) / (lens[seg + 1] - lens[seg]);
      this.bulb(new THREE.Vector3(a[0] + (b[0] - a[0]) * u, FLOOR_Y + skirtH * 0.55, a[1] + (b[1] - a[1]) * u), 'skirt', i, nb, 0.85);
    }
  }

  // ---------- 进币轨（共用款式）+ 跟着它走的滑车和币斗 ----------

  _buildRail() {
    const rail = this.ext.rail;
    const R = this.cfg.coin.radius;
    this.railView = new CoinRailView({ scene: this.scene, view: this.view, mats: this.M, rail, box: true });
    const grp = this.railView.group; // 原点在轨道上端（硬币出现的地方），跟着 rail.offset 平移；下面都是相对它的坐标
    const fy = rail.from.y;
    const fz = rail.from.z;
    const slope = (rail.to.y - rail.from.y) / (rail.to.z - rail.from.z); // 轨道中线 y 对 z 的斜率（负的：往 +z 走越来越低）
    const floorAt = (zr) => zr * slope - (R + 0.05) / Math.cos(Math.atan(slope)); // 托底轨条的底面
    const gold = [];
    const dark = [];
    // 滑车：两个套在导轨上的滑套 + 一块把轨道托起来的侧板
    const z0 = this.railRods[1] - fz;
    const z1 = this.railRods[0] - fz;
    const ry = this.railRodY - fy;
    for (const zr of [z0, z1]) {
      const sl = new THREE.CylinderGeometry(0.15, 0.15, 0.66, 14);
      sl.rotateZ(Math.PI / 2);
      sl.translate(0, ry, zr);
      gold.push(sl);
    }
    const sh = new THREE.Shape();
    sh.moveTo(z0 - 0.2, ry - 0.12);
    sh.lineTo(z1 + 0.2, ry - 0.12);
    sh.lineTo(z1 + 0.2, floorAt(z1 + 0.2));
    sh.lineTo(z0 - 0.2, floorAt(z0 - 0.2));
    sh.closePath();
    const plate = new THREE.ExtrudeGeometry(sh, { depth: 0.14, bevelEnabled: false });
    plate.rotateY(-Math.PI / 2); // 轮廓的 x → 世界 z，拉伸方向 → 世界 −x
    plate.translate(0.07, 0, 0);
    dark.push(plate);
    // 币斗：进币盒顶上的金色漏斗，里面露出几枚硬币；漏斗和进币盒之间一段短颈
    const funnel = new THREE.CylinderGeometry(0.7, 0.26, 0.75, 20);
    funnel.translate(0, R + 0.95, -0.2);
    gold.push(funnel);
    gold.push(ring(0.7, 0.05, new THREE.Vector3(0, R + 1.33, -0.2), UP, 24, 6));
    dark.push(box(-0.2, 0.2, R + 0.2, R + 0.6, -0.5, 0.1));
    for (const [x, y, z, rx, rz] of [[-0.2, 1.36, -0.3, 0.3, 0.2], [0.22, 1.4, -0.1, -0.25, 0.35], [0, 1.47, -0.32, 0.15, -0.3]]) {
      const c = new THREE.CylinderGeometry(R, R, this.cfg.coin.thickness, 20);
      c.rotateX(rx);
      c.rotateZ(rz);
      c.translate(x, R + y - 0.4, z);
      gold.push(c);
    }
    const gm = new THREE.Mesh(merge(gold), this.mat.gold);
    gm.castShadow = true;
    const dm = new THREE.Mesh(merge(dark), this.mat.dark);
    dm.castShadow = true;
    // 币斗正面的一盏灯：有硬币滚出轨口时闪一下
    this.railLampMat = new THREE.MeshBasicMaterial({ color: 0xffc23a, toneMapped: false });
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 8), this.railLampMat);
    lamp.position.set(0.3, R + 0.42, 0.0);
    grp.add(gm, dm, lamp);
  }

  // ---------- 出球槽：电机箱上一红一黑两个玻璃罐，各接一条往下斜的玻璃槽，越过矮墙伸到第一层上方 ----------

  _buildChutes() {
    const cc = this.cfg.chutes;
    const top = this.backTop + 0.2; // 电机箱顶板的顶面
    const bm = this.view.ballMeshes;
    const r = this.cfg.ball.radius;
    this.chuteLamps = {};
    this.chuteMouth = {};
    for (const [color, ch] of Object.entries(this.ext.chutes)) {
      const j = new THREE.Vector3(ch.jar.x, ch.jar.y, ch.jar.z);
      // 玻璃罐 + 金色的座和盖 + 罐里的几个小球
      const jar = new THREE.SphereGeometry(cc.jarR, 24, 16);
      jar.translate(j.x, j.y, j.z);
      this.glassParts.push(jar);
      const seatY = j.y - cc.jarR * 0.8;
      const seat = new THREE.CylinderGeometry(0.4, 0.5, 0.16, 18);
      seat.translate(j.x, seatY, j.z);
      const lid = new THREE.CylinderGeometry(0.12, 0.3, 0.14, 14);
      lid.translate(j.x, j.y + cc.jarR + 0.04, j.z);
      this.addW('gold', seat, lid, ball(0.1, new THREE.Vector3(j.x, j.y + cc.jarR + 0.16, j.z)), ring(cc.jarR * 0.75, 0.04, new THREE.Vector3(j.x, j.y - cc.jarR * 0.6, j.z), UP, 28, 6));
      // 罐座下面三根支脚立在电机箱顶上
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * TAU + 0.3;
        const fp = new THREE.Vector3(j.x + Math.cos(a) * 0.38, top, j.z + Math.sin(a) * 0.38);
        this.addW('chrome', rod(fp, new THREE.Vector3(j.x + Math.cos(a) * 0.3, seatY, j.z + Math.sin(a) * 0.3), 0.04, 6));
      }
      const deco = [];
      for (const [dx, dy, dz] of [[-0.2, -0.26, 0.1], [0.22, -0.24, -0.08], [0.02, -0.02, 0.2], [-0.05, 0.04, -0.2]]) {
        const b = new THREE.SphereGeometry(r * 0.78, 18, 12);
        b.rotateZ(0.6 + dx * 5);
        b.rotateX(dz * 7);
        b.translate(j.x + dx, j.y + dy, j.z + dz);
        deco.push(b);
      }
      this.scene.add(new THREE.Mesh(merge(deco), bm[color].material));
      // 槽：玻璃管 + 金环；管子中段一根支脚落到电机箱 / 地上
      const pts = ch.points.map((p) => new THREE.Vector3(p.x, p.y, p.z));
      const curve = new THREE.CatmullRomCurve3(pts);
      this.glassParts.push(new THREE.TubeGeometry(curve, 60, cc.tubeR, 12, false));
      for (const u of [0.12, 0.35, 0.58, 0.8]) this.addW('gold', ring(cc.tubeR + 0.015, 0.025, curve.getPointAt(u), curve.getTangentAt(u), 20, 6));
      {
        const u = 0.55;
        const p = curve.getPointAt(u);
        this.addW('chrome', rod(new THREE.Vector3(p.x, top, p.z), new THREE.Vector3(p.x, p.y - cc.tubeR, p.z), 0.045, 8));
      }
      // 槽口：金色的口圈 + 一盏按球的颜色亮的灯
      const end = curve.getPointAt(1);
      const tan = curve.getTangentAt(1);
      this.addW('gold', ring(cc.tubeR + 0.03, 0.055, end, tan, 24, 8));
      const lampMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 8), lampMat);
      lamp.position.copy(end).add(new THREE.Vector3(0, cc.tubeR + 0.12, 0));
      this.scene.add(lamp);
      this.chuteLamps[color] = lampMat;
      this.chuteMouth[color] = end;
      this.framePoints.push(j.clone().add(new THREE.Vector3(0, cc.jarR + 0.3, 0)));
    }
  }

  // ---------- 小篮圈（固定在出币口外面） ----------

  _buildBasket() {
    const bk = this.cfg.basket;
    const L = this.sim.layout;
    const tube = 0.075;
    const a = bk.halfW + tube; // 篮圈管心的半宽：内侧净宽正好是判定范围
    const b = bk.halfD;
    const loop = roundRectLoop(a, b, 0.34);
    const curve = new THREE.CatmullRomCurve3(loop, true, 'catmullrom', 0.2);
    this.basketMat = new THREE.MeshStandardMaterial({ color: 0xffc94a, roughness: 0.22, metalness: 1, emissive: 0x000000 });
    const g = new THREE.Group();
    g.position.set(bk.x, bk.y, bk.z);
    const hoop = new THREE.Mesh(new THREE.TubeGeometry(curve, 80, tube, 10, true), this.basketMat);
    hoop.castShadow = true;
    g.add(hoop);
    // 网兜：从篮圈往下收的一圈细杆 + 底下一个小圈
    const net = [];
    const depth = 0.58;
    const k = 0.55;
    const N = 14;
    for (let i = 0; i < N; i++) {
      const p = curve.getPointAt(i / N);
      const q = curve.getPointAt(((i + 1.5) / N) % 1);
      net.push(rod(p, new THREE.Vector3(q.x * k, -depth, q.z * k), 0.014, 4));
      net.push(rod(p, new THREE.Vector3(curve.getPointAt(((i - 1.5 + N) / N) % 1).x * k, -depth, curve.getPointAt(((i - 1.5 + N) / N) % 1).z * k), 0.014, 4));
    }
    const low = new THREE.CatmullRomCurve3(loop.map((p) => new THREE.Vector3(p.x * k, -depth, p.z * k)), true, 'catmullrom', 0.2);
    net.push(new THREE.TubeGeometry(low, 40, 0.02, 5, true));
    g.add(new THREE.Mesh(merge(net), new THREE.MeshBasicMaterial({ color: 0xfff2c0, toneMapped: false })));
    // 进筐时篮圈里亮一下
    const sh = new THREE.Shape(loop.map((p) => new THREE.Vector2(p.x, -p.z)));
    this.basketGlow = new THREE.Mesh(
      new THREE.ShapeGeometry(sh),
      new THREE.MeshBasicMaterial({ color: 0xffd060, transparent: true, opacity: 0, toneMapped: false, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
    );
    this.basketGlow.rotation.x = -Math.PI / 2;
    this.basketGlow.renderOrder = 8;
    g.add(this.basketGlow);
    this.scene.add(g);
    // 两根支脚：从出币槽前挡板的顶上伸过来托住篮圈；挡板顶上篮圈两侧各一根带灯的小立柱
    const wallY = -1.0; // 出币槽前挡板的顶面（核心 view.js）
    for (const s of [-1, 1]) {
      const top = new THREE.Vector3(bk.x + s * a * 0.6, bk.y, bk.z + b);
      const foot = new THREE.Vector3(bk.x + s * a * 0.6, wallY, L.trayZ + 0.12);
      this.addW('gold', rod(foot, top, 0.045, 8), box(foot.x - 0.12, foot.x + 0.12, wallY, wallY + 0.05, foot.z - 0.1, foot.z + 0.1));
      const px = bk.x + s * (a + 0.55);
      this.addW('gold', rod(new THREE.Vector3(px, wallY, L.trayZ + 0.15), new THREE.Vector3(px, wallY + 0.75, L.trayZ + 0.15), 0.05, 8));
      this.bulb(new THREE.Vector3(px, wallY + 0.86, L.trayZ + 0.15), 'basket', s < 0 ? 0 : 1, 2, 1.3);
    }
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
    // 所有玻璃件（送球管、出球槽和两个罐子）一个网格
    const glass = new THREE.Mesh(merge(this.glassParts), this.mat.glass);
    glass.renderOrder = 6;
    this.scene.add(glass);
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

  // ---------- 球 ----------

  _buildBalls() {
    const R = this.ext.wheel.layout.ballR;
    const geo = new THREE.SphereGeometry(R, 20, 14);
    // 盘上的球在轮盘的局部坐标里画（挂在 wheelGroup 下，跟着缩放）；管里的球在世界坐标里画，自己乘上缩放
    this.wheelBalls = new THREE.InstancedMesh(geo, this.mat.steel, MAX_BALLS);
    this.wheelBalls.count = 0;
    this.wheelBalls.frustumCulled = false;
    this.wheelBalls.castShadow = true;
    this.wheelGroup.add(this.wheelBalls);
    this.tubeBallMesh = new THREE.InstancedMesh(geo, this.mat.steel, MAX_BALLS);
    this.tubeBallMesh.count = 0;
    this.tubeBallMesh.frustumCulled = false;
    this.scene.add(this.tubeBallMesh);
    // 出球槽里滚的小球（和台面上的小球用同一套材质）
    const bm = this.view.ballMeshes;
    const bgeo = new THREE.SphereGeometry(this.cfg.ball.radius, 18, 12);
    this.chuteBallMesh = {};
    for (const color of ['red', 'blue']) {
      const m = new THREE.InstancedMesh(bgeo, bm[color].material, 8);
      m.count = 0;
      m.frustumCulled = false;
      this.scene.add(m);
      this.chuteBallMesh[color] = m;
    }
  }

  // ---------- 灯光：三盏不投影的点光源 ----------

  _buildLights() {
    // 轮盘正上方的补光（暖白）
    const lamp = new THREE.PointLight(0xfff0dc, 40, 22, 1.4);
    lamp.position.copy(this.wheelC).add(new THREE.Vector3(1.5, 7, 0));
    // 两盏染色的：青色照推币机远侧和出币口那一头，品红照轮盘台和控制台；颜色每帧跟着霓虹走
    const left = new THREE.PointLight(0x35e6ff, 26, 22, 1.5);
    left.position.set(-6.5, 3.5, 4.5);
    const right = new THREE.PointLight(0xff3fb4, 26, 22, 1.5);
    right.position.copy(this.wheelC).add(new THREE.Vector3(6.5, 1.5, -4));
    this.scene.add(lamp, left, right);
    this.wheelLamp = lamp;
    this.sideLamps = [left, right];
  }

  // 主光源的阴影范围：核心只盖推币机本体（±9），这一关要把轮盘台、控制台都盖进去
  _fitShadow() {
    const key = this.view.keyLight;
    if (!key) return;
    const cam = key.shadow.camera;
    const f = new THREE.Vector3().subVectors(key.target.position, key.position).normalize();
    const r = new THREE.Vector3().crossVectors(f, UP).normalize();
    const u = new THREE.Vector3().crossVectors(r, f);
    const L = this.sim.layout;
    const c = this.wheelC;
    const R = this.tableR + TABLE.plinth;
    const pts = [
      new THREE.Vector3(L.outerHalfW + 0.5, FLOOR_Y, L.trayZ + 0.8),
      new THREE.Vector3(-L.outerHalfW - 0.5, FLOOR_Y, L.trayZ + 0.8),
      new THREE.Vector3(L.outerHalfW, this.cfg.geo.sideH, L.trayZ + 0.3),
      new THREE.Vector3(-L.outerHalfW, 5, -8.5),
      new THREE.Vector3(c.x + R, FLOOR_Y, c.z - R),
      new THREE.Vector3(c.x + R, 3, c.z - R),
      this.C(-CON.width / 2, this.conD, 0),
      this.C(CON.width / 2, this.conD, 0),
      this.C(CON.width / 2, 0, 0).setY(FLOOR_Y),
      this.ext.tube.posts.length ? new THREE.Vector3(this.ext.tube.posts[0].x, FLOOR_Y, this.ext.tube.posts[0].z) : c,
    ];
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    let z1 = -Infinity;
    for (const p of pts) {
      const d = p.clone().sub(key.position);
      const x = d.dot(r);
      const y = d.dot(u);
      const z = d.dot(f);
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
      z1 = Math.max(z1, z);
    }
    cam.left = x0 - 1;
    cam.right = x1 + 1;
    cam.bottom = y0 - 1;
    cam.top = y1 + 1;
    cam.near = 1;
    cam.far = z1 + 4;
    cam.updateProjectionMatrix();
    key.shadow.mapSize.set(4096, 4096); // 范围大了一倍多，贴图也加大，硬币的影子才不糊
    key.shadow.normalBias = 0.03;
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
          f.mesh.rotation.y = -e.index * W.pitch; // 光片画在 0 号格上；rotation.y = a 会把方位角减去 a，所以转 −index·pitch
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
        // 核心朝「显示器位置」喷的那一发落在背板的矮墙附近；真正的显示屏在控制台上，这里补一发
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

    // 主题：红色狂热 / 黑色老虎机时整机染色
    const theme = rules.theme;
    const tb = theme === 'red' || theme === 'blue' ? 1 : 0;
    this.themeBlend += (tb - this.themeBlend) * Math.min(1, dt * 4);
    if (tb) this.themeColor.copy(theme === 'red' ? B_RED : B_SILVER);
    const tk = this.themeBlend;
    this.flash = Math.max(0, this.flash - dt * 1.8);
    const fl = Math.min(1, this.flash);
    const spinning = lot.state === 'spin';

    // 霓虹：呼吸；超级阶段全部变金；特殊状态染色；中奖时猛亮
    const breathe = (ph) => 0.78 + 0.22 * Math.sin(t * 2.1 + ph);
    let i = 0;
    for (const key of ['neonA', 'neonB', 'neonC']) {
      M[key].color.copy(this.neonBase[key]).lerp(B_GOLD, sb).lerp(this.themeColor, tk * 0.85).multiplyScalar(breathe(i * 2.1) + fl * 0.9);
      i++;
    }
    this.sideLamps[0].color.copy(this.neonBase.neonA).lerp(B_GOLD, sb).lerp(this.themeColor, tk);
    this.sideLamps[1].color.copy(this.neonBase.neonB).lerp(B_GOLD, sb).lerp(this.themeColor, tk);
    this.sideLamps[0].intensity = this.sideLamps[1].intensity = 26 * (0.85 + 0.15 * Math.sin(t * 2.1)) + 30 * fl;
    this.wheelLamp.intensity = 40 + 26 * fl + 10 * sb;
    this.wheelLamp.color.setRGB(1, 0.94, 0.86).lerp(B_GOLD, sb * 0.6);
    // 标题灯牌、灯箱圈：亮度跟着呼吸，中奖时闪，超级阶段偏金
    this.titleMat.emissiveIntensity = 0.85 + 0.12 * Math.sin(t * 2.6) + 0.5 * fl;
    this.titleMat.emissive.setRGB(1, 1, 1).lerp(B_GOLD, sb * 0.5).lerp(this.themeColor, tk * 0.3);
    this.lightRingMat.emissiveIntensity = 0.5 + 0.12 * Math.sin(t * 3.1) + 0.7 * fl + 0.3 * sb + (spinning ? 0.15 : 0);
    this.lightRingMat.emissive.setRGB(1, 1, 1).lerp(B_GOLD, sb * 0.7).lerp(this.themeColor, tk * 0.5);
    this.shellMat.emissive.copy(B_GOLD).multiplyScalar(sb * 0.3);
    // 超级阶段整机变金：机身的几种漆面都泛一层金光
    for (const key of ['purple', 'teal', 'check', 'chevron', 'dark']) M[key].emissive.copy(B_GOLD).multiplyScalar(sb * (0.2 + 0.06 * Math.sin(t * 9)));

    this._updateBulbs(t, lot, sb, tk, fl, spinning);

    // 进币轨：跟着物理那边的位置走；有硬币滚出轨口时币斗上的灯闪一下
    this.railView.update(dt);
    if (ext.railKick > 0) {
      this.railFlash = 1;
      ext.railKick = 0;
    }
    this.railFlash = Math.max(0, this.railFlash - dt * 5);
    this.railLampMat.color.setRGB(1, 0.76, 0.23).multiplyScalar(0.45 + 0.25 * Math.sin(t * 3) ** 2 + 1.6 * this.railFlash);

    // 出球槽：槽里滚的小球、槽口的灯（掉出一个就闪一下、喷一点火花）
    const cnt = { red: 0, blue: 0 };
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

    // 小篮圈（固定不动，进筐时闪一下）
    this.basketFlash = Math.max(0, this.basketFlash - dt * 1.6);
    this.basketGlow.material.opacity = this.basketFlash * 0.85;
    this.basketMat.emissive.setRGB(1, 0.6, 0.1).multiplyScalar(0.4 + 0.15 * Math.sin(t * 3) + this.basketFlash * 1.6);

    // 闸门灯：有球在等是红的，刚放行闪绿
    const waiting = lot.tubeBalls && lot.tubeBalls.some((b) => !b.released && b.v === 0);
    if (lot.gateFlash > 0) this.gateMat.color.setRGB(0.3, 1, 0.45);
    else if (waiting) this.gateMat.color.setRGB(1, 0.15 + 0.1 * Math.sin(t * 8), 0.1);
    else this.gateMat.color.setRGB(0.5, 0.32, 0.08);

    // 轮盘：转子转角、超级阶段变金、格子换成 ×倍数之后的那张
    const wheel = ext.wheel;
    this.rotor.rotation.y = wheel.angle;
    this.spinnerMat.emissive.setRGB(1, 0.6, 0.1).multiplyScalar(sb * (0.5 + 0.35 * Math.sin(t * 10)) + fl * 0.25);
    this.superPockets.visible = this.superBand.visible = sb > 0.01;
    this.superPocketMat.opacity = this.superBandMat.opacity = Math.min(1, sb * 1.2);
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

    // 显示屏
    this.display.update(dt, rules);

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
    this.wheelBalls.count = n;
    this.wheelBalls.instanceMatrix.needsUpdate = true;
    // 管里的（世界坐标，按轮盘的缩放缩小）
    n = 0;
    this._s.setScalar(this.wk);
    for (const b of lot.tubeBalls || []) {
      if (n >= MAX_BALLS) break;
      // 滚动轴：垂直于管子走向、水平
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
    const cyc = [B_WARM, B_PINK, B_CYAN];
    const blink = Math.floor(t * 9) % 2;
    for (let k = 0; k < this.bulbs.length; k++) {
      const b = this.bulbs[k];
      let on = 0;
      base.copy(B_WARM);
      switch (b.grp) {
        case 'skirt':
        case 'table': {
          // 沿轮廓跑的一串：每 4 盏亮 1 盏，三种颜色轮着来；超级阶段 / 球在盘上时跑得快
          const sp = b.grp === 'table' ? (spinning ? 12 : 5) + 9 * sb : 5 + 9 * sb;
          const step = Math.floor(t * sp) * (b.grp === 'table' ? -1 : 1);
          const d = (((b.i - step) % 4) + 4) % 4;
          on = d === 0 ? 1 : d === 1 ? 0.45 : 0.12;
          base.copy(cyc[b.i % 3]);
          break;
        }
        case 'rim': {
          // 轮盘灯箱圈上的一圈：平时隔一盏亮一盏、慢慢换；球在盘上时变成绕圈追逐
          if (spinning || sb > 0.5) {
            const head = (t * (14 + 10 * sb)) % b.n;
            const d = (((b.i - head) % b.n) + b.n) % b.n;
            on = Math.max(0.12, 1 - d / 9);
          } else {
            on = (b.i + Math.floor(t * 2)) % 2 ? 1 : 0.15;
          }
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
      // 超级阶段变金；特殊状态染色；中奖：全场一起闪白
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
