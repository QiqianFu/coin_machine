// 第五关（硬币暴雨机）的画面扩展：入口里的 view = (ctx) => createM5View(ctx)。只读 sim / sim.ext / rules 的状态。
//
// 整台机器是三联的（机身的固定部分在 cabinet.js，贴图在 art.js，造几何体的小工具在 kit.js）：
//   中间   推币机本体。这里画：推板前端带 3 个洞的斜坡（跟着推板走）、固定在左边的进币轨（共用的 CoinRailView + 进币盒 + 斜撑）
//   左翼   接币板：背板、钉子、导流斜板、前玻璃、篮子、硬币雨、板顶的计数牌
//   右翼   大奖盘：碗、带洞的转盘、盘沿下跟着转的奖牌环、玻璃罩、漏斗、储球斗和往下的进球管、球
//   灯     机身上一串串的灯泡（一个 InstancedMesh，靠改每颗的颜色做追逐）、霓虹管、两盏不投影的点光源
//
// 接到的硬币和球都是篮子就地收走的（画一小段沉进篮子的动画）；去大奖盘的球从盘上方的储球斗里出来，
// 顺着进球管一路往下滚进盘里，没有任何东西往上走。
//
// 性能：不动的零件按材质合并（Parts），整关比核心多约 65 个 draw call（含阴影那一遍；不算阴影约 48 个）；贴图只画一次，
// 计数牌只在数字变了的时候重画；灯泡只在追逐走了一格或者模式变了的时候才改颜色。
import * as THREE from 'three';
import { CoinRailView } from '../common/coinRailView.js';
import { CatchBoard } from './board.js';
import { buildCabinet, WING } from './cabinet.js';
import { Parts, glassMaterial, merge, box, cyl, lathe, rod, ring, ball, tube, quad, prism, TAU, DEG } from './kit.js';
import { buildAtlas, atlasUV, slopeTexture, discTexture, bandTexture, bowlTexture, ballTexture, signCanvas, prizeColor } from './art.js';
import { prizeLabel } from '../../prize.js';

const MAX_BOARD_COINS = 220;
const MAX_BOARD_BALLS = 12;
const MAX_SILVER = 40;
const FLASH_SLOTS = 2;
const UP = new THREE.Vector3(0, 1, 0);

const C_GOLD = new THREE.Color(0xffc23a);
const C_WHITE = new THREE.Color(0xffffff);
const C_RED = new THREE.Color(0xff3040);
const C_BLUE = new THREE.Color(0x3a8cff);
const C_GATE_IDLE = new THREE.Color(0.45, 0.3, 0.08);
const C_GATE_WAIT = new THREE.Color(1.0, 0.16, 0.1);
const C_GATE_OPEN = new THREE.Color(0.35, 1.0, 0.5);
// 灯泡的颜色：一串里挨着的几颗颜色不一样
const BULB_COLORS = [0xffd23a, 0xff3fb4, 0x35e6ff, 0x7dff6a, 0xff7a1a, 0xb98cff].map((c) => new THREE.Color(c));

