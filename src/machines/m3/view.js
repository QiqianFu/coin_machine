// 第三关的画面扩展：星轮（竖直大圆盘）、左右进币轨、出币槽里的接币斗、从机顶往下走的进球管，
// 以及这一关自己的机身造型（两侧立柱、顶上的异形招牌、储球斗、翼板、成排的灯）。
// 只读 sim.ext（machines/m3/sim.js）和星轮（disc.js）的状态，不参与物理。几何来自 disc.layout（和物理共用同一份）。
//
// 空间关系（都要「有交代」，没有悬空的东西）：
//   星轮      一圈白色外框（灯圈）从背板前的墙面一直包到玻璃罩，左右各有两块金色卡座锁在立柱上，底下两条腿踩在侧墙顶
//   储球斗    两侧立柱的柱顶各一个玻璃球罩：右边装钢球（抽奖用），左边装金色的流星球（分裂 / 流星雨的奖励球）
//   进球管    从储球斗座里出来，贴着顶罩正面一路往下斜到盘顶正上方汇合，再拐下来朝后扎进玻璃；
//             每根管子有两副卡箍 + 支杆固定在顶罩上，汇合处背后有一块锁在顶罩上的盾牌
//   进币轨    共用零件（machines/common/coinRailView.js）。上端藏在坐在侧墙顶上的进币盒里，下面有一根斜撑顶在墙的内侧
//   接币斗    出币槽正中间：第四关款式的金色篮圈 + 网兜，两根支脚从前挡板顶上伸过来托住
//
// 光影：盘面、外圈、钉子、小转盘、球都是受光照的 PBR 材质，钉子 / 小转盘 / 球 / 坑壁会往盘面上投影；
// 只有灯泡、霓虹灯带、落坑高亮这些「发光的」用不受光照的材质。
// 性能：不动的零件按材质合并（金属 / 喷漆 / 图集面板各一个网格），所有灯泡是一个 InstancedMesh，
// 贴图只画一次（m3/textures.js）。
import * as THREE from 'three';
import { CoinRailView } from '../common/coinRailView.js';
import { ballTexture } from '../../towerTextures.js';
import { fieldTexture, ringTexture, glareTexture, signTexture, atlasTexture, ATLAS } from './textures.js';
import { tint, merge, flip, box, cylY, rod, torus, sphere, tube, latheY, latheZ, extrudeXY, extrudeZY, panel, glassMaterial } from './geo.js';

const TAU = Math.PI * 2;
const MAX_BALLS = 48;
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const UP = new THREE.Vector3(0, 1, 0);
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

// 配色
const CHROME = 0xe8edf3;
const GOLD = 0xffc94a;
const CREAM = 0xfff0f4;
const BEZEL = 0xd8d2e2; // 外框的白：压暗一点，受光面和背光面才分得出来
const VIOLET = 0x2b1670;
const CYAN = 0x35e6ff;
const MAGENTA = 0xff3fb4;
const YELLOW = 0xffd24a;
const RED = 0xd81e50;
const BLUE = 0x2a6cf0;
const ORANGE = 0xff7a1a;
const DARK = 0x0b0916;

// 星轮沿 z 的分层（盘的局部坐标，球心所在的平面是 0）
const ZF = -0.32; // 盘面 / 坑底
const ZT = 0.28; // 钉子头、坑壁的顶
const ZG = 0.34; // 玻璃罩

const WHEEL_LIGHT = 7; // 星轮正面那盏补光的亮度：不能盖过主光源，否则钉子的影子就看不见了
const FIELD_GLOW = 0.07;
const RING_GLOW = 0.22; // 外圈那一圈坑的自发光 // 盘面自发光的底（太亮同样会把影子冲掉）

// 机身的几个关键尺寸（和 level3.js 里进球管的控制点、layout.js 里的墙对得上）
const WALL_X = 4; // 侧墙内侧面
const SHELL_X = 5.5; // 后半段机身的外侧面
const WALL_TOP = 3.2; // 侧墙顶
const CAP_TOP = 16.1; // 核心顶罩的顶面
const CAP_FRONT = -2.84; // 核心顶罩的正面
const PILLAR = { x0: 5.5, x1: 6.9, z0: -5.0, z1: -2.95, top: 16.1 }; // 立柱（右边那根，左边镜像）

// 灯泡的分组（每组一种跑法）
const G_HALO = 0;
const G_SIGN = 1;
const G_PILLAR = 2;
const G_HOUSE = 3;
const G_BASKET = 4;
const G_STAR = 5;
const G_HOPPER = 6;
const G_WALL = 7;

export function createM3View(ctx) {
  return new M3View(ctx);
}

class M3View {
  constructor({ scene, sim, cfg, wheelCfg, mats, view }) {
    this.scene = scene;
    this.sim = sim;
    this.ext = sim.ext;
    this.disc = sim.ext.disc;
    this.level = cfg;
    this.cfg = sim.cfg.m3;
    this.wheelCfg = wheelCfg;
    this.mats = mats;
    this.view = view;
    this.time = 0;
    this.flashes = []; // 正在闪的坑 { mesh, t, dur }
    this.flash = 0; // 全场闪（出结果 / 进流星雨）
    this.kick = 0; // 星轮灯光的冲击
    this.fieldFade = 0; // 红 / 蓝特殊状态时盘面变透明，让后面的显示器露出来
    this._m4 = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3();
    this._c = new THREE.Color();
    this._c2 = new THREE.Color();
    this._w = {};
    this._lastPortT = -1;
    this._basketFlash = 0;
    this._gateFlash = 0;
    this._houseFlash = { '-1': 0, 1: 0 };

    // 不动的零件先按材质攒起来（世界坐标），最后每种材质合并成一个网格
    this.P = { metal: [], paint: [], atlas: [], ledL: [], ledR: [], neon0: [], neon1: [], glass: [], acryl: [] };
    this.bulbList = []; // { x, y, z, g, i, n, side, size }

    this._buildMaterials();
    this._extendShadow();
    this._buildWheel();
    this._buildBalls();
    this._buildFeed();
    this._buildCabinet();
    this._buildRails();
    this._buildBasket();
    this._finishStatic();
    this._buildBulbs();
    this._buildLights();

    // 取景：招牌顶上的星、两个储球斗、翼板的外沿
    this.framePoints = [];
    for (const s of [-1, 1]) {
      this.framePoints.push(V3(s * 0.5, this.topY, -4.6), V3(s * 7.1, this.hopperTop, PILLAR.z0 + 1.05), V3(s * this.finX, 13.2, -3.9), V3(s * this.finX, 6.4, -3.9));
    }
  }

  // ---------- 材质 ----------

