// 转盘塔（第二关机器左边那座两层的实体转盘）的画面。只读 sim.roulette 的状态，不参与物理。
// 几何全部来自 roulette.layout（和物理共用同一份，见 roulette.js 的 buildRouletteLayout）。
//
// 对外接口（view.js / main.js 只用这几个）：
//   new TowerView({ scene, roulette, cfg, wheelCfg, mats })
//   update(dt, rules)        每帧：同步两层盘的转角和所有球的位置；rules 是规则对象（读 theme / superBlend）
//   flash(tier, index)       第 tier 层第 index 个洞出结果了，高亮约 1.2 秒（跟着盘转）；通洞和头奖更隆重
//   framePoints              THREE.Vector3[]，塔的外轮廓上的几个点，给相机取景用
//   shadowBounds             { x0, x1 } 塔在 x 方向上的范围，给主光源的阴影相机用
//
// 塔的外观，从下到上：
//   底座      八角柱机柜，和主机的下半截机身并排落地；正面一块铭牌（名字 + 颜色图例）
//   四根立柱  从底座台面一直到塔顶的顶圈，两层盘都用支臂挂在立柱上
//   每层盘    碗（不转）+ 盘（转，带洞，洞壁是发光的套筒）+ 轴帽 + 玻璃直壁和盖板 + 亚克力漏斗
//             盘沿下面有一圈「奖牌环」跟着盘一起转：每个洞正对着的那一格写着它的奖励，默认视角下看的就是它
//   下行管    第一层漏斗 → 第二层盘沿的透明螺旋管；漏斗口有个分球器（没进通洞的球在这里回收）
//   进球管    绕着中心立柱的透明螺旋管，闸门处有一圈信号灯和一根插销
//   塔顶      储球斗（玻璃筒里堆着钢珠）+ 一根弯管接到进球管的起点
//
// 碗里面（球能到的地方）只画和物理一致的东西。唯一的例外：两段螺旋管钻进玻璃盖板之后没有管壁，
// 只画了两根细导轨托着球滑到盘沿（见 UNDER_LID_RAILS），否则球会像是悬空飘下来的。
//
// 性能：不动的零件按材质合并，整座塔约 30 个 draw call；贴图只画一次（towerTextures.js）。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { prizeStyle, discTexture, bandTexture, plateTexture, ballTexture, wedgeTexture } from './towerTextures.js';

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;
const MAX_BALLS = 32;
const UP = new THREE.Vector3(0, 1, 0);
const AXIS_Z = new THREE.Vector3(0, 0, 1);

const WAIST_Y = -3.5; // 主机下半截机身的顶面（layout.js 的 SHELL_BOTTOM）
const FLOOR_Y = -14.5; // 主机机身的底（view.js 里机身往下拉伸 11）
const COLUMN_ANGLES = [35 * DEG, 145 * DEG, 215 * DEG, 325 * DEG]; // 立柱的方位（π/2 = 正对玩家）
const UNDER_LID_RAILS = true; // 螺旋管钻进盖板之后的那一小段：画两根细导轨
const SLOTS = 2; // 每层盘同时最多几个洞在高亮

const C_GOLD_HOT = new THREE.Color(0xffc23a);
const C_GATE_IDLE = new THREE.Color(0.45, 0.3, 0.08);
const C_GATE_WAIT = new THREE.Color(1.0, 0.16, 0.1);
const C_GATE_OPEN = new THREE.Color(0.35, 1.0, 0.5);

// ---------- 小工具 ----------

// 透明的管子 / 玻璃：正对着看几乎全透，越斜越亮（圆管和圆筒的轮廓自然就出来了）
function glassMaterial(color, a0, a1, power) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uA0: { value: a0 },
      uA1: { value: a1 },
      uPow: { value: power },
    },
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
    forceSinglePass: true, // 双面透明默认要画两遍，这里一遍就够
  });
}

function merge(list) {
  return mergeGeometries(
    list.map((g) => (g.index ? g.toNonIndexed() : g)),
    false,
  );
}

// 拆开顶点重算法线：棱柱的每个面是平的
function flat(g) {
  const out = g.index ? g.toNonIndexed() : g;
  out.computeVertexNormals();
  return out;
}

// 剖面线 [[半径, 高度], ...] 绕竖直轴转一圈。实心件的剖面按「外侧朝上走」的顺序给，朝外的那一面才是正面
function lathe(profile, segs = 64) {
  return new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    segs,
  );
}

function cyl(rTop, rBottom, y0, y1, segs = 24, open = false) {
  const g = new THREE.CylinderGeometry(rTop, rBottom, y1 - y0, segs, 1, open);
  g.translate(0, (y0 + y1) / 2, 0);
  return g;
}

// 八角柱（一个平面正对玩家）。apothem 是中心到平面的距离
function oct(apothem, y0, y1, open = false) {
  const g = new THREE.CylinderGeometry(apothem / Math.cos(Math.PI / 8), apothem / Math.cos(Math.PI / 8), y1 - y0, 8, 1, open);
  g.rotateY(Math.PI / 8);
  g.translate(0, (y0 + y1) / 2, 0);
  return flat(g);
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

function ball(r, x, y, z, w = 16, h = 12) {
  const g = new THREE.SphereGeometry(r, w, h);
  g.translate(x, y, z);
  return g;
}

function tube(points, r, radial = 10, tubular = points.length * 2) {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), tubular, r, radial, false);
}

// 方位角 a、半径 r、高度 y 处的点（塔的局部坐标）
function polar(r, a, y) {
  return new THREE.Vector3(r * Math.cos(a), y, r * Math.sin(a));
}