export function createM5View(ctx) {
  const { scene, sim, cfg, wheelCfg, mats: M, view } = ctx;
  const ext = sim.ext;
  const g = cfg.geo;
  const bc = cfg.board;
  const ap = ext.apron.L;
  const board = ext.board;
  const disc = ext.disc;
  const DL = disc.layout;
  const T0 = DL.tiers[0];
  const prizes = wheelCfg.super || [];
  const W = bc.halfW;

  const root = new THREE.Group();
  scene.add(root);
  const lit = (color) => new THREE.MeshBasicMaterial({ color, toneMapped: false });
  const std = (o) => new THREE.MeshStandardMaterial(o);
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const tmpM = new THREE.Matrix4();
  const tmpQ = new THREE.Quaternion();
  const tmpP = new THREE.Vector3();
  const tmpS = new THREE.Vector3(1, 1, 1);
  const tmpC = new THREE.Color();
  const tmpA = new THREE.Vector3();
  const AXIS_Z = new THREE.Vector3(0, 0, 1);
  const QX90 = new THREE.Quaternion(Math.SQRT1_2, 0, 0, Math.SQRT1_2);
  const path = { x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0 };

  // 主光源的阴影范围扩到能盖住两翼（核心按第一关的宽度设的）
  if (view.keyLight) {
    const sc = view.keyLight.shadow.camera;
    sc.left = -22;
    sc.right = 22;
    sc.top = 18;
    sc.bottom = -13;
    sc.far = 60;
    sc.updateProjectionMatrix();
  }

  // ================= 材质 =================
  const pegs = CatchBoard.pegLayout(bc);
  const atlas = buildAtlas({
    board: bc,
    pegs,
    prizes,
    discY: T0.y - bc.origin.y,
    title: cfg.subtitle,
    name: cfg.name,
    level: cfg.id,
  });
  const neonL = lit(0x35e6ff); // 左翼的霓虹管：跟着硬币雨的连击闪
  const neonR = lit(0xff3fb4); // 右翼的霓虹管：盘上有球的时候变金色
  const neonGold = lit(0xffc23a);
  const mats = {
    dark: M.dark,
    shell: M.shell,
    wall: M.wall,
    chrome: M.chrome,
    gold: M.gold,
    ledL: neonL,
    ledR: neonR,
    neonGold,
    // 印刷的图案：招牌 / 铭牌是自己发光的灯箱；接币板的背板要看得出钉子和硬币投在上面的影子，自发光压低
    paintGlow: std({ map: atlas, emissive: 0xffffff, emissiveMap: atlas, emissiveIntensity: 0.72, roughness: 0.55, metalness: 0.1 }),
    paintMatte: std({ map: atlas, emissive: 0xffffff, emissiveMap: atlas, emissiveIntensity: 0.3, roughness: 0.6, metalness: 0.15 }),
    glass: glassMaterial(0xd6ecff, 0.015, 0.22, 3.0),
    tube: glassMaterial(0xa9e4ff, 0.06, 0.6, 2.2),
    funnel: glassMaterial(0x86b4ff, 0.1, 0.6, 2.0),
    edge: M.glassEdge,
  };
  const silverMat = std({ map: ballTexture(), color: 0xffffff, roughness: 0.12, metalness: 1.0, envMapIntensity: 1.5 });

  // ================= 机身 =================
  const parts = new Parts();
  const bulbs = [];
  const cab = buildCabinet({ cfg, sim, disc, parts, bulbs });
  const { ML, MR, MRi } = cab;

  // ================= 斜坡（跟着推板走） =================
  // 洞里面是一圈竖直往下的套筒 + 一块离台面 0.05 的底：以前洞里用的是一个涂黑的盒子，它的底面和台面、
  // 背面和推板前脸都是共面的，推板一动两个面的深度就来回抢，洞里看着一闪一闪。现在洞里没有任何和别的面共面的东西
  const apronGroup = new THREE.Group();
  root.add(apronGroup);
  const holeFlash = ap.holes.map(() => 0);
  let holeRings;
  {
    const slopeGeo = new THREE.BufferGeometry();
    slopeGeo.setAttribute('position', new THREE.Float32BufferAttribute(ap.mesh.vertices, 3));
    slopeGeo.setAttribute('uv', new THREE.Float32BufferAttribute(ap.mesh.uvs, 2));
    slopeGeo.setIndex(ap.mesh.indices);
    slopeGeo.computeVertexNormals();
    const slopeMap = slopeTexture({ holes: ap.holes.map((h) => h.x), halfW: ap.halfW, len: ap.slopeLen, holeR: ap.holeR });
    const slope = new THREE.Mesh(slopeGeo, std({ map: slopeMap, roughness: 0.3, metalness: 0.55, envMapIntensity: 1.1, side: THREE.DoubleSide }));
    slope.castShadow = true;
    slope.receiveShadow = true;
    apronGroup.add(slope);

    // 套筒 + 洞底（顶点色：洞口亮、往下暗）
    const SEG = 32;
    const FLOOR = 0.05;
    const pos = [];
    const nor = [];
    const col = [];
    const idx = [];
    const sc = ap.slopeLen / 2;
    for (const h of ap.holes) {
      const base = pos.length / 3;
      for (let j = 0; j < SEG; j++) {
        const b = (j / SEG) * TAU;
        const x = h.x + ap.holeR * Math.cos(b);
        const s = sc + ap.holeR * Math.sin(b);
        const y = ap.topY - s * ap.sin;
        const z = s * ap.cos;
        // 套筒的横截面是个椭圆（x 半轴 r，z 半轴 r·cos）：朝里的法线
        const nx = -Math.cos(b) * ap.cos;
        const nz = -Math.sin(b);
        const nl = Math.hypot(nx, nz);
        pos.push(x, y, z, x, FLOOR, z);
        nor.push(nx / nl, 0, nz / nl, nx / nl, 0, nz / nl);
        col.push(0.62, 0.3, 0.1, 0.03, 0.02, 0.06);
      }
      for (let j = 0; j < SEG; j++) {
        const a0 = base + j * 2;
        const b0 = base + ((j + 1) % SEG) * 2;
        idx.push(a0, b0, a0 + 1, a0 + 1, b0, b0 + 1);
      }
      // 洞底：一个扇形圆片
      const c0 = pos.length / 3;
      pos.push(h.x, FLOOR, sc * ap.cos);
      nor.push(0, 1, 0);
      col.push(0.015, 0.01, 0.03);
      for (let j = 0; j < SEG; j++) {
        const b = (j / SEG) * TAU;
        pos.push(h.x + ap.holeR * Math.cos(b), FLOOR, (sc + ap.holeR * Math.sin(b)) * ap.cos);
        nor.push(0, 1, 0);
        col.push(0.03, 0.02, 0.06);
      }
      for (let j = 0; j < SEG; j++) idx.push(c0, c0 + 1 + ((j + 1) % SEG), c0 + 1 + j);
    }
    const linerGeo = new THREE.BufferGeometry();
    linerGeo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    linerGeo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    linerGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    linerGeo.setIndex(idx);
    const liner = new THREE.Mesh(linerGeo, std({ color: 0xffffff, vertexColors: true, roughness: 0.7, metalness: 0.15, envMapIntensity: 0.4, side: THREE.DoubleSide }));
    liner.receiveShadow = true;
    apronGroup.add(liner);

    // 竖直挡板（推贴着台面那一两层硬币的那块）：镀金
    const plate = new THREE.Mesh(
      box(-ap.plate.h[0], ap.plate.h[0], ap.plate.c[1] - ap.plate.h[1], ap.plate.c[1] + ap.plate.h[1], ap.plate.c[2] - ap.plate.h[2], ap.plate.c[2] + ap.plate.h[2]),
      std({ color: 0xe0b450, roughness: 0.26, metalness: 1.0, envMapIntensity: 1.2 }),
    );
    plate.castShadow = true;
    plate.receiveShadow = true;
    apronGroup.add(plate);

    // 洞口的发光圈：一半埋在坡面里的细圆环（和坡面相交，不共面）。三个洞一个 InstancedMesh，进洞时各闪各的
    const ang = Math.atan2(ap.topY - ap.lowY, ap.depth);
    const ringGeo = new THREE.TorusGeometry(ap.holeR + 0.035, 0.03, 8, 44);
    ringGeo.rotateX(-(Math.PI / 2 - ang)); // 圆环默认法线 +z，转到坡面的法线 (0, cos, sin)
    holeRings = new THREE.InstancedMesh(ringGeo, lit(0xffffff), ap.holes.length);
    ap.holes.forEach((h, k) => {
      holeRings.setMatrixAt(k, tmpM.makeTranslation(h.x, h.y + 0.008 * Math.cos(ang), h.z + 0.008 * Math.sin(ang)));
      holeRings.setColorAt(k, tmpC.setRGB(1, 0.6, 0.15));
    });
    holeRings.frustumCulled = false;
    apronGroup.add(holeRings);
  }

  // ================= 进币轨 =================
  // 轨本身是三关共用的款式（CoinRailView），固定在左边。这里加上：上端的进币盒（坐在左侧墙顶上、背靠左立柱，
  // 硬币从它里面滚出来，盖住硬币出现的那一瞬间）和轨下面的斜撑（顶在左侧墙的内侧面上）。
  // 全部按 rail.from / to / dir 摆（由 level5.js 的 rail 段的 exit / length / pitch / yaw 换算来），改参数画面跟着变
  const rail = ext.rail;
  const railView = new CoinRailView({ scene, view, mats: M, rail, box: false }); // 进币盒自己画（见下面），共用的那个黑盒子太大
  const railGlow = lit(0xffc23a);
  {
    const R = cfg.coin.radius;
    const d = rail.dir;
    const F = rail.from;
    const xWall = -g.halfW; // 左侧墙的内侧面
    const yTop = g.sideH; // 左侧墙的墙顶
    const pylonZ = sim.layout.glassZ1; // 左立柱的正面
    const BACK = g.halfW + g.sideT + 0.3; // 机身外壳的半宽（和 cabinet.js 一致）
    // 沿轨道量 s 处的硬币中心
    const at = (s) => V(F.x + d.x * s, F.y + d.y * s, F.z + d.z * s);
    // 轨道穿过进币盒朝里那一面（x = xi）的位置
    const xi = xWall;
    const sIn = (xi - F.x) / d.x;
    const pIn = at(sIn);
    if (pIn.y - R - 0.06 < yTop) console.warn(`[第五关] 进币轨经过墙内沿时太低（硬币中心 y = ${pIn.y.toFixed(2)}，要高于 ${(yTop + R + 0.06).toFixed(2)}）：轨底会扎进墙顶`);
    if (F.x + R * Math.abs(d.x) > xi) console.warn('[第五关] 进币轨的上端伸出了进币盒（轨道太短或太陡）：硬币出现的那一瞬间会被看见');
    // 进币盒：x 从机身外沿到墙的内侧面，z 从左立柱的正面（往外偏的时候会埋进立柱里）到轨道前面，
    // 盒顶是斜的（里低外高，跟着轨道的坡），侧面看是个梯形
    const xo = Math.min(-BACK, F.x - R - 0.25);
    const zs = [F.z, pIn.z];
    const z0 = Math.min(pylonZ - 0.02, Math.min(...zs) - 0.32);
    const z1 = Math.max(...zs) + 0.34;
    const yi = pIn.y + R + 0.18; // 朝里那一面的高度：盖过轨道上的硬币
    const yo = Math.max(yi, F.y + R + 0.3); // 朝外那一面：盖过刚出现的硬币
    const outline = [
      [xo, yTop],
      [xi, yTop],
      [xi, yi],
      [xo, yo],
    ];
    parts.add('wall', prism(outline, z0, z1));
    // 朝里那一面上的出币缝（深色的口子，轨道从这里伸出来）
    parts.add('dark', box(xi - 0.02, xi + 0.012, pIn.y - R - 0.1, pIn.y + R + 0.06, pIn.z - 0.17, pIn.z + 0.17));
    // 四周的金边：正面的一圈 + 斜顶的两条棱 + 朝里那一面的竖棱
    const e = 0.045;
    parts.add('gold', rod(V(xo, yo, z1), V(xi, yi, z1), e));
    parts.add('gold', rod(V(xo, yo, z0), V(xi, yi, z0), e));
    parts.add('gold', rod(V(xi, yTop, z1), V(xi, yi, z1), e));
    parts.add('gold', rod(V(xi, yi, z0), V(xi, yi, z1), e));
    parts.add('gold', box(xo - 0.02, xi + 0.02, yTop, yTop + 0.12, z0, z1 + 0.03)); // 底座的金箍（压在墙顶上）
    // 斜顶上一块条纹板
    {
      const slope = Math.atan2(yo - yi, xi - xo);
      const len = Math.hypot(xi - xo, yo - yi);
      const strip = quad(-len / 2 + 0.08, len / 2 - 0.08, -(z1 - z0) / 2 + 0.08, (z1 - z0) / 2 - 0.08, 0, atlasUV('trim'));
      strip.rotateX(-Math.PI / 2); // 平放，朝上
      strip.rotateZ(-slope);
      strip.translate((xo + xi) / 2, (yo + yi) / 2 + 0.012, (z0 + z1) / 2);
      parts.add('paintGlow', strip);
    }
    // 盒顶的信号灯底座
    parts.add('gold', cyl(0.13, 0.17, 0, 0.2, 14).translate(xo + 0.32, yo - 0.12 + (0.32 * (yo - yi)) / (xo - xi), (z0 + z1) / 2));

    // 斜撑：两根并排的圆杆，从左侧墙的内侧面（墙顶往下一点）顶住轨道靠出口的那一段，下面托一根横销
    const sB = Math.max(sIn + 0.3, rail.len - 0.5);
    const pB = at(sB);
    const under = pB.y - R - 0.07; // 轨条底下
    const ax = rail.axis; // 硬币的轴（水平、垂直于轨道）
    const anchorY = Math.min(yTop - 0.45, under - 0.6 * Math.max(0.3, pB.x - xWall)); // 斜着往上顶，大约 30°
    for (const k of [-1, 1]) {
      const o = 0.075 * k;
      parts.add('chrome', rod(V(xWall + 0.02, anchorY, pB.z + ax.z * o), V(pB.x + ax.x * o, under - 0.03, pB.z + ax.z * o), 0.035));
    }
    parts.add('chrome', rod(V(pB.x - ax.x * 0.16, under, pB.z - ax.z * 0.16), V(pB.x + ax.x * 0.16, under, pB.z + ax.z * 0.16), 0.035));
    parts.add('gold', box(xWall - 0.02, xWall + 0.05, anchorY - 0.13, anchorY + 0.13, pB.z - 0.16, pB.z + 0.16)); // 墙上的安装座

    // 进币盒正面：底下一条彩色饰条，上面一个圆灯（每放进一枚硬币闪一下）
    parts.add('paintGlow', quad(xo + 0.06, xi - 0.06, yTop + 0.16, yTop + 0.36, z1 + 0.006, atlasUV('trim')));
    const lamp = new THREE.Mesh(new THREE.CircleGeometry(0.2, 28).translate((xo + xi) / 2, (yTop + 0.36 + Math.min(yi, yo)) / 2, z1 + 0.012), railGlow);
    root.add(lamp);
  }

  // ================= 左翼：接币板 =================
  const boardGroup = new THREE.Group();
  boardGroup.position.set(bc.origin.x, bc.origin.y, bc.origin.z);
  boardGroup.rotation.y = bc.yaw;
  root.add(boardGroup);
  const bk = bc.basket;
  const sign = signCanvas();
  let basketGroup;
  let basketGlow;
  let boardCoins;
  let boardBalls;
  let catchRing;
  {
    parts.frame(ML);
    // 背板（贴图集里的那一块）
    parts.add('paintMatte', quad(-W, W, WING.bottom, bc.height, WING.panelZ, atlasUV('boardBack')));
    // 导流斜板：镀铬的斜条，墙那头埋进边柱里
    for (const d of board.deflectors) {
      const len = Math.hypot(d.x1 - d.x0, d.y1 - d.y0);
      const geo = new THREE.BoxGeometry(len, bc.deflector.t, 0.6);
      geo.translate(0, -bc.deflector.t / 2, 0);
      geo.rotateZ(Math.atan2(d.y1 - d.y0, d.x1 - d.x0));
      geo.translate((d.x0 + d.x1) / 2, (d.y0 + d.y1) / 2, 0);
      parts.add('chrome', geo);
    }
    // 篮子走的滑杆（两头埋进边柱）+ 两个限位块
    const railY = bk.y - 1.06;
    parts.add('chrome', rod(V(-W, railY, -0.05), V(W, railY, -0.05), 0.06, 10));
    for (const s of [-1, 1]) parts.add('gold', box(s * (bk.range + bk.halfOpen + 0.32) - 0.07, s * (bk.range + bk.halfOpen + 0.32) + 0.07, railY - 0.16, railY + 0.16, -0.2, 0.1));
    parts.frame(null);

    // 钉子：金色圆钉 + 根部一圈垫片（一个几何体，实例化）
    const pegGeo = merge([
      new THREE.CylinderGeometry(bc.pegR, bc.pegR, 0.6, 12).rotateX(Math.PI / 2).translate(0, 0, -0.02),
      new THREE.CylinderGeometry(bc.pegR * 1.9, bc.pegR * 2.3, 0.05, 14).rotateX(Math.PI / 2).translate(0, 0, WING.panelZ + 0.03),
      new THREE.SphereGeometry(bc.pegR * 1.25, 10, 8).translate(0, 0, 0.28),
    ]);
    const pegMesh = new THREE.InstancedMesh(pegGeo, M.gold, pegs.length);
    pegs.forEach((p, i) => pegMesh.setMatrixAt(i, tmpM.makeTranslation(p.x, p.y, 0)));
    pegMesh.castShadow = true;
    pegMesh.frustumCulled = false;
    boardGroup.add(pegMesh);

    // 前玻璃
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(W * 2, bc.height + 0.4), M.glass);
    glass.position.set(0, bc.height / 2 - 0.2, 0.31);
    glass.renderOrder = 5;
    boardGroup.add(glass);

    // 篮子：两根镀金的筐沿（和碰撞体一致）+ 红色烤漆的兜 + 透明的前脸，底下一个滑块骑在滑杆上
    basketGroup = new THREE.Group();
    basketGroup.position.set(0, bk.y, 0);
    boardGroup.add(basketGroup);
    const metal = [];
    const rimGeo = () => new THREE.CylinderGeometry(bk.rimR * 1.35, bk.rimR * 1.35, 0.6, 14).rotateX(Math.PI / 2);
    const chromeParts = [];
    for (const s of [-1, 1]) {
      chromeParts.push(rimGeo().translate(s * bk.halfOpen, 0, 0));
      // 兜的侧板：从筐沿斜着收到底
      const x0 = s * bk.halfOpen;
      const x1 = s * 0.42;
      const len = Math.hypot(x1 - x0, 0.82);
      const side = new THREE.BoxGeometry(0.05, len, 0.56);
      side.rotateZ(Math.atan2(x1 - x0, 0.82) * -1);
      side.translate((x0 + x1) / 2, -0.41, 0);
      metal.push(side);
    }
    metal.push(box(-bk.halfOpen, bk.halfOpen, -0.84, 0, -0.3, -0.26)); // 背板
    metal.push(box(-0.45, 0.45, -0.86, -0.8, -0.28, 0.28)); // 兜底
    metal.push(box(-0.3, 0.3, -1.0, -0.86, -0.2, 0.2)); // 收币口的颈
    metal.push(box(-0.62, 0.62, -1.24, -0.98, -0.3, 0.26)); // 滑块
    // 兜是大红色的烤漆（在深色的背板前面一眼找得到），筐沿镀金
    const cup = new THREE.Mesh(merge(metal), new THREE.MeshPhysicalMaterial({ color: 0xe8182c, roughness: 0.3, metalness: 0.25, clearcoat: 1, clearcoatRoughness: 0.12, envMapIntensity: 1.2 }));
    const rims = new THREE.Mesh(merge(chromeParts), M.gold);
    cup.castShadow = rims.castShadow = true;
    basketGlow = lit(0xffb020);
    const glow = new THREE.Mesh(
      merge([box(-0.56, 0.56, -1.17, -1.06, 0.26, 0.29), box(-bk.halfOpen - 0.02, -bk.halfOpen + 0.14, -0.08, 0.08, 0.3, 0.33), box(bk.halfOpen - 0.14, bk.halfOpen + 0.02, -0.08, 0.08, 0.3, 0.33)]),
      basketGlow,
    );
    // 兜的前脸：烟色亚克力，看得见硬币沉进去
    const frontShape = new THREE.Shape();
    frontShape.moveTo(-bk.halfOpen, 0);
    frontShape.lineTo(bk.halfOpen, 0);
    frontShape.lineTo(0.42, -0.82);
    frontShape.lineTo(-0.42, -0.82);
    frontShape.closePath();
    const front = new THREE.Mesh(
      new THREE.ShapeGeometry(frontShape),
      new THREE.MeshPhysicalMaterial({ color: 0xcfe6ff, transparent: true, opacity: 0.16, roughness: 0.05, metalness: 0, depthWrite: false }),
    );
    front.position.z = 0.27;
    front.renderOrder = 4;
    basketGroup.add(cup, rims, glow, front);

    // 板上的硬币（用核心硬币的几何和材质）和球。多出来的几个实例留给「沉进篮子」的动画
    boardCoins = new THREE.InstancedMesh(view.coinMesh.geometry, view.coinMesh.material, MAX_BOARD_COINS);
    boardCoins.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    boardCoins.frustumCulled = false;
    boardCoins.castShadow = true;
    boardCoins.count = 0;
    boardBalls = new THREE.InstancedMesh(new THREE.SphereGeometry(board.ballR, 24, 16), silverMat, MAX_BOARD_BALLS);
    boardBalls.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    boardBalls.frustumCulled = false;
    boardBalls.castShadow = true;
    boardBalls.count = 0;
    boardGroup.add(boardCoins, boardBalls);

    // 板顶的计数牌：贴在背板上，硬币从它前面落下来
    const sw = W * 2 - 0.5;
    const signMesh = new THREE.Mesh(new THREE.PlaneGeometry(sw, sw / sign.aspect), new THREE.MeshBasicMaterial({ map: sign.texture, toneMapped: false, transparent: true, depthWrite: false }));
    signMesh.position.set(0, bc.height - 0.12 - (bc.height - 0.12 - (bc.spawnY - 0.95)) / 2, WING.panelZ + 0.012);
    signMesh.renderOrder = 1;
    boardGroup.add(signMesh);

    // 接到球时从篮子上荡开的一圈光
    catchRing = new THREE.Mesh(
      new THREE.RingGeometry(0.78, 1.0, 40),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
    );
    catchRing.position.z = 0.36;
    catchRing.renderOrder = 8;
    catchRing.visible = false;
    boardGroup.add(catchRing);
  }

  // ================= 右翼：大奖盘 =================
  const C = DL.center;
  const tubeR = DL.ballR + 0.06;
  const Rc = cab.Rc;
  const discSpin = new THREE.Group();
  discSpin.position.set(C.x, T0.y, C.z);
  root.add(discSpin);
  const styles = T0.holes.map((_, k) => prizeColor(prizes[k]));
  const pathPoint = (s, out = new THREE.Vector3()) => {
    DL.feed.at(s, path);
    return out.set(path.x, path.y, path.z);
  };
  const pathTangent = (s) => {
    DL.feed.at(s, path);
    return V(path.tx, path.ty, path.tz).normalize();
  };
  let bowlMat;
  let discMat;
  let bandMat;
  let gate;
  let gateMat;
  let hopperMat;
  let silver;
  const slots = [];
  let feedEnd = DL.feed.len;
  {
    // 灯牌（贴图集里的那一块）
    parts.frame(MR);
    parts.add('paintGlow', quad(-W, W, WING.bottom, bc.height, WING.panelZ, atlasUV('discPanel')));
    parts.frame(tmpM.makeTranslation(C.x, 0, C.z).clone());
    const h0 = T0.y + T0.height(T0.bowlR0);
    // 座圈：包住碗沿的一圈黑色金属，上面一圈霓虹
    parts.add(
      'wall',
      lathe([
        [T0.bowlR0 + 0.04, h0 - 0.01],
        [T0.bowlR0 + 0.04, T0.y - 0.14],
        [T0.bowlR0 + 0.3, T0.y - 0.14],
        [Rc - 0.08, T0.rimY - 0.24],
        [Rc, T0.rimY - 0.24],
        [Rc, T0.rimY + 0.06],
        [T0.rimR + 0.025, T0.rimY + 0.06],
        [T0.rimR + 0.025, T0.rimY - 0.01],
      ], 64),
    );
    parts.add('ledR', ring(Rc - 0.05, 0.04, V(0, T0.rimY + 0.085, 0), UP, 72));
    // 玻璃直壁 + 盖板，外沿亮边
    parts.add('glass', cyl(T0.rimR + 0.012, T0.rimR + 0.012, T0.rimY + 0.06, T0.wallTopY, 64, true));
    parts.add('glass', cyl(Rc - 0.02, Rc - 0.02, T0.wallTopY, T0.wallTopY + 0.05, 64));
    parts.add('edge', ring(Rc - 0.02, 0.02, V(0, T0.wallTopY + 0.03, 0), UP, 72, 6));
    parts.add('edge', ring(T0.rimR + 0.012, 0.012, V(0, T0.rimY + 0.075, 0), UP, 72, 6));
    // 漏斗：透明亚克力，看得见球掉下去
    parts.add('funnel', lathe(T0.funnelProfile, 48));
    parts.frame(null);

    // 碗：固定的斜面，彩色的放射楔形
    bowlMat = std({ map: bowlTexture(10), color: 0xffffff, roughness: 0.3, metalness: 0.7, emissive: 0x000000, side: THREE.DoubleSide });
    const bowl = new THREE.Mesh(lathe([[T0.bowlR0, h0], [T0.rimR, T0.rimY]], 64), bowlMat);
    bowl.position.set(C.x, 0, C.z);
    bowl.receiveShadow = true;
    root.add(bowl);

    // 转盘：物理那张带洞的网格 + 每个洞往下的一圈套筒 + 轴帽，贴图是俯视投影
    const map = discTexture(T0, prizes);
    discMat = std({ map, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.24, roughness: 0.4, metalness: 0.4, side: THREE.DoubleSide });
    const discMesh = new THREE.Mesh(discGeometry(T0), discMat);
    discMesh.receiveShadow = true;
    discSpin.add(discMesh);

    // 奖牌环：盘沿下面跟着盘转的一圈灯牌，每个洞正对的那一格写着它的奖励（默认视角下看的主要是它）
    const bandH = 0.62;
    const band = { r: Rc + 0.03, y1: T0.rimY - 0.27 - T0.y, y0: T0.rimY - 0.27 - bandH - T0.y };
    bandMat = new THREE.MeshBasicMaterial({ map: bandTexture(prizes.slice(0, T0.holes.length), (TAU * band.r) / bandH), toneMapped: false });
    discSpin.add(new THREE.Mesh(bandGeometry(band, T0.holes.length), bandMat));

    // 出结果时的高亮：洞里升起的光柱 + 洞口的光环 + 奖牌环上那一格
    const flashGeo = flashGeometry(T0, band);
    for (let k = 0; k < FLASH_SLOTS; k++) {
      const mat = new THREE.MeshBasicMaterial({ color: 0x000000, vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(flashGeo, mat);
      mesh.renderOrder = 7;
      mesh.visible = false;
      discSpin.add(mesh);
      slots.push({ mesh, mat, life: 0, max: 1, big: false, color: new THREE.Color() });
    }

    // ---- 储球斗 + 进球管：全程往下 ----
    const feed = DL.feed;
    const p0 = pathPoint(0);
    const t0 = pathTangent(0);
    const th = V(t0.x, 0, t0.z).normalize();
    // 储球斗挂在灯牌上，底在进球管起点的斜上方；一段不透明的弯管从斗底接到管口（球是在这段弯管里出现的）
    const A = p0.clone().addScaledVector(th, -0.66).add(V(0, 1.12, 0));
    parts.add('wall', tube([A.clone().add(V(0, 0.1, 0)), p0.clone().addScaledVector(th, -0.56).add(V(0, 0.42, 0)), p0.clone().addScaledVector(t0, -0.04), pathPoint(0.5)], tubeR + 0.07, 12, 40));
    parts.add('gold', ring(tubeR + 0.08, 0.05, pathPoint(0.5), pathTangent(0.5), 28));
    parts.frame(tmpM.makeTranslation(A.x, A.y, A.z).clone());
    const HR = 0.95;
    parts.add('wall', lathe([[0.3, -0.02], [0.92, 0.1], [HR + 0.12, 0.14], [HR + 0.12, 0.3], [0.0, 0.3]], 36));
    parts.add('glass', cyl(HR, HR, 0.3, 1.4, 36, true));
    parts.add('edge', ring(HR, 0.016, V(0, 0.32, 0), UP, 44, 6));
    parts.add('wall', lathe([[HR + 0.08, 1.38], [HR + 0.08, 1.5], [0.5, 1.64], [0.0, 1.64]], 36));
    parts.add('gold', cyl(0.05, 0.08, 1.62, 1.84, 10));
    parts.add('gold', ball(0.19, 0, 1.98, 0, 18, 12));
    // 斗里堆着的钢珠（摆设）
    const br = DL.ballR;
    parts.add('steel', ball(br, 0, 0.3 + br, 0));
    for (let k = 0; k < 6; k++) parts.add('steel', ball(br, 0.58 * Math.cos(k * 1.047 + 0.3), 0.3 + br, 0.58 * Math.sin(k * 1.047 + 0.3)));
    for (let k = 0; k < 3; k++) parts.add('steel', ball(br, 0.34 * Math.cos(k * 2.094 + 0.8), 0.3 + br + 0.45, 0.34 * Math.sin(k * 2.094 + 0.8)));
    parts.frame(null);
    // 斗顶的灯圈：有球要放的时候闪
    hopperMat = lit(0xffc23a);
    const hopperLamp = new THREE.Mesh(ring(HR + 0.09, 0.045, V(A.x, A.y + 1.44, A.z), UP, 44, 8), hopperMat);
    root.add(hopperLamp);
    // 把储球斗挂在灯牌上的支架：两根横臂 + 两根斜撑 + 灯牌上的一块安装板
    {
      const a = A.clone().applyMatrix4(MRi);
      parts.frame(MR);
      for (const s of [-1, 1]) {
        parts.add('chrome', rod(V(a.x + s * 0.62, a.y + 0.2, a.z - 0.7), V(a.x + s * 0.62, a.y + 0.2, WING.panelZ), 0.055));
        parts.add('chrome', rod(V(a.x + s * 0.62, a.y + 0.2, a.z - 0.75), V(a.x + s * 0.62, a.y - 1.0, WING.panelZ), 0.045));
      }
      parts.add('gold', box(a.x - 0.85, a.x + 0.85, a.y - 1.15, a.y + 0.4, WING.panelZ, WING.panelZ + 0.06));
      parts.frame(null);
    }

    // 透明的进球管：画到球心降到盖板上方一点为止，再往下就在碗里了（那一小段画两根细导轨托着球）
    feedEnd = pathAtY(feed, T0.wallTopY + 0.12);
    const pts = [];
    for (let i = 0; i <= 90; i++) pts.push(pathPoint(0.4 + ((feedEnd - 0.4) * i) / 90));
    parts.add('tube', tube(pts, tubeR, 12, 180));
    parts.add('chrome', ring(tubeR + 0.02, 0.035, pathPoint(feedEnd), pathTangent(feedEnd), 28));
    {
      const n = Math.max(8, Math.round((feed.len - 0.4 - feedEnd + 0.15) * 5));
      const off = DL.ballR + 0.024;
      const lines = [[], []];
      for (let i = 0; i <= n; i++) {
        const s = feedEnd - 0.15 + ((feed.len - 0.4 - feedEnd + 0.15) * i) / n;
        const p = pathPoint(s);
        const T = V(path.tx, path.ty, path.tz).normalize();
        const side = new THREE.Vector3().crossVectors(T, UP).normalize();
        const down = new THREE.Vector3().crossVectors(T, side).normalize();
        [-1, 1].forEach((sg, k) =>
          lines[k].push(
            p
              .clone()
              .addScaledVector(down, off * Math.cos(42 * DEG))
              .addScaledVector(side, sg * off * Math.sin(42 * DEG)),
          ),
        );
      }
      for (const l of lines) parts.add('chrome', tube(l, 0.02, 5, n * 2));
    }
    // 管身上每隔一段一道发光的环
    for (let s = 1.2; s < feedEnd - 0.4; s += 0.85) {
      if (Math.abs(s - DL.feedGateS - DL.ballR) < 0.5) continue; // 闸门那里有自己的灯圈
      parts.add('neonGold', ring(tubeR + 0.012, 0.022, pathPoint(s), pathTangent(s), 24, 6));
    }
    // 管子的支撑：座圈上立起来的细柱，顶上一个卡箍
    for (const f of [0.3, 0.52, 0.72]) {
      const s = feed.len * f;
      if (s > feedEnd - 0.2) continue;
      const p = pathPoint(s);
      const T = pathTangent(s);
      const a = Math.atan2(p.z - C.z, p.x - C.x);
      const foot = V(C.x + (Rc - 0.04) * Math.cos(a), T0.rimY + 0.06, C.z + (Rc - 0.04) * Math.sin(a));
      const head = V(foot.x, p.y - tubeR - 0.02, foot.z);
      parts.add('chrome', rod(foot, head, 0.05));
      parts.add('chrome', rod(head, V(p.x, p.y - tubeR - 0.02, p.z), 0.045));
      parts.add('chrome', ring(tubeR + 0.03, 0.04, p, T, 28));
      parts.add('gold', cyl(0.11, 0.13, foot.y, foot.y + 0.12, 12).translate(foot.x, 0, foot.z));
    }
    // 闸门：管子上套两圈信号灯（有球在等 = 红，放行 = 绿），一根插销横穿管子挡住球，放行时抽出去
    {
      const s = DL.feedGateS + DL.ballR + 0.07;
      const p = pathPoint(s);
      const T = pathTangent(s);
      const radial = V(p.x - C.x, 0, p.z - C.z).normalize();
      gateMat = new THREE.MeshBasicMaterial({ color: C_GATE_IDLE.clone(), toneMapped: false });
      root.add(new THREE.Mesh(merge([ring(tubeR + 0.07, 0.05, p.clone().addScaledVector(T, -0.07), T, 28), ring(tubeR + 0.07, 0.05, p.clone().addScaledVector(T, 0.07), T, 28)]), gateMat));
      const boxGeo = new THREE.BoxGeometry(0.6, 0.34, 0.3);
      boxGeo.rotateY(-Math.atan2(radial.z, radial.x));
      const bp = p.clone().addScaledVector(radial, tubeR + 0.4);
      boxGeo.translate(bp.x, bp.y, bp.z);
      parts.add('wall', boxGeo);
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, tubeR * 2 + 0.16, 10), M.gold);
      pin.quaternion.setFromUnitVectors(UP, radial);
      pin.position.copy(p);
      root.add(pin);
      gate = { pin, base: p.clone(), radial, open: 0 };
    }

    // 钢珠（进球管里的 + 盘上的）
    silver = new THREE.InstancedMesh(new THREE.SphereGeometry(DL.ballR, 24, 16), silverMat, MAX_SILVER);
    silver.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    silver.frustumCulled = false;
    silver.castShadow = true;
    silver.count = 0;
    root.add(silver);
  }

  // 路径（一路往下）降到高度 y 时的弧长
  function pathAtY(p, y) {
    let lo = 0;
    let hi = p.len;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      p.at(mid, path);
      if (path.y > y) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  }

  // ================= 把攒起来的零件合并成网格 =================
  {
    const add = (key, material, opt) => {
      const m = parts.build(key, material, opt);
      if (m) root.add(m);
      return m;
    };
    add('dark', mats.dark, { receive: true });
    add('shell', mats.shell, { receive: true });
    add('wall', mats.wall, { cast: true, receive: true });
    add('chrome', mats.chrome, { cast: true, receive: true });
    add('steel', silverMat);
    add('gold', mats.gold, { cast: true });
    add('ledL', mats.ledL);
    add('ledR', mats.ledR);
    add('neonGold', mats.neonGold);
    add('paintGlow', mats.paintGlow);
    add('paintMatte', mats.paintMatte, { receive: true });
    add('funnel', mats.funnel, { order: 4 });
    add('tube', mats.tube, { order: 4 });
    add('glass', mats.glass, { order: 5 });
    add('edge', mats.edge, { order: 6 });
  }

  // ================= 灯泡 =================
  // 所有灯泡一个 InstancedMesh；追逐靠改每颗的颜色（只在走了一格或者模式变了的时候改）
  const bulbMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.105, 8, 6), lit(0xffffff), bulbs.length);
  bulbs.forEach((b, i) => {
    bulbMesh.setMatrixAt(i, tmpM.makeTranslation(b.x, b.y, b.z));
    bulbMesh.setColorAt(i, tmpC.setRGB(1, 0.8, 0.4));
  });
  bulbMesh.frustumCulled = false;
  root.add(bulbMesh);
  let bulbKey = '';

  // ================= 点光源（不投影） =================
  const boardLamp = new THREE.PointLight(0xdfe6ff, 34, 24, 1.4);
  boardLamp.position.copy(V(0.5, bc.height * 0.45, 6.5).applyMatrix4(ML));
  const discLamp = new THREE.PointLight(0xffe0b0, 16, 11, 1.6);
  discLamp.position.set(C.x - 0.6, T0.wallTopY + 2.4, C.z + 2.2);
  root.add(boardLamp, discLamp);

  // ================= 每帧 =================
  let time = 0;
  let signFlash = 0; // 一阵雨结算时计数牌 / 篮子亮一下
  let ballCatchT = 0; // 接到球之后的那一两秒：计数牌写「接到银球」
  let ringT = -1; // 荡开的光圈的进度（< 0 = 没有）
  let lastSerial = board.caughtSerial;
  let lastBalls = board.stats.ballsCaught;
  let discKick = 0;
  let superGlow = 0;
  let themeBlend = 0;
  const themeColor = new THREE.Color(0xff3040);
  const sinks = []; // 正在沉进篮子的硬币 / 球 { kind, dx, t, angle }
  const baseL = new THREE.Color(0x35e6ff);
  const baseR = new THREE.Color(0xff3fb4);

  function flashHole(index) {
    if (!(index >= 0 && index < T0.holes.length)) return;
    const st = styles[index];
    const big = st.kind === 'storm' || st.kind === 'jackpot';
    let slot = slots[0];
    for (const s of slots) {
      if (s.life <= 0) {
        slot = s;
        break;
      }
      if (s.life < slot.life) slot = s;
    }
    slot.life = slot.max = big ? 2.0 : 1.4;
    slot.big = big;
    slot.color.set(st.color).lerp(C_WHITE, 0.15);
    slot.mesh.rotation.y = -T0.holes[index].angle;
    slot.mesh.visible = true;
    discKick = Math.max(discKick, big ? 1.6 : 1);
  }

  return {
    framePoints: cab.framePoints,

    onEvent(e) {
      if (e.type === 'basket') {
        let k = e.hole;
        if (k === undefined) {
          // 没带洞号：找最近的洞
          let bd = Infinity;
          ap.holes.forEach((h, i) => {
            const d = Math.abs(h.x - e.x);
            if (d < bd) {
              bd = d;
              k = i;
            }
          });
        }
        holeFlash[k] = 1;
      } else if (e.type === 'result' && e.seg && e.seg.ballCatch) {
        // 接到球：篮子上荡开一圈光，喷一把银白的火花，计数牌写「接到银球」
        ballCatchT = 1.8;
        ringT = 0;
        const p = tmpP.set(board.basketX, bk.y, 0.4).applyMatrix4(ML);
        view.burst(p.x, p.y, p.z, 40, 0xe8f4ff, 6);
      } else if (e.type === 'result' && e.mode === 'super' && e.index >= 0) {
        flashHole(e.index);
      } else if (e.type === 'result' && e.seg && e.seg.rain) {
        signFlash = 1;
      }
    },

    update(dt, rules) {
      time += dt;
      const lot = rules && rules.wheel;
      const sb = (rules && rules.superBlend) || 0;
      const combo = (lot && lot.combo) || 0;
      const raining = board.rains.size > 0;
      const manual = board.control.mode !== 'auto';

      // ---- 斜坡 ----
      apronGroup.position.z = sim.pusherZ;
      for (let k = 0; k < holeFlash.length; k++) {
        holeFlash[k] = Math.max(0, holeFlash[k] - dt * 1.5);
        const f = holeFlash[k];
        const br = 0.75 + 0.25 * Math.sin(time * 4 + k * 2.1) ** 2 + 1.4 * f;
        holeRings.setColorAt(k, tmpC.setRGB(1, 0.6 + 0.4 * f, 0.15 + 0.85 * f).multiplyScalar(br));
      }
      holeRings.instanceColor.needsUpdate = true;

      // ---- 进币轨 ----
      railView.update(dt);
      railGlow.color.setRGB(1, 0.76, 0.23).multiplyScalar(0.5 + 0.2 * Math.sin(time * 3) ** 2 + 1.5 * rail.kick);

      // ---- 篮子 ----
      basketGroup.position.x = board.basketX;
      signFlash = Math.max(0, signFlash - dt * 1.2);
      ballCatchT = Math.max(0, ballCatchT - dt);
      const hot = Math.max(signFlash, Math.min(1, ballCatchT / 0.6));
      basketGlow.color.set(manual ? 0x6cff9a : 0xffb020).multiplyScalar(0.9 + 0.3 * Math.sin(time * 6) ** 2 + hot * 1.6);
      if (ringT >= 0) {
        ringT += dt / 0.7;
        if (ringT >= 1) {
          ringT = -1;
          catchRing.visible = false;
        } else {
          const u = 1 - (1 - ringT) * (1 - ringT);
          catchRing.visible = true;
          catchRing.position.set(board.basketX, bk.y - 0.3, 0.36);
          catchRing.scale.setScalar(0.6 + 3.6 * u);
          catchRing.material.opacity = 0.9 * (1 - ringT);
        }
      }

      // ---- 板上的硬币 / 球，加上正在沉进篮子的那几个 ----
      const ser = board.caughtSerial;
      if (ser > lastSerial) {
        for (let i = 0; i < Math.min(ser - lastSerial, 6) && sinks.length < 16; i++) sinks.push({ kind: 'coin', dx: (Math.random() - 0.5) * 1.1, t: -i * 0.03, angle: Math.random() * TAU });
        lastSerial = ser;
      }
      const nbc = board.stats.ballsCaught;
      if (nbc > lastBalls) {
        sinks.push({ kind: 'ball', dx: 0, t: 0, angle: 0 });
        lastBalls = nbc;
      }
      let nc = 0;
      let nb = 0;
      for (const it of board.items) {
        if (it.kind === 'coin') {
          if (nc >= MAX_BOARD_COINS - 16) continue;
          tmpQ.setFromAxisAngle(AXIS_Z, it.angle).multiply(QX90);
          tmpM.compose(tmpP.set(it.x, it.y, 0), tmpQ, tmpS.set(1, 1, 1));
          boardCoins.setMatrixAt(nc++, tmpM);
        } else if (nb < MAX_BOARD_BALLS - 4) {
          tmpM.makeTranslation(it.x, it.y, 0);
          boardBalls.setMatrixAt(nb++, tmpM);
        }
      }
      for (let i = sinks.length - 1; i >= 0; i--) {
        const s = sinks[i];
        const dur = s.kind === 'ball' ? 0.45 : 0.22;
        s.t += dt;
        if (s.t >= dur) {
          sinks.splice(i, 1);
          continue;
        }
        if (s.t < 0) continue;
        const u = s.t / dur;
        // 往兜底收：越沉越靠中间、越小
        const x = board.basketX + s.dx * (1 - 0.7 * u);
        const y = bk.y - 0.08 - 0.72 * u;
        const k = s.kind === 'ball' ? 1 - 0.55 * u * u : 1 - 0.5 * u;
        if (s.kind === 'coin') {
          tmpQ.setFromAxisAngle(AXIS_Z, s.angle + u * 2).multiply(QX90);
          tmpM.compose(tmpP.set(x, y, 0), tmpQ, tmpS.set(k, k, k));
          boardCoins.setMatrixAt(nc++, tmpM);
        } else {
          tmpM.compose(tmpP.set(x, y, 0), tmpQ.identity(), tmpS.set(k, k, k));
          boardBalls.setMatrixAt(nb++, tmpM);
        }
      }
      boardCoins.count = nc;
      boardCoins.instanceMatrix.needsUpdate = true;
      boardBalls.count = nb;
      boardBalls.instanceMatrix.needsUpdate = true;

      // ---- 计数牌（只在内容变了的时候重画）----
      if (ballCatchT > 0) {
        sign.draw('接到银球！', '★', '大奖盘的储球斗放球 →', '#ffe27a');
      } else if (raining) {
        let caught = 0;
        let total = 0;
        let mega = false;
        let top = 0;
        for (const r of board.rains.values()) {
          caught += r.caught;
          total += r.total;
          mega = mega || r.mega;
          top = Math.max(top, r.combo);
        }
        sign.draw(
          mega ? '超级暴雨！' : top > 0 ? `硬币雨 ${top + 1} 连击！` : '硬币雨！',
          `${caught}/${total}`,
          manual ? '← → 或 A D 移动篮子' : '篮子自动摆动中 · 按 ← → 接管',
          mega ? '#ffd34a' : top > 0 ? '#ff7ad9' : '#7fe0ff',
        );
      } else if (lot && lot.lastCatch && lot.lastCatch.serial > 0) {
        const c = lot.lastCatch;
        // 接到 N 枚 = 面值 N，拆成一半积分一半硬币（src/prize.js）；硬币那一半多的直接入账、少的倒回台面
        const how = c.mega || c.n > (cfg.rain.pourMax || 0) ? '硬币直接入账' : '硬币从进币轨倒回台面';
        sign.draw(`上一阵接到 ${c.n} 枚`, c.n > 0 ? prizeLabel({ coins: c.n }) : '0', how, '#ffd34a');
      } else {
        sign.draw('接币板', '等雨来', '硬币掉进斜坡上的洞 → 下雨', '#7fe0ff');
      }

      // ---- 钢珠：进球管里的（沿路径摆的）+ 盘上的（真算的）----
      let ns = 0;
      let gateOpen = 0;
      let gateWait = false;
      for (const b of disc.balls) {
        if (ns >= MAX_SILVER) break;
        if (b.state === 'gone') continue;
        if (b.state === 'feed') {
          DL.feed.at(b.s, path);
          tmpA.set(path.tz, 0, -path.tx);
          if (tmpA.lengthSq() < 1e-8) tmpA.set(1, 0, 0);
          tmpQ.setFromAxisAngle(tmpA.normalize(), b.spin || 0);
          if (b.released && b.s < DL.feedGateS + 1.4) gateOpen = 1;
          else if (!b.released && b.s > DL.feedGateS - 0.05) gateWait = true;
        } else {
          tmpQ.set(b.qx, b.qy, b.qz, b.qw);
        }
        tmpM.compose(tmpP.set(b.x, b.y, b.z), tmpQ, tmpS.set(1, 1, 1));
        silver.setMatrixAt(ns++, tmpM);
      }
      silver.count = ns;
      silver.instanceMatrix.needsUpdate = true;

      // 闸门 + 储球斗的灯
      gate.open += (gateOpen - gate.open) * Math.min(1, dt * 16);
      gate.pin.position.copy(gate.base).addScaledVector(gate.radial, gate.open * (tubeR * 2 + 0.1));
      if (gate.open > 0.3) gateMat.color.copy(C_GATE_OPEN).multiplyScalar(1.3);
      else if (gateWait) gateMat.color.copy(C_GATE_WAIT).multiplyScalar(0.75 + 0.25 * Math.sin(time * 9));
      else gateMat.color.copy(C_GATE_IDLE);
      const pend = ext.pending.length > 0;
      hopperMat.color.copy(C_GOLD).multiplyScalar(pend ? 0.6 + 1.2 * (Math.sin(time * 28) > 0 ? 1 : 0) : 0.55 + 0.2 * Math.sin(time * 2.4));

      // ---- 大奖盘 ----
      discSpin.rotation.y = disc.discs[0].angle;
      const discOn = ext.discBusy ? 1 : 0;
      superGlow += (Math.max(sb, discOn * 0.7) - superGlow) * Math.min(1, dt * 5);
      discKick = Math.max(0, discKick - dt * 1.5);
      discMat.emissiveIntensity = 0.24 + 0.2 * superGlow + 0.3 * discKick;
      const bb = 0.8 + 0.25 * superGlow + 0.4 * discKick;
      bandMat.color.setRGB(bb, bb, bb);
      bowlMat.emissive.setRGB(0.22 * superGlow, 0.12 * superGlow, 0.02 * superGlow);
      for (const s of slots) {
        if (s.life <= 0) continue;
        s.life -= dt;
        if (s.life <= 0) {
          s.mesh.visible = false;
          continue;
        }
        const u = s.life / s.max;
        const fade = Math.min(1, u / 0.25);
        const blink = u > 0.35 ? 0.6 + 0.4 * Math.sin(time * (s.big ? 34 : 24)) : 1;
        s.mat.color.copy(s.color).multiplyScalar(fade * blink * (s.big ? 1.25 : 1.0));
      }
      discLamp.intensity = 14 + 16 * superGlow + 14 * discKick;
      mats.funnel.uniforms.uColor.value.set(0x86b4ff).lerp(C_GOLD, superGlow * 0.5);

      // ---- 霓虹和灯泡 ----
      // 模式：平时慢慢追逐；下雨时连击越高追得越快、越亮；盘上有球 / 超级暴雨时全场变金色快闪；红 / 蓝特殊状态跟着染色
      const theme = rules && rules.theme;
      const tb = theme === 'red' || theme === 'blue' ? 1 : 0;
      themeBlend += (tb - themeBlend) * Math.min(1, dt * 4);
      if (tb) themeColor.copy(theme === 'red' ? C_RED : C_BLUE);
      const pulse = 0.85 + 0.15 * Math.sin(time * 2.2);
      const rainK = raining ? Math.min(1, 0.35 + combo * 0.12) : 0;
      // 连击越高闪得越快（封顶约 3 次 / 秒，再快就晃眼了）
      const strobe = 0.65 + 0.35 * Math.sin(time * Math.min(19, 7 + combo * 1.6));
      neonL.color
        .copy(baseL)
        .lerp(C_GOLD, sb)
        .lerp(themeColor, themeBlend)
        .multiplyScalar(pulse * (raining ? 0.7 + 0.9 * rainK * strobe : 1) + signFlash * 0.8);
      neonR.color
        .copy(baseR)
        .lerp(C_GOLD, Math.max(sb, superGlow))
        .lerp(themeColor, themeBlend)
        .multiplyScalar(pulse * (1 + 0.5 * superGlow * (0.6 + 0.4 * Math.sin(time * 9))) + discKick * 0.9);
      neonGold.color.copy(C_GOLD).lerp(themeColor, themeBlend * 0.7).multiplyScalar(0.8 + 0.2 * Math.sin(time * 3.1) + 0.6 * sb * (Math.sin(time * 14) > 0 ? 1 : 0.3));
      boardLamp.intensity = 30 + 16 * rainK + 20 * signFlash;

      const sup = sb > 0.5;
      const rate = sup ? 12 : raining ? 5 + combo * 2.2 : 2.4;
      const step = Math.floor(time * rate);
      const hueShift = raining || sup ? Math.floor(time * 1.5) : 0;
      const key = `${step}|${sup ? 1 : 0}|${raining ? 1 : 0}|${tb ? theme : ''}|${hueShift}`;
      if (key !== bulbKey) {
        bulbKey = key;
        const span = sup ? 2 : 3;
        for (let i = 0; i < bulbs.length; i++) {
          const b = bulbs[i];
          const on = (((b.k + b.chain - step) % span) + span) % span === 0;
          if (sup) tmpC.copy(on ? C_WHITE : C_GOLD).multiplyScalar(on ? 1.0 : 0.75);
          else {
            tmpC.copy(BULB_COLORS[(b.k + b.chain * 2 + hueShift) % BULB_COLORS.length]);
            if (tb) tmpC.lerp(themeColor, 0.75);
            tmpC.multiplyScalar(on ? 1.0 : raining ? 0.34 : 0.2);
          }
          bulbMesh.setColorAt(i, tmpC);
        }
        bulbMesh.instanceColor.needsUpdate = true;
      }
    },
  };
}

