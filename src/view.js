// three.js 渲染层：只读取 Sim / Wheel 的状态，不参与任何物理和规则计算。
import * as THREE from 'three';
import './lightCull.js'; // 点光源出了范围就不算（改 three 的光照 chunk，必须在任何材质编译之前）
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  coinFaceTextures,
  coinEdgeBump,
  steelTexture,
  shelfTexture,
  pusherFrontTexture,
  netTexture,
  marqueeTexture,
  apronTexture,
} from './textures.js';
import { WheelScreen } from './screen.js';
import { TowerView } from './towerView.js';
import { RIM_RATIO } from './ballLottery.js';
import { FinaleView } from './machines/common/finaleView.js';

// 「熄灯」（setSpotlight）用的图层：聚光的物体同时在 0 和这一层上
const FOCUS_LAYER = 1;

const MAX_COINS = 700;
const MAX_BALLS = 40;
const MAX_SPARKS = 400;
const GOLD = new THREE.Color(1.0, 0.6, 0.1);
const RUBY = new THREE.Color(0.95, 0.03, 0.1);
const C_CYAN = new THREE.Color(0x35e6ff);
const C_MAGENTA = new THREE.Color(0xff3fb4);
const C_GOLD = new THREE.Color(0xffc23a);
const C_RED = new THREE.Color(0xff3040);
const C_BLUE = new THREE.Color(0x3a8cff);

export class View {
  // viewExt（可选，第三关起）：关卡自己的画面扩展工厂，见 src/machines/README.md
  constructor(canvas, sim, cfg, wheelCfg, viewExt = null) {
    this.sim = sim;
    this.cfg = cfg;
    this.wheelCfg = wheelCfg;
    this.canvas = canvas;
    this.time = 0;
    this.basketFlash = 0;
    this.guardAnim = 0;
    this.themeBlend = 0; // 0 平时 → 1 红 / 蓝特殊状态
    this.themeColor = new THREE.Color(0xff3040);

    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap; // three 0.187 已经去掉 PCFSoftShadowMap
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.95;
    this.renderer = renderer;

    this.scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.55;

    // near 取得比较大：屏幕上的几层贴片挤在不到 0.05 的缝里，需要深度精度
    this.camera = new THREE.PerspectiveCamera(34, 1, 4, 220);
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enablePan = false;
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    // cfg.camera.yaw：默认从哪个方位看机器（绕竖直轴，0 = 正前方，π/2 = 从机器右侧看过去）。
    // 侧着摆的机器（第四关：推板在画面里左右推、出币口朝左）用它
    // cfg.camera.pitch：默认的俯角（度，默认 29）。越小越接近平视
    this.yaw = (cfg.camera && cfg.camera.yaw) || 0;
    this.pitch = (cfg.camera && cfg.camera.pitch) || 29;
    this.controls.minAzimuthAngle = this.yaw - 0.7;
    this.controls.maxAzimuthAngle = this.yaw + 0.7;
    this.controls.minPolarAngle = 0.55;
    this.controls.maxPolarAngle = 1.45;
    this.controls.target.set(0, 6.4, 0.5);

    this._m4 = new THREE.Matrix4();
    this._p = new THREE.Vector3();
    this._q = new THREE.Quaternion();
    this._s = new THREE.Vector3();
    this._c = new THREE.Color();

    this._buildMaterials();
    this._buildLights();
    this._buildMachine();
    this._buildScreen();
    this._buildPegs();
    this._buildMovers();
    this._buildWipers();
    this._buildCoins();
    this._buildSparks();
    // 第二关起：机器左边的转盘塔（物理在 sim.roulette，画面在 towerView.js）
    this.tower = null;
    if (sim.roulette) {
      this.tower = new TowerView({ scene: this.scene, roulette: sim.roulette, cfg, wheelCfg, mats: this.mats });
      this.framePoints.push(...this.tower.framePoints);
    }

    // 关卡自己的机关（第三关起）：在核心场景建好之后调用，它往 scene 里加自己的网格
    this.ext = viewExt ? viewExt({ scene: this.scene, sim, cfg, wheelCfg, mats: this.mats, view: this }) : null;
    if (this.ext && this.ext.framePoints) this.framePoints.push(...this.ext.framePoints);

    // 熄灯（见 setSpotlight）
    this._buildSpotlight();
    // 终极大奖（五关共用）：玻璃金库、提升管 / 出币管、旋转飘台、金库老虎机，配置在关卡的 finale 段
    this.finale = cfg.finale && sim.vault ? new FinaleView(this) : null;
    if (this.finale) this.framePoints.push(...this.finale.framePoints);

    this.resize();
    this.frame();
  }

  // ---------- 材质 ----------

  _buildMaterials() {
    const std = (o) => new THREE.MeshStandardMaterial(o);
    const lit = (color) => new THREE.MeshBasicMaterial({ color, toneMapped: false }); // 自发光的灯带
    const steel = steelTexture();
    this.mats = {
      wall: std({ color: 0x1b1d26, roughness: 0.5, metalness: 0.55 }), // 黑色喷塑金属
      shell: std({ color: 0x101117, roughness: 0.62, metalness: 0.45 }),
      dark: std({ color: 0x08080c, roughness: 0.9, metalness: 0 }),
      bed: std({ map: steel, color: 0xdfe5ee, roughness: 0.3, metalness: 0.9 }),
      bedSide: std({ color: 0x6f7784, roughness: 0.45, metalness: 0.85, side: THREE.DoubleSide }),
      lip: std({ map: steel, color: 0xf2c060, roughness: 0.32, metalness: 0.95 }),
      chrome: std({ color: 0xeef2f6, roughness: 0.14, metalness: 1.0 }),
      gold: std({ color: 0xffc94a, roughness: 0.22, metalness: 1.0 }),
      rubber: std({ color: 0x0c0c10, roughness: 0.85, metalness: 0 }),
      glass: new THREE.MeshPhysicalMaterial({
        color: 0xcfe6ff,
        transparent: true,
        opacity: 0.08,
        roughness: 0.03,
        metalness: 0,
        depthWrite: false,
      }),
      // 台面前角的实心块画成烟色亚克力，这样能看到它后面的漏币槽
      acrylic: new THREE.MeshPhysicalMaterial({
        color: 0x7fa8ff,
        transparent: true,
        opacity: 0.13,
        roughness: 0.05,
        metalness: 0,
        depthWrite: false,
      }),
      acrylicEdge: new THREE.LineBasicMaterial({ color: 0xa8ecff, transparent: true, opacity: 0.7 }),
      glassEdge: new THREE.MeshBasicMaterial({ color: 0xbfeaff, transparent: true, opacity: 0.55, toneMapped: false }),
      // 护栏：发绿光的半透明挡板 + 顶上一条亮边（不受光照，颜色才够纯）
      guard: new THREE.MeshBasicMaterial({
        color: 0x2dff8a,
        transparent: true,
        opacity: 0.4,
        depthWrite: false,
        toneMapped: false,
      }),
      guardTop: lit(0xb6ffd8),
      hazard: lit(0xff2a1a), // 漏币口的红色警示灯条
      ledL: lit(0x35e6ff),
      ledR: lit(0xff3fb4),
      payout: lit(0xffc23a),
    };
  }