export class TowerView {
  constructor({ scene, roulette, cfg, wheelCfg, mats }) {
    this.scene = scene;
    this.roulette = roulette;
    this.cfg = cfg;
    this.wheelCfg = wheelCfg;
    this.mats = mats;
    this.time = 0;
    const L = (this.L = roulette.layout);
    const { x: cx, z: cz } = L.center;

    // 整座塔放在一个组里，组的原点在塔轴上：下面所有零件都用「塔的局部坐标」（x / z 相对塔轴，y 是世界高度）
    this.group = new THREE.Group();
    this.group.position.set(cx, 0, cz);
    scene.add(this.group);
    // cfg.roulette.theme === 'water'（第二关水上乐园）：两层盘画成两层漩涡池（碧蓝的池底 + 转着的漩涡纹），
    // 螺旋管画成半透明的彩色滑梯管。只换外观，物理和落洞完全不变
    this.water = cfg.roulette && cfg.roulette.theme === 'water';
    this.whirls = [];

    // 关键尺寸
    this.tubeR = L.ballR + 0.06; // 透明管的半径（比球略大）
    this.colR = L.outerR + 0.45; // 立柱到塔轴的距离（要绕开最大的那层盘）
    this.deckY = L.bottomY - 0.3; // 底座台面
    this.crownY = L.feed.points[0].y + 0.5; // 立柱顶上的顶圈
    this.apothem = this.colR + 0.1; // 底座八角柱的内切圆半径

    // 自己的灯带材质：第 i 层盘的灯圈。颜色每帧跟着主机的灯带走，再叠上闪光和「超级」的金色
    this.glow = [0, 1].map(() => new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
    this.kick = [0, 0]; // 出结果时灯圈猛亮一下，再慢慢落回去
    this.passT = 0; // 球进了通洞之后的那两秒：第二层提前亮起来
    this.superGlow = 0;

    // 不动的零件先按材质攒起来，最后每种材质合并成一个网格
    this.parts = { dark: [], shell: [], wall: [], chrome: [], gold: [], ledL: [], ledR: [], glow0: [], glow1: [], glass: [], edge: [], funnel: [], tube: [] };

    this._tmp = { x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0 };
    this._m4 = new THREE.Matrix4();
    this._p = new THREE.Vector3();
    this._q = new THREE.Quaternion();
    this._s = new THREE.Vector3(1, 1, 1);
    this._axis = new THREE.Vector3();
    this._c = new THREE.Color();

    this._buildCabinet();
    this._buildFrame();
    this._buildTiers();
    this._buildFeed();
    this._buildChute();
    this._buildTop();
    this._finishStatic();
    this._buildBalls();
    this._buildLights();

    // 取景：塔顶、左侧、底座的左前角。最低只到 y = -2.5（和主机一样，再低会把整台机器缩小）
    const A = this.apothem + 0.15;
    const top = this.topY + 0.15;
    this.framePoints = [
      new THREE.Vector3(cx - 1.1, top, cz),
      new THREE.Vector3(cx + 1.1, top, cz),
      new THREE.Vector3(cx - this.colR - 0.15, this.crownY + 0.15, cz),
      new THREE.Vector3(cx - A, this.deckY, cz - 1.2),
      new THREE.Vector3(cx - A, this.deckY, cz + 1.2),
      new THREE.Vector3(cx - A, -2.5, cz + 1.2),
      new THREE.Vector3(cx - 1.2, -2.5, cz + A),
    ];
    this.shadowBounds = { x0: cx - A, x1: cx + A };
  }

  // 路径上弧长 s 处的点（塔的局部坐标）；切向留在 this._tmp.tx / ty / tz 里
  _pathPoint(path, s, out = new THREE.Vector3()) {
    path.at(s, this._tmp);
    return out.set(this._tmp.x - this.L.center.x, this._tmp.y, this._tmp.z - this.L.center.z);
  }

  _pathTangent(path, s) {
    path.at(s, this._tmp);
    return new THREE.Vector3(this._tmp.tx, this._tmp.ty, this._tmp.tz).normalize();
  }

  // 路径（一路往下）降到高度 y 时的弧长
  _pathAtY(path, y) {
    let lo = 0;
    let hi = path.len;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      path.at(mid, this._tmp);
      if (this._tmp.y > y) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  }

  // ---------- 底座 ----------

  _buildCabinet() {
    const P = this.parts;
    const A = this.apothem;
    const deck = this.deckY;

    // 下半截和主机的机身一样是哑光黑，上半截是喷塑金属，台面是一块略微外挑的板
    P.dark.push(oct(A, FLOOR_Y, WAIST_Y));
    P.shell.push(oct(A, WAIST_Y, deck - 0.2));
    P.wall.push(oct(A + 0.12, deck - 0.2, deck));
    P.wall.push(oct(A + 0.08, WAIST_Y - 0.18, WAIST_Y + 0.06));
    // 和主机之间的连接段（主机左侧外壳在 x = -5.5）
    {
      const g = new THREE.BoxGeometry(0.8, deck - 1.0 - FLOOR_Y, 2.6);
      g.translate(A + 0.2, (deck - 1.0 + FLOOR_Y) / 2, 0);
      P.dark.push(g);
    }

    // 霓虹灯带：台面下沿一圈、腰线一圈、正面两条棱上各一根竖条
    P.ledL.push(oct(A + 0.05, deck - 0.34, deck - 0.26, true));
    P.ledR.push(oct(A + 0.11, WAIST_Y + 0.08, WAIST_Y + 0.14, true));
    const RO = A / Math.cos(Math.PI / 8);
    [
      [90 + 22.5, 'ledL'],
      [90 - 22.5, 'ledR'],
    ].forEach(([deg, key]) => {
      const p = polar(RO + 0.01, deg * DEG, (deck - 0.5 + WAIST_Y + 0.3) / 2);
      const g = new THREE.BoxGeometry(0.1, deck - 0.5 - (WAIST_Y + 0.3), 0.1);
      g.rotateY(-deg * DEG);
      g.translate(p.x, p.y, p.z);
      P[key].push(g);
    });

    // 正面的铭牌
    {
      const map = plateTexture(this.water);
      const mat = new THREE.MeshStandardMaterial({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.85, roughness: 0.5, metalness: 0.2 });
      const w = 2 * A * Math.tan(Math.PI / 8) - 0.34;
      const h = Math.min(w * 1.25, deck - 0.7 - (WAIST_Y + 0.4));
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
      m.position.set(0, deck - 0.62 - h / 2, A + 0.012);
      this.group.add(m);
      this.plate = m;
    }

    // 台面上：回收口（第二层漏斗的落球管插在里面，球掉进去就看不见了）+ 一圈灯
    const cupTop = this.L.tiers[this.L.tiers.length - 1].funnelBottomY + 0.34;
    P.chrome.push(lathe([[0.52, deck], [0.52, cupTop - 0.04], [0.48, cupTop], [0.41, cupTop], [0.41, deck + 0.02]], 32));
    P.wall.push(cyl(0.78, 0.86, deck, deck + 0.1, 32));
    P.glow1.push(ring(1.15, 0.04, new THREE.Vector3(0, deck + 0.03, 0)));
  }

  // ---------- 立柱和顶圈 ----------

  _buildFrame() {
    const P = this.parts;
    const R = this.colR;
    const deck = this.deckY;
    const top = this.crownY;
    for (const a of COLUMN_ANGLES) {
      const p = polar(R, a, 0);
      P.chrome.push(cyl(0.085, 0.085, deck, top, 12).translate(p.x, 0, p.z));
      P.wall.push(cyl(0.16, 0.22, deck, deck + 0.28, 14).translate(p.x, 0, p.z));
      P.gold.push(ball(0.15, p.x, top + 0.1, p.z));
    }
    // 顶圈 + 上面一圈灯；半腰再箍一圈细的
    P.wall.push(ring(R, 0.075, new THREE.Vector3(0, top, 0), UP, 64));
    P.ledL.push(ring(R, 0.03, new THREE.Vector3(0, top + 0.1, 0), UP, 64, 6));
    const midY = (this.L.tiers[0].wallTopY + top) / 2;
    P.chrome.push(ring(R, 0.035, new THREE.Vector3(0, midY, 0), UP, 64, 6));
  }

  // ---------- 两层盘 ----------

  _buildTiers() {
    const L = this.L;
    const P = this.parts;
    const wedge = wedgeTexture(16);
    this.tiers = [];
    L.tiers.forEach((t, i) => {
      const items = (i === 0 ? this.wheelCfg.normal : this.wheelCfg.super) || [];
      const styles = t.holes.map((_, k) => prizeStyle(items[k]));
      const h0 = t.y + t.height(t.bowlR0);
      const Rc = t.rimR + 0.12; // 座圈的外半径

      // 碗：固定的斜面（直壁那一段是玻璃，下面单独画）
      const bowlMat = new THREE.MeshStandardMaterial({
        map: wedge,
        color: this.water ? (i === 0 ? 0x2ec4e6 : 0x3a8cf0) : i === 0 ? 0x3d4a6a : 0x54398a,
        roughness: this.water ? 0.15 : 0.3,
        metalness: this.water ? 0.3 : 0.85,
        emissive: this.water ? 0x0a5a80 : 0x000000,
        emissiveIntensity: this.water ? 0.6 : 1,
        side: THREE.DoubleSide,
      });
      const bowl = new THREE.Mesh(lathe([[t.bowlR0, h0], [t.rimR, t.rimY]]), bowlMat);
      bowl.receiveShadow = true;
      this.group.add(bowl);
      if (this.water) {
        // 漩涡：贴着碗面（高 0.012，球滚过去看起来是在水面上）转着的一圈白色螺旋水纹，加色混合
        const sw = new THREE.Mesh(lathe([[t.bowlR0 + 0.02, h0 + 0.012], [t.rimR - 0.01, t.rimY + 0.012]]), this._whirlMat());
        sw.renderOrder = 3;
        sw.userData.speed = i === 0 ? -1.4 : 1.1;
        this.group.add(sw);
        this.whirls.push(sw);
      }

      // 座圈：包住碗沿的一圈黑色金属，底面往里收成一个浅锥（薄，不挡下面的漏斗）
      P.wall.push(
        lathe([
          [t.bowlR0 + 0.04, h0 - 0.01],
          [t.bowlR0 + 0.04, t.y - 0.14],
          [t.bowlR0 + 0.3, t.y - 0.14],
          [Rc - 0.08, t.rimY - 0.24],
          [Rc, t.rimY - 0.24],
          [Rc, t.rimY + 0.06],
          [t.rimR + 0.025, t.rimY + 0.06],
          [t.rimR + 0.025, t.rimY - 0.01],
        ]),
      );
      // 挂到立柱上的支臂
      for (const a of COLUMN_ANGLES) {
        const len = this.colR - (Rc - 0.04);
        const g = new THREE.BoxGeometry(len, 0.13, 0.16);
        g.rotateY(-a);
        const p = polar((this.colR + Rc - 0.04) / 2, a, t.rimY - 0.09);
        g.translate(p.x, p.y, p.z);
        P.wall.push(g);
        P.chrome.push(cyl(0.13, 0.13, t.rimY - 0.2, t.rimY + 0.02, 12).translate(Math.cos(a) * this.colR, 0, Math.sin(a) * this.colR));
      }
      // 座圈顶上的灯圈
      P['glow' + i].push(ring(Rc - 0.05, 0.036, new THREE.Vector3(0, t.rimY + 0.08, 0), UP, 72));

      // 玻璃直壁 + 盖板，盖板外沿一圈亮边
      P.glass.push(cyl(t.rimR + 0.012, t.rimR + 0.012, t.rimY + 0.06, t.wallTopY, 64, true));
      P.glass.push(cyl(Rc - 0.02, Rc - 0.02, t.wallTopY, t.wallTopY + 0.05, 64));
      P.edge.push(ring(Rc - 0.02, 0.018, new THREE.Vector3(0, t.wallTopY + 0.03, 0), UP, 72, 6));
      P.edge.push(ring(t.rimR + 0.012, 0.012, new THREE.Vector3(0, t.rimY + 0.075, 0), UP, 72, 6));

      // 漏斗：透明亚克力，看得见球掉下去
      P.funnel.push(lathe(t.funnelProfile));

      // ---- 会转的部分 ----
      const disc = new THREE.Group();
      disc.position.set(0, t.y, 0);
      this.group.add(disc);

      const map = discTexture(t, items);
      const discMat = new THREE.MeshStandardMaterial({
        map,
        emissive: 0xffffff,
        emissiveMap: map,
        emissiveIntensity: 0.22,
        roughness: 0.42,
        metalness: 0.35,
        side: THREE.DoubleSide,
      });
      const discMesh = new THREE.Mesh(this._discGeometry(t), discMat);
      discMesh.receiveShadow = true;
      disc.add(discMesh);

      // 奖牌环：盘沿下面跟着盘转的一圈半透明灯牌
      const bandH = 0.56;
      const band = { r: Rc + 0.03, y1: t.rimY - 0.27 - t.y, y0: t.rimY - 0.27 - bandH - t.y };
      const bandMat = new THREE.MeshBasicMaterial({
        map: bandTexture(items.slice(0, t.holes.length), (TAU * band.r) / bandH),
        transparent: true,
        depthWrite: false,
        toneMapped: false,
      });
      const bandMesh = new THREE.Mesh(this._bandGeometry(band, t.holes.length), bandMat);
      bandMesh.renderOrder = 3;
      disc.add(bandMesh);

      // 高亮：几个可以复用的「光柱 + 洞口光环 + 奖牌环那一格」，出结果时摆到对应的洞上
      const flashGeo = this._flashGeometry(t, band);
      const makeFlash = () => {
        const mat = new THREE.MeshBasicMaterial({
          color: 0x000000,
          vertexColors: true,
          transparent: true,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
          side: THREE.DoubleSide,
        });
        const mesh = new THREE.Mesh(flashGeo, mat);
        mesh.renderOrder = 7;
        mesh.visible = false;
        disc.add(mesh);
        return { mesh, mat, life: 0, max: 1, big: false, color: new THREE.Color() };
      };
      const slots = [];
      for (let k = 0; k < SLOTS; k++) slots.push(makeFlash());
      // 常亮的信标：通洞和头奖洞上一直有一道淡淡的光柱在呼吸
      const beacons = [];
      styles.forEach((st, k) => {
        if (st.kind !== 'pass' && st.kind !== 'jackpot') return;
        const b = makeFlash();
        b.mesh.rotation.y = -t.holes[k].angle;
        b.mesh.visible = true;
        b.color.set(st.color);
        b.phase = k;
        beacons.push(b);
      });

      this.tiers.push({ t, disc, discMat, bowlMat, bandMat, styles, slots, beacons, bowlColor: bowlMat.color.clone() });
    });
  }

  // 盘：物理那张带洞的网格 + 每个洞往下的一圈套筒 + 轴帽，贴图是俯视投影（towerTextures.js 的 discTexture）
  _discGeometry(t) {
    const R = t.band.r1;
    const planarUV = (g) => {
      const pos = g.attributes.position;
      const uv = new Float32Array(pos.count * 2);
      for (let i = 0; i < pos.count; i++) {
        uv[i * 2] = 0.5 + pos.getX(i) / (2 * R);
        uv[i * 2 + 1] = 0.5 - pos.getZ(i) / (2 * R);
      }
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      return g;
    };

    const top = new THREE.BufferGeometry();
    top.setAttribute('position', new THREE.Float32BufferAttribute(t.disc.vertices, 3));
    top.setIndex(t.disc.indices);
    top.computeVertexNormals();
    planarUV(top);

    // 套筒：洞壁往下 0.22 的一圈，颜色取洞口亮边的颜色
    const SEG = 28;
    const depth = 0.22;
    const pos = [];
    const nor = [];
    const uv = [];
    const idx = [];
    t.holes.forEach((h) => {
      const base = pos.length / 3;
      for (let j = 0; j < SEG; j++) {
        const b = -Math.PI + ((j + 0.5) / SEG) * TAU;
        const x = h.x + t.holeR * Math.cos(b);
        const z = h.z + t.holeR * Math.sin(b);
        const ux = h.x + (t.holeR + 0.035) * Math.cos(b);
        const uz = h.z + (t.holeR + 0.035) * Math.sin(b);
        pos.push(x, t.height(Math.hypot(x, z)), z, x, -depth, z);
        nor.push(-Math.cos(b), 0, -Math.sin(b), -Math.cos(b), 0, -Math.sin(b));
        uv.push(0.5 + ux / (2 * R), 0.5 - uz / (2 * R), 0.5 + ux / (2 * R), 0.5 - uz / (2 * R));
      }
      for (let j = 0; j < SEG; j++) {
        const a0 = base + j * 2;
        const b0 = base + ((j + 1) % SEG) * 2;
        idx.push(a0, a0 + 1, b0, a0 + 1, b0 + 1, b0);
      }
    });
    const sleeve = new THREE.BufferGeometry();
    sleeve.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    sleeve.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    sleeve.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    sleeve.setIndex(idx);

    // 轴帽：和碰撞体一样的圆锥
    const hub = new THREE.ConeGeometry(t.hub.r, t.hub.h, 40, 1, true);
    hub.translate(0, t.hub.baseY + t.hub.h / 2, 0);
    planarUV(hub);

    return merge([top, sleeve, hub]);
  }

  // 奖牌环：一圈竖直的带子（盘的局部坐标）。第 k 个洞正对的那一段取贴图里第 k 格
  _bandGeometry(band, n, segs = 96) {
    const pos = [];
    const nor = [];
    const uv = [];
    const idx = [];
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * TAU;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const u = 1 - (a / TAU + 0.5 / n);
      pos.push(band.r * c, band.y0, band.r * s, band.r * c, band.y1, band.r * s);
      nor.push(c, 0, s, c, 0, s);
      uv.push(u, 0, u, 1);
    }
    for (let i = 0; i < segs; i++) {
      const a0 = i * 2;
      idx.push(a0, a0 + 1, a0 + 2, a0 + 1, a0 + 3, a0 + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    return g;
  }

  // 高亮用的几何（按 0 号洞的位置建，用的时候整体绕轴转到对应的洞）：洞里升起的光柱、洞口的光环、奖牌环上那一格。
  // 叠加混合，亮度写在顶点色里（黑 = 透明），整体的颜色和强弱靠材质颜色调
  _flashGeometry(t, band) {
    const pos = [];
    const col = [];
    const quad = (a, b, c, d, ca, cb, cc, cd) => {
      pos.push(...a, ...b, ...c, ...a, ...c, ...d);
      for (const v of [ca, cb, cc, ca, cc, cd]) col.push(v, v, v);
    };
    const SEG = 20;
    const lidY = t.wallTopY - t.y;
    // 光柱：从洞里一直到盖板下面，越往上越淡
    for (let j = 0; j < SEG; j++) {
      const b0 = (j / SEG) * TAU;
      const b1 = ((j + 1) / SEG) * TAU;
      const r = t.holeR - 0.03;
      const p = (b, y) => [t.ringR + r * Math.cos(b), y, r * Math.sin(b)];
      quad(p(b0, -0.2), p(b1, -0.2), p(b1, lidY - 0.08), p(b0, lidY - 0.08), 0.9, 0.9, 0, 0);
      // 洞口的光环（平贴在洞沿上方）
      const y = t.slope * t.holeR + 0.035;
      const q = (b, rr) => [t.ringR + rr * Math.cos(b), y, rr * Math.sin(b)];
      quad(q(b0, t.holeR - 0.02), q(b1, t.holeR - 0.02), q(b1, t.holeR + 0.1), q(b0, t.holeR + 0.1), 1, 1, 0.15, 0.15);
    }
    // 奖牌环上这个洞的那一格
    const half = Math.PI / t.holes.length;
    const ARC = 12;
    for (let i = 0; i < ARC; i++) {
      const a0 = -half + (i / ARC) * half * 2;
      const a1 = -half + ((i + 1) / ARC) * half * 2;
      const r = band.r + 0.015;
      const p = (a, y) => [r * Math.cos(a), y, r * Math.sin(a)];
      quad(p(a0, band.y0), p(a1, band.y0), p(a1, band.y1), p(a0, band.y1), 0.5, 0.5, 0.5, 0.5);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    return g;
  }

  // ---------- 进球螺旋管 ----------

  // 沿路径 s0 ~ s1 取 n + 1 个点
  _sample(path, s0, s1, n) {
    const pts = [];
    for (let i = 0; i <= n; i++) pts.push(this._pathPoint(path, s0 + ((s1 - s0) * i) / n));
    return pts;
  }

  // 管子钻进盖板之后的那一段：两根细导轨托着球
  _rails(path, s0, s1) {
    if (!UNDER_LID_RAILS || s1 - s0 < 0.3) return;
    const n = Math.max(8, Math.round((s1 - s0) * 5));
    const off = this.L.ballR + 0.024;
    const lines = [[], []];
    for (let i = 0; i <= n; i++) {
      const s = s0 + ((s1 - s0) * i) / n;
      const p = this._pathPoint(path, s);
      const T = new THREE.Vector3(this._tmp.tx, this._tmp.ty, this._tmp.tz).normalize();
      const side = new THREE.Vector3().crossVectors(T, UP).normalize();
      const down = new THREE.Vector3().crossVectors(T, side).normalize(); // 垂直于管子、朝下
      [-1, 1].forEach((sg, k) => {
        lines[k].push(
          p
            .clone()
            .addScaledVector(down, off * Math.cos(42 * DEG))
            .addScaledVector(side, sg * off * Math.sin(42 * DEG)),
        );
      });
    }
    for (const pts of lines) this.parts.chrome.push(tube(pts, 0.02, 5, n * 2));
  }

  _buildFeed() {
    const L = this.L;
    const P = this.parts;
    const path = L.feed;
    const R = this.tubeR;
    const t0 = L.tiers[0];

    // 管子画到球心降到盖板上方一点为止，再往下就在碗里了
    const sEnd = this._pathAtY(path, t0.wallTopY + 0.12);
    this.feedEnd = sEnd;
    P.tube.push(tube(this._sample(path, 0.3, sEnd, 150), R, 12, 300));
    this._rails(path, sEnd - 0.15, path.len - 0.4);
    // 管口的镀铬箍
    P.chrome.push(ring(R + 0.02, 0.035, this._pathPoint(path, sEnd), this._pathTangent(path, sEnd), 28));

    // 管身上每隔一段一道发光的环
    for (let s = 1.1; s < sEnd - 0.4; s += 0.9) {
      if (Math.abs(s - L.feedGateS - L.ballR) < 0.5) continue; // 闸门那里有自己的灯圈
      P.ledL.push(ring(R + 0.012, 0.02, this._pathPoint(path, s), this._pathTangent(path, s), 24, 6));
    }

    // 中心立柱 + 伸向管子的支臂，每根支臂末端一个卡箍
    const colY0 = t0.wallTopY + 0.05;
    const colY1 = this.crownY + 0.1;
    P.chrome.push(cyl(0.12, 0.12, colY0, colY1, 16));
    P.wall.push(cyl(0.2, 0.34, colY0, colY0 + 0.12, 24));
    P.glow0.push(ring(0.36, 0.03, new THREE.Vector3(0, colY0 + 0.02, 0), UP, 32, 6));
    for (const f of [0.14, 0.3, 0.46, 0.62, 0.78]) {
      const s = path.len * f;
      const p = this._pathPoint(path, s);
      const T = this._pathTangent(path, s);
      const radial = new THREE.Vector3(p.x, 0, p.z).normalize();
      P.chrome.push(rod(new THREE.Vector3(0, p.y, 0), p.clone().addScaledVector(radial, -R - 0.02), 0.04));
      P.chrome.push(ring(R + 0.03, 0.04, p, T, 28));
      P.wall.push(cyl(0.2, 0.2, p.y - 0.09, p.y + 0.09, 16));
    }

    // 闸门：管子上套一圈信号灯（关着且有球在等 = 红，放行 = 绿），一根插销横穿管子挡住球，放行时抽出去
    {
      const s = L.feedGateS + L.ballR + 0.07;
      const p = this._pathPoint(path, s);
      const T = this._pathTangent(path, s);
      const radial = new THREE.Vector3(p.x, 0, p.z).normalize();
      this.gateMat = new THREE.MeshBasicMaterial({ color: C_GATE_IDLE, toneMapped: false });
      const lamp = new THREE.Mesh(
        merge([
          ring(R + 0.07, 0.05, p.clone().addScaledVector(T, -0.07), T, 32),
          ring(R + 0.07, 0.05, p.clone().addScaledVector(T, 0.07), T, 32),
        ]),
        this.gateMat,
      );
      this.group.add(lamp);
      // 电磁铁的盒子（在管子外侧）
      const box = new THREE.BoxGeometry(0.62, 0.36, 0.3);
      box.rotateY(-Math.atan2(radial.z, radial.x));
      const bp = p.clone().addScaledVector(radial, R + 0.42);
      box.translate(bp.x, bp.y, bp.z);
      P.wall.push(box);
      P.gold.push(ball(0.07, bp.x, bp.y + 0.2, bp.z, 10, 8));
      // 插销
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, R * 2 + 0.16, 10), this.mats.gold);
      pin.quaternion.setFromUnitVectors(UP, radial);
      this.gate = { pin, base: p.clone(), radial, open: 0 };
      pin.position.copy(p);
      this.group.add(pin);
    }
  }

  // ---------- 下行螺旋管 ----------

  _buildChute() {
    const L = this.L;
    const P = this.parts;
    const path = L.chute;
    if (!path || L.tiers.length < 2) return;
    const R = this.tubeR;
    const t0 = L.tiers[0];
    const t1 = L.tiers[1];

    // 分球器：套在第一层落球管外面的镀铬筒。没进通洞的球在这里面消失（回收），进了通洞的从下面的管子出来
    const y1 = t0.funnelBottomY + 0.34;
    const y0 = t0.funnelBottomY - 0.32;
    P.chrome.push(lathe([[0.52, y0], [0.52, y1 - 0.04], [0.48, y1], [0.41, y1], [0.41, y0]], 32));
    P.glow1.push(ring(0.53, 0.03, new THREE.Vector3(0, y0 + 0.08, 0), UP, 32, 6));
    // 回收管：从分球器斜着接到后面的一根立柱上
    {
      const a = COLUMN_ANGLES[2];
      const from = polar(0.45, a, t0.funnelBottomY - 0.05);
      const to = polar(this.colR, a, t0.funnelBottomY - 0.75);
      P.chrome.push(rod(from, to, 0.13, 10));
      P.wall.push(cyl(0.17, 0.17, to.y - 0.2, to.y + 0.2, 12).translate(to.x, 0, to.z));
    }

    const sEnd = this._pathAtY(path, t1.wallTopY + 0.12);
    this.chuteEnd = sEnd;
    P.tube.push(tube(this._sample(path, 0.2, sEnd, 90), R, 12, 180));
    this._rails(path, sEnd - 0.15, path.len - 0.4);
    const endP = this._pathPoint(path, sEnd);
    P.chrome.push(ring(R + 0.02, 0.035, endP.clone(), this._pathTangent(path, sEnd), 28));
    for (let s = 1.0; s < sEnd - 0.3; s += 0.8) {
      P.glow1.push(ring(R + 0.012, 0.02, this._pathPoint(path, s), this._pathTangent(path, s), 24, 6));
    }

    // 支撑：管子经过哪根立柱旁边，就从那根立柱伸一根支臂过来
    const used = new Set();
    for (let s = 1.5; s <= sEnd; s += 0.1) {
      const p = this._pathPoint(path, Math.min(s, sEnd - 0.05));
      const r = Math.hypot(p.x, p.z);
      if (r < 0.9) continue;
      const a = Math.atan2(p.z, p.x);
      COLUMN_ANGLES.forEach((ca, k) => {
        if (used.has(k)) return;
        const d = Math.abs(((a - ca + Math.PI * 3) % TAU) - Math.PI);
        if (d > 0.06) return;
        used.add(k);
        const T = this._pathTangent(path, Math.min(s, sEnd - 0.05));
        const radial = new THREE.Vector3(p.x, 0, p.z).normalize();
        P.chrome.push(ring(R + 0.03, 0.04, p, T, 28));
        P.chrome.push(rod(p.clone().addScaledVector(radial, R + 0.02), polar(this.colR, ca, p.y), 0.04));
        P.wall.push(cyl(0.14, 0.14, p.y - 0.1, p.y + 0.1, 12).translate(Math.cos(ca) * this.colR, 0, Math.sin(ca) * this.colR));
      });
    }
  }

  // ---------- 塔顶：储球斗 ----------

  _buildTop() {
    const L = this.L;
    const P = this.parts;
    const br = L.ballR;
    const baseY = this.crownY + 0.1;
    const y0 = baseY + 0.2; // 玻璃筒的底
    const y1 = y0 + 1.25; // 玻璃筒的顶
    const HR = 0.95;

    // 底盘、玻璃筒、顶盖、顶上的金球
    P.wall.push(lathe([[0.2, baseY - 0.12], [0.9, baseY], [HR + 0.12, baseY + 0.04], [HR + 0.12, y0], [0.0, y0]], 40));
    P.glass.push(cyl(HR, HR, y0, y1, 40, true));
    P.edge.push(ring(HR, 0.015, new THREE.Vector3(0, y0 + 0.02, 0), UP, 48, 6));
    P.wall.push(lathe([[HR + 0.08, y1 - 0.02], [HR + 0.08, y1 + 0.1], [0.5, y1 + 0.24], [0.0, y1 + 0.24]], 40));
    P.ledL.push(ring(HR + 0.09, 0.03, new THREE.Vector3(0, y1 + 0.04, 0), UP, 48, 6));
    P.gold.push(cyl(0.05, 0.08, y1 + 0.22, y1 + 0.45, 10));
    P.gold.push(ball(0.19, 0, y1 + 0.6, 0, 20, 14));
    this.topY = y1 + 0.8;

    // 筒里堆着的钢珠（摆设）
    const ly = y0 + br;
    P.chrome.push(ball(br, 0, ly, 0));
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * TAU + 0.3;
      P.chrome.push(ball(br, 0.56 * Math.cos(a), ly, 0.56 * Math.sin(a)));
    }
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * TAU + 0.8;
      P.chrome.push(ball(br, 0.33 * Math.cos(a), ly + 0.43, 0.33 * Math.sin(a)));
    }

