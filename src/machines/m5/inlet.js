// 第五关的进币口：照第三关的款式做（m3/view.js 的 _buildRails），只有左边一条。
//   进币盒  坐在左侧墙顶上、背靠左立柱的斜顶盒子（亮面蓝色烤漆），轨道的上端藏在里面；
//           正面一块「投币」牌子，牌子上下各一排追逐的小灯；斜顶和外侧面贴斜条纹板；几条棱压金边；
//           盒顶靠外的那一角一个金色灯座 + 大信号灯（每放进一枚硬币闪一下）
//   万向节  朝里那一面上一个深色圆口 + 金色法兰（固定），里面一颗镀铬大球（球心 = rail.pivot，跟着轨道转），
//           球上靠出口那一侧一道金箍。轨道从球里穿出来，硬币走到球心时整个藏在球里
//   轨道    三关共用的 CoinRailView（镀铬的金属片 + 金色包边），静态零件按材质合并成两个网格；
//           玩家调角度（rail.setEnds，rail.ver 变了）时它自己重新摆朝向
//   斜撑    两根并排的伸缩杆：粗外管铰在左侧墙内侧面的金色安装座上（固定），细内杆铰在轨条底下的卡座上（跟着轨道转），
//           两段长度固定，轨道一转重叠的长短跟着变（按整个角度范围算长度：最短时不顶穿对面，最长时还重叠）
//   角度表  进币盒前面、墙顶上一块往后仰的小灯箱：俯仰 / 朝向的度数和刻度条 + 按键说明，调角度时边框变绿
// 盒子不动：尺寸按整个角度范围算（rail.pitchRange × yawRange 扫一遍），所有角度下轨道在盒子里那一截都盖得住。
// 盒子朝里那一面贴着墙的内沿（第五关的左立柱正面在这一带有一串灯，盒子往里让的话那串灯会露出来、蹭到轨道）。
//
// 用法（m5/view.js）：const inlet = buildInlet({ scene, view, sim, cfg, M, parts, root }); 每帧 inlet.update(dt, time, rules)
import * as THREE from 'three';
import { CoinRailView } from '../common/coinRailView.js';
import { box, cyl, rod, prism, quad, ring, ball } from './kit.js';
import { railEnds } from './rail.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const BLUE = 0x2a6cf0; // 同第三关左边的进币盒
const GOLD = 0xffc94a;
const FONT_CJK = '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", "Helvetica Neue", sans-serif';
const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

const C_WARM = new THREE.Color(1, 0.8, 0.35);
const C_FLASH = new THREE.Color(1.3, 1.3, 1.1);
const C_SIGNAL = new THREE.Color(0.3, 1.0, 0.45);
const C_SUPER = new THREE.Color(1.0, 0.76, 0.23);