  _buildMaterials() {
    // 镀铬 / 镀金（颜色写在顶点色里，一个材质通吃）
    this.metal = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 1, roughness: 0.17, envMapIntensity: 1.3 });
    // 亮面的彩色烤漆（小转盘的叶片）：带一层清漆，颜色靠漫反射，不会像纯金属那样照不到光就发黑
    this.gloss = new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: 0.2, roughness: 0.3, clearcoat: 0.5, clearcoatRoughness: 0.1 });
    this._dimEnv(this.gloss, 0.45);
    // 喷漆 / 亮面塑料
    this.paint = new THREE.MeshPhysicalMaterial({ vertexColors: true, metalness: 0.1, roughness: 0.45, clearcoat: 0.8, clearcoatRoughness: 0.18 });
    const atlas = atlasTexture();
    this.atlasMat = new THREE.MeshStandardMaterial({ map: atlas, emissiveMap: atlas, emissive: 0xffffff, emissiveIntensity: 0.55, roughness: 0.45, metalness: 0.15 });
    // 霓虹灯带：两组，呼吸的相位错开
    this.neon = [0, 1].map(() => new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }));
    this.tubeMat = glassMaterial(0xbfeaff, 0.13, 0.72, 1.7);
    this.acrylMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.4, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
  }

  // 主光源的阴影范围：核心只盖到背板顶，这一关的招牌和储球斗更高，往上扩；阴影贴图跟着加高，精度不变
  _extendShadow() {
    const key = this.view.keyLight;
    if (!key) return;
    const sc = key.shadow.camera;
    const top0 = sc.top;
    sc.top = 16.5;
    sc.updateProjectionMatrix();
    key.shadow.mapSize.set(2048, Math.round((2048 * (sc.top - sc.bottom)) / (top0 - sc.bottom) / 128) * 128);
  }

  // 环境光（scene.environment）对漫反射面来说是一大片没有方向的补光，会把主光源的影子冲得看不见。
  // three 0.187 里 envMapIntensity 只对材质自己的 envMap 生效，所以给要「吃影子」的面单独挂一份环境贴图再调暗
  _dimEnv(mat, k) {
    mat.envMap = this.scene.environment;
    mat.envMapIntensity = k * (this.scene.environmentIntensity ?? 1);
  }

  _addBulb(x, y, z, g, i, n, side = 0, size = 1) {
    this.bulbList.push({ x, y, z, g, i, n, side, size });
  }

  // ---------- 星轮 ----------

  _buildWheel() {
    const L = this.disc.layout;
    const c = L.center;
    const P = this.P;
    const root = new THREE.Group();
    root.position.set(c.x, c.y, c.z);
    this.scene.add(root);
    this.root = root;

    // 盘面（钉阵那一块）：受光照的漆面，钉子 / 小转盘 / 球的影子落在它上面
    const ft = fieldTexture(L.Rin + 0.03, L.spinners, L.pegs);
    this.fieldMat = new THREE.MeshStandardMaterial({ map: ft, emissiveMap: ft, emissive: 0xffffff, emissiveIntensity: FIELD_GLOW, roughness: 0.4, metalness: 0.3 });
    this._dimEnv(this.fieldMat, 0.3);
    const field = new THREE.Mesh(new THREE.CircleGeometry(L.Rin + 0.03, 96), this.fieldMat);
    field.position.z = ZF;
    field.receiveShadow = true;
    field.renderOrder = 1;
    root.add(field);

    // ---- 外圈（会转）----
    const ring = new THREE.Group();
    root.add(ring);
    this.ring = ring;
    const ringGeo = new THREE.RingGeometry(L.Rin, L.Rout, 128, 1);
    const tn = ringTexture(this.wheelCfg.normal, L.Rin, L.Rout);
    const ts = ringTexture(this.wheelCfg.super, L.Rin, L.Rout);
    const ringOpt = { emissive: 0xffffff, emissiveIntensity: RING_GLOW, roughness: 0.42, metalness: 0.25 };
    this.ringMatN = new THREE.MeshStandardMaterial({ map: tn, emissiveMap: tn, ...ringOpt });
    this.ringMatS = new THREE.MeshStandardMaterial({ map: ts, emissiveMap: ts, ...ringOpt, transparent: true, opacity: 0, depthWrite: false });
    this._dimEnv(this.ringMatN, 0.35);
    this._dimEnv(this.ringMatS, 0.35);
    const floorN = new THREE.Mesh(ringGeo, this.ringMatN);
    floorN.position.z = ZF;
    floorN.receiveShadow = true;
    const floorS = new THREE.Mesh(ringGeo, this.ringMatS);
    floorS.position.z = ZF + 0.004;
    floorS.receiveShadow = true;
    floorS.renderOrder = 2;
    floorS.visible = false;
    this.floorS = floorS;
    ring.add(floorN, floorS);

    // 坑壁（镀铬的薄板 + 金色圆头）和坑底那一圈内壁，合成一个网格
    {
      const parts = [];
      const n = L.pockets;
      const rm = (L.Rin + L.Rout) / 2;
      const zm = (ZF + ZT) / 2;
      const h = ZT - ZF;
      for (let k = 0; k < n; k++) {
        const a = k * L.step;
        const d = new THREE.BoxGeometry(L.Rout - L.Rin, L.dividerT, h);
        d.rotateZ(a).translate(rm * Math.cos(a), rm * Math.sin(a), zm);
        parts.push(tint(d, CHROME));
        const tip = new THREE.CylinderGeometry(L.dividerT / 2 + 0.02, L.dividerT / 2 + 0.02, h + 0.03, 12);
        tip.rotateX(Math.PI / 2).translate(L.Rin * Math.cos(a), L.Rin * Math.sin(a), zm);
        parts.push(tint(tip, GOLD));
      }
      const rim = new THREE.CylinderGeometry(L.Rout + 0.005, L.Rout + 0.005, h, 128, 1, true);
      rim.rotateX(Math.PI / 2).translate(0, 0, zm);
      parts.push(tint(flip(rim), CHROME));
      const m = new THREE.Mesh(merge(parts), this.metal);
      m.castShadow = true;
      m.receiveShadow = true;
      ring.add(m);
    }

    // 落坑高亮：每个坑一块扇形，平时藏着
    this.flashMeshes = [];
    for (let k = 0; k < L.pockets; k++) {
      const m = new THREE.Mesh(
        new THREE.RingGeometry(L.Rin, L.Rout, 12, 1, k * L.step, L.step),
        new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
      );
      m.position.z = ZF + 0.03;
      m.renderOrder = 7;
      m.visible = false;
      ring.add(m);
      this.flashMeshes.push(m);
    }

    // ---- 钉子：镀铬的钉身 + 金色的圆头，根部一个白色的垫圈 ----
    {
      const r = L.pegs[0] ? L.pegs[0].r : 0.07;
      const shank = new THREE.CylinderGeometry(r, r, ZT - 0.05 - ZF, 12);
      shank.rotateX(Math.PI / 2).translate(0, 0, (ZF + ZT - 0.05) / 2);
      const head = new THREE.SphereGeometry(r * 1.6, 10, 7);
      head.scale(1, 1, 0.5).translate(0, 0, ZT - 0.04);
      const nails = new THREE.InstancedMesh(merge([tint(shank, CHROME), tint(head, GOLD)]), this.metal, L.pegs.length);
      const collar = new THREE.CylinderGeometry(r * 1.5, r * 2.0, 0.07, 14);
      collar.rotateX(Math.PI / 2).translate(0, 0, ZF + 0.035);
      const bases = new THREE.InstancedMesh(merge([tint(collar, CREAM)]), this.paint, L.pegs.length);
      L.pegs.forEach((p, i) => {
        this._m4.makeTranslation(p.x, p.y, 0);
        nails.setMatrixAt(i, this._m4);
        bases.setMatrixAt(i, this._m4);
      });
      nails.castShadow = true;
      nails.receiveShadow = true;
      bases.receiveShadow = true;
      nails.frustumCulled = bases.frustumCulled = false;
      root.add(nails, bases);
    }

    // ---- 两个小转盘：3 片带倒角的扇形叶片（叶片之间的 V 形缺口就是凹口）+ 金色的轴 ----
    const spinColors = [0x0a8cff, 0x12c85a];
    this.spinners = L.spinners.map((s, i) => {
      const grp = new THREE.Group();
      grp.position.set(s.x, s.y, 0);
      const lobes = [];
      for (const pts of s.lobes) {
        const sh = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
        const g = new THREE.ExtrudeGeometry(sh, { depth: 0.4, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.04, bevelOffset: -0.04, bevelSegments: 2, curveSegments: 4 });
        g.translate(0, 0, -0.24);
        lobes.push(tint(g, spinColors[i % 2]));
      }
      const trim = [];
      const hub = new THREE.CylinderGeometry(0.21, 0.21, 0.56, 20);
      hub.rotateX(Math.PI / 2);
      trim.push(tint(hub, GOLD));
      const cap = new THREE.SphereGeometry(0.2, 16, 10);
      cap.scale(1, 1, 0.45).translate(0, 0, 0.28);
      trim.push(tint(cap, CHROME));
      for (let j = 0; j < 3; j++) {
        const a = (j * TAU) / 3 + TAU / 6;
        const dot = new THREE.SphereGeometry(0.075, 10, 8);
        dot.scale(1, 1, 0.5).translate(0.53 * Math.cos(a), 0.53 * Math.sin(a), 0.2);
        trim.push(tint(dot, GOLD));
      }
      for (const [list, mat] of [
        [lobes, this.gloss],
        [trim, this.metal],
      ]) {
        const m = new THREE.Mesh(merge(list), mat);
        m.castShadow = true;
        m.receiveShadow = true;
        grp.add(m);
      }
      root.add(grp);
      return grp;
    });

    // ---- 玻璃罩：一片玻璃 + 几道斜着的反光 ----
    const glassGeo = new THREE.CircleGeometry(L.Rout + 0.04, 96);
    const glass = new THREE.Mesh(glassGeo, glassMaterial(0xcfe6ff, 0.035, 0.32, 2.6));
    glass.position.z = ZG;
    glass.renderOrder = 8;
    const glare = new THREE.Mesh(
      glassGeo,
      new THREE.MeshBasicMaterial({ map: glareTexture(), transparent: true, opacity: 0.38, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
    );
    glare.position.z = ZG + 0.006;
    glare.renderOrder = 8;
    root.add(glass, glare);

    // ---- 外框（不转）：一圈白色的亮面塑料，从墙面一直包到玻璃罩前面，正面嵌一圈灯 ----
    const R0 = L.Rout + 0.06; // 内沿
    const R1 = 6.3; // 外沿
    this.bezelR = R1;
    this.bezelFront = c.z + 0.5;
    P.paint.push(
      tint(
        latheZ(
          [
            [R1, -0.65],
            [R1, 0.1],
            [R1 - 0.14, 0.4],
            [R0 + 0.14, 0.5],
            [R0, 0.44],
            [R0, ZG - 0.02],
          ],
          c.x,
          c.y,
          c.z,
          128,
        ),
        BEZEL,
      ),
    );
    // 压玻璃的镀铬圈
    P.metal.push(tint(torus(R0 - 0.01, 0.045, V3(c.x, c.y, c.z + ZG + 0.02), Z_AXIS, 128, 8), CHROME));
    // 外框上每 45° 一副镀铬卡子，把它分成 8 段
    for (let k = 0; k < 8; k++) {
      const a = (k * TAU) / 8;
      const g = new THREE.BoxGeometry(R1 - R0 + 0.1, 0.2, 0.14);
      g.rotateZ(a).translate(c.x + ((R0 + R1) / 2) * Math.cos(a), c.y + ((R0 + R1) / 2) * Math.sin(a), c.z + 0.47);
      P.metal.push(tint(g, CHROME));
    }
    const nb = 64;
    const rb = (R0 + R1) / 2;
    for (let i = 0; i < nb; i++) {
      const a = ((i + 0.5) / nb) * TAU;
      this._addBulb(c.x + rb * Math.cos(a), c.y + rb * Math.sin(a), c.z + 0.47, G_HALO, i, nb, 0, 1.35);
    }
  }

  // ---------- 球 ----------

  _buildBalls() {
    const r = this.disc.layout.ballR;
    const geo = new THREE.SphereGeometry(r, 24, 16);
    const silver = new THREE.MeshStandardMaterial({ map: ballTexture(), color: 0xffffff, roughness: 0.12, metalness: 1.0, envMapIntensity: 1.4 });
    const gold = new THREE.MeshStandardMaterial({ color: 0xffc23a, roughness: 0.16, metalness: 1.0, emissive: 0x803000, emissiveIntensity: 0.55, envMapIntensity: 1.4 });
    this.silver = new THREE.InstancedMesh(geo, silver, MAX_BALLS);
    this.gold = new THREE.InstancedMesh(geo, gold, MAX_BALLS);
    for (const m of [this.silver, this.gold]) {
      m.count = 0;
      m.frustumCulled = false;
      m.castShadow = true;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.scene.add(m);
    }
  }

  // ---------- 储球斗 + 进球管 ----------

  _pt(path, s) {
    path.at(s, this._w);
    return V3(this._w.x, this._w.y, this._w.z);
  }

  _tan(path, s) {
    path.at(s, this._w);
    return V3(this._w.tx, this._w.ty, this._w.tz).normalize();
  }

  _buildFeed() {
    const L = this.disc.layout;
    const c = L.center;
    const P = this.P;
    const path = L.path;
    const bpath = L.bonusPath;
    const R = L.ballR + 0.09; // 管子的半径
    const S0 = 1.0; // 管子从斗座里露出来的地方
    this.tubeS0 = S0;

    // 管子画到球心离玻璃罩还有一点点的地方为止，再往里就是盘里面了
    let sEnd = path.len;
    while (sEnd > S0 && path.at(sEnd, this._w).z < c.z + ZG + 0.16) sEnd -= 0.02;
    // 左边的奖励球管画到和右边那根汇合为止
    let sJoin = S0;
    while (sJoin < sEnd && Math.abs(bpath.at(sJoin, this._w).x - c.x) > 0.12) sJoin += 0.02;
    const sample = (pp, s0, s1, n) => {
      const pts = [];
      for (let i = 0; i <= n; i++) pts.push(this._pt(pp, s0 + ((s1 - s0) * i) / n));
      return pts;
    };
    P.glass.push(tube(sample(path, S0 - 0.3, sEnd, 80), R, 12, 160));
    P.glass.push(tube(sample(bpath, S0 - 0.3, sJoin, 60), R, 12, 120));
    // 管口：镀铬的箍 + 玻璃罩上的金色接口
    P.metal.push(tint(torus(R + 0.02, 0.04, this._pt(path, sEnd), this._tan(path, sEnd), 28), CHROME));
    {
      const p = this._pt(path, sEnd + 0.16);
      P.metal.push(tint(torus(R + 0.1, 0.06, V3(p.x, p.y, c.z + ZG + 0.03), Z_AXIS, 32), GOLD));
    }
    // 管身上每隔一段一道发光的环：右边青色，左边金色
    for (let s = S0 + 0.3; s < sJoin - 0.2; s += 0.62) {
      if (Math.abs(s - L.gateS - L.ballR) < 0.4) continue; // 闸门那里有自己的灯圈
      P.neon0.push(tint(torus(R + 0.012, 0.024, this._pt(path, s), this._tan(path, s), 24, 6), CYAN));
      P.neon1.push(tint(torus(R + 0.012, 0.024, this._pt(bpath, s), this._tan(bpath, s), 24, 6), YELLOW));
    }

    // 卡箍 + 支杆：把管子固定到 anchor（顶罩 / 盾牌上的一个点）
    const support = (pp, s, anchor) => {
      const p = this._pt(pp, s);
      P.metal.push(tint(torus(R + 0.04, 0.055, p, this._tan(pp, s), 28), GOLD));
      const d = anchor.clone().sub(p).normalize();
      P.metal.push(tint(rod(p.clone().addScaledVector(d, R + 0.03), anchor, 0.05), CHROME));
      P.metal.push(tint(sphere(0.1, anchor.x, anchor.y, anchor.z, 10, 8), GOLD));
    };
    // 路径上 x 第一次降到 |x| 的地方（右管的 x 一路减小）
    const sAtX = (x) => {
      let s = S0;
      while (s < path.len && path.at(s, this._w).x > x) s += 0.02;
      return s;
    };
    for (const [pp, sx] of [
      [path, 1],
      [bpath, -1],
    ]) {
      support(pp, sAtX(4.4), V3(sx * 4.4, CAP_TOP, -3.05)); // 立在顶罩的顶面上
      support(pp, sAtX(2.5), V3(sx * 2.5, CAP_TOP - 0.2, CAP_FRONT)); // 从顶罩的正面伸出来
    }

    // 汇合处背后的盾牌：两根支杆锁在顶罩正面，管子再用卡箍锁在盾牌上
    {
      const z0 = -1.93;
      const z1 = -1.88;
      P.metal.push(tint(box(-1.02, 1.02, 14.7, 15.7, z0, z1), GOLD));
      const g = panel(1.92, 0.9, ATLAS.crown, ATLAS.size);
      g.translate(0, 15.2, z1 + 0.006);
      P.atlas.push(g);
      for (const sx of [-1, 1]) {
        P.metal.push(tint(rod(V3(sx * 0.8, 15.86, CAP_FRONT), V3(sx * 0.8, 15.5, z0), 0.055), CHROME));
        P.metal.push(tint(sphere(0.1, sx * 0.8, 15.86, CAP_FRONT, 10, 8), GOLD));
      }
      const sv = sAtX(0.05) + 0.55; // 汇合之后竖直往下的那一段
      const pv = this._pt(path, sv);
      P.metal.push(tint(torus(R + 0.04, 0.055, pv, this._tan(path, sv), 28), GOLD));
      P.metal.push(tint(rod(V3(pv.x, pv.y, pv.z - R - 0.03), V3(pv.x, pv.y, z1), 0.05), CHROME));
    }

    // 闸门：管子上套两圈信号灯（有球在等 = 红，放行 = 绿），上面一个电磁铁盒子，一根插销竖着穿过管子挡住球
    {
      const s = L.gateS + L.ballR + 0.07;
      const p = this._pt(path, s);
      const T = this._tan(path, s);
      this.gateMat = new THREE.MeshBasicMaterial({ color: 0x805010, toneMapped: false });
      const lamp = new THREE.Mesh(
        merge([torus(R + 0.07, 0.05, p.clone().addScaledVector(T, -0.07), T, 32), torus(R + 0.07, 0.05, p.clone().addScaledVector(T, 0.07), T, 32)], false),
        this.gateMat,
      );
      this.scene.add(lamp);
      P.paint.push(tint(cylY(0.15, 0.18, p.y + R - 0.04, p.y + R + 0.36, p.x, p.z, 14), RED));
      P.metal.push(tint(cylY(0.19, 0.19, p.y + R + 0.36, p.y + R + 0.42, p.x, p.z, 14), GOLD));
      P.metal.push(tint(sphere(0.07, p.x, p.y + R + 0.47, p.z, 10, 8), GOLD));
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, R * 2 + 0.2, 10), this.mats.gold);
      pin.position.copy(p);
      this.scene.add(pin);
      this.gate = { pin, base: p.clone(), open: 0 };
    }

    // ---- 两个储球斗：坐在立柱顶上的玻璃球罩，里面堆着球 ----
    const p0 = path.points[0];
    const yb = PILLAR.top + 0.2; // 柱帽的顶面
    const gr = 0.85; // 球罩半径
    const gy = yb + 0.9 + gr - 0.17; // 球罩中心
    this.hopperTop = gy + gr + 0.42;
    for (const sx of [1, -1]) {
      const hx = c.x + sx * (p0.x - c.x);
      const hz = p0.z;
      // 斗座：进球管的起点藏在它里面
      P.paint.push(
        tint(
          latheY(
            [
              [0.86, yb],
              [0.86, yb + 0.12],
              [0.7, yb + 0.2],
              [0.7, yb + 0.74],
              [0.8, yb + 0.8],
              [0.8, yb + 0.9],
              [0.001, yb + 0.9],
            ],
            hx,
            hz,
            28,
          ),
          sx > 0 ? BLUE : ORANGE,
        ),
      );
      P.metal.push(tint(torus(0.87, 0.045, V3(hx, yb + 0.13, hz), UP, 32), GOLD));
      P.metal.push(tint(torus(0.81, 0.045, V3(hx, yb + 0.9, hz), UP, 32), GOLD));
      const tag = panel(0.9, 0.44, sx > 0 ? ATLAS.silver : ATLAS.gold, ATLAS.size);
      tag.translate(hx, yb + 0.47, hz + 0.712);
      P.atlas.push(tag);
      // 球罩 + 顶盖 + 顶上的小金球
      P.glass.push(new THREE.SphereGeometry(gr, 28, 18).translate(hx, gy, hz));
      P.metal.push(tint(latheY([[0.36, gy + gr - 0.1], [0.3, gy + gr + 0.02], [0.001, gy + gr + 0.08]], hx, hz, 20), GOLD));
      P.metal.push(tint(sphere(0.15, hx, gy + gr + 0.22, hz, 14, 10), GOLD));
      // 罩里堆着的球（摆设）
      const bc = sx > 0 ? 0xf2f5fa : 0xffc23a;
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * TAU + 0.4;
        P.metal.push(tint(sphere(L.ballR, hx + 0.36 * Math.cos(a), gy - 0.4, hz + 0.36 * Math.sin(a), 16, 12), bc));
        P.metal.push(tint(sphere(L.ballR, hx + 0.36 * Math.cos(a + Math.PI / 3), gy + 0.08, hz + 0.36 * Math.sin(a + Math.PI / 3), 16, 12), bc));
      }
      // 斗座底下一圈小灯
      for (let i = 0; i < 8; i++) {
        const a = ((i + 0.5) / 8) * Math.PI; // 只在朝前的半圈
        this._addBulb(hx + 0.9 * Math.cos(a), yb + 0.06, hz + 0.9 * Math.sin(a), G_HOPPER, i, 8, sx, 0.8);
      }
    }
  }

  // ---------- 机身：立柱、招牌、翼板、星轮的卡座和腿 ----------

  _buildCabinet() {
    const L = this.disc.layout;
    const c = L.center;
    const P = this.P;
    const A = ATLAS.size;

    for (const s of [-1, 1]) {
      const x0 = s * PILLAR.x0;
      const x1 = s * PILLAR.x1;
      const { z0, z1, top } = PILLAR;
      // 柱身 + 柱帽
      P.paint.push(tint(box(x0, x1, -14.5, top, z0, z1), VIOLET));
      P.metal.push(tint(box(x0 - s * 0.08, x1 + s * 0.08, top, top + 0.2, z0 - 0.06, z1 + 0.07), GOLD));
      // 正面和外侧面的图案面板：各 3 段
      const y0 = WALL_TOP + 0.1;
      const hh = (top - 0.1 - y0) / 3;
      for (let k = 0; k < 3; k++) {
        const f = panel(PILLAR.x1 - PILLAR.x0 - 0.16, hh, ATLAS.pillar, A);
        f.translate((x0 + x1) / 2, y0 + hh * (k + 0.5), z1 + 0.012);
        P.atlas.push(f);
        const sd = panel(z1 - z0 - 0.16, hh, ATLAS.side, A);
        sd.rotateY((s * Math.PI) / 2).translate(x1 + s * 0.012, y0 + hh * (k + 0.5), (z0 + z1) / 2);
        P.atlas.push(sd);
      }
      // 外侧前棱上的霓虹灯带（跟着核心的左青右品红变色）+ 内侧前棱的金边
      (s < 0 ? P.ledL : P.ledR).push(box(x1 - s * 0.02, x1 + s * 0.08, y0, top - 0.1, z1 - 0.06, z1 + 0.06));
      P.metal.push(tint(box(x0, x0 + s * 0.08, y0, top - 0.1, z1, z1 + 0.03), GOLD));
      // 正面一竖排灯
      const nb = 22;
      for (let i = 0; i < nb; i++) this._addBulb(s * 6.72, y0 + 0.35 + (i / (nb - 1)) * (top - y0 - 0.7), z1 + 0.05, G_PILLAR, i, nb, s, 0.85);

      // 星轮的卡座：外框左右各两块金色的夹块，锁在立柱正面
      for (const dy of [-3.0, 3.0]) {
        const bx = Math.sqrt(this.bezelR * this.bezelR - dy * dy);
        P.metal.push(tint(box(s * (bx - 0.22), s * (bx + 0.5), c.y + dy - 0.26, c.y + dy + 0.26, z1 - 0.02, c.z - 0.1), GOLD));
        P.metal.push(tint(sphere(0.09, s * (bx + 0.3), c.y + dy, c.z - 0.1, 10, 8), CHROME));
      }
      // 星轮的腿：外框底下踩在侧墙顶上
      {
        const lx = 4.65;
        const by = c.y - Math.sqrt(this.bezelR * this.bezelR - lx * lx);
        P.metal.push(tint(box(s * (lx - 0.3), s * (lx + 0.3), WALL_TOP, by + 0.2, c.z - 0.62, c.z + 0.05), GOLD));
      }

      // 翼板：立柱外侧的两片亚克力，边上一圈霓虹
      const fins = [
        [
          [6.9, 10.7],
          [7.5, 11.7],
          [7.25, 12.25],
          [7.6, 13.3],
          [7.2, 13.9],
          [7.45, 14.9],
          [6.9, 15.5],
        ],
        [
          [6.9, 4.9],
          [7.4, 5.9],
          [7.15, 6.5],
          [7.5, 7.6],
          [6.9, 8.5],
        ],
      ];
      fins.forEach((pts, k) => {
        const mp = pts.map(([x, y]) => [s * x, y]);
        P.acryl.push(tint(extrudeXY(mp, -4.0, -3.9), (k + (s > 0 ? 1 : 0)) % 2 ? MAGENTA : CYAN));
        const line = mp.map(([x, y]) => V3(x, y, -3.95));
        const key = (k + (s > 0 ? 1 : 0)) % 2 ? 'neon1' : 'neon0';
        for (let i = 0; i < line.length - 1; i++) P[key].push(tint(rod(line[i], line[i + 1], 0.04, 6), (k + (s > 0 ? 1 : 0)) % 2 ? MAGENTA : CYAN));
      });
    }
    this.finX = 7.65;

    // ---- 顶上的招牌：中间一个拱，两边矮一截的翼，拱顶一颗立体的星 ----
    const y0 = CAP_TOP;
    const yw = 17.25; // 两翼的顶
    const ys = 18.05; // 拱的肩
    const yp = 18.95; // 拱顶
    const hw = 5.3;
    const outline = [
      [-hw, y0],
      [hw, y0],
      [hw, yw],
      [3.9, yw],
      [3.5, ys],
    ];
    const yc = 2 * yp - ys; // 二次曲线的控制点
    for (let i = 1; i < 16; i++) {
      const t = i / 16;
      outline.push([3.5 * (1 - 2 * t), ys * (1 - t) * (1 - t) + 2 * (1 - t) * t * yc + ys * t * t]);
    }
    outline.push([-3.5, ys], [-3.9, yw], [-hw, yw]);
    const zs0 = -4.75;
    const zs1 = -4.45;
    const bx = { x0: -hw, x1: hw, y0, y1: yp };
    const st = signTexture(outline, bx, 'STAR WHEEL', `第 ${this.level.id} 关 · ${this.level.name}`, 6.3, [
      [-4.6, 16.68, 0.3],
      [4.6, 16.68, 0.3],
      [-1.9, 18.28, 0.15],
      [1.9, 18.28, 0.15],
    ]);
    this.signMat = new THREE.MeshStandardMaterial({ map: st, emissiveMap: st, emissive: 0xffffff, emissiveIntensity: 0.9, roughness: 0.5, metalness: 0.1 });
    {
      const g = extrudeXY(outline, zs0, zs1);
      const pos = g.attributes.position;
      const uv = g.attributes.uv;
      for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) - bx.x0) / (bx.x1 - bx.x0), (pos.getY(i) - bx.y0) / (bx.y1 - bx.y0));
      tint(g, GOLD);
      const sign = new THREE.Mesh(g, [this.signMat, this.metal]);
      sign.castShadow = true;
      this.scene.add(sign);
    }
    // 沿外轮廓一圈灯（往里收一点），底边不放
    {
      const pts = outline.slice(1).concat([outline[0]]); // 从右下角开始，逆时针走到左下角
      let acc = 0;
      const gap = 0.4;
      const list = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const [ax, ay] = pts[i];
        const [bx2, by2] = pts[i + 1];
        const len = Math.hypot(bx2 - ax, by2 - ay);
        const nx = -(by2 - ay) / len; // 逆时针多边形：朝里的法线
        const ny = (bx2 - ax) / len;
        let d = gap - acc;
        while (d <= len) {
          const u = d / len;
          list.push([ax + (bx2 - ax) * u + nx * 0.16, ay + (by2 - ay) * u + ny * 0.16]);
          d += gap;
        }
        acc = (acc + len) % gap;
      }
      list.forEach(([x, y], i) => this._addBulb(x, y, zs1 + 0.04, G_SIGN, i, list.length, 0, 0.9));
    }
    // 拱顶的星
    {
      const cy = yp + 0.3;
      const r = 0.44;
      const pts = [];
      for (let i = 0; i < 10; i++) {
        const a = (i * Math.PI) / 5 + Math.PI / 2;
        const rr = i % 2 ? r * 0.45 : r;
        pts.push([Math.cos(a) * rr, cy + Math.sin(a) * rr]);
        if (i % 2 === 0) this._addBulb(Math.cos(a) * rr * 0.86, cy + Math.sin(a) * rr * 0.86, zs1 + 0.1, G_STAR, i / 2, 5, 0, 0.7);
      }
      P.metal.push(tint(extrudeXY(pts, zs0 + 0.05, zs1 + 0.02, { bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 1 }), GOLD));
      this._addBulb(0, cy, zs1 + 0.1, G_STAR, 5, 5, 0, 1.5);
      this.topY = cy + r + 0.1;
    }
  }

  // ---------- 左右进币轨（共用零件）+ 坐在侧墙顶上的进币盒 ----------

  _buildRails() {
    const P = this.P;
    const rc = this.cfg.rail;
    const R = this.sim.cfg.coin.radius;
    const z = rc.z;
    const zh0 = z - 0.5; // 进币盒的前后范围
    const zh1 = z + 0.5;
    const xi = WALL_X + 0.3; // 盒子朝里的那一面
    const xo = SHELL_X; // 朝外的那一面，和机身外侧齐平
    const yi = 4.55; // 盒顶是斜的：里低外高（里面那一角要从星轮外框底下让过去）
    const yo = 5.25;
    const plateMat = new THREE.MeshStandardMaterial({ color: 0xdfe5ee, roughness: 0.22, metalness: 1.0, envMapIntensity: 1.3 });
    this.railViews = this.ext.rails.map((rail, k) => {
      const s = k === 0 ? -1 : 1;
      const rv = new CoinRailView({ scene: this.scene, view: this.view, mats: this.mats, rail, box: false, plateMat, accent: GOLD });
      this._compactRail(rv);

      // 进币盒：斜顶的盒子，轨道的上端藏在里面
      P.paint.push(
        tint(
          extrudeXY(
            [
              [s * xi, WALL_TOP],
              [s * xo, WALL_TOP],
              [s * xo, yo],
              [s * xi, yi],
            ],
            zh0,
            zh1,
          ),
          s < 0 ? BLUE : RED,
        ),
      );
      // 朝里那一面上的出币缝（深色的口子，轨道从这里伸出来）
      const yIn = rc.y0 - ((rc.x0 - xi) * (rc.y0 - rc.y1)) / (rc.x0 - rc.x1); // 硬币中心线穿过这一面时的高度
      P.paint.push(tint(box(s * (xi - 0.012), s * xi, yIn - R - 0.12, yIn + R + 0.02, z - 0.16, z + 0.16), DARK));
      // 正面的牌子 + 四周一圈金边
      const lab = panel(0.96, 0.96, s < 0 ? ATLAS.coinL : ATLAS.coinR, ATLAS.size);
      lab.translate(s * (xi + xo) * 0.5, WALL_TOP + 0.62, zh1 + 0.012);
      P.atlas.push(lab);
      // 斜顶上的条纹板 + 压边
      {
        const w = xo - xi;
        const len = Math.hypot(w, yo - yi);
        const g = panel(len - 0.1, zh1 - zh0 - 0.1, ATLAS.stripe, ATLAS.size);
        g.rotateX(-Math.PI / 2); // 平放，朝上
        g.rotateZ(s * Math.atan2(yo - yi, w));
        g.translate(s * (xi + xo) * 0.5, (yi + yo) / 2 + 0.012, (zh0 + zh1) / 2);
        P.atlas.push(g);
      }
      // 朝外那一面也贴一块条纹板（转动视角时看得到）
      {
        const g = panel(zh1 - zh0 - 0.12, 1.5, ATLAS.stripe, ATLAS.size);
        g.rotateY((s * Math.PI) / 2).translate(s * (xo + 0.008), WALL_TOP + 0.9, (zh0 + zh1) / 2);
        P.atlas.push(g);
      }
      P.metal.push(tint(rod(V3(s * xi, yi, zh1), V3(s * xo, yo, zh1), 0.045), GOLD));
      P.metal.push(tint(rod(V3(s * xi, yi, zh0), V3(s * xi, yi, zh1), 0.045), GOLD));
      P.metal.push(tint(rod(V3(s * xi, WALL_TOP, zh1), V3(s * xi, yi, zh1), 0.045), GOLD));
      // 斜撑：从墙的内侧面顶住轨道的下半段
      {
        const bx = rc.x1 + 0.35;
        const by = rc.y1 + ((bx - rc.x1) * (rc.y0 - rc.y1)) / (rc.x0 - rc.x1) - R - 0.06;
        for (const dz of [-0.07, 0.07]) P.metal.push(tint(rod(V3(s * (WALL_X + 0.02), WALL_TOP - 0.5, z + dz), V3(s * bx, by, z + dz), 0.035), CHROME));
        P.metal.push(tint(box(s * WALL_X, s * (WALL_X - 0.05), WALL_TOP - 0.62, WALL_TOP - 0.38, z - 0.14, z + 0.14), GOLD));
      }
      // 灯：牌子上下各一排；盒顶一颗大的信号灯（下一枚从这边出就亮）
      for (let i = 0; i < 5; i++) {
        const x = s * (xi + 0.14 + (i / 4) * (xo - xi - 0.28));
        this._addBulb(x, WALL_TOP + 0.08, zh1 + 0.05, G_HOUSE, i, 5, s, 0.7);
        this._addBulb(x, WALL_TOP + 1.18, zh1 + 0.05, G_HOUSE, i + 5, 5, s, 0.7);
      }
      P.metal.push(tint(cylY(0.16, 0.2, yo - 0.25, yo + 0.06, s * (xo - 0.3), z, 14), GOLD));

      // 侧墙：朝里的一面和墙顶各贴一块条纹板，墙顶再排一行灯（往出币口方向跑）
      {
        const g = this.sim.cfg.geo;
        const za = g.backWallZ + 0.1;
        const zb = g.flareZ0 - 0.05;
        const inner = panel(zb - za, WALL_TOP - g.shelfTopY - 0.1, ATLAS.stripe, ATLAS.size);
        inner.rotateY((-s * Math.PI) / 2).translate(s * (WALL_X - 0.008), (WALL_TOP + g.shelfTopY) / 2, (za + zb) / 2);
        P.atlas.push(inner);
        const zc = zh1 + 0.06;
        const top = panel(xo - xi - 0.1, zb - zc, ATLAS.side, ATLAS.size);
        top.rotateX(-Math.PI / 2).translate(s * (xi + xo) * 0.5, WALL_TOP + 0.008, (zc + zb) / 2);
        P.atlas.push(top);
        for (let i = 0; i < 5; i++) this._addBulb(s * (xi + xo) * 0.5, WALL_TOP + 0.07, zc + 0.25 + (i / 4) * (zb - zc - 0.5), G_WALL, i, 5, s, 0.9);
      }
      this._addBulb(s * (xo - 0.3), yo + 0.14, z, G_HOUSE, -1, 1, s, 1.9);
      return rv;
    });
  }

  // 共用的进币轨画面把每个零件都建成了单独的网格（每条轨十几个 draw call）。
  // 这里不改 common/ 里的代码，只把它建好的静态零件按材质合并成两个网格
  _compactRail(rv) {
    const by = new Map();
    for (const m of [...rv.frame.children]) {
      if (!m.isMesh) continue;
      m.updateMatrix();
      const g = m.geometry.clone().applyMatrix4(m.matrix);
      if (!by.has(m.material)) by.set(m.material, []);
      by.get(m.material).push(g);
      rv.frame.remove(m);
      m.geometry.dispose();
    }
    let first = true;
    for (const [mat, list] of by) {
      const m = new THREE.Mesh(merge(list, false), mat);
      m.castShadow = first; // 只让金属片投影
      m.receiveShadow = true;
      first = false;
      rv.frame.add(m);
    }
  }

  // ---------- 出币槽里的接币斗：照第四关的篮子做（m4/view.js 的 _buildBasket） ----------
  // 金色的圆角篮圈（内侧净宽 = 判定的范围 2 × halfOpen）+ 往下收的网兜，两根支脚从前挡板顶上伸过来托住，
  // 两侧各一根带灯的小立柱。篮圈前后占满出币槽（z0 ~ z1，两头各留一点不碰墙），和判定「前后不用判」对得上

  _buildBasket() {
    const P = this.P;
    const bk = this.cfg.basket;
    const L = this.sim.layout;
    const tube = 0.075;
    const a = bk.halfOpen + tube; // 篮圈管心的半宽：内侧净宽正好是判定范围
    const b = (bk.z1 - bk.z0) / 2 - tube - 0.06; // 篮圈管心的半深：外沿离台面前端面 / 前挡板的背面各 0.06
    const zc = (bk.z0 + bk.z1) / 2;
    const apronTop = -1.0; // 出币槽前挡板的顶面（核心 view.js）
    // 圆角矩形的一圈点（篮圈的局部坐标，y = 0）
    const loop = [];
    {
      const r = Math.min(0.34, a - 0.05, b - 0.05);
      const corners = [
        [a - r, b - r, 0],
        [-(a - r), b - r, Math.PI / 2],
        [-(a - r), -(b - r), Math.PI],
        [a - r, -(b - r), Math.PI * 1.5],
      ];
      for (const [cx, cz, a0] of corners) {
        for (let i = 0; i <= 6; i++) {
          const t = a0 + (i / 6) * (Math.PI / 2);
          loop.push(V3(cx + Math.cos(t) * r, 0, cz + Math.sin(t) * r));
        }
      }
    }
    const curve = new THREE.CatmullRomCurve3(loop, true, 'catmullrom', 0.2);
    this.basketMat = new THREE.MeshStandardMaterial({ color: GOLD, roughness: 0.22, metalness: 1, emissive: 0x000000 });
    const g = new THREE.Group();
    g.position.set(0, bk.y, zc);
    const hoop = new THREE.Mesh(new THREE.TubeGeometry(curve, 80, tube, 10, true), this.basketMat);
    hoop.castShadow = true;
    g.add(hoop);
    // 网兜：从篮圈往下收的一圈细杆（交叉着连到底下的小圈）+ 底下一个小圈
    {
      const net = [];
      const depth = 0.58;
      const k = 0.55;
      const N = 14;
      const lowAt = (u) => {
        const q = curve.getPointAt(((u % 1) + 1) % 1);
        return V3(q.x * k, -depth, q.z * k);
      };
      for (let i = 0; i < N; i++) {
        const p = curve.getPointAt(i / N);
        net.push(rod(p, lowAt((i + 1.5) / N), 0.014, 4));
        net.push(rod(p, lowAt((i - 1.5) / N), 0.014, 4));
      }
      const low = new THREE.CatmullRomCurve3(loop.map((p) => V3(p.x * k, -depth, p.z * k)), true, 'catmullrom', 0.2);
      net.push(new THREE.TubeGeometry(low, 40, 0.02, 5, true));
      g.add(new THREE.Mesh(merge(net, false), new THREE.MeshBasicMaterial({ color: 0xfff2c0, toneMapped: false })));
    }
    // 进筐时篮圈里亮一下
    this.basketGlow = new THREE.Mesh(
      new THREE.ShapeGeometry(new THREE.Shape(loop.map((p) => new THREE.Vector2(p.x, -p.z)))),
      new THREE.MeshBasicMaterial({ color: 0xffd060, transparent: true, opacity: 0, toneMapped: false, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
    );
    this.basketGlow.rotation.x = -Math.PI / 2;
    this.basketGlow.renderOrder = 8;
    g.add(this.basketGlow);
    this.scene.add(g);
    // 两根支脚：从前挡板的顶上伸过来托住篮圈的前沿；挡板顶上篮圈两侧各一根带灯的小立柱
    for (const s of [-1, 1]) {
      const top = V3(s * a * 0.6, bk.y, zc + b);
      const foot = V3(s * a * 0.6, apronTop, L.trayZ + 0.08);
      P.metal.push(tint(rod(foot, top, 0.045, 8), GOLD));
      P.metal.push(tint(box(foot.x - 0.12, foot.x + 0.12, apronTop, apronTop + 0.05, foot.z - 0.08, foot.z + 0.08), GOLD));
      const px = s * (a + 0.55);
      P.metal.push(tint(cylY(0.05, 0.05, apronTop, apronTop + 0.75, px, L.trayZ + 0.15, 8), GOLD));
      this._addBulb(px, apronTop + 0.86, L.trayZ + 0.15, G_BASKET, s < 0 ? 0 : 1, 2, s, 1.5);
    }
    // 立在前挡板顶上的牌子，往后仰着朝向玩家。比原来的斗矮一截、仰得更多：顶边要低过篮圈的前沿，不然把网兜挡住了
    {
      const ph = 0.34;
      const pw = ph * (512 / 192); // 贴图那一块的宽高比
      const tilt = -0.7;
      const g2 = panel(pw, ph, ATLAS.lucky, ATLAS.size);
      g2.translate(0, ph / 2, 0).rotateX(tilt).translate(0, apronTop, L.trayZ + 0.26);
      P.atlas.push(g2);
      const back = new THREE.BoxGeometry(pw + 0.08, ph + 0.04, 0.04);
      back.translate(0, ph / 2, -0.026).rotateX(tilt).translate(0, apronTop, L.trayZ + 0.26);
      P.metal.push(tint(back, GOLD));
    }
  }

  // 把攒起来的零件按材质合并成网格
  _finishStatic() {
    const P = this.P;
    const add = (list, mat, { cast = false, receive = false, order = 0, color = true } = {}) => {
      if (!list.length) return null;
      const m = new THREE.Mesh(merge(list, color), mat);
      m.castShadow = cast;
      m.receiveShadow = receive;
      m.renderOrder = order;
      this.scene.add(m);
      return m;
    };
    add(P.metal, this.metal, { cast: true, receive: true });
    add(P.paint, this.paint, { cast: true, receive: true });
    add(P.atlas, this.atlasMat, { receive: true, color: false });
    add(P.ledL, this.mats.ledL, { color: false });
    add(P.ledR, this.mats.ledR, { color: false });
    add(P.neon0, this.neon[0]);
    add(P.neon1, this.neon[1]);
    add(P.acryl, this.acrylMat, { order: 4 });
    add(P.glass, this.tubeMat, { order: 9, color: false });
    this.P = null;
  }

  // 所有灯泡：一个 InstancedMesh，颜色每帧按分组各跑各的
  _buildBulbs() {
    const list = this.bulbList;
    this.bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.085, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), list.length);
    const white = new THREE.Color(1, 1, 1);
    list.forEach((b, k) => {
      this._m4.compose(this._p.set(b.x, b.y, b.z), this._q.identity(), this._s.setScalar(b.size));
      this.bulbs.setMatrixAt(k, this._m4);
      this.bulbs.setColorAt(k, white);
    });
    this.bulbs.frustumCulled = false;
    this.scene.add(this.bulbs);
  }

  // 三盏不投影的点光源：星轮正面、招牌前面、接币斗里面
  _buildLights() {
    const c = this.disc.layout.center;
    this.wheelLight = new THREE.PointLight(0xfff2e0, WHEEL_LIGHT, 15, 1.5);
    this.wheelLight.position.set(c.x, c.y + 2.2, c.z + 4.6);
    this.topLight = new THREE.PointLight(0xffb8e6, 22, 9, 1.6);
    this.topLight.position.set(0, 17.6, -1.6);
    this.basketLight = new THREE.PointLight(0xffc060, 3, 4, 1.6);
    this.basketLight.position.set(0, -1.0, this.cfg.basket.z);
    this.scene.add(this.wheelLight, this.topLight, this.basketLight);
  }

  // ---------- 事件 ----------

  onEvent(e) {
    if (e.type === 'result' && e.index >= 0) {
      const mode = e.mode;
      const seg = e.seg;
      const big = seg.jackpot || mode === 'super';
      const m = this.flashMeshes[e.index];
      m.visible = true;
      m.material.color.set(big ? 0xfff0a0 : 0xffffff);
      this.flashes.push({ mesh: m, t: 0, dur: 1.4 });
      this.flash = Math.max(this.flash, seg.jackpot ? 1 : 0.55);
      this.kick = Math.max(this.kick, seg.jackpot ? 1.6 : 1);
      if (e.x !== undefined) this.view.burst(e.x, e.y, e.z + 0.5, seg.jackpot ? 40 : 18, big ? 0xffd040 : 0xffffff, seg.jackpot ? 6 : 3.5);
    } else if (e.type === 'basket') {
      this._basketFlash = 1;
      const b = this.ext.basket;
      this.view.burst(b.x, b.y + 0.2, b.z, 16, 0xfff080, 3);
    } else if (e.type === 'spinStart') {
      this._gateFlash = 1;
    } else if (e.type === 'wheelMode' && e.mode === 'super') {
      const c = this.disc.layout.center;
      this.flash = 1.4;
      this.kick = 2;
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
    this.flash = Math.max(0, this.flash - dt * 1.5);
    this.kick = Math.max(0, this.kick - dt * 1.8);
    const F = Math.min(1, this.flash);

    this.ring.rotation.z = disc.ringAngle;
    this.spinners.forEach((g, i) => (g.rotation.z = disc.spinAngles[i]));
    this.ringMatS.opacity = sb;
    this.floorS.visible = sb > 0.004;

    // 红 / 蓝特殊状态：显示器要播节目，盘面淡成几乎透明让它露出来（钉子、小转盘、球照常）
    const special = rules && (rules.mode === 'red' || rules.mode === 'blue');
    this.fieldFade += ((special ? 1 : 0) - this.fieldFade) * Math.min(1, dt * 3);
    const fm = this.fieldMat;
    const op = 1 - 0.88 * this.fieldFade;
    const clear = op < 0.995;
    if (clear !== fm.transparent) {
      fm.transparent = clear;
      fm.depthWrite = !clear;
      fm.needsUpdate = true;
    }
    fm.opacity = clear ? op : 1;
    // 流星雨：盘面偏金红、更亮
    fm.emissive.setRGB(1, 1 - 0.2 * sb, 1 - 0.55 * sb);
    fm.emissiveIntensity = FIELD_GLOW + 0.22 * sb + 0.25 * F;
    this.ringMatN.emissiveIntensity = this.ringMatS.emissiveIntensity = RING_GLOW + 0.35 * F;

    // 落坑高亮
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      f.t += dt;
      if (f.t >= f.dur) {
        f.mesh.visible = false;
        this.flashes.splice(i, 1);
      } else {
        f.mesh.material.opacity = (1 - f.t / f.dur) * (0.4 + 0.3 * Math.sin(f.t * 20));
      }
    }

    this._updateBalls(dt);
    this._updateLamps(dt, t, sb, F);
    for (const rv of this.railViews) rv.update(dt);
  }

  _updateBalls(dt) {
    const disc = this.disc;
    const L = disc.layout;
    const w = this._w;
    let ns = 0;
    let ng = 0;
    let gateOpen = 0;
    const put = (gold, x, y, z, roll, sc) => {
      this._q.setFromAxisAngle(Z_AXIS, -roll);
      this._m4.compose(this._p.set(x, y, z), this._q, this._s.set(sc, sc, sc));
      if (gold) {
        if (ng < MAX_BALLS) this.gold.setMatrixAt(ng++, this._m4);
      } else if (ns < MAX_BALLS) this.silver.setMatrixAt(ns++, this._m4);
    };
    for (const b of disc.balls) {
      if (b.state === 'tube') {
        if (b.s < this.tubeS0 - 0.35) continue; // 还在储球斗里
        if (b.released && b.s < L.gateS + 1.4) gateOpen = 1;
      }
      disc.worldPos(b, w);
      put(b.kind === 'gold', w.x, w.y, w.z, b.roll, b.state === 'drain' ? Math.max(0.01, 1 - b.sink) : 1);
    }
    // 奖励球（分裂球 / 流星球）：物理上是到点了直接在管口出现的，画面上让它提前从左边的奖励球管里滚下来，正好接上
    const bp = L.bonusPath;
    const T = this.cfg.disc.feed.bonusTime;
    const s0 = this.tubeS0 - 0.35;
    for (const e of disc.express) {
      const u = 1 - (e.at - disc.time) / T;
      if (u <= 0) continue;
      const s = s0 + Math.min(1, u) * (bp.len - s0);
      bp.at(s, w);
      put(e.kind === 'gold', w.x, w.y, w.z, s / L.ballR, 1);
    }
    this.silver.count = ns;
    this.gold.count = ng;
    this.silver.instanceMatrix.needsUpdate = true;
    this.gold.instanceMatrix.needsUpdate = true;

    // 闸门：插销平时挡在管子里，放行时往上抽
    const g = this.gate;
    g.open += (gateOpen - g.open) * Math.min(1, dt * 16);
    g.pin.position.copy(g.base);
    g.pin.position.y += g.open * (L.ballR * 2 + 0.2);
    this._gateOpen = g.open;
  }

  _updateLamps(dt, t, sb, F) {
    const M = this.mats;
    const disc = this.disc;
    const c = this._c;
    const c2 = this._c2;
    const strobe = 0.5 + 0.5 * Math.sin(t * 34);

    // 闸门：有球在等就红，刚放行就绿
    this._gateFlash = Math.max(0, this._gateFlash - dt * 1.5);
    if (this._gateOpen > 0.3 || this._gateFlash > 0) this.gateMat.color.setRGB(0.35, 1.0, 0.5).multiplyScalar(1.3);
    else if (disc.pending > 0) this.gateMat.color.setRGB(1.0, 0.16, 0.1).multiplyScalar(0.75 + 0.25 * Math.sin(t * 9));
    else this.gateMat.color.setRGB(0.5, 0.32, 0.08);

    // 进币盒：刚出币的那一边闪一下
    const lp = this.ext.lastPort;
    if (lp && lp.t !== this._lastPortT) {
      this._lastPortT = lp.t;
      this._houseFlash[lp.side] = 1;
    }
    for (const s of [-1, 1]) this._houseFlash[s] = Math.max(0, this._houseFlash[s] - dt * 4);

    // 接币斗
    this._basketFlash = Math.max(0, this._basketFlash - dt * 1.6);
    const bf = this._basketFlash;
    this.basketMat.emissive.setRGB(1, 0.6, 0.1).multiplyScalar(0.4 + 0.15 * Math.sin(t * 3) + bf * 1.6);
    this.basketGlow.material.opacity = bf * 0.85;
    this.basketLight.intensity = 3 + 16 * bf;

    // 霓虹：两组错开呼吸，流星雨时变金，中奖时猛亮
    const gold = c2.setRGB(1.0, 0.76, 0.23);
    this.neon[0].color.setScalar(0.72 + 0.28 * Math.sin(t * 2.1)).lerp(gold, sb * 0.7).multiplyScalar(1 + F * (0.4 + 0.6 * strobe));
    this.neon[1].color.setScalar(0.72 + 0.28 * Math.sin(t * 2.1 + Math.PI)).lerp(gold, sb * 0.7).multiplyScalar(1 + F * (0.4 + 0.6 * strobe));
    this.acrylMat.opacity = 0.34 + 0.1 * Math.sin(t * 1.3) + 0.3 * F;
    this.signMat.emissiveIntensity = 0.88 + 0.1 * Math.sin(t * 1.7) + 0.2 * sb + 0.9 * F * strobe;
    this.atlasMat.emissiveIntensity = 0.55 + 0.35 * F;

    // 点光源
    this.wheelLight.color.setRGB(1, 0.95 - 0.2 * sb, 0.88 - 0.55 * sb);
    this.wheelLight.intensity = WHEEL_LIGHT * (1 + 0.5 * sb) + 30 * this.kick * (0.6 + 0.4 * strobe);
    this.topLight.color.setHSL((t * 0.05) % 1, 0.6 * (1 - sb), 0.78).lerp(gold, sb * 0.8);
    this.topLight.intensity = 22 + 26 * F;

    // 灯泡
    const list = this.bulbList;
    const side = this.ext.side;
    for (let k = 0; k < list.length; k++) {
      const b = list[k];
      const u = b.i / b.n;
      switch (b.g) {
        case G_HALO: {
          // 四颗彩色的「彗星」绕着外框追；流星雨时变金、反向、更快
          let w = (u * 4 - t * (0.55 + 0.9 * sb) * (sb > 0.5 ? -1 : 1)) % 1;
          if (w < 0) w += 1;
          const br = Math.max(0, 1 - w * 2.2);
          c.setHSL((u + t * 0.06) % 1, 0.5 + 0.5 * br, 0.4 + 0.24 * br); // 没亮的像磨砂的灯罩，亮的又艳又亮
          if (sb > 0) c.lerp(c2.setRGB(1.0, 0.72, 0.2).multiplyScalar(0.25 + 1.0 * br), sb);
          break;
        }
        case G_SIGN: {
          // 老式招牌灯：三颗里亮一颗，一格一格往前走
          const on = (b.i + Math.floor(t * (4 + 6 * sb))) % 3 === 0;
          c.setRGB(1, 0.86, 0.5).multiplyScalar(on ? 1.15 : 0.22);
          break;
        }
        case G_PILLAR: {
          // 一段一段往上爬，颜色跟着核心的灯带（左青右品红，特殊状态时一起变色）
          let w = (u * 3 - t * 0.9) % 1;
          if (w < 0) w += 1;
          c.copy(b.side < 0 ? M.ledL.color : M.ledR.color).multiplyScalar(w < 0.34 ? 1.3 : 0.24);
          break;
        }
        case G_HOUSE: {
          const hf = this._houseFlash[b.side];
          if (b.i < 0) {
            // 盒顶的信号灯：下一枚从这边出就亮
            const on = side === b.side;
            c.setRGB(0.3, 1.0, 0.45).multiplyScalar(on ? 0.85 + 0.25 * Math.sin(t * 8) : 0.16);
          } else {
            const on = (b.i + Math.floor(t * 6)) % 2 === 0;
            c.setRGB(1, 0.8, 0.35).multiplyScalar(on ? 1.0 : 0.3);
          }
          if (hf > 0) c.lerp(c2.setRGB(1.3, 1.3, 1.1), hf);
          break;
        }
        case G_WALL: {
          // 侧墙顶：一颗亮点往出币口方向跑
          let w = (u - t * 0.8) % 1;
          if (w < 0) w += 1;
          c.copy(b.side < 0 ? M.ledL.color : M.ledR.color).multiplyScalar(w > 0.78 ? 1.3 : 0.3);
          break;
        }
        case G_BASKET:
          c.setRGB(1, 0.8, 0.3).multiplyScalar(0.55 + 0.45 * Math.sin(t * 5 + b.i * Math.PI) + 1.2 * bf);
          break;
        case G_STAR: {
          const tw = b.i === 5 ? 0.85 + 0.15 * Math.sin(t * 6) : 0.5 + 0.5 * Math.sin(t * 4 + b.i * 1.26);
          c.setRGB(1, 0.92, 0.6).multiplyScalar(0.35 + 0.9 * tw);
          break;
        }
        default: {
          // 储球斗座：右边青白，左边金色；闸门放行（右）/ 流星雨（左）时转起来
          const hot = b.side > 0 ? this._gateOpen : sb;
          const on = (b.i + Math.floor(t * (3 + 9 * hot))) % 4 === 0;
          if (b.side > 0) c.setRGB(0.6, 0.95, 1.0);
          else c.setRGB(1.0, 0.75, 0.25);
          c.multiplyScalar(on ? 1.15 : 0.3 + 0.3 * hot);
        }
      }
      if (F > 0) c.lerp(c2.setScalar(0.35 + 0.95 * strobe), F);
      this.bulbs.setColorAt(k, c);
    }
    this.bulbs.instanceColor.needsUpdate = true;
  }
}