    // 顶圈到储球斗的四根斜撑
    for (const a of COLUMN_ANGLES) {
      P.chrome.push(rod(polar(this.colR, a, this.crownY), polar(HR + 0.05, a, baseY + 0.02), 0.05));
    }

    // 出球弯管：从储球斗底下绕出来，接到进球管的起点（球就是在这段不透明的弯管里出现的）
    {
      const path = L.feed;
      const p0 = this._pathPoint(path, 0);
      const T0 = this._pathTangent(path, 0);
      const back = (d) => {
        // 沿螺旋线往回延长 d：同样的半径，角度往回转，高度往上
        const r = Math.hypot(p0.x, p0.z);
        const hT = Math.hypot(T0.x, T0.z) || 1;
        const a0 = Math.atan2(p0.z, p0.x);
        const dirSign = Math.sign(p0.x * T0.z - p0.z * T0.x) || 1; // 绕行方向
        const a = a0 - (dirSign * d * hT) / r;
        return polar(r, a, p0.y - T0.y * d);
      };
      const pts = [
        new THREE.Vector3(back(1.5).x * 0.45, baseY - 0.02, back(1.5).z * 0.25),
        back(1.35).setY(baseY - 0.28).multiply(new THREE.Vector3(0.85, 1, 0.75)),
        back(0.7),
        p0.clone(),
        this._pathPoint(path, 0.5),
      ];
      P.wall.push(tube(pts, this.tubeR + 0.06, 12, 40));
      const pe = this._pathPoint(path, 0.5);
      P.gold.push(ring(this.tubeR + 0.07, 0.045, pe, this._pathTangent(path, 0.5), 28));
    }
  }

  // 把攒起来的零件按材质合并成网格
  _finishStatic() {
    const M = this.mats;
    const P = this.parts;
    const add = (list, mat, { cast = false, receive = false, order = 0 } = {}) => {
      if (!list.length) return null;
      const m = new THREE.Mesh(merge(list), mat);
      m.castShadow = cast;
      m.receiveShadow = receive;
      m.renderOrder = order;
      this.group.add(m);
      return m;
    };
    add(P.dark, M.dark, { receive: true });
    add(P.shell, M.shell, { receive: true });
    add(P.wall, M.wall, { cast: true, receive: true });
    add(P.chrome, M.chrome, { cast: true, receive: true });
    add(P.gold, M.gold);
    add(P.ledL, M.ledL);
    add(P.ledR, M.ledR);
    add(P.glow0, this.glow[0]);
    add(P.glow1, this.glow[1]);
    this.funnelMat = this.water ? glassMaterial(0x40e0ff, 0.18, 0.7, 1.8) : glassMaterial(0x86b4ff, 0.1, 0.6, 2.0);
    // 水上乐园：螺旋管是橙黄色的半透明滑梯管（看得见里面的钢珠）
    this.tubeMat = this.water ? glassMaterial(0xffa63a, 0.22, 0.85, 1.6) : glassMaterial(0xa9e4ff, 0.05, 0.55, 2.2);
    this.glassMat = this.water ? glassMaterial(0xa8f4ff, 0.04, 0.42, 2.6) : glassMaterial(0xd6ecff, 0.02, 0.36, 3.0);
    add(P.funnel, this.funnelMat, { order: 4 });
    add(P.tube, this.tubeMat, { order: 4 });
    add(P.glass, this.glassMat, { order: 5 });
    add(P.edge, M.glassEdge, { order: 6 });
    this.parts = null;
  }

  // ---------- 钢珠 ----------

  _buildBalls() {
    const mat = new THREE.MeshStandardMaterial({ map: ballTexture(), color: 0xffffff, roughness: 0.12, metalness: 1.0, envMapIntensity: 1.4 });
    // 直接挂在场景上：球的坐标是世界坐标
    this.balls = new THREE.InstancedMesh(new THREE.SphereGeometry(this.L.ballR, 24, 16), mat, MAX_BALLS);
    this.balls.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.balls.castShadow = true;
    this.balls.frustumCulled = false;
    this.balls.count = 0;
    this.scene.add(this.balls);
  }

  // ---------- 灯 ----------

  _buildLights() {
    const L = this.L;
    this.lights = L.tiers.slice(0, 2).map((t, i) => {
      const l = new THREE.PointLight(0xffffff, 10, 9, 1.6);
      // 挂在盖板上方偏前的位置：照亮这层盘朝玩家的那一面，也顺带照到上面的管子
      l.position.set(0.5, t.wallTopY + (i === 0 ? 1.6 : 1.1), 1.4);
      this.group.add(l);
      return l;
    });
  }

  // ---------- 对外 ----------

  // 第 tier 层第 index 个洞出结果了
  flash(tier, index) {
    const T = this.tiers[tier];
    if (!T || !(index >= 0 && index < T.t.holes.length)) return;
    const st = T.styles[index];
    const big = st.kind === 'pass' || st.kind === 'jackpot';
    // 找一个空闲的；都在用就顶掉最旧的
    let slot = T.slots[0];
    for (const s of T.slots) {
      if (s.life <= 0) {
        slot = s;
        break;
      }
      if (s.life < slot.life) slot = s;
    }
    slot.life = slot.max = big ? 1.9 : 1.25;
    slot.big = big;
    slot.color.set(st.color).lerp(this._c.set(0xffffff), 0.12);
    slot.mesh.rotation.y = -T.t.holes[index].angle;
    slot.mesh.visible = true;
    this.kick[tier] = Math.max(this.kick[tier], big ? 1.6 : 1);
    if (tier === 0 && index === T.t.pass) this.passT = 2.4; // 通洞：第二层提前亮起来迎接这个球
  }

  // 漩涡池的水纹贴图：几条螺旋臂（u 绕一圈，v 沿着碗面从里到外）
  _whirlMat() {
    if (this._wm) return this._wm;
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(256, 64);
    for (let j = 0; j < 64; j++) {
      for (let i = 0; i < 256; i++) {
        const u = i / 256;
        const v = j / 63;
        const arm = Math.pow(Math.max(0, Math.sin((u * 5 + v * 1.6) * TAU)), 10);
        const fine = 0.25 * Math.pow(Math.max(0, Math.sin((u * 13 - v * 3.1) * TAU)), 16);
        const k = Math.min(1, (arm + fine) * (0.35 + 0.65 * v));
        const o = (j * 256 + i) * 4;
        img.data[o] = 200 * k;
        img.data[o + 1] = 245 * k;
        img.data[o + 2] = 255 * k;
        img.data[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    this._wm = new THREE.MeshBasicMaterial({ map: tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, opacity: 0.8, side: THREE.DoubleSide });
    return this._wm;
  }

  update(dt, rules) {
    this.time += dt;
    const t = this.time;
    for (const w of this.whirls) w.rotation.y += dt * w.userData.speed;
    const rt = this.roulette;
    const L = this.L;
    const M = this.mats;
    const sb = (rules && rules.superBlend) || 0;

    // 盘的转角
    for (let i = 0; i < this.tiers.length; i++) this.tiers[i].disc.rotation.y = rt.discs[i].angle;

    // 钢珠。管子里的球没有刚体：按滚过的角度 spin 绕「垂直于前进方向的水平轴」转
    let n = 0;
    let gateOpen = 0;
    let gateWait = false;
    for (const b of rt.balls) {
      if (n >= MAX_BALLS) break;
      if (b.state === 'feed' || b.state === 'chute') {
        const path = b.state === 'feed' ? L.feed : L.chute;
        path.at(b.s, this._tmp);
        this._axis.set(this._tmp.tz, 0, -this._tmp.tx);
        if (this._axis.lengthSq() < 1e-8) this._axis.set(1, 0, 0);
        this._q.setFromAxisAngle(this._axis.normalize(), b.spin || 0);
        if (b.state === 'feed') {
          if (b.released && b.s < L.feedGateS + 1.4) gateOpen = 1;
          else if (!b.released && b.s > L.feedGateS - 0.05) gateWait = true;
        }
      } else {
        this._q.set(b.qx, b.qy, b.qz, b.qw);
      }
      this._m4.compose(this._p.set(b.x, b.y, b.z), this._q, this._s);
      this.balls.setMatrixAt(n++, this._m4);
    }
    this.balls.count = n;
    this.balls.instanceMatrix.needsUpdate = true;

    // 闸门
    const g = this.gate;
    g.open += (gateOpen - g.open) * Math.min(1, dt * 16);
    g.pin.position.copy(g.base).addScaledVector(g.radial, g.open * (this.tubeR * 2 + 0.1));
    if (g.open > 0.3) this.gateMat.color.copy(C_GATE_OPEN).multiplyScalar(1.3);
    else if (gateWait) this.gateMat.color.copy(C_GATE_WAIT).multiplyScalar(0.75 + 0.25 * Math.sin(t * 9));
    else this.gateMat.color.copy(C_GATE_IDLE);

    // 灯圈：跟着主机的灯带变色；第二层在「超级」时变金色并且更亮
    this.passT = Math.max(0, this.passT - dt);
    const wake = Math.min(1, this.passT / 0.4); // 通洞之后第二层提前亮
    const sg = Math.max(sb, wake * 0.85);
    this.superGlow += (sg - this.superGlow) * Math.min(1, dt * 6);
    const gold = this.superGlow;
    for (let i = 0; i < 2; i++) this.kick[i] = Math.max(0, this.kick[i] - dt * 1.6);
    const strobe = 0.5 + 0.5 * Math.sin(t * 26);
    this.glow[0].color.copy(M.ledL.color).multiplyScalar(1 + this.kick[0] * (0.6 + 0.9 * strobe));
    this.glow[1].color
      .copy(M.ledR.color)
      .lerp(C_GOLD_HOT, gold)
      .multiplyScalar(1 + 0.5 * gold * (0.8 + 0.2 * Math.sin(t * 7)) + this.kick[1] * (0.6 + 0.9 * strobe) + wake * 0.6 * strobe);

    this.lights.forEach((l, i) => {
      if (i === 0) {
        l.color.copy(M.ledL.color).lerp(this._c.set(0xffffff), 0.55);
        l.intensity = 9 + this.kick[0] * 10;
      } else {
        l.color.copy(M.ledR.color).lerp(this._c.set(0xffffff), 0.55).lerp(C_GOLD_HOT, gold * 0.8);
        l.intensity = 9 + gold * 22 + this.kick[1] * 12;
      }
    });

    // 第二层整体：碗变金、盘面和奖牌环更亮
    this.tiers.forEach((T, i) => {
      const k = i === 1 ? gold : 0;
      if (i === 1) {
        T.bowlMat.color.copy(T.bowlColor).lerp(this._c.set(0xf29a0e), k);
        T.bowlMat.emissive.setRGB(0.3 * k, 0.14 * k, 0);
      }
      T.discMat.emissiveIntensity = 0.22 + 0.18 * k + 0.25 * this.kick[i];
      const bb = 0.85 + 0.5 * k + 0.4 * this.kick[i];
      T.bandMat.color.setRGB(bb, bb, bb);

      // 高亮：前半段快闪，最后四分之一渐隐
      for (const s of T.slots) {
        if (s.life <= 0) continue;
        s.life -= dt;
        if (s.life <= 0) {
          s.mesh.visible = false;
          continue;
        }
        const u = s.life / s.max;
        const fade = Math.min(1, u / 0.25);
        const blink = u > 0.35 ? 0.6 + 0.4 * Math.sin(t * (s.big ? 34 : 24)) : 1;
        s.mat.color.copy(s.color).multiplyScalar(fade * blink * (s.big ? 1.25 : 1.0));
        s.mesh.scale.setScalar(1);
      }
      for (const b of T.beacons) {
        const hot = i === 1 ? gold : 0;
        b.mat.color.copy(b.color).multiplyScalar(0.2 + 0.12 * Math.sin(t * 3.2 + b.phase) + 0.25 * hot);
      }
    });

    // 透明管 / 漏斗在「超级」时也带一点金色
    this.funnelMat.uniforms.uColor.value.set(0x86b4ff).lerp(C_GOLD_HOT, gold * 0.5);
  }
}
