// 第四关「横推轮盘机」的画面扩展（入口 levels/level4.entry.js 的 view）。只读 sim.ext / rules 的状态，不参与物理。
// 几何都来自物理那边（sim.ext 的进币轨 / 送球管，wheel.layout 的轮盘剖面，cfg.basket 的篮圈），看到的和算的一致。
//
// 两套坐标：
//   世界坐标    推币机本体（核心画的）。相机在它的右前方（yaw = 62°），所以它在画面里是斜着的：出币口在左下，背板在右
//   舞台坐标    u = 画面右，w = 朝镜头，y 向上（geom.js 的 stageToWorld）。上层的机柜全部正对镜头，用它来摆
//
// 画了这些：
//   地台      推币机脚下一整块菱形格地毯，给整台机器一个落脚的参照
//   背景板    最后面一面正对镜头的大板：中间拱起一个圆顶（轮盘背后的光环），两边是肩膀；板面是放射条纹，
//             外轮廓一圈跑马灯、一圈霓虹；左肩挂招牌，右肩挂显示屏（display.js）
//   立柱      背景板前面的两根立柱，轮盘左右各一个耳轴架在柱头上；盘背还有一根撑杆顶在背景板上
//   巨型轮盘  正对镜头：外壳、灯箱圈 + 一圈灯泡、外圈轨道、菱形挡块、转子（37 个红黑绿格子 + 数字 + 隔片 + 转塔）、
//             玻璃盖板、一圈超级阶段的发射口；盘上的钢珠、落格高亮
//   送球管    轮盘顶上的储球斗（玻璃球罐）→ 贴着轮盘右上方的外沿一路往下 → 斜着钻过盖板到甩球口；管子用支脚固定在轮盘的灯箱圈上
//   机尾      背板那截矮墙（刮币的）、推板电机箱、电机箱上面的两根导轨和进币轨的滑车；
//             进币轨本身用共用的 CoinRailView（两片半高的金属片夹着硬币），上端加了一个跟着走的币斗
//   出球梁    第一层正上方横着的一根梁，两头各一个小玻璃罐（红球 / 黑球）：奖励的小球就是从它下面掉下来的
//   小篮圈    出币口外面固定的金色篮圈 + 网兜 + 两根支脚，进筐时闪一下
// 另外在这里动了几样核心画的东西（都只是藏起来 / 换贴图，没有改核心文件）：
//   核心的显示器、背板后面的机壳和顶罩、近侧墙顶上的品红灯带、背板立柱上的竖灯带藏掉；
//   黑球（规则里的 'blue'）贴上一圈发亮的条纹；主光源的阴影范围扩大到能盖住轮盘和背景板。
//
// 性能：不动的零件按材质合并（每种材质一个网格），所有灯泡是一个 InstancedMesh（逐个改颜色），贴图只画一次。
import * as THREE from 'three';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CoinRailView } from '../common/coinRailView.js';
import { stageToWorld } from './geom.js';
import { Display } from './display.js';
import {
  boardTexture,
  floorTexture,
  panelTexture,
  pocketRingTexture,
  lightRingTexture,
  apronTexture,
  titleSignTexture,
  blackBallTextures,
} from './textures.js';

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const MAX_BALLS = 24;
const FLASH_SLOTS = 6;
const UP = new THREE.Vector3(0, 1, 0);
const AXIS_Z = new THREE.Vector3(0, 0, 1);

// 舞台上各样东西的尺寸（舞台坐标：u 画面右，w 朝镜头）
const ST = {
  floorY: -3.56, // 地台顶面：比核心下半截机身的顶面（−3.5）低一点点，免得两个面叠在一起闪
  floor: { u0: -16.0, u1: 17.3, w0: -13.6, w1: 12.5 },
  boardW: -12.6, // 背景板中面的 w
  boardT: 0.5,
  board: { u0: -14.55, u1: 15.85, shoulder: 9.4, halo: 1.3 }, // halo：光环比轮盘的灯箱圈大出多少
  pylon: { gap: 0.85, hu: 0.5, hw: 0.6, above: 1.55 }, // 立柱：离轮盘外沿多远、半宽、半深、柱头高出盘心多少
  sign: { u: -10.2, y: 6.3, w: 6.5 }, // 招牌（左肩）
  display: { u: 11.1, y: 6.25, w: 7.3 }, // 显示屏（右肩）
};