// ---------- 大奖盘用的几何（做法同 src/towerView.js）----------

// 盘：物理那张带洞的网格 + 每个洞往下的一圈套筒 + 轴帽，uv 是俯视投影
function discGeometry(t) {
  const R = t.band.r1;
  const planarUV = (geo) => {
    const pos = geo.attributes.position;
    const uv = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      uv[i * 2] = 0.5 + pos.getX(i) / (2 * R);
      uv[i * 2 + 1] = 0.5 - pos.getZ(i) / (2 * R);
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return geo;
  };
  const top = new THREE.BufferGeometry();
  top.setAttribute('position', new THREE.Float32BufferAttribute(t.disc.vertices, 3));
  top.setIndex(t.disc.indices);
  top.computeVertexNormals();
  planarUV(top);

  const SEG = 28;
  const depth = 0.24;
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
      const ux = h.x + (t.holeR + 0.04) * Math.cos(b);
      const uz = h.z + (t.holeR + 0.04) * Math.sin(b);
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

  const hub = new THREE.ConeGeometry(t.hub.r, t.hub.h, 40, 1, true);
  hub.translate(0, t.hub.baseY + t.hub.h / 2, 0);
  planarUV(hub);
  return merge([top, sleeve, hub]);
}

// 奖牌环：一圈竖直的带子（盘的局部坐标）。第 k 个洞正对的那一段取贴图里第 k 格
function bandGeometry(band, n, segs = 96) {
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
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  return geo;
}