export function buildInlet({ scene, view, sim, cfg, M, parts, root }) {
  const g = cfg.geo;
  const rail = sim.ext.rail;
  const rc = cfg.rail;
  const R = cfg.coin.radius;
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const xWall = -g.halfW; // 左侧墙的内侧面
  const yTop = g.sideH; // 左侧墙的墙顶
  const pylonZ = sim.layout.glassZ1; // 左立柱的正面
  const BACK = g.halfW + g.sideT + 0.3; // 机身外壳的半宽（和 cabinet.js 一致）

  // ---- 轨道：共用零件，金属片 / 包边的材质同第三关。玩家调角度时 CoinRailView 自己跟着转（看 rail.ver） ----
  const plateMat = new THREE.MeshStandardMaterial({ color: 0xdfe5ee, roughness: 0.22, metalness: 1.0, envMapIntensity: 1.3 });
  const railView = new CoinRailView({ scene, view, mats: M, rail, box: false, plateMat, accent: GOLD });
  compactRail(railView);

  const P = rail.pivot; // 万向节的球心（转轴），在盒子朝里那一面上
  const back = rc.length - rc.reach; // 转轴往里（往上端）那一截的长度
  const sB = rc.length - 0.45; // 斜撑顶住轨道的地方（离上端的距离）
  const BALL = 0.56; // 万向节的球半径：硬币（半径 0.4）走到球心时整个藏在球里
  const xi = xWall; // 盒子朝里的那一面
  if (Math.abs(P.x - xi) > 1e-6) console.warn('[第五关] rail.pivot.x 应该等于左侧墙的内沿（盒子朝里那一面）');

  // ---- 把整个角度范围扫一遍：盒子要盖住轨道在盒子里那一截能到的所有地方，斜撑要够得着 ----
  // 每组角度：轨道的方向 d、硬币的轴 ax、垂直轨道朝上的 up（frame 和 CoinRailView 的一样）
  const frameOf = (pitch, yaw) => {
    const e = railEnds(rc, pitch, yaw);
    const dd = V(e.to.x - e.from.x, e.to.y - e.from.y, e.to.z - e.from.z).normalize();
    const ax = V(dd.z, 0, -dd.x).normalize();
    const uu = new THREE.Vector3().crossVectors(dd, ax).normalize();
    if (uu.y < 0) {
      uu.negate();
      ax.negate();
    }
    return { F: V(e.from.x, e.from.y, e.from.z), d: dd, ax, up: uu, pitch, yaw };
  };
  const frames = [];
  for (let i = 0; i <= 4; i++) {
    for (let j = 0; j <= 4; j++) {
      const pr = rail.pitchRange;
      const yr = rail.yawRange;
      frames.push(frameOf(pr[0] + ((pr[1] - pr[0]) * i) / 4, yr[0] + ((yr[1] - yr[0]) * j) / 4));
    }
  }
  // 局部 (x 沿轴, y 沿 up, s 沿轨道) → 世界
  const loc = (f, x, y, s) => f.F.clone().addScaledVector(f.d, s).addScaledVector(f.up, y).addScaledVector(f.ax, x);
  const inside = []; // 盒子要盖住的点
  for (const f of frames) {
    // 刚出现的硬币和走到半路的硬币的圆面、轨道上端的端头（金属片比上端再往里伸 0.12）
    for (const s of [0, back * 0.5]) {
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * TAU;
        inside.push(loc(f, 0, R * Math.sin(a), s + R * Math.cos(a)));
      }
    }
    for (const x of [-0.12, 0.12]) for (const y of [-R - 0.05, 0.03]) inside.push(loc(f, x, y, -R * 0.3));
    // 轨底经过墙内沿时离墙顶的距离（转轴就在墙内沿的正上方，所以只看角度）
    const clear = (P.y - yTop) * Math.cos(f.pitch * DEG) - (R + 0.04);
    if (clear < 0.03) console.warn(`[第五关] 进币轨在俯仰 ${f.pitch.toFixed(0)}° 时轨底离墙顶只有 ${clear.toFixed(2)}：会扎进墙顶（抬高 rail.pivot.y 或收窄 pitchRange）`);
    if (loc(f, 0, 0, R).x > xi - 0.02) console.warn(`[第五关] 进币轨在俯仰 ${f.pitch.toFixed(0)}° 时上端伸出了进币盒：rail.length − rail.reach 太短`);
  }

  // ---- 进币盒的尺寸 ----
  // 朝里那一面的高度：盖过万向节的球，而且牌子上面那排灯放得下（第三关是墙顶以上 1.35）
  const yi = Math.max(P.y + BALL + 0.15, yTop + 1.34);
  // 盒顶的坡度（里低外高）：默认同第三关（0.58），所有角度下轨道在盒子里的那一截都要盖住
  let k = 0.58;
  let xMin = xi;
  let zLo = P.z - BALL - 0.1;
  let zHi = P.z + BALL + 0.1;
  const PV = V(P.x, P.y, P.z);
  let exposed = null;
  for (const p of inside) {
    xMin = Math.min(xMin, p.x);
    zLo = Math.min(zLo, p.z - 0.4);
    zHi = Math.max(zHi, p.z + 0.4);
    if (p.distanceTo(PV) < BALL - 0.02) continue; // 藏在万向节的球里
    if (p.x < xi - 0.05) k = Math.max(k, (p.y + 0.1 - yi) / (xi - p.x));
    else if (p.x > xi + 0.015 || p.y > yi - 0.03) exposed = p; // 伸出了朝里那一面（或者贴着面、比盒顶还高）
  }
  if (exposed) console.warn(`[第五关] 进币轨在盒子朝里那一面附近露出来了（${exposed.toArray().map((v) => v.toFixed(2))}）：加长 rail.length − rail.reach 或加大万向节的球`);
  const xo = Math.min(-BACK, xMin - 0.08); // 朝外的那一面：和机身外侧齐平
  const yo = yi + k * (xi - xo);
  const topAt = (x) => yi + k * (xi - x); // 盒顶在 x 处的高度
  // 前后：背面埋进左立柱一点，正面盖过万向节的安装座
  const z0 = Math.min(pylonZ - 0.02, zLo);
  const z1 = zHi;
  const zv = Math.max(z0, pylonZ); // 露在立柱外面的那一截的后沿
  const zc = (zv + z1) / 2;
  const w = xi - xo;

  // ---- 盒身：亮面的蓝色烤漆（同第三关的 paint 材质） ----
  const paintMat = new THREE.MeshPhysicalMaterial({ color: BLUE, metalness: 0.1, roughness: 0.45, clearcoat: 0.8, clearcoatRoughness: 0.18 });
  const shell = new THREE.Mesh(
    prism(
      [
        [xo, yTop],
        [xi, yTop],
        [xi, yi],
        [xo, yo],
      ],
      z0,
      z1,
    ),
    paintMat,
  );
  shell.castShadow = true;
  shell.receiveShadow = true;
  root.add(shell);
  // 朝里那一面上万向节的球座：深色的圆口 + 一圈金色的法兰，球一半陷在里面
  {
    const n = V(1, 0, 0);
    parts.add('dark', cyl(BALL + 0.06, BALL + 0.06, 0, 0.012, 28).rotateZ(-Math.PI / 2).translate(xi, P.y, P.z));
    parts.add('gold', ring(BALL + 0.07, 0.05, V(xi + 0.01, P.y, P.z), n, 36, 8));
    // 法兰上四颗螺栓
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + Math.PI / 4;
      parts.add('chrome', ball(0.045, xi + 0.04, P.y + (BALL + 0.07) * Math.sin(a), P.z + (BALL + 0.07) * Math.cos(a), 8, 6));
    }
  }

  // ---- 贴片：正面的「投币」牌子、斜顶和外侧面的条纹板（一张小贴图，一个材质） ----
  const tex = inletTexture();
  const decoMat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.55, roughness: 0.45, metalness: 0.15 });
  const UV_LABEL = [0.5 / 512, 0.5 / 256, 255.5 / 512, 255.5 / 256];
  const UV_STRIPE = [256.5 / 512, 0.5 / 256, 511.5 / 512, 255.5 / 256];
  const deco = [];
  {
    const s = Math.min(0.96, w - 0.24);
    const cx = (xi + xo) / 2;
    const cy = yTop + 0.62;
    deco.push(quad(cx - s / 2, cx + s / 2, cy - s / 2, cy + s / 2, z1 + 0.012, UV_LABEL));
  }
  {
    const len = Math.hypot(w, yo - yi);
    const dz = z1 - zv;
    const strip = quad(-len / 2 + 0.05, len / 2 - 0.05, -dz / 2 + 0.05, dz / 2 - 0.05, 0, UV_STRIPE);
    strip.rotateX(-Math.PI / 2); // 平放，朝上
    strip.rotateZ(-Math.atan2(yo - yi, w)); // 跟着斜顶（往外升高）
    strip.translate((xi + xo) / 2, (yi + yo) / 2 + 0.012, zc);
    deco.push(strip);
  }
  {
    const dz = z1 - zv;
    const side = quad(-dz / 2 + 0.06, dz / 2 - 0.06, yTop + 0.15, yTop + 1.65, 0, UV_STRIPE);
    side.rotateY(-Math.PI / 2).translate(xo - 0.008, 0, zc); // 朝外（-x）
    deco.push(side);
  }
  const decoMesh = new THREE.Mesh(mergeGeometries(deco, false), decoMat);
  decoMesh.receiveShadow = true;
  root.add(decoMesh);

  // ---- 金边：正面的斜棱、朝里那一面的顶棱和竖棱 ----
  parts.add('gold', rod(V(xi, yi, z1), V(xo, yo, z1), 0.045));
  parts.add('gold', rod(V(xi, yi, zv), V(xi, yi, z1), 0.045));
  parts.add('gold', rod(V(xi, yTop, z1), V(xi, yi, z1), 0.045));

  // ---- 跟着轨道转的零件（挂在 railView.frame 上，frame 的局部坐标：x 沿硬币的轴、y 垂直轨道朝上、z 沿轨道往下，原点在上端）----
  //   万向节的球（镀铬，球心在转轴）+ 球上靠出口那一侧一道金箍；斜撑顶住轨道的卡座 + 两颗铰链销
  const yClamp = -R - 0.08; // 卡座 / 铰链销在轨条底下多深
  {
    const chromeG = [ball(BALL, 0, 0, back, 28, 20)];
    const bandZ = 0.25; // 金箍离球心多远（沿轨道往出口那边）：箍的内径要大过硬币和轨条
    const goldG = [
      ring(Math.sqrt(BALL * BALL - bandZ * bandZ) + 0.01, 0.035, V(0, 0, back + bandZ), V(0, 0, 1), 36, 8),
      box(-0.13, 0.13, yClamp - 0.05, -R - 0.04, sB - 0.12, sB + 0.12),
    ];
    for (const o of [-0.07, 0.07]) goldG.push(ball(0.05, o, yClamp - 0.02, sB, 10, 8));
    const chromeM = new THREE.Mesh(mergeGeometries(chromeG.map((q) => (q.index ? q.toNonIndexed() : q)), false), M.chrome);
    const goldM = new THREE.Mesh(mergeGeometries(goldG.map((q) => (q.index ? q.toNonIndexed() : q)), false), M.gold);
    chromeM.castShadow = goldM.castShadow = true;
    chromeM.receiveShadow = true;
    railView.frame.add(chromeM, goldM);
  }

  // ---- 斜撑：两根并排的伸缩杆，下端铰在左侧墙内侧面的安装座上（固定），上端铰在轨条底下的卡座上（跟着轨道转）。
  // 粗的外管从墙上伸出来、细的内杆从卡座伸下去，两段长度固定，轨道一转它们重叠的长短跟着变，看起来就是在伸缩 ----
  const brace = (() => {
    // 卡座的铰链在每组角度下的位置（两根杆在轴向上各偏 ±0.07）
    const tip = (f, o) => loc(f, o, yClamp - 0.02, sB);
    // 安装座：放在默认角度下卡座的斜下方、墙的内侧面上。前后取所有角度的中间
    let zMid = 0;
    for (const f of frames) zMid += tip(f, 0).z / frames.length;
    const f0 = frameOf(rc.pitch, rc.yaw);
    const t0 = tip(f0, 0);
    let ay = Math.min(yTop - 0.6, t0.y - 0.9 * Math.max(0.3, t0.x - xWall));
    const anchor = (o) => V(xWall + 0.04, ay, zMid + o);
    // 外管、内杆的长度：最短时两段都不能顶穿对面，最长时还要重叠 0.12。够不着就把安装座往下挪
    let dMin = Infinity;
    let dMax = 0;
    for (let tries = 0; tries < 12; tries++) {
      dMin = Infinity;
      dMax = 0;
      for (const f of frames) {
        for (const o of [-0.07, 0.07]) {
          const dd = tip(f, o).distanceTo(anchor(o));
          dMin = Math.min(dMin, dd);
          dMax = Math.max(dMax, dd);
        }
      }
      if (2 * (dMin - 0.06) >= dMax + 0.12 || ay < g.shelfTopY + 0.7) break;
      ay -= 0.1;
    }
    const outerL = dMin - 0.06;
    const innerL = Math.max(0.3, dMax + 0.12 - outerL);
    if (innerL > dMin - 0.04) console.warn(`[第五关] 进币轨的斜撑缩到最短时内杆顶穿了墙上的安装座（两端距离 ${dMin.toFixed(2)} ~ ${dMax.toFixed(2)}，安装座 y = ${ay.toFixed(2)}）：角度范围太大`);
    // 两段杆的几何（沿局部 +y，从 0 到 L），按每帧的两端点摆
    const outerG = mergeGeometries([cyl(0.045, 0.045, 0, outerL, 12), cyl(0.06, 0.06, outerL - 0.07, outerL, 12)].map((q) => (q.index ? q.toNonIndexed() : q)), false);
    const innerG = cyl(0.028, 0.028, 0, innerL, 10);
    const outers = [];
    const inners = [];
    for (let i = 0; i < 2; i++) {
      const mo = new THREE.Mesh(outerG, M.chrome);
      const mi = new THREE.Mesh(innerG, M.chrome);
      mo.castShadow = mi.castShadow = true;
      root.add(mo, mi);
      outers.push(mo);
      inners.push(mi);
    }
    // 墙上的安装座 + 铰链销（固定）
    parts.add('gold', box(xWall, xWall + 0.05, ay - 0.14, ay + 0.14, zMid - 0.2, zMid + 0.2));
    parts.add('chrome', rod(V(xWall + 0.02, ay, zMid - 0.15), V(xWall + 0.02, ay, zMid + 0.15), 0.04, 10));
    const UPV = V(0, 1, 0);
    const a = V(0, 0, 0);
    const b = V(0, 0, 0);
    const dv = V(0, 0, 0);
    let ver = -1;
    return {
      update() {
        if (rail.ver === ver) return;
        ver = rail.ver;
        const f = { F: V(rail.from.x, rail.from.y, rail.from.z), d: V(rail.dir.x, rail.dir.y, rail.dir.z), ax: V(rail.axis.x, 0, rail.axis.z) };
        f.up = new THREE.Vector3().crossVectors(f.d, f.ax).normalize();
        if (f.up.y < 0) {
          f.up.negate();
          f.ax.negate();
        }
        for (let i = 0; i < 2; i++) {
          const o = i ? 0.07 : -0.07;
          a.copy(anchor(o));
          b.copy(tip(f, o));
          dv.subVectors(b, a).normalize();
          outers[i].position.copy(a);
          outers[i].quaternion.setFromUnitVectors(UPV, dv);
          inners[i].position.copy(b);
          inners[i].quaternion.setFromUnitVectors(UPV, dv.negate());
        }
      },
    };
  })();
  brace.update();

  // ---- 灯：牌子上下各一排（追逐），盒顶靠外的那一角一颗大信号灯 ----
  const bulbs = [];
  for (let i = 0; i < 5; i++) {
    const x = xi - 0.14 - (i / 4) * (w - 0.28);
    bulbs.push({ p: V(x, yTop + 0.08, z1 + 0.05), i, size: 0.7 });
    bulbs.push({ p: V(x, yTop + 1.18, z1 + 0.05), i: i + 5, size: 0.7 });
  }
  {
    const lx = xo + 0.3;
    const ly = topAt(lx);
    parts.add('gold', cyl(0.16, 0.2, ly - 0.08, ly + 0.23, 14).translate(lx, 0, zc));
    bulbs.push({ p: V(lx, ly + 0.31, zc), i: -1, size: 1.9 });
  }
  const bulbMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.085, 10, 7), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), bulbs.length);
  {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    bulbs.forEach((b, n) => {
      bulbMesh.setMatrixAt(n, m.compose(b.p, q, V(b.size, b.size, b.size)));
      bulbMesh.setColorAt(n, C_WARM);
    });
  }
  bulbMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  bulbMesh.frustumCulled = false;
  root.add(bulbMesh);

  const c = new THREE.Color();
  // ---- 角度表：进币盒前面、左侧墙顶上一块往后仰的小灯箱，显示当前的俯仰 / 朝向、在范围里的位置和按键 ----
  const gauge = (() => {
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 256;
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    const W = Math.min(1.3, xi - xo - 0.2);
    const H = W / 2;
    const tilt = 55 * DEG; // 灯箱和水平面的夹角（下沿靠玩家，往后仰）
    const cx = (xi + xo) / 2;
    const zf = z1 + 0.15 + H * Math.cos(tilt); // 下沿（靠玩家）
    const zb = z1 + 0.15; // 上沿（靠进币盒）
    const y0 = yTop + 0.08;
    const y1 = y0 + H * Math.sin(tilt);
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
    panel.position.set(cx, (y0 + y1) / 2, (zf + zb) / 2);
    panel.rotation.x = -(Math.PI / 2 - tilt);
    root.add(panel);
    // 背板（深色，比灯面往后让 0.03）+ 金框 + 两根撑脚
    const n = V(0, Math.cos(tilt), Math.sin(tilt)); // 灯面的法线
    const c00 = V(cx - W / 2, y0, zf);
    const c10 = V(cx + W / 2, y0, zf);
    const c01 = V(cx - W / 2, y1, zb);
    const c11 = V(cx + W / 2, y1, zb);
    const backG = new THREE.PlaneGeometry(W + 0.08, H + 0.08);
    backG.rotateY(Math.PI); // 朝后
    backG.rotateX(-(Math.PI / 2 - tilt));
    backG.translate(cx - n.x * 0.03, (y0 + y1) / 2 - n.y * 0.03, (zf + zb) / 2 - n.z * 0.03);
    parts.add('dark', backG);
    for (const [a, b] of [
      [c00, c10],
      [c01, c11],
      [c00, c01],
      [c10, c11],
    ]) {
      parts.add('gold', rod(a.clone().addScaledVector(n, 0.005), b.clone().addScaledVector(n, 0.005), 0.025, 8));
    }
    for (const sx of [-0.35, 0.35]) parts.add('chrome', rod(V(cx + sx * W, yTop, zb - 0.05), V(cx + sx * W, y1 - 0.05, zb + 0.02).addScaledVector(n, -0.04), 0.03, 8));
    parts.add('gold', box(cx - W / 2 - 0.04, cx + W / 2 + 0.04, yTop, y0, zb - 0.1, zf + 0.05));

    let key = '';
    const draw = (pitch, yaw, active) => {
      const k = `${Math.round(pitch)},${Math.round(yaw)},${active ? 1 : 0}`;
      if (k === key) return;
      key = k;
      const x = cv.getContext('2d');
      x.fillStyle = '#0b0820';
      x.fillRect(0, 0, 512, 256);
      x.strokeStyle = active ? '#7dff9a' : '#ffc94a';
      x.lineWidth = 6;
      x.strokeRect(5, 5, 502, 246);
      x.textBaseline = 'middle';
      const row = (y, name, val, lo, hi, color, tag0, tag1) => {
        x.font = `800 34px ${FONT_CJK}`;
        x.textAlign = 'left';
        x.fillStyle = '#cfd6ff';
        x.fillText(name, 22, y);
        x.font = `900 40px ${FONT_CJK}`;
        x.fillStyle = color;
        x.textAlign = 'right';
        x.fillText(`${Math.round(val)}°`, 210, y);
        // 刻度条：当前角度在范围里的位置
        const bx = 230;
        const bw = 258;
        x.fillStyle = 'rgba(255,255,255,0.14)';
        x.fillRect(bx, y - 9, bw, 18);
        const u = (val - lo) / Math.max(1e-6, hi - lo);
        x.fillStyle = color;
        x.fillRect(bx, y - 9, bw * u, 18);
        x.fillStyle = '#fff';
        x.fillRect(bx + bw * u - 3, y - 16, 6, 32);
        x.font = `700 20px ${FONT_CJK}`;
        x.fillStyle = 'rgba(220,225,255,0.7)';
        x.textAlign = 'left';
        x.fillText(tag0, bx, y + 30);
        x.textAlign = 'right';
        x.fillText(tag1, bx + bw, y + 30);
      };
      row(50, '俯仰', pitch, rail.pitchRange[0], rail.pitchRange[1], '#ffd34a', '平 · 送得远', '陡 · 落得近');
      row(138, '朝向', yaw, rail.yawRange[0], rail.yawRange[1], '#6ee7ff', '垂直侧墙', '朝外');
      x.font = `800 27px ${FONT_CJK}`;
      x.textAlign = 'center';
      x.fillStyle = active ? '#7dff9a' : '#ffffff';
      x.fillText(active ? '调整中' : '进币轨角度', 256, 222); // 按键说明在新手教程里
      tex.needsUpdate = true;
    };
    draw(rail.pitch, rail.yaw, false);
    return { panel, draw };
  })();

  return {
    railView,
    gauge,
    update(dt, time, rules) {
      gauge.draw(rail.pitch, rail.yaw, rail.steering > 0);
      railView.update(dt);
      brace.update();
      const kick = rail.kick; // 刚放进一枚硬币 = 1，之后衰减
      const sb = (rules && rules.superBlend) || 0;
      for (let n = 0; n < bulbs.length; n++) {
        const b = bulbs[n];
        if (b.i < 0) {
          // 信号灯：平时绿色慢慢呼吸，放进一枚硬币时亮一下
          c.copy(C_SIGNAL).multiplyScalar(0.85 + 0.25 * Math.sin(time * 8));
        } else {
          // 两排小灯隔一颗亮一颗，一格一格往前走（同第三关）
          const on = (b.i + Math.floor(time * 6)) % 2 === 0;
          c.copy(C_WARM).multiplyScalar(on ? 1.0 : 0.3);
        }
        if (sb > 0) c.lerp(C_SUPER, sb * 0.6);
        if (kick > 0) c.lerp(C_FLASH, kick);
        bulbMesh.setColorAt(n, c);
      }
      bulbMesh.instanceColor.needsUpdate = true;
    },
  };
}