// 灯泡的几种颜色
const B_WARM = new THREE.Color(1.0, 0.86, 0.55);
const B_PINK = new THREE.Color(1.0, 0.35, 0.75);
const B_CYAN = new THREE.Color(0.3, 0.92, 1.0);
const B_GOLD = new THREE.Color(1.0, 0.72, 0.16);
const B_RED = new THREE.Color(1.0, 0.2, 0.22);
const B_WHITE = new THREE.Color(1, 1, 1);
const B_SILVER = new THREE.Color(0.85, 0.9, 1.0);
const B_GREEN = new THREE.Color(0.3, 1.0, 0.45);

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

    // 灯光的全局状态
    this.flash = 0; // 中奖时全场闪一下（1 → 0）
    this.basketFlash = 0;
    this.magFlash = 0; // 出球梁放出一个小球
    this.magColor = new THREE.Color(1, 1, 1);
    this.railFlash = 0;
    this.themeBlend = 0;
    this.themeColor = new THREE.Color(1, 0.2, 0.25);

    this.ownFrom = scene.children.length; // 从这里往后加进场景的都是这一关自己的东西（数 draw call 用）
    // 舞台：正对镜头的那一组（带贴图、不合并的网格直接挂在它下面，局部坐标 x = u，z = w）
    this.stage = new THREE.Group();
    this.stage.rotation.y = this.yaw;
    scene.add(this.stage);

    this._buildMaterials();
    // 不动的零件先按材质攒起来（世界坐标），最后每种材质合并成一个网格
    this.parts = {};
    this.bulbs = []; // 所有灯泡：{ p（世界坐标）, s（大小）, grp, i, n }

    this._wheelPlacement();
    this._tweakCore();
    this._buildFloor();
    this._buildBoard();
    this._buildPylons();
    this._buildWings();
    this._buildWheel();
    this._buildTube();
    this._buildBackEnd();
    this._buildTrim();
    this._buildRail();
    this._buildMagazine();
    this._buildBasket();
    this._finishStatic();
    this._buildBulbs();
    this._buildBalls();
    this._buildLights();
    this._fitShadow();
  }

  // 舞台坐标 → 世界坐标
  S(u, y, w) {
    const o = stageToWorld(this.yaw, u, y, w);
    return new THREE.Vector3(o.x, o.y, o.z);
  }

  // 往某种材质的零件堆里加几何体。addW：已经是世界坐标；addS：舞台坐标；addL：轮盘的局部坐标
  addW(key, ...geos) {
    (this.parts[key] || (this.parts[key] = [])).push(...geos);
  }

  addS(key, ...geos) {
    for (const g of geos) g.rotateY(this.yaw);
    this.addW(key, ...geos);
  }

  addL(key, ...geos) {
    for (const g of geos) g.applyMatrix4(this.wheelMatrix);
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

  // ---------- 轮盘摆在哪（先算出来，背景板和立柱都跟着它走） ----------

  _wheelPlacement() {
    const fr = this.ext.frame;
    const W = this.ext.wheel.layout;
    const c = Math.cos(this.yaw);
    const s = Math.sin(this.yaw);
    // 盘心的舞台坐标
    this.wu = fr.x * c - fr.z * s;
    this.ww = fr.x * s + fr.z * c;
    this.wy = fr.y;
    this.wk = fr.scale;
    this.rimL = W.outerR + 1.0; // 灯箱圈的外半径（盘的局部单位）
    this.rimR = this.rimL * fr.scale; // 画面上轮盘的半径（世界单位）
    this.wheelQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(fr.tilt, fr.yaw, 0, 'YXZ'));
    this.wheelMatrix = new THREE.Matrix4().compose(new THREE.Vector3(fr.x, fr.y, fr.z), this.wheelQuat, new THREE.Vector3(fr.scale, fr.scale, fr.scale));
    this.wheelNormal = new THREE.Vector3(0, 1, 0).applyQuaternion(this.wheelQuat);
    // 盘的局部坐标 → 世界
    this.L = (x, y, z) => new THREE.Vector3(x, y, z).applyMatrix4(this.wheelMatrix);
    this.LP = (aDeg, r, y) => this.L(r * Math.cos(aDeg * DEG), y, r * Math.sin(aDeg * DEG));
    // 背景板上「轮盘背后」那一点（顺着视线投过去）和光环的椭圆半径（板子是竖直的，相机是俯视的，竖向要拉长）
    const bw = ST.boardW + ST.boardT / 2;
    this.haloU = this.wu;
    this.haloY = this.wy + (bw - this.ww) * Math.tan(this.pitch);
    this.haloRu = (this.rimR + ST.board.halo) * 1.04;
    this.haloRy = this.haloRu / Math.cos(this.pitch);
  }

  // ---------- 核心画的东西：藏掉几样、给黑球贴条纹 ----------

  _tweakCore() {
    const view = this.view;
    const M = this.M;
    const g = this.cfg.geo;
    const L = this.sim.layout;
    // 核心的显示器贴在侧对镜头的背板上，看不见：藏掉，这一关用自己的（display.js）
    if (view.screen) view.screen.group.visible = false;
    const capY1 = Math.max(g.topY + 0.5, L.ceilY + 0.1);
    const near = (a, b) => Math.abs(a - b) < 0.02;
    this.scene.traverse((o) => {
      if (!o.isMesh) return;
      const p = o.position;
      // 近侧（+x）墙顶上的品红灯带横穿台面、挡视线；背板两侧立柱上的竖灯带（立柱已经不画了）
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

  // ---------- 地台 ----------

  _buildFloor() {
    const f = ST.floor;
    const w = f.u1 - f.u0;
    const d = f.w1 - f.w0;
    const map = floorTexture();
    map.repeat.set(w / 3.2, d / 3.2);
    // 做成一整块厚台子（一直到核心机身的底）：只铺一张薄片的话，转到侧面会从它的边沿底下看到核心那截黑色的机身
    // 台面是一张贴地毯的平面，台身是合并进深色零件里的一个盒子
    const geo = new THREE.PlaneGeometry(w, d);
    geo.rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map, roughness: 0.45, metalness: 0.35, envMapIntensity: 0.8 }));
    m.position.set((f.u0 + f.u1) / 2, ST.floorY, (f.w0 + f.w1) / 2);
    m.receiveShadow = true;
    this.stage.add(m);
    this.addS('dark', box(f.u0, f.u1, ST.floorY - 11, ST.floorY - 0.02, f.w0, f.w1));
    // 地台左右两条边上的霓虹
    for (const [u, key] of [[f.u0 + 0.3, 'neonA'], [f.u1 - 0.3, 'neonB']]) {
      this.addS(key, box(u - 0.06, u + 0.06, ST.floorY, ST.floorY + 0.07, f.w0 + 0.4, f.w1 - 0.4));
    }
  }

  // ---------- 背景板 ----------

  _buildBoard() {
    const B = ST.board;
    const y0 = ST.floorY;
    const sh = B.shoulder;
    const cu = this.haloU;
    const cy = this.haloY;
    const ru = this.haloRu;
    const ry = this.haloRy;
    // 外轮廓（u, y）：左边立起来 → 左肩 → 中间拱起的圆顶 → 右肩 → 右边落下去
    const al = Math.asin(Math.min(0.95, (sh - cy) / ry));
    const outline = [[B.u0, y0], [B.u0, sh - 1.5], [B.u0 + 0.9, sh - 0.4], [B.u0 + 2.0, sh]];
    const N = 44;
    for (let i = 0; i <= N; i++) {
      const t = Math.PI - al - (i / N) * (Math.PI - 2 * al);
      outline.push([cu + ru * Math.cos(t), cy + ry * Math.sin(t)]);
    }
    outline.push([B.u1 - 2.0, sh], [B.u1 - 0.9, sh - 0.4], [B.u1, sh - 1.5], [B.u1, y0]);
    const shape = new THREE.Shape();
    outline.forEach(([u, y], i) => (i ? shape.lineTo(u, y) : shape.moveTo(u, y)));
    shape.closePath();
    const topY = cy + ry;
    this.boardTop = topY;

    // 板身（紫色的实心板）
    const body = new THREE.ExtrudeGeometry(shape, { depth: ST.boardT, bevelEnabled: false });
    body.translate(0, 0, ST.boardW - ST.boardT / 2);
    this.addS('purple', body);

    // 正面：放射条纹的贴图（带一点自发光，像背后打了灯的灯箱片）
    const tex = boardTexture({ u0: B.u0, u1: B.u1, y0, y1: topY, cu, cy, ru, ry });
    const face = new THREE.ShapeGeometry(shape);
    const pos = face.attributes.position;
    const uv = face.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const [a, b] = tex.toUV(pos.getX(i), pos.getY(i));
      uv.setXY(i, a, b);
    }
    this.boardMat = new THREE.MeshStandardMaterial({ map: tex.map, emissive: 0xffffff, emissiveMap: tex.map, emissiveIntensity: 0.4, roughness: 0.5, metalness: 0.15 });
    const fm = new THREE.Mesh(face, this.boardMat);
    fm.position.z = ST.boardW + ST.boardT / 2 + 0.012;
    fm.receiveShadow = true;
    this.stage.add(fm);
    const zf = ST.boardW + ST.boardT / 2;

    // 外轮廓上的一圈跑马灯 + 往里一点的一圈霓虹（都只走上半截：从左边腰部绕过圆顶到右边腰部）
    const contour = outline.slice(1, -1).map(([u, y]) => new THREE.Vector2(u, y));
    contour.unshift(new THREE.Vector2(B.u0, 1.0));
    contour.push(new THREE.Vector2(B.u1, 1.0));
    const inset = (p, d) => {
      // 往板子里面缩 d：朝「轮廓中心」的方向挪
      const c = new THREE.Vector2(cu, 4.5);
      const dir = c.sub(p).normalize();
      return new THREE.Vector2(p.x + dir.x * d, p.y + dir.y * d);
    };
    // 按弧长等距取点
    const lens = [0];
    for (let i = 1; i < contour.length; i++) lens.push(lens[i - 1] + contour[i].distanceTo(contour[i - 1]));
    const total = lens[lens.length - 1];
    const at = (s) => {
      let i = 1;
      while (i < lens.length - 1 && lens[i] < s) i++;
      const u = (s - lens[i - 1]) / (lens[i] - lens[i - 1] || 1);
      return new THREE.Vector2().lerpVectors(contour[i - 1], contour[i], u);
    };
    const nb = Math.round(total / 0.82);
    for (let i = 0; i <= nb; i++) {
      const p = inset(at((i / nb) * total), 0.36);
      this.bulb(this.S(p.x, p.y, zf + 0.1), 'board', i, nb + 1, 1.25);
    }
    const neon = contour.map((p) => inset(p, 0.68));
    for (let i = 1; i < neon.length; i++) {
      const a = new THREE.Vector3(neon[i - 1].x, neon[i - 1].y, zf + 0.07);
      const b = new THREE.Vector3(neon[i].x, neon[i].y, zf + 0.07);
      this.addS(i % 2 ? 'neonB' : 'neonB', rod(a, b, 0.065, 6));
    }
    // 光环外面再套一圈青色的霓虹（椭圆）
    const hal = [];
    for (let i = 0; i <= 72; i++) {
      const t = (i / 72) * TAU;
      hal.push(new THREE.Vector3(cu + ru * 0.86 * Math.cos(t), cy + ry * 0.86 * Math.sin(t), zf + 0.07));
    }
    for (let i = 1; i < hal.length; i++) if (hal[i].y < sh + 0.3 || hal[i].y > 0) this.addS('neonA', rod(hal[i - 1], hal[i], 0.06, 6));

    // 板顶正中的金色冠饰 + 两肩外角上的金球
    this.addS('gold', ball(0.42, new THREE.Vector3(B.u0 + 0.45, sh - 0.6, ST.boardW)), ball(0.42, new THREE.Vector3(B.u1 - 0.45, sh - 0.6, ST.boardW)));
    // 背后两根斜撑（转到侧面看的时候板子不是凭空立着的）
    for (const u of [B.u0 + 3, B.u1 - 3]) {
      this.addS('dark', rod(new THREE.Vector3(u, sh - 2, ST.boardW - 0.2), new THREE.Vector3(u, y0, ST.boardW - 3.2), 0.16));
    }

    // 取景：板子的外轮廓
    for (const [u, y] of outline) this.framePoints.push(this.S(u, Math.max(-2.5, y), zf));
  }

  // ---------- 立柱：轮盘左右各一根，耳轴架在柱头上 ----------

  _buildPylons() {
    const P = ST.pylon;
    const y0 = ST.floorY;
    const w = this.ww;
    const top = this.wy + P.above;
    const shellR = (this.ext.wheel.layout.outerR + 1.0) * this.wk; // 轮盘外壳的半径（世界单位）
    [-1, 1].forEach((side, k) => {
      const u = this.wu + side * (this.rimR + P.gap + P.hu);
      const neon = k === 0 ? 'neonA' : 'neonB';
      // 柱身：人字纹；底座、三道金箍、柱头
      this.addS('chevron', box(u - P.hu, u + P.hu, y0, top - 1.9, w - P.hw, w + P.hw, 1.1));
      this.addS('dark', box(u - P.hu - 0.4, u + P.hu + 0.4, y0, y0 + 0.9, w - P.hw - 0.4, w + P.hw + 0.4));
      this.addS('gold', box(u - P.hu - 0.45, u + P.hu + 0.45, y0 + 0.9, y0 + 1.05, w - P.hw - 0.45, w + P.hw + 0.45));
      for (const y of [1.4, 4.4]) this.addS('gold', box(u - P.hu - 0.07, u + P.hu + 0.07, y, y + 0.22, w - P.hw - 0.07, w + P.hw + 0.07));
      this.addS('purple', box(u - P.hu - 0.2, u + P.hu + 0.2, top - 1.9, top, w - P.hw - 0.2, w + P.hw + 0.2));
      this.addS('gold', box(u - P.hu - 0.3, u + P.hu + 0.3, top, top + 0.14, w - P.hw - 0.3, w + P.hw + 0.3));
      // 柱顶：四棱锥 + 金球
      const cone = new THREE.CylinderGeometry(0, 0.95, 0.9, 4);
      cone.rotateY(Math.PI / 4);
      cone.translate(u, top + 0.59, w);
      this.addS('orange', cone);
      this.addS('gold', ball(0.26, new THREE.Vector3(u, top + 1.15, w)));
      // 正面一条竖着的霓虹
      this.addS(neon, box(u - 0.09, u + 0.09, y0 + 1.3, top - 2.1, w + P.hw, w + P.hw + 0.06));
      // 耳轴：从柱头伸到轮盘外壳侧面的粗轴 + 柱头正面的金色轴承盖
      const a = new THREE.Vector3(u - side * P.hu, this.wy, w);
      const b = new THREE.Vector3(this.wu + side * (shellR - 0.25), this.wy, w);
      this.addS('chrome', rod(a, b, 0.4, 16));
      const cap = new THREE.CylinderGeometry(0.62, 0.62, 0.14, 24);
      cap.rotateX(Math.PI / 2);
      cap.translate(u, this.wy, w + P.hw + 0.25);
      this.addS('gold', cap);
      // 轴承盖周围一圈小灯
      for (let i = 0; i < 8; i++) {
        const t = (i / 8) * TAU;
        this.bulb(this.S(u + 0.46 * Math.cos(t), this.wy + 0.46 * Math.sin(t), w + P.hw + 0.36), 'pylon', i + k * 4, 8, 0.75);
      }
      this.framePoints.push(this.S(u, top + 1.4, w));
    });
    // 盘背的撑杆：顶在背景板上
    const back = this.L(0, -0.85, 0);
    this.addW('chrome', rod(back, this.S(this.haloU, this.haloY - 0.4, ST.boardW + ST.boardT / 2), 0.3, 12));
  }

  // ---------- 两肩：左边招牌，右边显示屏 ----------

  _buildWings() {
    const zf = ST.boardW + ST.boardT / 2;
    const frame = (u, y, w, h, grp) => {
      // 一圈厚边框 + 四周的灯泡
      const t = 0.2;
      const d0 = zf;
      const d1 = zf + 0.34;
      this.addS('dark', box(u - w / 2 - t, u + w / 2 + t, y - h / 2 - t, y + h / 2 + t, d0, d0 + 0.2));
      this.addS(
        'gold',
        box(u - w / 2 - t, u + w / 2 + t, y + h / 2, y + h / 2 + t, d0, d1),
        box(u - w / 2 - t, u + w / 2 + t, y - h / 2 - t, y - h / 2, d0, d1),
        box(u - w / 2 - t, u - w / 2, y - h / 2, y + h / 2, d0, d1),
        box(u + w / 2, u + w / 2 + t, y - h / 2, y + h / 2, d0, d1),
      );
      const pts = [];
      const nx = Math.round(w / 0.62);
      const ny = Math.round(h / 0.62);
      for (let i = 0; i <= nx; i++) pts.push([u - w / 2 + (i / nx) * w, y + h / 2 + t / 2]);
      for (let i = 1; i < ny; i++) pts.push([u + w / 2 + t / 2, y + h / 2 - (i / ny) * h]);
      for (let i = nx; i >= 0; i--) pts.push([u - w / 2 + (i / nx) * w, y - h / 2 - t / 2]);
      for (let i = ny - 1; i > 0; i--) pts.push([u - w / 2 - t / 2, y - h / 2 + (i / ny) * h]);
      pts.forEach(([a, b], i) => this.bulb(this.S(a, b, d1 + 0.05), grp, i, pts.length, 0.8));
      return d0 + 0.21;
    };

    // 招牌
    {
      const s = ST.sign;
      const h = (s.w * 600) / 1024;
      const z = frame(s.u, s.y, s.w, h, 'sign');
      const map = titleSignTexture(this.cfg);
      this.signMat = new THREE.MeshStandardMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.9, roughness: 0.5, metalness: 0.1 });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(s.w, h), this.signMat);
      m.position.set(s.u, s.y, z);
      this.stage.add(m);
    }
    // 显示屏
    {
      const s = ST.display;
      this.display = new Display({ wheelCfg: this.wheelCfg, width: s.w });
      const z = frame(s.u, s.y, s.w, this.display.h, 'display');
      this.display.group.position.set(s.u, s.y, z);
      this.stage.add(this.display.group);
      this.displayPos = this.S(s.u, s.y, z + 0.3);
    }
  }

  // ---------- 巨型轮盘 ----------

  _buildWheel() {
    const W = this.ext.wheel.layout;
    const wc = this.cfg.wheel;
    const fr = this.ext.frame;
    const M = this.mat;
    const segs = this.wheelCfg.normal;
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
    // 外壳：直壁 + 灯箱圈下面的托盘 + 盘背（一个网格）
    this.shellMat = new THREE.MeshStandardMaterial({ color: 0x2c0f58, roughness: 0.32, metalness: 0.55, side: THREE.DoubleSide });
    const shell = new THREE.Mesh(
      merge([
        new THREE.LatheGeometry([V2(bp[3][0], bp[3][1]), V2(bp[4][0], bp[4][1])], 144),
        new THREE.LatheGeometry([V2(0.4, -0.95), V2(W.outerR - 0.5, -0.8), V2(R1, 0.3), V2(R1, lid - 0.1), V2(W.outerR + 0.05, lid - 0.1)], 144),
      ]),
      this.shellMat,
    );
    shell.castShadow = true;
    g.add(apron, track, shell);

    // 灯箱圈：直壁外面一圈彩色的亚克力片（自发光），上面排一圈灯泡
    const lrMap = lightRingTexture(18);
    this.lightRingMat = new THREE.MeshStandardMaterial({ map: lrMap, emissive: 0xffffff, emissiveMap: lrMap, emissiveIntensity: 0.55, roughness: 0.35, metalness: 0.1, side: THREE.DoubleSide });
    const lr = new THREE.Mesh(new THREE.LatheGeometry([V2(W.outerR + 0.1, lid + 0.08), V2(R1 - 0.08, lid - 0.04)], 144), this.lightRingMat);
    g.add(lr);
    const NB = 36;
    for (let i = 0; i < NB; i++) {
      const a = ((i + 0.5) / NB) * TAU;
      this.bulb(this.L((W.outerR + 0.52) * Math.cos(a), lid + 0.1, (W.outerR + 0.52) * Math.sin(a)), 'rim', i, NB, 1.0);
    }
    // 金圈：灯箱圈的里外两道边
    this.addL('gold', ring(R1, 0.11, new THREE.Vector3(0, lid - 0.05, 0), UP, 144, 10), ring(W.outerR + 0.04, 0.07, new THREE.Vector3(0, lid + 0.1, 0), UP, 144, 8));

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
    // 格子底：带红黑绿格子和数字的贴图（剖面从内壁脚到外沿）
    const pocketProf = prof.slice(2, 7).map(([r, y]) => V2(r, y));
    this.pocketMat = new THREE.MeshStandardMaterial({ map: pocketRingTexture(segs, { font: 70, numY: 0.82 }), roughness: 0.3, metalness: 0.25, side: THREE.DoubleSide });
    const pockets = new THREE.Mesh(new THREE.LatheGeometry(pocketProf, 37 * 6), this.pocketMat);
    pockets.receiveShadow = true;
    rotor.add(pockets);
    // 转塔上一圈大号数字环
    const slope = (ro.turretH - ro.turretBaseY) / ro.inR;
    const bandR0 = ro.inR - 0.75;
    const band = new THREE.Mesh(
      new THREE.LatheGeometry([V2(bandR0, ro.turretBaseY + (ro.inR - bandR0) * slope + 0.012), V2(ro.inR - 0.02, ro.turretBaseY + 0.02 * slope + 0.012)], 37 * 6),
      new THREE.MeshStandardMaterial({ map: pocketRingTexture(segs, { font: 150, numY: 0.5, h: 192 }), roughness: 0.3, metalness: 0.25, side: THREE.DoubleSide }),
    );
    rotor.add(band);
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
      new THREE.MeshPhysicalMaterial({ color: 0xd8f0ff, transparent: true, opacity: 0.07, roughness: 0.02, metalness: 0, depthWrite: false, side: THREE.DoubleSide }),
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

  // ---------- 储球斗 + 送球管 ----------

  _buildTube() {
    const wc = this.cfg.wheel;
    const W = this.ext.wheel.layout;
    const k = this.wk;
    const t = this.ext.tube;
    const hp = wc.hopper;
    const lid = W.lidY;
    const pts = t.points.map((p) => new THREE.Vector3(p.x, p.y, p.z));
    const curve = new THREE.CatmullRomCurve3(pts);
    const r = (W.ballR + 0.075) * k;
    this.glassParts = [new THREE.TubeGeometry(curve, 160, r, 12, false)];

    // 储球斗：玻璃球罐（盘的局部坐标里建，跟着轮盘一起摆）+ 金色的底座和顶盖 + 罐里堆着的钢珠
    const ca = hp.a * DEG;
    const rad = new THREE.Vector3(Math.cos(ca), 0, Math.sin(ca)); // 盘面里从盘心指向球罐的方向（画面上是朝上）
    const hc = new THREE.Vector3(hp.r * Math.cos(ca), hp.y, hp.r * Math.sin(ca));
    const sphere = new THREE.SphereGeometry(hp.radius, 28, 20);
    sphere.translate(hc.x, hc.y, hc.z);
    sphere.applyMatrix4(this.wheelMatrix);
    this.glassParts.push(sphere);
    // 底座：从灯箱圈顶上伸出来的一段粗颈，托着球罐
    const neckA = hc.clone().addScaledVector(rad, -(hp.radius + 0.45));
    const neckB = hc.clone().addScaledVector(rad, -(hp.radius - 0.2));
    neckA.y = neckB.y = hp.y - 0.15;
    const neck = new THREE.CylinderGeometry(0.62, 0.8, neckA.distanceTo(neckB), 20);
    neck.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, rad));
    neck.translate((neckA.x + neckB.x) / 2, (neckA.y + neckB.y) / 2, (neckA.z + neckB.z) / 2);
    const foot = box(-0.75, 0.75, lid - 0.1, hp.y + 0.3, -0.5, 0.5);
    foot.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), rad));
    const footC = rad.clone().multiplyScalar(this.rimL - 0.45);
    foot.translate(footC.x, 0, footC.z);
    // 顶盖 + 尖顶
    const capC = hc.clone().addScaledVector(rad, hp.radius - 0.05);
    const cap = new THREE.CylinderGeometry(0.2, 0.5, 0.3, 16);
    cap.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, rad));
    cap.translate(capC.x, capC.y, capC.z);
    const tipC = hc.clone().addScaledVector(rad, hp.radius + 0.28);
    this.addL('gold', neck, foot, cap, ball(0.2, tipC), ring(hp.radius * 0.72, 0.05, hc.clone().addScaledVector(rad, -hp.radius * 0.7), rad, 32, 6));
    // 罐里的钢珠：堆在罐底（画面下方 = −rad 方向）
    const side = new THREE.Vector3(-rad.z, 0, rad.x);
    const steel = [];
    const bR = W.ballR;
    const hk = hp.radius / 1.08; // 下面的摆位是按半径 1.08 的罐子排的
    const rows = [[-0.62, [-0.25, 0.25], [-0.2, 0.26]], [-0.3, [-0.52, 0, 0.52], [0, 0.3, -0.25]], [0.05, [-0.3, 0.3], [-0.3, 0.2]]];
    for (const [d, xs, ys] of rows) {
      xs.forEach((sx, i) => {
        const c = hc.clone().addScaledVector(rad, d * hk).addScaledVector(side, sx * hk);
        c.y += ys[i % ys.length] * hk;
        steel.push(ball(bR, c, 12, 8).applyMatrix4(this.wheelMatrix));
      });
    }
    const steelMesh = new THREE.Mesh(merge(steel), this.mat.steel);
    this.scene.add(steelMesh);
    // 球罐顶上和底座上的灯：放球时闪
    const tipW = this.L(tipC.x, tipC.y, tipC.z);
    this.bulb(tipW, 'hopper', 0, 1, 1.5);
    for (let i = 0; i < 5; i++) {
      const s = (i - 2) * 0.3;
      const c = footC.clone().addScaledVector(side, s);
      this.bulb(this.L(c.x, hp.y + 0.36, c.z), 'hopper', i + 1, 6, 0.7);
    }
    this.framePoints.push(tipW.clone().add(new THREE.Vector3(0, 0.3, 0)));

    // 管上的金环（看得出管子的走向）和把管子固定在灯箱圈上的支脚
    const tubeL = curve.getLength();
    const nRing = 13;
    for (let i = 0; i < nRing; i++) {
      const u = (i + 0.5) / nRing;
      this.addW('gold', ring(r + 0.015, 0.02, curve.getPointAt(u), curve.getTangentAt(u), 20, 6));
    }
    const inv = new THREE.Matrix4().copy(this.wheelMatrix).invert();
    for (const u of [0.16, 0.42, 0.66]) {
      const p = curve.getPointAt(u);
      const l = p.clone().applyMatrix4(inv); // 管子上这一点在盘的局部坐标
      const rr = Math.min(Math.hypot(l.x, l.z), this.rimL - 0.25);
      const a = Math.atan2(l.z, l.x);
      const base = this.L(rr * Math.cos(a), lid, rr * Math.sin(a));
      this.addW('chrome', rod(base, p.clone().addScaledVector(this.wheelNormal, -r), 0.045, 8));
      this.addW('gold', ring(r + 0.03, 0.035, p, curve.getTangentAt(u), 20, 6));
    }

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
    this.addW('check', box(-BACK, BACK, ST.floorY, top, -8.3, g.bedBackZ, 1.3));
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
      }
    }
    // 滑动范围两头的限位块
    for (const s of [-1, 1]) {
      const x = rc.xc + s * (rc.amp + 0.55);
      this.addW('orange', box(x - 0.08, x + 0.08, this.railRodY - 0.16, this.railRodY + 0.16, this.railRods[1] - 0.14, this.railRods[0] + 0.14));
    }
  }

  // ---------- 推币机本体的装饰：远侧墙的贴面、墙顶的压条、脚下一圈底座 ----------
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
    // 脚下一圈底座：跟着机身的俯视轮廓往外放一圈，橙色的裙边 + 顶上一条霓虹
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
    skirt.translate(0, ST.floorY + skirtH, 0);
    this.addW('orange', skirt);
    const edge = ring(0.2);
    for (let i = 0; i < edge.length; i++) {
      const a = edge[i];
      const b = edge[(i + 1) % edge.length];
      const y = ST.floorY + skirtH + 0.03;
      this.addW(a[0] + b[0] > 0.1 ? 'neonB' : a[0] + b[0] < -0.1 ? 'neonA' : 'neonC', rod(new THREE.Vector3(a[0], y, a[1]), new THREE.Vector3(b[0], y, b[1]), 0.05, 6));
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

  // ---------- 出球梁：第一层正上方横着的一根梁，奖励的小球从它下面掉下来 ----------
  // 梁的两头各顶着一个小玻璃罐，一个装红球、一个装黑球；梁底下一排出球嘴和一条灯带
  _buildMagazine() {
    const g = this.cfg.geo;
    const W = g.halfW;
    const y = g.topY + 0.22; // 梁心：梁的下沿正好在机器封顶（topY）上面，小球是在它下面出现的
    const z = g.backWallZ + 1.55; // 小球出现的范围是背板前面 1.1 ~ 2.0
    const xr = W + g.sideT * 0.5; // 两根支柱立在两侧直墙的墙顶上
    this.addW('purple', box(-xr - 0.2, xr + 0.2, y - 0.16, y + 0.16, z - 0.2, z + 0.2));
    this.addW('gold', box(-xr - 0.26, xr + 0.26, y + 0.16, y + 0.21, z - 0.26, z + 0.26));
    const n = 7;
    for (let i = 0; i < n; i++) {
      const x = (i - (n - 1) / 2) * ((W * 2 - 1.4) / (n - 1));
      const noz = new THREE.CylinderGeometry(0.3, 0.2, 0.16, 14);
      noz.translate(x, y - 0.24, z);
      this.addW('gold', noz);
    }
    const r = this.cfg.ball.radius;
    const red = [];
    const black = [];
    [-1, 1].forEach((s, k) => {
      this.addW('chrome', rod(new THREE.Vector3(s * xr, g.sideH, z), new THREE.Vector3(s * xr, y - 0.16, z), 0.09, 10));
      this.addW('gold', box(s * xr - 0.22, s * xr + 0.22, g.sideH, g.sideH + 0.12, z - 0.22, z + 0.22));
      // 玻璃罐 + 金色的座和盖
      const jc = new THREE.Vector3(s * xr, y + 0.21 + 0.62, z);
      const jar = new THREE.SphereGeometry(0.66, 22, 16);
      jar.translate(jc.x, jc.y, jc.z);
      this.glassParts.push(jar);
      const seat = new THREE.CylinderGeometry(0.42, 0.5, 0.16, 18);
      seat.translate(jc.x, y + 0.29, jc.z);
      const lid = new THREE.CylinderGeometry(0.12, 0.3, 0.14, 14);
      lid.translate(jc.x, jc.y + 0.68, jc.z);
      this.addW('gold', seat, lid, ball(0.1, new THREE.Vector3(jc.x, jc.y + 0.8, jc.z)));
      // 罐里的小球：远处那个装红球，近处那个装黑球（和台面上的小球用同一套材质）
      const list = k === 0 ? red : black;
      for (const [dx, dy, dz] of [[-0.25, -0.3, 0.1], [0.27, -0.28, -0.08], [0.02, -0.02, 0.22], [-0.05, 0.02, -0.26]]) {
        const b = new THREE.SphereGeometry(r * 0.82, 18, 12);
        b.rotateZ(0.6 + dx * 5);
        b.rotateX(dz * 7);
        b.translate(jc.x + dx, jc.y + dy, jc.z + dz);
        list.push(b);
      }
    });
    const bm = this.view.ballMeshes;
    this.scene.add(new THREE.Mesh(merge(red), bm.red.material), new THREE.Mesh(merge(black), bm.blue.material));
    // 梁底下的灯带：放出小球时按球的颜色闪一下
    this.magMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    const bar = new THREE.Mesh(new THREE.BoxGeometry((W - 0.2) * 2, 0.04, 0.5), this.magMat);
    bar.position.set(0, y - 0.175, z);
    this.scene.add(bar);
    this.magPos = new THREE.Vector3(0, y, z);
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
    // 所有玻璃件（送球管、储球斗、出球梁上的两个小罐）一个网格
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
  }

  // ---------- 灯光：三盏不投影的点光源 ----------

  _buildLights() {
    // 轮盘正前方的补光（暖白）
    const lamp = new THREE.PointLight(0xfff0dc, 34, 26, 1.4);
    lamp.position.copy(this.L(0, 8.5, 1.5));
    // 左右各一盏染色的：左青右品红，照着背景板、立柱和地台；颜色每帧跟着霓虹走
    const left = new THREE.PointLight(0x35e6ff, 26, 22, 1.5);
    left.position.copy(this.S(ST.sign.u + 1.5, 3.2, ST.boardW + 5));
    const right = new THREE.PointLight(0xff3fb4, 26, 22, 1.5);
    right.position.copy(this.S(ST.display.u - 1.0, 2.6, ST.boardW + 5));
    this.scene.add(lamp, left, right);
    this.wheelLamp = lamp;
    this.sideLamps = [left, right];
  }

  // 主光源的阴影范围：核心只盖推币机本体（±9），这一关要把轮盘、立柱、背景板和地台都盖进去
  _fitShadow() {
    const key = this.view.keyLight;
    if (!key) return;
    const cam = key.shadow.camera;
    const f = new THREE.Vector3().subVectors(key.target.position, key.position).normalize();
    const r = new THREE.Vector3().crossVectors(f, UP).normalize();
    const u = new THREE.Vector3().crossVectors(r, f);
    const g = this.cfg.geo;
    const L = this.sim.layout;
    const B = ST.board;
    const zb = ST.boardW;
    const pts = [
      this.S(B.u0, ST.floorY, zb),
      this.S(B.u1, ST.floorY, zb),
      this.S(B.u0, B.shoulder, zb),
      this.S(B.u1, B.shoulder, zb),
      this.S(this.haloU, this.boardTop + 1.5, zb),
      new THREE.Vector3(L.outerHalfW, g.sideH, L.trayZ + 0.3),
      new THREE.Vector3(-L.outerHalfW, ST.floorY, L.trayZ + 0.3),
      new THREE.Vector3(L.outerHalfW, ST.floorY, L.trayZ + 0.3),
      new THREE.Vector3(5.5, ST.floorY, -8.3),
      this.S(B.u1, ST.floorY, zb + 8),
      this.S(B.u0, ST.floorY, zb + 8),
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
      case 'ballReward':
        // 出球梁放出一个小球
        this.magFlash = 1;
        this.magColor.copy(e.color === 'red' ? B_RED : B_WHITE);
        view.burst(this.magPos.x, this.magPos.y - 0.4, this.magPos.z, 10, e.color === 'red' ? 0xff5060 : 0xd0d8ff, 2.5);
        break;
      case 'special':
        // 核心朝「显示器位置」喷的那一发落在背板的矮墙附近；真正的显示屏在右肩上，这里补一发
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
    this.wheelLamp.intensity = 34 + 26 * fl + 10 * sb;
    this.wheelLamp.color.setRGB(1, 0.94, 0.86).lerp(B_GOLD, sb * 0.6);
    // 背景板和招牌：灯箱的亮度跟着呼吸，中奖时闪，超级阶段偏金
    this.boardMat.emissiveIntensity = 0.38 + 0.08 * Math.sin(t * 1.3) + 0.5 * fl + 0.15 * sb;
    this.boardMat.emissive.setRGB(1, 1, 1).lerp(B_GOLD, sb * 0.8).lerp(this.themeColor, tk * 0.4);
    this.signMat.emissiveIntensity = 0.85 + 0.12 * Math.sin(t * 2.6) + 0.5 * fl;
    this.lightRingMat.emissiveIntensity = 0.5 + 0.12 * Math.sin(t * 3.1) + 0.7 * fl + 0.3 * sb + (spinning ? 0.15 : 0);
    this.lightRingMat.emissive.setRGB(1, 1, 1).lerp(B_GOLD, sb * 0.7).lerp(this.themeColor, tk * 0.5);
    this.shellMat.emissive.copy(B_GOLD).multiplyScalar(sb * 0.3);
    // 超级阶段整机变金：机身的几种漆面都泛一层金光，背景板的底色也偏金
    for (const key of ['purple', 'teal', 'check', 'chevron', 'dark']) M[key].emissive.copy(B_GOLD).multiplyScalar(sb * (0.2 + 0.06 * Math.sin(t * 9)));
    this.boardMat.color.setRGB(1, 1, 1).lerp(this._c.setRGB(1, 0.78, 0.36), sb * 0.75);

    this._updateBulbs(t, lot, sb, tk, fl, spinning);

    // 进币轨：跟着物理那边的位置走；有硬币滚出轨口时币斗上的灯闪一下
    this.railView.update(dt);
    if (ext.railKick > 0) {
      this.railFlash = 1;
      ext.railKick = 0;
    }
    this.railFlash = Math.max(0, this.railFlash - dt * 5);
    this.railLampMat.color.setRGB(1, 0.76, 0.23).multiplyScalar(0.45 + 0.25 * Math.sin(t * 3) ** 2 + 1.6 * this.railFlash);

    // 出球梁底下的灯带
    this.magFlash = Math.max(0, this.magFlash - dt * 1.6);
    this.magMat.color.copy(this.magColor).multiplyScalar(0.25 + 0.1 * Math.sin(t * 2.4) + 1.5 * this.magFlash);

    // 小篮圈（固定不动，进筐时闪一下）
    this.basketFlash = Math.max(0, this.basketFlash - dt * 1.6);
    this.basketGlow.material.opacity = this.basketFlash * 0.85;
    this.basketMat.emissive.setRGB(1, 0.6, 0.1).multiplyScalar(0.4 + 0.15 * Math.sin(t * 3) + this.basketFlash * 1.6);

    // 闸门灯：有球在等是红的，刚放行闪绿
    const waiting = lot.tubeBalls && lot.tubeBalls.some((b) => !b.released && b.v === 0);
    if (lot.gateFlash > 0) this.gateMat.color.setRGB(0.3, 1, 0.45);
    else if (waiting) this.gateMat.color.setRGB(1, 0.15 + 0.1 * Math.sin(t * 8), 0.1);
    else this.gateMat.color.setRGB(0.5, 0.32, 0.08);

    // 轮盘：转子转角、超级阶段变金
    const wheel = ext.wheel;
    this.rotor.rotation.y = wheel.angle;
    this.spinnerMat.emissive.setRGB(1, 0.6, 0.1).multiplyScalar(sb * (0.5 + 0.35 * Math.sin(t * 10)) + fl * 0.25);
    this.pocketMat.color.setRGB(1, 1, 1).lerp(this._c.setRGB(1, 0.86, 0.5), sb * 0.5);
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
      // 滚动轴：垂直于管子走向、平行于盘面
      this._v.set(b.tx || 0, b.ty || 0, b.tz || 0).cross(this.wheelNormal);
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
        case 'board': {
          // 沿轮廓跑的一串：每 4 盏亮 1 盏，三种颜色轮着来；超级阶段两盏两盏地快闪
          const step = Math.floor(t * (5 + 9 * sb + (spinning ? 4 : 0)));
          on = (((b.i - step) % 4) + 4) % 4 === 0 ? 1 : (((b.i - step) % 4) + 4) % 4 === 1 ? 0.45 : 0.12;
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
        case 'sign':
        case 'display': {
          const step = Math.floor(t * 6);
          on = (((b.i + (b.grp === 'sign' ? step : -step)) % 3) + 3) % 3 === 0 ? 1 : 0.16;
          base.copy(b.grp === 'sign' ? B_WARM : B_CYAN);
          break;
        }
        case 'pylon':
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
        case 'hopper':
          on = b.i === 0 ? 0.55 + 0.3 * Math.sin(t * 2.5) + (lot.feedFlash || 0) * 1.6 : ((b.i + Math.floor(t * 5)) % 3 === 0 ? 1 : 0.2) + (lot.feedFlash || 0);
          base.copy(b.i === 0 ? B_GREEN : B_WARM);
          break;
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