  _buildLights() {
    const scene = this.scene;
    const g = this.cfg.geo;
    scene.add(new THREE.HemisphereLight(0xdfe6ff, 0x1a1230, 0.5));

    const key = new THREE.DirectionalLight(0xfff0dc, 2.3);
    key.position.set(5, 21, 14);
    key.target.position.set(0, 1, 0.5);
    key.castShadow = true;
    this.keyLight = key;
    key.shadow.mapSize.set(2048, 2048);
    const sc = key.shadow.camera;
    // 有转盘塔的关卡，阴影范围往左扩到能盖住塔
    sc.left = this.cfg.roulette ? this.cfg.roulette.center.x - 5 : -9;
    sc.right = 9;
    sc.top = 9;
    sc.bottom = -9;
    sc.near = 2;
    sc.far = 50;
    key.shadow.bias = -0.0004;
    key.shadow.normalBias = 0.02;
    scene.add(key, key.target);

    // 台面上方的暖色补光，让硬币堆有金属高光
    const warm = new THREE.PointLight(0xffd6a0, 26, 15, 1.6);
    warm.position.set(0, 4.6, 3);
    scene.add(warm);

    // 两侧的霓虹染色：左青右品红，超级模式时一起变金色
    this.neonLights = [-1, 1].map((s) => {
      const l = new THREE.PointLight(s < 0 ? C_CYAN : C_MAGENTA, 5, 11, 1.7);
      l.position.set(s * 3.6, 2.7, 0.2);
      scene.add(l);
      return l;
    });

    // 漏币槽里的红光
    const L = this.sim.layout;
    const gz = (g.flareZ0 + g.bedFrontZ) / 2;
    for (const s of [-1, 1]) {
      const red = new THREE.PointLight(0xff3020, 7, 4.5, 1.8);
      red.position.set(s * (L.bedHalfWAt(gz) + 0.6), 0.3, gz);
      scene.add(red);
    }
  }

  // ---------- 机器本体 ----------