// 共用的进币轨画面把每个零件都建成了单独的网格（十几个 draw call）。不改 common/ 里的代码，
// 只把它建好的静态零件按材质合并（同第三关的 _compactRail）
function compactRail(rv) {
  const by = new Map();
  for (const m of [...rv.frame.children]) {
    if (!m.isMesh) continue;
    m.updateMatrix();
    const geo = m.geometry.clone().applyMatrix4(m.matrix);
    if (!by.has(m.material)) by.set(m.material, []);
    by.get(m.material).push(geo.index ? geo.toNonIndexed() : geo);
    rv.frame.remove(m);
    m.geometry.dispose();
  }
  let first = true;
  for (const [mat, list] of by) {
    const m = new THREE.Mesh(mergeGeometries(list, false), mat);
    m.castShadow = first; // 只让金属片投影
    m.receiveShadow = true;
    first = false;
    rv.frame.add(m);
  }
}

// ---------- 贴图：左半边是「投币」牌子（同第三关左边进币盒的牌子），右半边是斜条纹 ----------

function inletTexture() {
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 256;
  const gx = cv.getContext('2d');

  // 牌子：红到品红的底、一圈发光的金框、一枚金币 + 朝右（朝机器中间）的箭头、「投 币」
  {
    const w = 256;
    const h = 256;
    const bg = gx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#ff5a3a');
    bg.addColorStop(1, '#c0146e');
    gx.fillStyle = bg;
    gx.fillRect(0, 0, w, h);
    gx.save();
    gx.lineJoin = 'round';
    gx.strokeStyle = '#ffe680';
    gx.shadowColor = '#ffe680';
    gx.shadowBlur = 12;
    gx.lineWidth = 6;
    gx.beginPath();
    gx.roundRect(12, 12, w - 24, h - 24, 22);
    gx.stroke();
    gx.shadowBlur = 0;
    gx.strokeStyle = 'rgba(255,255,255,0.85)';
    gx.lineWidth = 2;
    gx.stroke();
    gx.restore();
    const cx = w / 2 - 46;
    const cy = h * 0.4;
    const cg = gx.createRadialGradient(cx - 10, cy - 10, 4, cx, cy, 50);
    cg.addColorStop(0, '#fff6c0');
    cg.addColorStop(0.6, '#ffc23a');
    cg.addColorStop(1, '#c97a10');
    gx.fillStyle = cg;
    gx.beginPath();
    gx.arc(cx, cy, 50, 0, TAU);
    gx.fill();
    gx.lineWidth = 5;
    gx.strokeStyle = '#8a4a00';
    gx.stroke();
    gx.fillStyle = '#a05a00';
    gx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      const rr = i % 2 ? 26 * 0.45 : 26;
      gx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
    }
    gx.closePath();
    gx.fill();
    gx.save();
    gx.translate(w / 2 + 52, cy);
    gx.fillStyle = '#ffffff';
    gx.shadowColor = '#ffffff';
    gx.shadowBlur = 14;
    gx.beginPath();
    gx.moveTo(-26, -20);
    gx.lineTo(6, -20);
    gx.lineTo(6, -42);
    gx.lineTo(52, 0);
    gx.lineTo(6, 42);
    gx.lineTo(6, 20);
    gx.lineTo(-26, 20);
    gx.closePath();
    gx.fill();
    gx.restore();
    gx.save();
    gx.font = `900 50px ${FONT_CJK}`;
    gx.textAlign = 'center';
    gx.textBaseline = 'middle';
    gx.lineJoin = 'round';
    gx.lineWidth = 9;
    gx.strokeStyle = 'rgba(10,6,30,0.95)';
    gx.strokeText('投 币', w / 2, h * 0.8);
    gx.shadowColor = '#ffb020';
    gx.shadowBlur = 20;
    gx.fillStyle = '#fff6c8';
    gx.fillText('投 币', w / 2, h * 0.8);
    gx.restore();
  }

  // 斜条纹：黄底品红条
  {
    const x0 = 256;
    const w = 256;
    const h = 256;
    gx.save();
    gx.beginPath();
    gx.rect(x0, 0, w, h);
    gx.clip();
    gx.fillStyle = '#ffd24a';
    gx.fillRect(x0, 0, w, h);
    gx.fillStyle = '#c0146e';
    const dd = 48;
    for (let x = x0 - h; x < x0 + w + h; x += dd) {
      gx.beginPath();
      gx.moveTo(x, h);
      gx.lineTo(x + dd / 2, h);
      gx.lineTo(x + dd / 2 + h, 0);
      gx.lineTo(x + h, 0);
      gx.closePath();
      gx.fill();
    }
    gx.restore();
  }

  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