// 高亮用的几何（按 0 号洞的位置建，用的时候整体绕轴转到对应的洞）：洞里升起的光柱、洞口的光环、奖牌环上那一格。
// 叠加混合，亮度写在顶点色里（黑 = 透明），整体的颜色和强弱靠材质颜色调
function flashGeometry(t, band) {
  const pos = [];
  const col = [];
  const q4 = (a, b, c, d, ca, cb, cc, cd) => {
    pos.push(...a, ...b, ...c, ...a, ...c, ...d);
    for (const v of [ca, cb, cc, ca, cc, cd]) col.push(v, v, v);
  };
  const SEG = 20;
  const lidY = t.wallTopY - t.y;
  for (let j = 0; j < SEG; j++) {
    const b0 = (j / SEG) * TAU;
    const b1 = ((j + 1) / SEG) * TAU;
    const r = t.holeR - 0.03;
    const p = (b, y) => [t.ringR + r * Math.cos(b), y, r * Math.sin(b)];
    q4(p(b0, -0.2), p(b1, -0.2), p(b1, lidY - 0.08), p(b0, lidY - 0.08), 0.9, 0.9, 0, 0);
    const y = t.slope * t.holeR + 0.035;
    const q = (b, rr) => [t.ringR + rr * Math.cos(b), y, rr * Math.sin(b)];
    q4(q(b0, t.holeR - 0.02), q(b1, t.holeR - 0.02), q(b1, t.holeR + 0.1), q(b0, t.holeR + 0.1), 1, 1, 0.15, 0.15);
  }
  const half = Math.PI / t.holes.length;
  const ARC = 12;
  for (let i = 0; i < ARC; i++) {
    const a0 = -half + (i / ARC) * half * 2;
    const a1 = -half + ((i + 1) / ARC) * half * 2;
    const r = band.r + 0.015;
    const p = (a, y) => [r * Math.cos(a), y, r * Math.sin(a)];
    q4(p(a0, band.y0), p(a1, band.y0), p(a1, band.y1), p(a0, band.y1), 0.6, 0.6, 0.6, 0.6);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return geo;
}