  _buildMachine() {
    const scene = this.scene;
    const g = this.cfg.geo;
    const L = this.sim.layout;
    const W = g.halfW;
    const T = g.sideT;
    const M = this.mats;
    const bed = L.bed;
    const OUT = L.outerHalfW; // 前端最宽处的半宽
    const BACK = W + T + 0.3; // 后半段外壳的半宽
    const BODY_TOP = L.gutter.bottomY; // 下半截机身的顶面
    const FRONT = L.trayZ + 0.3; // 机器最前面
    // 主题地形的关卡（第一、二关）：推板后面没有机柜（背板上半截、两侧高墙、顶罩、招牌），那一块是关卡画面扩展画的山
    const terr = L.terrain;

    const addBox = (x0, x1, y0, y1, z0, z1, mat, shadow = true) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0), mat);
      m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
      m.castShadow = shadow;
      m.receiveShadow = shadow;
      scene.add(m);
      return m;
    };

    // ---- 与物理共用的盒子 ----
    this.guardMeshes = [];
    // cfg.look（可选，异形机身用）：
    //   acrylic: [盒子 id, ...]  这些墙画成透明亚克力（比如侧着看的机器，挡在镜头前的那面侧墙）
    //   hide: [盒子 id, ...]     这些盒子不画（碰撞体还在）
    //   marquee: false           不要顶上的招牌和跑马灯（关卡自己另做）
    const look = this.cfg.look || {};
    const asAcrylic = new Set(look.acrylic || []);
    const hidden = new Set(look.hide || []);
    for (const b of L.boxes) {
      if (!b.visible || hidden.has(b.id)) continue;
      // 前角实心块和腰上的限高挡板都画成透明亚克力，这样看得见后面的漏币口
      const cheek = b.id.startsWith('cheek') || b.mat === 'fence' || asAcrylic.has(b.id);
      const mat = cheek ? M.acrylic : b.mat === 'board' ? M.shell : M[b.mat] || M.wall;
      const geo = new THREE.BoxGeometry(b.h[0] * 2, b.h[1] * 2, b.h[2] * 2);
      const m = new THREE.Mesh(geo, mat);
      m.position.set(b.c[0], b.c[1], b.c[2]);
      m.rotation.set(b.rx || 0, b.ry || 0, b.rz || 0);
      if (b.mat === 'glass') {
        m.renderOrder = 5;
        this._addGlassEdges(m, b);
      } else if (cheek) {
        m.renderOrder = 4;
        m.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo), M.acrylicEdge));
      } else if (b.mat === 'guard') {
        m.visible = false;
        m.renderOrder = 3;
        m.userData.baseY = b.c[1];
        const cap = new THREE.Mesh(new THREE.BoxGeometry(b.h[0] * 2 + 0.04, 0.07, b.h[2] * 2), M.guardTop);
        cap.position.y = b.h[1];
        m.add(cap);
        this.guardMeshes.push(m);
      } else {
        m.castShadow = true;
        m.receiveShadow = true;
      }
      scene.add(m);

      // 漏币槽外壁：朝里的一面贴红色警示灯条，顶上压一条霓虹灯带
      if (b.id.startsWith('gutterWall')) {
        const s = b.id.endsWith('R') ? 1 : -1;
        const len = b.h[2] * 2 - 0.9;
        const hz = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.2, len), M.hazard);
        hz.position.set(-s * (b.h[0] + 0.02), 0.22 - b.c[1], 0);
        const led = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.05, len), s < 0 ? M.ledL : M.ledR);
        led.position.set(-s * (b.h[0] - 0.09), b.h[1] + 0.02, 0);
        m.add(hz, led);
      }
    }

    // 推板两侧直墙顶上的灯带，和漏币槽外壁上的连成一条
    for (const s of [-1, 1]) {
      const z0 = L.glassZ1 + 0.1;
      const z1 = g.flareZ0 - 0.1;
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.05, z1 - z0), s < 0 ? M.ledL : M.ledR);
      led.position.set(s * (W + 0.12), g.sideH + 0.02, (z0 + z1) / 2);
      scene.add(led);
      // 钉板两侧立柱正面的竖灯带
      if (terr) continue;
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.12, g.topY - g.sideH - 0.5, 0.04), s < 0 ? M.ledL : M.ledR);
      col.position.set(s * (W + T * 0.5), (g.topY + g.sideH) / 2, L.glassZ1 + 0.02);
      scene.add(col);
    }

    // ---- 第二层台面（梯形）：顶面直接用物理那张三角网格 ----
    {
      const bs = L.bedSurface;
      const src = new THREE.BufferGeometry();
      src.setIndex(bs.indices);
      src.setAttribute('position', new THREE.Float32BufferAttribute(bs.vertices, 3));
      const uv = [];
      for (let i = 0; i < bs.vertices.length; i += 3) uv.push(bs.vertices[i] / 4, bs.vertices[i + 2] / 4);
      src.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      const geo = src.toNonIndexed(); // 拆开顶点，平面和抬起坡之间才有清楚的折线
      geo.computeVertexNormals();
      const flat = bs.indices.length - 6; // 最后两个三角形是出币口前的抬起坡
      geo.addGroup(0, flat, 0);
      geo.addGroup(flat, 6, 1);
      const top = new THREE.Mesh(geo, [M.bed, M.lip]);
      top.receiveShadow = true;
      scene.add(top);

      // 侧面：两条腰 + 出币口前端面，一直垂到下半截机身
      const pos = [];
      const quad = (ax, az, ay, bx, bz, by) => {
        pos.push(ax, ay, az, ax, BODY_TOP, az, bx, BODY_TOP, bz);
        pos.push(ax, ay, az, bx, BODY_TOP, bz, bx, by, bz);
      };
      for (const s of [-1, 1]) {
        quad(s * bed.halfW0, bed.flareZ0, 0, s * bed.lipHalfW, bed.lipZ0, 0);
        quad(s * bed.lipHalfW, bed.lipZ0, 0, s * bed.halfW1, bed.frontZ, bed.lipRise);
      }
      quad(bed.halfW1, bed.frontZ, bed.lipRise, -bed.halfW1, bed.frontZ, bed.lipRise);
      const sg = new THREE.BufferGeometry();
      sg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      sg.computeVertexNormals();
      const skirt = new THREE.Mesh(sg, M.bedSide);
      skirt.receiveShadow = true;
      scene.add(skirt);

      // 出币口下沿的金色灯条
      addBox(-bed.halfW1 + 0.2, bed.halfW1 - 0.2, -0.3, -0.2, bed.frontZ, bed.frontZ + 0.04, M.payout, false);
    }

    // ---- 下半截机身：俯视轮廓跟着梯形外扩 ----
    {
      const sh = new THREE.Shape();
      const back = g.bedBackZ - 2.4;
      sh.moveTo(-BACK, back);
      sh.lineTo(BACK, back);
      sh.lineTo(BACK, bed.flareZ0);
      sh.lineTo(OUT, bed.frontZ);
      sh.lineTo(OUT, FRONT);
      sh.lineTo(-OUT, FRONT);
      sh.lineTo(-OUT, bed.frontZ);
      sh.lineTo(-BACK, bed.flareZ0);
      sh.closePath();
      const geo = new THREE.ExtrudeGeometry(sh, { depth: 11, bevelEnabled: false });
      geo.rotateX(Math.PI / 2); // 轮廓的 y → 世界 z，拉伸方向 → 世界 -y
      const body = new THREE.Mesh(geo, M.dark);
      body.position.y = BODY_TOP;
      body.receiveShadow = true;
      scene.add(body);
    }

    // 出币槽前挡板
    {
      const face = new THREE.MeshStandardMaterial({
        map: apronTexture(),
        emissive: 0xffffff,
        emissiveIntensity: 0.55,
        roughness: 0.5,
        metalness: 0.2,
      });
      face.emissiveMap = face.map;
      addBox(-bed.halfW1, bed.halfW1, BODY_TOP, -1.0, L.trayZ, FRONT, [M.wall, M.wall, M.chrome, M.wall, face, M.dark]);
    }

    this.bulbMats = [0, 1].map(() => new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
    this.framePoints = [];
    if (terr) {
      // 有地形：机身只到推板后挡板（「凿」出来的竖直面），往后、往上都是山。取景点只给机身下半截，山由画面扩展给
      addBox(-BACK, BACK, BODY_TOP, L.terrain.yF - L.terrain.lipH, g.backWallZ - 1.5, g.backWallZ - 1.2, M.shell);
      this.marqueeTop = g.sideH;
      for (const s of [-1, 1]) {
        this.framePoints.push(
          new THREE.Vector3(s * OUT, g.sideH, FRONT),
          new THREE.Vector3(s * OUT, g.sideH, bed.frontZ),
          new THREE.Vector3(s * OUT, -2.5, FRONT),
        );
      }
      return;
    }

    // 背后的机壳
    addBox(-BACK, BACK, BODY_TOP, g.topY, g.backWallZ - 1.5, g.backWallZ - 1.2, M.shell);

    // ---- 顶部：雨刮器的电机罩 + 招牌 ----
    const capY1 = Math.max(g.topY + 0.5, L.ceilY + 0.1); // 顶罩要高过出币口的暗槽，把刚出现的硬币整个藏住
    addBox(-BACK, BACK, g.topY, capY1, g.backWallZ - 1.5, L.glassZ1 + 0.25, M.wall);
    addBox(-W, W, g.topY - 0.06, g.topY, L.glassZ1 + 0.02, L.glassZ1 + 0.26, M.payout, false); // 罩子下沿的灯条
    const mqH = 2.3;
    const mqZ = g.backWallZ - 0.4;
    this.marqueeTop = capY1;
    if (look.marquee !== false) this._buildMarquee(addBox, BACK, capY1, mqH, mqZ);

    // 取景用的包围点：招牌顶、前角、出币槽前沿（稍微往下留一点前挡板）
    for (const s of [-1, 1]) {
      this.framePoints.push(
        new THREE.Vector3(s * BACK, this.marqueeTop + 0.15, mqZ),
        new THREE.Vector3(s * BACK, this.marqueeTop + 0.15, g.backWallZ - 1.5),
        new THREE.Vector3(s * OUT, g.sideH, FRONT),
        new THREE.Vector3(s * OUT, g.sideH, bed.frontZ),
        new THREE.Vector3(s * OUT, -2.5, FRONT),
      );
    }
  }

  // 顶上的招牌 + 四周的跑马灯
  _buildMarquee(addBox, BACK, capY1, mqH, mqZ) {
    const scene = this.scene;
    const g = this.cfg.geo;
    const M = this.mats;
    {
      const sign = new THREE.MeshStandardMaterial({
        map: marqueeTexture('COIN PUSHER', `LEVEL ${this.cfg.id} · ${this.cfg.subtitle || ''}`),
        emissive: 0xffffff,
        emissiveIntensity: 0.9,
        roughness: 0.5,
      });
      sign.emissiveMap = sign.map;
      addBox(-BACK, BACK, capY1, capY1 + mqH, g.backWallZ - 1.5, mqZ, [M.wall, M.wall, M.wall, M.wall, sign, M.shell]);
    }
    this.marqueeTop = capY1 + mqH;

    // 招牌四周的跑马灯
    {
      const pts = [];
      const z = mqZ + 0.04;
      const nx = 14;
      for (let i = 0; i <= nx; i++) {
        const x = -BACK + 0.22 + (i / nx) * (BACK * 2 - 0.44);
        pts.push([x, capY1 + 0.16, z], [x, capY1 + mqH - 0.16, z]);
      }
      for (const y of [capY1 + 0.82, capY1 + 1.48]) pts.push([-BACK + 0.22, y, z], [BACK - 0.22, y, z]);
      const geo = new THREE.SphereGeometry(0.085, 8, 6); // 灯泡只有几个像素，8×6 段就够
      const groups = [[], []];
      pts.forEach((p, i) => groups[(Math.floor(i / 2) + (i % 2)) % 2].push(p));
      const m4 = new THREE.Matrix4();
      groups.forEach((list, k) => {
        const inst = new THREE.InstancedMesh(geo, this.bulbMats[k], list.length);
        list.forEach((p, i) => inst.setMatrixAt(i, m4.makeTranslation(p[0], p[1], p[2])));
        scene.add(inst);
      });
    }
  }

  // 玻璃四条边的高光（亚克力板的切边会发亮）
  _addGlassEdges(mesh, b) {
    const M = this.mats;
    const hx = b.h[0];
    const hy = b.h[1];
    const z = b.h[2] + 0.005;
    const t = 0.045;
    const bar = (w, h, x, y) => {
      const e = new THREE.Mesh(new THREE.PlaneGeometry(w, h), M.glassEdge);
      e.position.set(x, y, z);
      e.renderOrder = 6;
      mesh.add(e);
    };
    bar(hx * 2, t, 0, -hy + t / 2);
    bar(hx * 2, t, 0, hy - t / 2);
    bar(t, hy * 2, -hx + t / 2, 0);
    bar(t, hy * 2, hx - t / 2, 0);
  }

  // ---------- 钉板后面的屏幕 + 转盘 ----------

  _buildScreen() {
    const g = this.cfg.geo;
    // cfg.look.screen（主题地形的关卡）：显示器不在背板上，而是嵌在山体里。按原来钉板背后那块屏的尺寸和排版建
    // （宽 8、转盘中心对着原来篮筐的高度），转盘中心放在局部原点，再整体缩放 scale、挪到 { x, y, z }、转 ry / rx；
    // ls.skin = 'volcano' / 'water'：显示器的配色和纹样跟着主题换（textures.js 的 SCREEN_SKINS）
    const ls = this.cfg.look && this.cfg.look.screen;
    if (ls) {
      const cy = g.basket.y;
      const rect = { x0: -g.halfW, x1: g.halfW, y0: g.kicker.topY - 0.05 - cy, y1: (ls.top ?? g.topY) - cy, z: 0 };
      this.screen = new WheelScreen(rect, { x: 0, y: 0 }, this.sim.roulette ? 3.0 : 3.2, this.wheelCfg, this._towerScreenInfo(), ls.skin);
      const grp = this.screen.group;
      grp.position.set(ls.x, ls.y, ls.z);
      grp.rotation.set(ls.rx || 0, ls.ry || 0, 0, 'YXZ');
      grp.scale.setScalar(ls.scale ?? 0.5);
      this.scene.add(grp);
      return;
    }
    const rect = { x0: -g.halfW, x1: g.halfW, y0: g.kicker.topY - 0.05, y1: g.topY, z: g.backWallZ + 0.002 };
    // 没有钉板的机器没有篮筐滑轨：转盘 / 文字的中心就放在屏幕正中偏上
    const rail = this.sim.layout.basketRail || { y: rect.y0 + (rect.y1 - rect.y0) * 0.55 };
    // 转盘中心对着篮筐的滑轨：硬币穿过篮筐，后面的转盘就转。
    // 有转盘塔的关卡，这里画的是塔上那层盘的俯视图（贴图半径 = 碗沿半径 / RIM_RATIO，和 ballLottery.js 给的球坐标一致）
    const rt = this.sim.roulette;
    this.screen = new WheelScreen(rect, { x: 0, y: rail.y }, rt ? 3.0 : 3.2, this.wheelCfg, this._towerScreenInfo());
    this.scene.add(this.screen.group);
  }

  // 有转盘塔的关卡：显示器上画的是塔上那层盘的俯视图（贴图半径 = 碗沿半径 / RIM_RATIO，和 ballLottery.js 给的球坐标一致）
  _towerScreenInfo() {
    const rt = this.sim.roulette;
    return rt
      ? {
          holes: rt.layout.tiers.map((t) => ({ ring: (t.ringR * RIM_RATIO) / t.rimR, r: (t.holeR * RIM_RATIO) / t.rimR })),
          ballR: (rt.layout.ballR * RIM_RATIO) / rt.layout.tiers[0].rimR,
        }
      : null;
  }

  // 显示器正中（世界坐标）：抽奖结果的火花喷在这里
  screenCenter() {
    const ls = this.cfg.look && this.cfg.look.screen;
    if (ls) return { x: ls.x, y: ls.y, z: ls.z + 0.3 };
    return null;
  }

  _buildPegs() {
    const g = this.cfg.geo;
    const L = this.sim.layout;
    const m4 = new THREE.Matrix4();
    if (!L.pegs.length) return; // 没有钉板

    // 金色小圆钉（尺寸和碰撞体一致）
    const geo = new THREE.CylinderGeometry(g.pegR, g.pegR, g.channelGap, 14);
    geo.rotateX(Math.PI / 2);
    const pegs = new THREE.InstancedMesh(geo, this.mats.gold, L.pegs.length);
    // 每颗钉子背后垫一个深色底座，在亮的屏幕前面也看得清
    const base = new THREE.InstancedMesh(
      new THREE.CircleGeometry(g.pegR * 2.3, 16),
      new THREE.MeshBasicMaterial({ color: 0x06060f, toneMapped: false }),
      L.pegs.length,
    );
    L.pegs.forEach((p, i) => {
      pegs.setMatrixAt(i, m4.makeTranslation(p.x, p.y, p.z));
      base.setMatrixAt(i, m4.makeTranslation(p.x, p.y, this.screen.frontZ + 0.0012));
    });
    this.scene.add(pegs, base);
  }

  // ---------- 会动的部件 ----------

  _buildMovers() {
    const scene = this.scene;
    const g = this.cfg.geo;
    const L = this.sim.layout;
    const M = this.mats;

    // 推板：拉丝不锈钢
    {
      const h = L.pusher.h;
      const side = new THREE.MeshStandardMaterial({ color: 0x8c95a3, roughness: 0.4, metalness: 0.85 });
      const top = new THREE.MeshStandardMaterial({ map: shelfTexture(), roughness: 0.34, metalness: 0.88 });
      const front = new THREE.MeshStandardMaterial({ map: pusherFrontTexture(), roughness: 0.36, metalness: 0.85 });
      const geo = new THREE.BoxGeometry(h[0] * 2, h[1] * 2, h[2] * 2);
      // 推板下半截埋在第二层台面以下，前脸的贴图只铺在露出来的那一段
      const hidden = (0 - (L.pusher.y - h[1])) / (h[1] * 2);
      const uv = geo.attributes.uv;
      for (let i = 16; i < 20; i++) uv.setY(i, uv.getY(i) > 0.5 ? 1 : -hidden / (1 - hidden));
      const m = new THREE.Mesh(geo, [side, side, top, side, front, side]);
      m.castShadow = true;
      m.receiveShadow = true;
      scene.add(m);
      this.pusherMesh = m;
    }

    this.basketGroup = null;
    if (!L.hasBoard) return; // 没有钉板：也没有篮筐

    // 篮筐的水平滑轨（纯视觉件，贴在屏幕前面、硬币后面）
    const bk = g.basket;
    const rail = L.basketRail;
    const zRail = this.screen.frontZ + 0.008;
    {
      const track = new THREE.Mesh(
        new THREE.BoxGeometry(rail.halfLen * 2 + 0.3, 0.1, 0.008),
        new THREE.MeshBasicMaterial({ color: 0x8f98ad, toneMapped: false }),
      );
      track.position.set(0, rail.y, zRail);
      const slot = new THREE.Mesh(
        new THREE.PlaneGeometry(rail.halfLen * 2 + 0.2, 0.035),
        new THREE.MeshBasicMaterial({ color: 0x0a0a14, toneMapped: false }),
      );
      slot.position.set(0, rail.y, zRail + 0.0045);
      scene.add(track, slot);
      // 两头的限位块
      for (const s of [-1, 1]) {
        const stop = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.3, 0.05), M.chrome);
        stop.position.set(s * (rail.halfLen + 0.2), rail.y, zRail + 0.02);
        scene.add(stop);
      }
    }

    // 篮筐：两根筐沿（和碰撞体一样是两根圆柱）各带一个滑块，中间留空，下面挂网兜
    {
      const grp = new THREE.Group();
      const lit = (color) => new THREE.MeshBasicMaterial({ color, toneMapped: false });
      this.basketMat = lit(0xff7a1a);
      this.basketRimMat = lit(0xffe2a8);
      const zs = zRail + 0.012;
      const rimGeo = new THREE.CylinderGeometry(bk.rimR, bk.rimR, g.channelGap, 14);
      rimGeo.rotateX(Math.PI / 2);
      for (const s of [-1, 1]) {
        const block = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.34, 0.006), this.basketMat);
        block.position.set(s * (bk.halfOpen + 0.03), 0, zs);
        const rim = new THREE.Mesh(rimGeo, this.basketRimMat);
        rim.position.set(s * bk.halfOpen, 0, L.channelZ);
        grp.add(block, rim);
      }

      // 网兜：上宽下窄的一片网（画在硬币后面）
      const depth = 0.85;
      const w0 = bk.halfOpen;
      const w1 = bk.halfOpen * 0.6;
      const net = new THREE.BufferGeometry();
      net.setAttribute('position', new THREE.Float32BufferAttribute([-w0, 0, zs, w0, 0, zs, w1, -depth, zs, -w1, -depth, zs], 3));
      net.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 2, 1, 1.7, 0, 0.3, 0], 2));
      net.setIndex([0, 3, 1, 1, 3, 2]);
      const netTex = netTexture();
      netTex.wrapS = THREE.RepeatWrapping;
      this.netMat = new THREE.MeshBasicMaterial({
        map: netTex,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
        toneMapped: false,
      });
      grp.add(new THREE.Mesh(net, this.netMat));

      grp.position.set(0, bk.y, 0);
      scene.add(grp);
      this.basketGroup = grp;
    }
  }

  // 顶部的两根雨刷（像汽车雨刮器：各有各的轴心，同步摆）+ 正中间的出币口。
  // 摆臂是实体（碰撞体在 sim 里）：硬币从出币口掉出来，落在斜着的那根摆臂上滚下去
  _buildWipers() {
    const scene = this.scene;
    const g = this.cfg.geo;
    const L = this.sim.layout;
    const M = this.mats;
    const wp = g.wipers;
    const R = this.cfg.coin.radius;
    const zArm = L.glassZ1 + 0.05; // 摆臂贴在玻璃外面
    this.wiperArms = [];
    this.inletMat = null;
    this.inletKick = 0;
    if (!this.sim.inlet) return; // 没有钉板：也没有雨刷和出币口

    this.sim.wipers.forEach((w) => {
      // 轴心：从背板穿过玻璃的转轴 + 玻璃外面的轴座和螺母。
      // 轴心就在顶罩下沿的高度上，轴座上半截埋在顶罩里（顶罩正面在 glassZ1 + 0.25），只露出下半截
      const zFront = L.glassZ1 + 0.14;
      const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, zFront - g.backWallZ, 12), M.chrome);
      axle.rotation.x = Math.PI / 2;
      axle.position.set(w.x, w.y, (zFront + g.backWallZ) / 2);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.22, 0.1, 20), M.chrome);
      cap.rotation.x = Math.PI / 2;
      cap.position.set(w.x, w.y, zFront);
      const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.1, 6), M.gold);
      nut.rotation.x = Math.PI / 2;
      nut.position.set(w.x, w.y, zFront + 0.04);
      scene.add(axle, cap, nut);

      // 摆臂（局部坐标里朝 -y，rotation.z = sim 给的偏角）：一根雨刷 = 黑胶条 + 压在上面的镀铬骨架和卡扣
      const arm = new THREE.Group();
      const len = w.len;
      const rubber = new THREE.Mesh(new THREE.BoxGeometry(wp.thick, len, g.channelGap + 0.3), M.rubber);
      rubber.position.set(0, -len / 2, -0.12); // 胶条穿过玻璃一直伸到钉板里：硬币就是在它上面滚的
      const spine = new THREE.Mesh(new THREE.BoxGeometry(0.05, len - 0.1, 0.05), M.chrome);
      spine.position.set(0, -len / 2, 0.05);
      arm.add(rubber, spine);
      for (let k = 0; k < 4; k++) {
        const clip = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.05), M.chrome);
        clip.position.set(0, -len * (0.14 + 0.25 * k), 0.04);
        arm.add(clip);
      }
      // 轴心处的摇臂座、末端的金色端头
      const hubArm = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.34, 0.06), M.chrome);
      hubArm.position.set(0, -0.12, 0.05);
      const tip = new THREE.Mesh(new THREE.SphereGeometry(0.075, 14, 10), M.gold);
      tip.position.set(0, -len, 0.03);
      arm.add(hubArm, tip);
      arm.position.set(w.x, w.y, zArm);
      scene.add(arm);
      this.wiperArms.push({ arm });
    });

    // 出币口：藏在顶罩里，外面只在顶罩下沿留一小段会闪的灯和一个半埋着的小箭头
    {
      const inlet = this.sim.inlet;
      const x0 = this.sim.wipers[0].x + 0.26;
      const x1 = this.sim.wipers[this.sim.wipers.length - 1].x - 0.26;
      const zFace = L.glassZ1 + 0.25; // 顶罩正面
      this.inletMat = new THREE.MeshBasicMaterial({ color: 0xffc23a, toneMapped: false });
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, 0.08, 0.26), this.inletMat);
      lamp.position.set(inlet.x, g.topY - 0.04, L.glassZ1 + 0.14);
      // 箭头贴在顶罩正面的下沿，尖朝下，下半截被灯条挡住
      const sh = new THREE.Shape();
      sh.moveTo(-0.13, 0.13);
      sh.lineTo(0.13, 0.13);
      sh.lineTo(0, -0.05);
      sh.closePath();
      const arrow = new THREE.Mesh(new THREE.ShapeGeometry(sh), this.inletMat);
      arrow.position.set(inlet.x, g.topY + 0.08, zFace + 0.004);
      scene.add(lamp, arrow);
      this.inletKick = 0;
    }
  }

  // 投币时让出币口的灯闪一下
  kickWiper() {
    this.inletKick = 1;
  }

  // ---------- 硬币（实例化渲染）----------

  _buildCoins() {
    const edgeBump = coinEdgeBump();
    const make = (spec, color, kind, max, extra = {}) => {
      const geo = new THREE.CylinderGeometry(spec.radius, spec.radius, spec.thickness, 36, 1);
      const face = coinFaceTextures(kind);
      const faceMat = new THREE.MeshStandardMaterial({
        color,
        map: face.map,
        bumpMap: face.bump,
        bumpScale: 2.2,
        metalness: 1.0,
        roughness: 0.3,
        ...extra,
      });
      const edgeMat = new THREE.MeshStandardMaterial({
        color,
        bumpMap: edgeBump,
        bumpScale: 1.5,
        metalness: 1.0,
        roughness: 0.34,
        ...extra,
      });
      const mesh = new THREE.InstancedMesh(geo, [edgeMat, faceMat, faceMat], max);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.count = 0;
      this.scene.add(mesh);
      return mesh;
    };
    this.coinMesh = make(this.cfg.coin, GOLD, 'star', MAX_COINS, { envMapIntensity: 1.25 });
    // 红 / 蓝小球：亮面的实心球，带一点自发光，在币堆里一眼能找到
    const ballGeo = new THREE.SphereGeometry(this.cfg.ball.radius, 28, 20);
    const makeBall = (color, emissive) => {
      const mat = new THREE.MeshPhysicalMaterial({
        color,
        emissive,
        emissiveIntensity: 0.35,
        roughness: 0.18,
        metalness: 0.1,
        clearcoat: 1,
        clearcoatRoughness: 0.08,
        envMapIntensity: 1.3,
      });
      const mesh = new THREE.InstancedMesh(ballGeo, mat, MAX_BALLS);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.count = 0;
      this.scene.add(mesh);
      return mesh;
    };
    // wheelCfg.ballSkin（可选）：给某一关的小球换颜色和名字，例如第四关把蓝球换成黑球：
    //   ballSkin: { blue: { name: '黑球', color: 0x15151c, emissive: 0x30303c, css: '#aeb4c2', cssDeep: '#3a3d48' } }
    // 规则里它还是 'blue'（集齐进 wheelCfg.blue 那个特殊状态），只是看起来和叫起来不一样
    const skin = this.wheelCfg.ballSkin || {};
    const sk = (k, color, emissive) => makeBall((skin[k] && skin[k].color) ?? color, (skin[k] && skin[k].emissive) ?? emissive);
    this.ballMeshes = {
      red: sk('red', 0xe8182c, 0xff1030),
      blue: sk('blue', 0x1c6cf0, 0x1060ff),
      gold: sk('gold', 0xffb81c, 0xff8a00), // 金球（终极大奖的第三盏灯）
    };
    this.ballMeshes.gold.material.metalness = 0.75;
    this.ballMeshes.gold.material.roughness = 0.12;
  }

  _syncCoins() {
    const coins = this.sim.coins;
    const gold = this.coinMesh;
    const balls = this.ballMeshes;
    let ng = 0;
    balls.red.count = 0;
    balls.blue.count = 0;
    balls.gold.count = 0;
    for (let i = 0; i < coins.length; i++) {
      const c = coins[i];
      const t = c.body.translation();
      const r = c.body.rotation();
      if (c.kind === 'ball') {
        const mesh = balls[c.type];
        if (!mesh || mesh.count >= MAX_BALLS) continue;
        const k = 1 + c.squash * 0.3;
        this._m4.compose(this._p.set(t.x, t.y, t.z), this._q.set(r.x, r.y, r.z, r.w), this._s.set(k, k, k));
        mesh.setMatrixAt(mesh.count++, this._m4);
        continue;
      }
      if (ng >= MAX_COINS) continue;
      const kr = 1 - c.squash * 0.55;
      this._m4.compose(
        this._p.set(t.x, t.y, t.z),
        this._q.set(r.x, r.y, r.z, r.w),
        this._s.set(kr, 1 + c.squash, kr),
      );
      gold.setMatrixAt(ng++, this._m4);
    }
    gold.count = ng;
    gold.instanceMatrix.needsUpdate = true;
    balls.red.instanceMatrix.needsUpdate = true;
    balls.blue.instanceMatrix.needsUpdate = true;
    balls.gold.instanceMatrix.needsUpdate = true;
  }

  // ---------- 火花粒子 ----------

  _buildSparks() {
    const geo = new THREE.BufferGeometry();
    this.sparkPos = new Float32Array(MAX_SPARKS * 3).fill(-999);
    this.sparkCol = new Float32Array(MAX_SPARKS * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(this.sparkPos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.sparkCol, 3).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.PointsMaterial({
      size: 0.2,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.sparks = new THREE.Points(geo, mat);
    this.sparks.frustumCulled = false;
    this.sparks.renderOrder = 10;
    this.scene.add(this.sparks);
    this.sparkData = Array.from({ length: MAX_SPARKS }, () => ({ life: 0, max: 1, vx: 0, vy: 0, vz: 0, r: 1, g: 1, b: 1 }));
    this.sparkNext = 0;
  }

  burst(x, y, z, count = 14, color = 0xffd060, speed = 4) {
    const col = this._c.set(color);
    for (let i = 0; i < count; i++) {
      const k = this.sparkNext;
      this.sparkNext = (k + 1) % MAX_SPARKS;
      const d = this.sparkData[k];
      const a = Math.random() * Math.PI * 2;
      const u = Math.random() * 2 - 1;
      const sp = speed * (0.4 + Math.random() * 0.8);
      const h = Math.sqrt(1 - u * u);
      d.vx = Math.cos(a) * h * sp;
      d.vy = Math.abs(u) * sp + 1.5;
      d.vz = Math.sin(a) * h * sp;
      d.max = d.life = 0.45 + Math.random() * 0.4;
      d.r = col.r;
      d.g = col.g;
      d.b = col.b;
      this.sparkPos[k * 3] = x;
      this.sparkPos[k * 3 + 1] = y;
      this.sparkPos[k * 3 + 2] = z;
    }
  }

  _updateSparks(dt) {
    const P = this.sparkPos;
    const C = this.sparkCol;
    for (let k = 0; k < MAX_SPARKS; k++) {
      const d = this.sparkData[k];
      if (d.life <= 0) continue;
      d.life -= dt;
      if (d.life <= 0) {
        P[k * 3 + 1] = -999;
        continue;
      }
      d.vy -= 12 * dt;
      P[k * 3] += d.vx * dt;
      P[k * 3 + 1] += d.vy * dt;
      P[k * 3 + 2] += d.vz * dt;
      const f = d.life / d.max;
      C[k * 3] = d.r * f;
      C[k * 3 + 1] = d.g * f;
      C[k * 3 + 2] = d.b * f;
    }
    this.sparks.geometry.attributes.position.needsUpdate = true;
    this.sparks.geometry.attributes.color.needsUpdate = true;
  }

  // ---------- 每帧 ----------

  flashBasket() {
    this.basketFlash = 1;
  }

  update(dt, wheel) {
    const sim = this.sim;
    const g = this.cfg.geo;
    const L = sim.layout;
    const M = this.mats;
    this.time += dt;
    const t = this.time;
    const sb = wheel.superBlend; // 0 普通 → 1 超级模式

    this.pusherMesh.position.set(0, L.pusher.y, sim.pusherZ - L.pusher.h[2]);

    // 雨刷 + 出币口的灯
    for (let i = 0; i < this.wiperArms.length; i++) this.wiperArms[i].arm.rotation.z = sim.wipers[i].angle;
    this.inletKick = Math.max(0, this.inletKick - dt * 6);
    if (this.inletMat) this.inletMat.color.setRGB(1, 0.76, 0.23).multiplyScalar(0.55 + 0.45 * Math.sin(t * 3) ** 2 + 1.2 * this.inletKick);

    // 篮筐进球闪光
    this.basketFlash = Math.max(0, this.basketFlash - dt * 1.8);
    const f = this.basketFlash;
    if (this.basketGroup) {
      this.basketGroup.position.x = sim.basketX;
      this.basketMat.color.setRGB(1, 0.2 + 0.7 * f, 0.02 + 0.8 * f); // 进球时闪白
      const bs = 1 + f * 0.25 * Math.sin(f * 18);
      this.basketGroup.scale.set(bs, bs, 1);
    }

    // 护栏升降：物理侧给了升起程度就直接用，否则按开关自己缓动
    let lift;
    if (typeof sim.guardLift === 'number') {
      lift = sim.guardLift;
    } else {
      this.guardAnim += ((sim.guardsOn ? 1 : 0) - this.guardAnim) * Math.min(1, dt * 8);
      lift = this.guardAnim;
    }
    for (const m of this.guardMeshes) {
      m.visible = lift > 0.02;
      m.scale.y = Math.max(0.02, lift);
      m.position.y = m.userData.baseY * lift; // 盒子描述的是完全升起的姿态，底边贴着台面
    }
    M.guard.opacity = 0.38 + 0.1 * Math.sin(t * 9);

    // 灯：超级模式时霓虹全部变金色，跑马灯加快
    const pulse = 0.85 + 0.15 * Math.sin(t * 2.2);
    // 红色狂热 / 蓝色老虎机时，两侧灯带再整体染成对应的颜色（wheel 参数其实是规则对象，theme 见 rules.js）
    const theme = wheel.theme;
    const tb = theme === 'red' || theme === 'blue' ? 1 : 0;
    this.themeBlend += (tb - this.themeBlend) * Math.min(1, dt * 4);
    if (tb) this.themeColor.copy(theme === 'red' ? C_RED : C_BLUE);
    const tk = this.themeBlend;
    M.ledL.color.copy(C_CYAN).lerp(C_GOLD, sb).lerp(this.themeColor, tk).multiplyScalar(pulse);
    M.ledR.color.copy(C_MAGENTA).lerp(C_GOLD, sb).lerp(this.themeColor, tk).multiplyScalar(pulse);
    this.neonLights[0].color.copy(C_CYAN).lerp(C_GOLD, sb).lerp(this.themeColor, tk);
    this.neonLights[1].color.copy(C_MAGENTA).lerp(C_GOLD, sb).lerp(this.themeColor, tk);
    const phase = Math.floor(t * (2.5 + 5 * sb)) % 2;
    this._c.setRGB(1, 0.86, 0.55).lerp(C_GOLD, sb);
    this.bulbMats[0].color.copy(this._c).multiplyScalar(phase ? 1 : 0.18);
    this.bulbMats[1].color.copy(this._c).multiplyScalar(phase ? 0.18 : 1);
    M.hazard.color.setRGB(0.55 + 0.45 * (0.5 + 0.5 * Math.sin(t * 4)), 0.12, 0.08);

    this.screen.update(dt, wheel);
    if (this.tower) this.tower.update(dt, wheel);
    if (this.ext && this.ext.update) this.ext.update(dt, wheel);
    if (this.finale) this.finale.update(dt, wheel);
    this._syncCoins();
    this._updateSparks(dt);
    this.controls.update();
    this._render(dt);
  }

  // ---------- 熄灯：全场压暗，只留聚光的物体 ----------
  //
  // view.setSpotlight(amount, focus)
  //   amount  0 ~ 1：压暗的程度（0 = 正常，1 = 几乎全黑）。画面里平滑过渡，可以每帧调
  //   focus   Object3D 的数组：不被压暗的东西（连同子物体），比如抽奖装置、终极老虎机、金库
  // 做法：先照常画整个场景 → 盖一层半透明的黑 → 只把聚光的物体再画一遍（深度测试沿用第一遍的深度缓冲，
  // 所以挡在它们前面的东西照样挡着）。不用一盏一盏去关灯，第三到五关自己画的灯泡、灯带、发光的牌子一起暗下去。
  // 火花永远在聚光层上（亮的）。
  setSpotlight(amount, focus = null) {
    this.spot.target = Math.max(0, Math.min(1, amount || 0));
    if (focus) this._setFocus(focus);
  }

  _buildSpotlight() {
    this.spot = { target: 0, amount: 0, focus: [] };
    this.sparks.layers.enable(FOCUS_LAYER);
    const quad = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0, depthTest: false, depthWrite: false, toneMapped: false }),
    );
    quad.frustumCulled = false;
    this._veil = { scene: new THREE.Scene(), camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), mat: quad.material };
    this._veil.scene.add(quad);
    this._lightT = 0;
  }

  _setFocus(list) {
    const old = this.spot.focus;
    const same = old.length === list.length && old.every((o, i) => o === list[i]);
    if (same) return;
    for (const o of old) if (!list.includes(o)) o.traverse((c) => c.layers.disable(FOCUS_LAYER));
    for (const o of list) o.traverse((c) => c.layers.enable(FOCUS_LAYER));
    this.spot.focus = list.slice();
  }

  _render(dt) {
    const sp = this.spot;
    sp.amount += (sp.target - sp.amount) * Math.min(1, dt * 3.2);
    if (sp.amount < 0.005 && sp.target === 0) sp.amount = 0;
    const r = this.renderer;
    const cam = this.camera;
    if (sp.amount <= 0) {
      r.render(this.scene, cam);
      return;
    }
    // 灯光也要在聚光层上，第三遍画的时候才照得亮（后加的灯每秒补一次）
    this._lightT -= dt;
    if (this._lightT <= 0) {
      this._lightT = 1;
      this.scene.traverse((o) => {
        if (o.isLight) o.layers.enable(FOCUS_LAYER);
      });
    }
    r.render(this.scene, cam);
    const auto = r.autoClear;
    const shadowAuto = r.shadowMap.autoUpdate;
    r.autoClear = false;
    this._veil.mat.opacity = 0.86 * sp.amount;
    r.render(this._veil.scene, this._veil.camera);
    cam.layers.set(FOCUS_LAYER);
    r.shadowMap.autoUpdate = false;
    r.render(this.scene, cam);
    r.shadowMap.autoUpdate = shadowAuto;
    cam.layers.set(0);
    r.autoClear = auto;
  }

  // 世界坐标 → 屏幕像素
  project(x, y, z) {
    const v = this._p.set(x, y, z).project(this.camera);
    return {
      x: (v.x * 0.5 + 0.5) * this.canvas.clientWidth,
      y: (-v.y * 0.5 + 0.5) * this.canvas.clientHeight,
    };
  }

  // 重新取景：把整台机器（招牌顶 ~ 出币槽前沿，有转盘塔的话连塔一起）放进画面里没被界面挡住的区域。
  // 机器不一定左右对称（塔在左边），所以水平方向也按参考点的实际范围居中。
  // insets 是四边被 HUD / 按钮占掉的像素数。返回机器顶部左右两端的屏幕 x，方便外面判断有没有压到 HUD
  frame(insets = {}) {
    const w = this.canvas.clientWidth || 1;
    const h = this.canvas.clientHeight || 1;
    const pad = 10;
    const top = (insets.top || 0) + pad;
    const bottom = (insets.bottom || 0) + pad;
    const side = pad;
    // 安全区（NDC）
    const x1 = 1 - (2 * side) / w;
    const yT = 1 - (2 * top) / h;
    const yB = -1 + (2 * bottom) / h;

    const cam = this.camera;
    const tan = Math.tan(THREE.MathUtils.degToRad(cam.fov / 2));
    const pitch = THREE.MathUtils.degToRad(this.pitch);
    // 相机在目标点的 yaw 方位、仰角 pitch 处。dir 指向相机，up / right 是画面的上 / 右
    const sy = Math.sin(this.yaw);
    const cy = Math.cos(this.yaw);
    const dir = new THREE.Vector3(Math.cos(pitch) * sy, Math.sin(pitch), Math.cos(pitch) * cy);
    const up = new THREE.Vector3(-Math.sin(pitch) * sy, Math.cos(pitch), -Math.sin(pitch) * cy);
    const right = new THREE.Vector3(cy, 0, -sy);
    const target = this.controls.target.set(0, 6.4, 0.5);
    const v = new THREE.Vector3();
    let dist = 45;
    // 透视下「缩放」和「平移」不是线性的，迭代几次就收敛
    for (let it = 0; it < 10; it++) {
      cam.position.copy(target).addScaledVector(dir, dist);
      cam.lookAt(target);
      cam.updateMatrixWorld();
      let xa = Infinity;
      let xb = -Infinity;
      let y0 = Infinity;
      let y1 = -Infinity;
      for (const p of this.framePoints) {
        v.copy(p).project(cam);
        xa = Math.min(xa, v.x);
        xb = Math.max(xb, v.x);
        y0 = Math.min(y0, v.y);
        y1 = Math.max(y1, v.y);
      }
      const k = Math.max((xb - xa) / (2 * x1), (y1 - y0) / (yT - yB));
      const dy = (y0 + y1) / 2 / k - (yT + yB) / 2; // 需要把画面内容往下挪多少（NDC）
      const dx = (xa + xb) / 2 / k; // 需要把画面内容往左挪多少
      dist *= k;
      target.addScaledVector(up, dy * dist * tan);
      target.addScaledVector(right, dx * dist * tan * cam.aspect);
    }
    cam.position.copy(target).addScaledVector(dir, dist);
    this.controls.minDistance = dist * 0.45;
    this.controls.maxDistance = dist * 1.5;
    this.controls.update();
    cam.updateMatrixWorld();

    // 机器在画面上的范围（所有参考点的包围框）
    let left = Infinity;
    let rightPx = -Infinity;
    let topPx = Infinity;
    for (const p of this.framePoints) {
      const q = this.project(p.x, p.y, p.z);
      left = Math.min(left, q.x);
      rightPx = Math.max(rightPx, q.x);
      topPx = Math.min(topPx, q.y);
    }
    return { left, right: rightPx, top: topPx };
  }

  // 画质：dpr 是渲染分辨率倍数的上限，shadows 是实时阴影开关（见 perf.js）
  setQuality({ dpr = 2, shadows = true }) {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, dpr));
    const changed = this.keyLight && this.keyLight.castShadow !== shadows;
    if (this.keyLight) this.keyLight.castShadow = shadows;
    this.resize();
    // 开关阴影会让所有材质换一套着色器：已经预热过的话（游戏中途在设置里换画质）再预热一遍
    if (changed && this._warmed) this.prewarm();
  }

  // ---------- 着色器预热 ----------
  //
  // 载入完成后调一次（main.js，在设好画质之后）：把平时藏着的东西（金库大奖的老虎机、超级阶段 / 特殊状态才出现的
  // 机关、灯……）临时全部显示出来，按「藏着的灯一盏一盏打开」的每一种灯数各编译一遍着色器，再整场真画一帧
  // （编译阴影的深度材质、上传贴图），最后恢复原样。three 的着色器程序按「材质 × 灯的数量 × 阴影」区分，
  // 第一次遇到某种组合时才编译，编译一次要几十到几百毫秒，这就是玩到一半第一次出现某种东西时卡一下的原因。
  // 返回 { ms, programs }（新编译了几个程序）
  prewarm() {
    const r = this.renderer;
    const scene = this.scene;
    const cam = this.camera;
    const t0 = performance.now();
    const p0 = r.info.programs ? r.info.programs.length : 0;
    // 平时真正起作用的灯（自己和所有祖先都可见）
    const liveLights = new Set();
    scene.traverseVisible((o) => {
      if (o.isLight) liveLights.add(o);
    });
    const shown = []; // 临时显示的物体
    const lightsOff = []; // 平时不起作用、先关掉再一盏一盏打开的灯
    const culled = [];
    scene.traverse((o) => {
      if (o.isLight) {
        if (!liveLights.has(o)) {
          lightsOff.push([o, o.visible]);
          o.visible = false;
        }
        // 熄灯的聚光那一遍只用图层 1 上的灯（_render 里每秒补一次）；提前补上，第一次熄灯时不用换灯数
        o.layers.enable(FOCUS_LAYER);
        return;
      }
      if (!o.visible) {
        shown.push(o);
        o.visible = true;
      }
      if (o.isMesh || o.isPoints || o.isLine || o.isSprite) {
        if (o.frustumCulled) {
          culled.push(o);
          o.frustumCulled = false;
        }
      }
    });
    // 藏着的灯按「是被哪个藏着的祖先藏起来的」分组（同一个组里的灯总是一起出现，比如老虎机身上的几盏），
    // 一组一组累加着打开，每多一组编译一遍
    const groups = new Map();
    for (const [l, v] of lightsOff) {
      let key = v ? null : l;
      for (let p = l.parent; p; p = p.parent) if (shown.includes(p)) key = p;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(l);
    }
    try {
      // 每种灯数都整场真画一帧（不只是 compile）：阴影那一遍的深度材质也按灯数区分，贴图也顺便上传了
      // compile() 另外再过一遍：它不管视锥、不管实例数是不是 0，画不出来的东西也编
      r.compile(scene, cam);
      r.render(scene, cam);
      for (const list of groups.values()) {
        for (const l of list) l.visible = true;
        r.compile(scene, cam);
        r.render(scene, cam);
      }
      // 再画一遍聚光那一层和压暗的黑幕
      const auto = r.autoClear;
      r.autoClear = false;
      r.compile(this._veil.scene, this._veil.camera);
      r.render(this._veil.scene, this._veil.camera);
      cam.layers.set(FOCUS_LAYER);
      r.render(scene, cam);
      cam.layers.set(0);
      r.autoClear = auto;
    } finally {
      cam.layers.set(0);
      for (const o of shown) o.visible = false;
      for (const [l, v] of lightsOff) l.visible = v;
      for (const o of culled) o.frustumCulled = true;
    }
    // 恢复后的样子再编译一遍（平时的灯数），并把画面画回正常的样子
    r.compile(scene, cam);
    r.render(scene, cam);
    // compile() 只是把着色器交给驱动（在后台并行编译），第一次真用到时才等它链接完，那一下照样会卡，
    // 而且后台编译期间每一帧都会被拖慢。这里把所有程序的链接结果都取一遍：在加载期间等完，而不是玩到一半
    if (r.info.programs) {
      for (const p of r.info.programs) {
        try {
          p.getUniforms();
          p.getAttributes();
        } catch {
          // 取不到就算了（不影响画面，只是可能晚一点卡一下）
        }
      }
    }
    this._warmed = true;
    const res = { ms: Math.round(performance.now() - t0), programs: (r.info.programs ? r.info.programs.length : 0) - p0 };
    this.warmInfo = res;
    return res;
  }

  resize() {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
}
