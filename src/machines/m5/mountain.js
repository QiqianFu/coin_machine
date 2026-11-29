// 第五关的雪山（画面）：山体、冰沟、冰崖（后挡板）、山顶的雪炮、嵌在冰壁里的显示器、灯、雪花、极光。
// 物理在 snow.js（冰沟和雪炮），这里按同一份几何画：冰沟的网格就是物理那张三角网格，雪炮的姿态读 sim.ext.cannon。
//
// 山体是一张高度场网格（x、z 上等距取样，每个点一个高度 H(x, z)）：
//   · 几座高斯山峰叠加 + 山脊噪声：左边的主峰最高（约 15），右肩矮一截（金库冻在那里），后面一道山脊，两翼后面各一座矮山。左右不对称
//   · 中间凿出一道 V 形的谷：谷里（|x| < 5.2）就是冰沟（高度 = 冰沟表面往下 0.06，被冰沟的网格盖住），谷外按坡度往两边抬起来，
//     和原来的山取较低的那个 → 中间比两侧低
//   · 沟顶后面一堵冰壁（显示器嵌在里面），冰壁前面是雪炮站的平台
//   · 后挡板正面以前（z > wallZ）是推币机本体，不画山；两边往前是越来越矮的山脚，避开两翼（接币板 / 冰湖）
//   · 金库那里挖一个平台（金库立在上面）
// 顶点色：缓坡是雪（白），陡坡是冰（蓝），很陡的地方是岩石（深蓝灰），再加一点噪声。
import * as THREE from 'three';
import { fbm, ridged, snowSlopeTexture, neonSign, flakeTexture, auroraTexture } from './snowArt.js';
import { box, cyl, lathe, rod, ring, ball, merge, TAU, DEG } from './kit.js';
import { createPines } from '../../scenery/pine.js';
import { createRocks } from '../../scenery/rocks.js';
import { loadPerfMode } from '../../perf.js';

const UP = new THREE.Vector3(0, 1, 0);
// 沟顶后面那道冰壁（显示器嵌在里面）：半宽、顶的高度
const WALL_HX = 3.9;
const WALL_TOP = 14.8;
// 显示器（核心按第一关背板排版的 8 × 7.6）缩放到多大、中心放在多高
const SCREEN_K = 0.72;
const SCREEN_Y = 11.45;
const smooth01 = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const AXIS_Z = new THREE.Vector3(0, 0, 1);

export function buildMountain({ scene, view, sim, cfg, M, parts, bulbs, root }) {
  const g = cfg.geo;
  const sc = cfg.snow;
  const slope = sim.ext.slope;
  const cannon = sim.ext.cannon;
  const L = slope.L;
  const wallZ = L.wallZ;
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const std = (o) => new THREE.MeshStandardMaterial(o);
  const lit = (color) => new THREE.MeshBasicMaterial({ color, toneMapped: false });
  const fin = cfg.finale || {};
  const vc = fin.vault || null;
  const bc = cfg.board;
  const DL = sim.ext.disc.layout;
  const BACK = g.halfW + g.sideT + 0.3;

  // ================= 核心画的、雪山里不要的东西 =================
  // 背后的机壳、顶罩、顶罩下沿的灯条、两根立柱正面的竖灯带（核心 view.js 直接加进 scene 的网格，没有名字，按位置认）
  {
    const L0 = sim.layout;
    const hide = [];
    for (const o of scene.children) {
      if (!o.isMesh || !o.geometry || o.geometry.type !== 'BoxGeometry') continue;
      const p = o.position;
      const prm = o.geometry.parameters;
      const near = (a, b) => Math.abs(a - b) < 0.02;
      if (near(p.z, g.backWallZ - 1.35) && prm.width > 2 * g.halfW) hide.push(o); // 背后的机壳
      else if (p.y > g.topY - 0.1 && p.y < g.topY + 1.0 && prm.width >= 2 * g.halfW - 0.01) hide.push(o); // 顶罩、灯条
      else if (near(Math.abs(p.x), g.halfW + g.sideT * 0.5) && near(p.z, L0.glassZ1 + 0.02)) hide.push(o); // 立柱灯带
    }
    for (const o of hide) o.visible = false;
  }

  // 核心的机身材质改成冰：两层台面像是在山脚的冰里凿出来的
  M.wall.color.set(0x5fa6d8);
  M.wall.roughness = 0.2;
  M.wall.metalness = 0.15;
  M.wall.emissive = new THREE.Color(0x061c34);
  M.shell.color.set(0x3f7cb0);
  M.shell.roughness = 0.3;
  M.shell.metalness = 0.1;
  M.shell.emissive = new THREE.Color(0x061a30);
  M.dark.color.set(0x0d2a4a);
  M.dark.roughness = 0.4;
  M.dark.emissive = new THREE.Color(0x02101e);
  M.bedSide.color.set(0x9fd6ff);
  M.bedSide.metalness = 0.3;

  // ================= 材质 =================
  const mats = {
    terrain: std({ vertexColors: true, roughness: 0.78, metalness: 0.0, envMapIntensity: 0.35 }),
    // 冰沟：雪和冰两种表面混在一张网格上，按顶点的 aIce 切粗糙度和清漆（见下面「冰沟」一段）
    slope: slopeMaterial(snowSlopeTexture({ halfW: L.halfW, len: L.len, tracks: (sc.bumps && sc.bumps.tracks) || [] }), (sc.bumps && sc.bumps.rocks) || [], L.wallZ),
    ice: new THREE.MeshPhysicalMaterial({ color: 0x6fb8e8, roughness: 0.12, metalness: 0.0, clearcoat: 1, clearcoatRoughness: 0.1, emissive: 0x0c3a68, emissiveIntensity: 0.4, envMapIntensity: 1.1 }),
    crystal: new THREE.MeshPhysicalMaterial({ color: 0xc8f4ff, transparent: true, opacity: 0.72, roughness: 0.05, metalness: 0.0, emissive: 0x2ab4ff, emissiveIntensity: 0.6, depthWrite: true }),
    snow: std({ color: 0xd6e6f8, roughness: 0.85, metalness: 0, emissive: 0x16243a, emissiveIntensity: 0.3 }),
    rock: std({ color: 0x3a5478, roughness: 0.75, metalness: 0.1 }),
    stripe: std({ map: stripeTexture(), roughness: 0.3, metalness: 0.3 }),
    neonC: lit(0x4ff0ff),
    neonM: lit(0xff4fd8),
    neonG: lit(0xffc23a),
  };

  // ================= 山体 =================
  const lipH = (x) => L.heightAt(Math.max(-5.2, Math.min(5.2, x)), wallZ);
  // 金库下面的平台
  // 金库坐的平台（比冰块底低一点，冰块下面垫一圈岩座，见下面「金库的岩座」）；cliffZ 以后是背后的岩壁
  const vaultPad = vc ? { x: vc.x, z: vc.z, y: vc.y - 1.2, r: 2.3, cliffZ: vc.z - (vc.d || 1.3) / 2 - 0.75, cliffTop: vc.y + 5.3 } : null;
  // 飘台的冰台：峰顶削平的地方（台面比飘台的盘底低一点，飘台在上面慢慢转、轻轻上下浮）
  const dk = fin.deck || null;
  const DECK_S = dk ? dk.scale ?? 1 : 1;
  const deckPad = dk ? { x: dk.x, z: dk.z, y: dk.y - 0.14 * DECK_S - 0.3 - 0.35, top: dk.y - 0.14 * DECK_S - 0.18, r: 1.9 } : null;
  // 接币板的板面（世界坐标里的一条斜线）：山脚不能伸到板前面
  const cb = Math.cos(bc.yaw);
  const sb = Math.sin(bc.yaw);
  // 左翼（接币板 + 两边的冰岩柱）在它自己坐标里的半宽：冰岩柱外沿是 W + 0.7 ~ 1.1 再加锯齿
  const W_WING = bc.halfW + 1.35;
  const boardZAt = (x) => {
    // 板面 z = origin.z − lx·sin(yaw)，lx = (x − origin.x)/cos(yaw)
    const lx = (x - bc.origin.x) / cb;
    return bc.origin.z - lx * sb;
  };
  const C = DL.center;
  const H = (x, z) => {
    // 山峰：左高右低，后面一道山脊
    let h = -4.5;
    h += 19 * Math.exp(-((x + 6.8) ** 2) / 26 - ((z + 14.5) ** 2) / 34);
    h += 13 * Math.exp(-((x - 6.8) ** 2) / 18 - ((z + 12.5) ** 2) / 26);
    h += 11 * Math.exp(-(x ** 2) / 90 - ((z + 20) ** 2) / 30);
    h += 9 * Math.exp(-((x + 15) ** 2) / 26 - ((z + 10) ** 2) / 30);
    h += 8 * Math.exp(-((x - 15.5) ** 2) / 22 - ((z + 9) ** 2) / 28);
    h += 3.6 * ridged(x * 0.17 + 3.1, z * 0.17 + 1.7) - 0.9 + 1.3 * fbm(x * 0.22, z * 0.22, 2) + 0.55 * fbm(x * 0.7, z * 0.7, 3);
    const s = wallZ - z;
    const ax = Math.abs(x);
    // 沟顶：雪炮站的平台 + 后面的冰壁（显示器嵌在里面）。冰壁往后是一道往下收的斜坡（从山后面看不是一堵竖直的墙）
    if (s >= L.len - 0.01 && s < L.len + 5 && ax < 5.2) {
      const t = s - L.len;
      if (t < 0.45) return L.topY - 0.06;
      // 冰壁背后往下收成一道参差的雪坡、两肩圆下去（从山后面看不是一块方墙）
      const back = Math.max(0, t - 1.3) * (1.7 + 0.6 * fbm(x * 0.9, z * 0.9, 2));
      const shoulder = 1.6 * smooth01(WALL_HX - 1.6, WALL_HX, ax);
      if (ax < WALL_HX) return Math.max(h, WALL_TOP - back - shoulder + 0.35 * fbm(x * 1.3, z * 1.3, 2) + 0.5 * ridged(x * 0.6 + 2, z * 0.6, 2) * smooth01(0.6, 2.0, t));
      return Math.max(h, L.topY + 1 - back * 0.3);
    }
    // V 形的谷：谷里就是冰沟（被冰沟的网格盖住）；谷外从沟沿往两边按 2.3 的坡度抬起来，和山取较低的那个。
    // 沟里有雪包，山体网格（0.42 一格）插值出来的面在雪包之间的凹处会顶出冰沟的面，所以沟沿以内用往下压的包络（L.lowAt）
    if (s > -0.01 && s < L.len + 0.4) {
      // 沟沿以内用冰沟的「往下压的包络」（每点取周围 0.85 以内的最低点），山体的插值面一定在冰沟表面以下
      if (ax < 5.2) {
        const k = smooth01(4.75, 5.05, ax);
        return (L.lowAt(x, z) - 0.12) * (1 - k) + (L.heightAt(x, z) - 0.06) * k;
      }
      const v = L.heightAt(Math.sign(x) * 5.2, z) + (ax - 5.2) * (2.3 + 0.5 * fbm(x * 0.7, z * 0.7, 2));
      h = Math.min(h, v);
    }
    // 后挡板以前：中间是推币机，两边是往前越来越矮的山脚
    if (z > wallZ) {
      if (Math.abs(x) < BACK + 0.25) return -20;
      const lip = Math.min(h, lipH(x) + Math.max(0, Math.abs(x) - 5.2) * 2.3);
      h = Math.min(h, lip - (z - wallZ) * 1.6);
      // 接币板前面挖掉；板的右边（板和机身之间）不挖，让山脚接着往前、往下延伸，把机身和左翼之间那道空档填上
      if (x < 0 && z > boardZAt(x) - 1.3) {
        const dx = x - bc.origin.x;
        const dz = z - bc.origin.z;
        if (dx * cb - dz * sb < W_WING) return -20;
      }
      if (x > 0 && Math.hypot(x - C.x, z - C.z) < 5.2) return -20;
    }
    // 金库的平台
    if (vaultPad) {
      const d = Math.hypot(x - vaultPad.x, (z - vaultPad.z) * 1.3);
      if (d < vaultPad.r) h = Math.min(h, vaultPad.y);
      else if (d < vaultPad.r + 1.6) h = Math.min(h, vaultPad.y + (d - vaultPad.r) * 2.2);
      // 金库背后一道岩壁（右肩往上抬）：提升管藏在里面，顶上的冰洞经一截带顶的雪槽把币送进柜顶的进料斗
      const dz = vaultPad.cliffZ - z;
      if (dz > 0) {
        const dx = Math.abs(x - vaultPad.x);
        const cliff = vaultPad.cliffTop + 0.6 * fbm(x * 0.8, z * 0.8, 2) + 0.7 * ridged(x * 0.5 + 1, z * 0.5, 2) - Math.max(0, dx - 1.2) * 1.5 - Math.max(0, dz - 1.6) * 1.3;
        h = Math.max(h, Math.min(cliff, vaultPad.y + dz * 9));
      }
    }
    // 飘台坐的峰顶：削平一小块（冰台从这里立起来）
    if (deckPad) {
      const d = Math.hypot(x - deckPad.x, z - deckPad.z);
      if (d < deckPad.r) h = Math.min(h, deckPad.y);
      else h = Math.min(h, deckPad.y + (d - deckPad.r) * 1.4);
    }
    return h;
  };

  const quality = loadPerfMode();
  const seam = [];
  {
    const X0 = -22;
    const X1 = 22;
    const Z0 = -26.3;
    const Z1 = 3.7;
    const STEP_X = 0.42;
    const STEP_Z = 0.4;
    const nx = Math.round((X1 - X0) / STEP_X) + 1;
    const nz = Math.round((Z1 - Z0) / STEP_Z) + 1;
    const hs = new Float32Array(nx * nz);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) hs[j * nx + i] = H(X0 + i * STEP_X, Z0 + j * STEP_Z);
    const pos = [];
    const col = [];
    const nor = [];
    const idx = [];
    const map = new Int32Array(nx * nz).fill(-1);
    const c = new THREE.Color();
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const h = hs[j * nx + i];
        if (h < -15) continue;
        const x = X0 + i * STEP_X;
        const z = Z0 + j * STEP_Z;
        const hl = hs[j * nx + Math.max(0, i - 1)];
        const hr = hs[j * nx + Math.min(nx - 1, i + 1)];
        const hd = hs[Math.max(0, j - 1) * nx + i];
        const hu = hs[Math.min(nz - 1, j + 1) * nx + i];
        const dx = ((hr < -15 ? h : hr) - (hl < -15 ? h : hl)) / (2 * STEP_X);
        const dz = ((hu < -15 ? h : hu) - (hd < -15 ? h : hd)) / (2 * STEP_Z);
        const n = V(-dx, 1, -dz).normalize();
        map[j * nx + i] = pos.length / 3;
        // 机身两侧的山脚：被机身挖掉的那一列旁边的第一列顶点贴到机身外壁里面（x = halfW + sideT − 0.05），
        // 不然网格按 0.42 一格切，山脚和机身外壁之间会留一道能看穿的缝
        let px = x;
        if (z > wallZ - 0.01 && Math.abs(x) < BACK + 1.2) {
          const inner = x > 0 ? hl : hr;
          if (inner < -15) px = Math.sign(x) * (g.halfW + g.sideT - 0.05);
        }
        pos.push(px, h, z);
        nor.push(n.x, n.y, n.z);
        // 颜色：缓 = 雪，陡 = 冰，很陡 = 岩石；越高越白
        const k = n.y;
        const nn = fbm(x * 0.9 + 7, z * 0.9, 3);
        if (k > 0.8 - 0.08 * nn) c.setRGB(0.8, 0.88, 0.98);
        else if (k > 0.55 + 0.1 * nn) c.setRGB(0.3, 0.56, 0.86).lerp(new THREE.Color(0.8, 0.88, 0.98), (k - 0.55) / 0.25);
        else c.setRGB(0.1, 0.15, 0.28).lerp(new THREE.Color(0.25, 0.48, 0.78), Math.max(0, k / 0.55));
        // 越低越暗（山脚在阴影里），再加一点噪声
        c.multiplyScalar((0.82 + 0.18 * nn) * (0.62 + 0.38 * Math.min(1, Math.max(0, (h + 3) / 12))));
        col.push(c.r, c.g, c.b);
      }
    }
    for (let j = 0; j + 1 < nz; j++) {
      for (let i = 0; i + 1 < nx; i++) {
        const a = map[j * nx + i];
        const b = map[j * nx + i + 1];
        const d = map[(j + 1) * nx + i];
        const e = map[(j + 1) * nx + i + 1];
        if (a < 0 || b < 0 || d < 0 || e < 0) continue;
        idx.push(a, d, b, b, d, e);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    const m = new THREE.Mesh(geo, mats.terrain);
    m.receiveShadow = true;
    // 山体不投影（阴影那一遍省 1.2 万个三角形）：山在机器后面，主光从前上方来，它的影子基本只落在它自己身上
    m.castShadow = false;
    root.add(m);
    // 山脚的切口：后挡板以前、被机身 / 接币板 / 冰湖挖掉的那一圈网格边（有效顶点旁边就是挖掉的格子）。
    // 这条边是 0.42 一格的锯齿，近看是拼接缝，雪岩就沿着它撒（见下面「雪岩」）
    for (let j = 0; j < nz; j++) {
      for (let i = 0; i < nx; i++) {
        const k = map[j * nx + i];
        if (k < 0) continue;
        const z = Z0 + j * STEP_Z;
        if (z < wallZ - 0.6) continue;
        let cut = j === nz - 1; // 网格最前面那一排也是切口
        for (const [di, dj] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
          const ii = i + di;
          const jj = j + dj;
          if (ii >= 0 && ii < nx && jj >= 0 && jj < nz && map[jj * nx + ii] < 0) cut = true;
        }
        if (cut) seam.push({ x: pos[k * 3], y: pos[k * 3 + 1], z, gx: X0 + i * STEP_X });
      }
    }
  }

  // ================= 冰沟（物理那张网格）=================
  // 白雪上的起伏光靠光照看不出来，顶点色把它「画」出来（都按物理网格的高度算，看到的就是算的）：
  //   · 背光面（法线背着主光）和凹处（比周围低：雪包之间、台阶脚下）压成偏蓝的阴影色，越深越蓝
  //   · 包顶、台阶边缘（比周围高）提亮成白雪
  //   · 露头的岩石（masks.rock）是深色岩石，冰棱、浅槽底、被风刮得很陡的坎（masks.ice + 坡度）是透亮的蓝冰
  //   · 沟口那一段光冰区整体偏冰蓝
  // 材质按每个顶点的「冰面程度」（aIce）在雪（粗糙、无清漆）和冰（光滑、清漆）之间切（onBeforeCompile 打补丁）
  {
    const v = L.mesh.vertices;
    const nxS = L.nx;
    const nsS = L.ns;
    const Yg = L.Y;
    const st = L.step;
    const uv = [];
    const col = [];
    const iceA = [];
    // 主光（核心 view.js 的 keyLight，从右前上方来）
    const kl = view.keyLight;
    const ld = kl ? kl.position.clone().sub(kl.target.position).normalize() : V(0.25, 0.8, 0.55).normalize();
    const relief = (i, j) => Yg[j * nxS + i] - L.S[j] - L.bankY(L.xs[i]);
    const at = (i, j) => Yg[Math.min(nsS - 1, Math.max(0, j)) * nxS + Math.min(nxS - 1, Math.max(0, i))];
    const cSnow = new THREE.Color(0.9, 0.93, 0.98);
    const cShade = new THREE.Color(0.44, 0.55, 0.84);
    const cDeep = new THREE.Color(0.27, 0.37, 0.72);
    const cIce = new THREE.Color(0.34, 0.66, 0.96);
    const cRock = new THREE.Color(0.35, 0.42, 0.6);
    const cTrack = new THREE.Color(0.72, 0.8, 0.95);
    const c = new THREE.Color();
    const n = new THREE.Vector3();
    const n0 = new THREE.Vector3();
    for (let j = 0; j < nsS; j++) {
      for (let i = 0; i < nxS; i++) {
        const k = j * nxS + i;
        const x = L.xs[i];
        const s = L.sN[j];
        uv.push((x + L.halfW) / (2 * L.halfW), s / L.len);
        // 法线（网格上的中心差分）和不带起伏的法线
        const gx = (at(i + 1, j) - at(i - 1, j)) / ((Math.min(nxS - 1, i + 1) - Math.max(0, i - 1)) * st);
        const gs = (at(i, j + 1) - at(i, j - 1)) / ((Math.min(nsS - 1, j + 1) - Math.max(0, j - 1)) * st); // 往山里（−z）的坡
        n.set(-gx, 1, gs).normalize();
        const bx = (L.bankY(x + 0.05) - L.bankY(x - 0.05)) / 0.1;
        const bs = Math.tan(L.angleAt(s));
        n0.set(-bx, 1, bs).normalize();
        // 背光：相对于平坡的受光比例
        const lit0 = Math.max(0.2, n0.dot(ld));
        const lit = Math.max(0, n.dot(ld)) / lit0;
        // 凹凸：比周围（半径约 0.6）的平均低多少（扣掉平坡本身的高度）
        let sum = 0;
        let cnt = 0;
        for (let dj = -3; dj <= 3; dj++) {
          for (let di = -3; di <= 3; di++) {
            const ii = i + di;
            const jj = j + dj;
            if (ii < 0 || jj < 0 || ii >= nxS || jj >= nsS) continue;
            sum += relief(ii, jj);
            cnt++;
          }
        }
        const cav = sum / cnt - relief(i, j); // > 0：凹处
        // 起伏有多陡（扣掉平坡）：陡坎被风刮成冰
        const steep = Math.hypot(gx - bx, gs - bs);
        const rock = L.masks.rock[k];
        const iceM = Math.min(1, Math.max(L.masks.ice[k], smooth01(0.95, 1.5, steep) * 0.8));
        const lower = 1 - smooth01(sc.snowFrom - 0.6, sc.snowFrom + 0.6, s); // 沟口的光冰区
        const bank = smooth01(3.4, 5.2, Math.abs(x)); // 沟两边的冰坡
        // 底色：雪
        c.copy(cSnow);
        // 背光面、凹处 → 偏蓝的阴影
        const shade = Math.min(1, Math.max(0, (1 - lit) * 2.4) + Math.max(0, cav) * 6);
        c.lerp(cShade, Math.min(1, shade));
        c.lerp(cDeep, Math.min(1, Math.max(0, cav - 0.12) * 4) * 0.8);
        // 包顶、边缘提亮
        if (cav < 0) c.lerp(cSnow, Math.min(1, -cav * 6));
        // 受光面再亮一点（不超过 1）
        if (lit > 1) c.multiplyScalar(Math.min(1.06, lit));
        // 雪道痕迹（贴图里有线，这里把整条压出来的道染灰蓝一点）
        c.lerp(cTrack, L.masks.track[k] * 0.25);
        // 冰：冰棱、槽底、陡坎、沟口光冰区、两边冰坡
        const ice = Math.min(1, Math.max(iceM, lower * 0.75, bank * 0.6));
        c.lerp(cIce, ice * 0.7);
        // 岩石：深色，带一点明暗（受光面亮）
        // 岩石本身在材质里按形状函数画（边缘清楚），顶点色只把岩石一带压暗一点（远处看、贴图过滤之后不会发白）
        if (rock > 0) c.lerp(cRock, Math.min(1, rock) * 0.25);
        col.push(Math.min(1, c.r), Math.min(1, c.g), Math.min(1, c.b));
        iceA.push(rock > 0.4 ? 0 : ice);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setAttribute('aIce', new THREE.Float32BufferAttribute(iceA, 1));
    geo.setIndex(L.mesh.indices);
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mats.slope);
    m.receiveShadow = true;
    m.castShadow = true; // 雪包、台阶的影子落在坡上自己身上（起伏靠它读出来一部分）
    root.add(m);
    // 沟两边沿着沟沿的灯带（冰坡和山体交界那条线），一路从山顶到沟口
    const rim = [[], []];
    for (let j = 0; j < L.ns; j++) {
      const s = L.sN[j];
      for (const [k, sx] of [
        [0, -1],
        [1, 1],
      ]) {
        rim[k].push(V(sx * 5.05, L.heightAt(sx * 5.05, wallZ - s) + 0.08, wallZ - s));
      }
    }
    for (const [k, line] of rim.entries()) {
      chainPts(line, 0.55);
      parts.add(k ? 'neonM' : 'neonC', tubeGeo(line, 0.035));
    }
  }

  // ================= 冰崖（后挡板）=================
  {
    const W = g.halfW + g.sideT;
    parts.add('ice', box(-W, W, g.shelfTopY, sc.lipY, wallZ - 1.2, wallZ));
    // 沟口的亮边 + 冰崖正面嵌着的一排小冰柱
    parts.add('neonC', box(-g.halfW, g.halfW, sc.lipY - 0.035, sc.lipY + 0.005, wallZ - 0.02, wallZ + 0.02));
    for (let x = -g.halfW + 0.25; x < g.halfW; x += 0.42) {
      const len = 0.18 + 0.22 * Math.abs(Math.sin(x * 7.3));
      const cone = new THREE.ConeGeometry(0.05, len, 6);
      cone.rotateX(Math.PI);
      cone.translate(x, sc.lipY - 0.04 - len / 2, wallZ - 0.02);
      parts.add('crystal', cone);
    }
  }

  // ================= 雪炮 =================
  // 底座（雪里的岩石墩 + 金色转盘）不动；转台随 yaw 转，炮身随 pitch 俯仰。炮管后面一根粗管钻进身后的冰壁（硬币是从山里送来的）
  const P = cannon.pivot;
  const baseY = L.heightAt(P.x, P.z);
  const turret = new THREE.Group();
  turret.position.set(P.x, P.y, P.z);
  turret.scale.setScalar(cannon.barrel / 0.89); // 炮身按局部 0.89 长画的，放大到喷口正好在物理的炮口
  root.add(turret);
  const barrel = new THREE.Group();
  turret.add(barrel);
  let muzzleMat;
  let ringMat;
  {
    parts.add('rock', lathe([[1.2, baseY - 0.3], [1.15, baseY + 0.1], [0.95, P.y - 0.72], [0.8, P.y - 0.58], [0, P.y - 0.58]], 9).translate(P.x, 0, P.z));
    parts.add('snow', lathe([[1.45, baseY - 0.05], [1.2, baseY + 0.22], [0.6, baseY + 0.3], [0, baseY + 0.3]], 14).translate(P.x, 0, P.z));
    parts.add('gold', cyl(0.9, 0.9, P.y - 0.6, P.y - 0.47, 32).translate(P.x, 0, P.z));
    // 转台上的叉架（跟着 yaw 转）
    const yoke = new THREE.Mesh(
      merge([cyl(0.58, 0.62, -0.36, -0.22, 28), box(-0.66, -0.5, -0.3, 0.32, -0.25, 0.25), box(0.5, 0.66, -0.3, 0.32, -0.25, 0.25)]),
      mats.ice,
    );
    yoke.castShadow = true;
    turret.add(yoke);
    const hubs = new THREE.Mesh(merge([cyl(0.13, 0.13, 0, 0.1, 16).rotateZ(Math.PI / 2).translate(-0.71, 0.1, 0), cyl(0.13, 0.13, 0, 0.1, 16).rotateZ(Math.PI / 2).translate(0.62, 0.1, 0)]), M.gold);
    turret.add(hubs);
    ringMat = lit(0x4ff0ff);
    const ringBulbs = new THREE.Mesh(ring(0.64, 0.03, V(0, -0.3, 0), UP, 40, 6), ringMat);
    turret.add(ringBulbs);
    // 炮身：后面粗的风扇罩（红白条纹） + 往前收的喷口，喷口一圈霓虹。局部 +z = 炮管方向，转轴在原点
    barrel.position.y = 0.1;
    const housing = new THREE.Mesh(merge([cyl(0.5, 0.5, -0.55, 0.2, 28).rotateX(Math.PI / 2)]), mats.stripe);
    housing.castShadow = true;
    // 喷口 + 两道箍 + 风扇罩的后盖（镀铬的圆盖，和喷口合成一个网格，少一次绘制）
    const nozzle = new THREE.Mesh(
      merge([cyl(0.46, 0.5, 0.2, 0.86, 28, true).rotateX(Math.PI / 2), ring(0.5, 0.05, V(0, 0, 0.2), AXIS_Z, 28, 6), ring(0.5, 0.05, V(0, 0, -0.55), AXIS_Z, 28, 6), new THREE.CircleGeometry(0.48, 24).rotateY(Math.PI).translate(0, 0, -0.56)]),
      M.chrome,
    );
    nozzle.castShadow = true;
    muzzleMat = lit(0xaaf6ff);
    const muzzle = new THREE.Mesh(ring(0.47, 0.055, V(0, 0, 0.88), AXIS_Z, 32, 8), muzzleMat);
    barrel.add(housing, nozzle, muzzle);
    // 喂料管：从炮身后面弯下去钻进冰壁
    const hose = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(0, 0.1, -0.55), V(0, 0.0, -1.0), V(0, -0.2, -1.5), V(0, 0.4, -2.2)]), 20, 0.16, 10),
      mats.rock,
    );
    turret.add(hose);
  }

  // ================= 显示器：嵌在沟顶后面的冰壁里 =================
  // 核心的显示器按第一关的背板排版（8 × 7.6，贴在 z = backWallZ 上）；这里整组缩小、挪到冰壁上
  const scr = view.screen;
  let scrBox = null;
  if (scr) {
    const r = scr.rect;
    const k = SCREEN_K;
    const cx = (r.x0 + r.x1) / 2;
    const cy = (r.y0 + r.y1) / 2;
    const target = V(0, SCREEN_Y, wallZ - L.len - 0.12);
    scr.group.scale.setScalar(k);
    scr.group.position.set(target.x - cx * k, target.y - cy * k, target.z - r.z * k);
    const hw = ((r.x1 - r.x0) / 2) * k;
    const hh = ((r.y1 - r.y0) / 2) * k;
    scrBox = { x0: target.x - hw, x1: target.x + hw, y0: target.y - hh, y1: target.y + hh, z: target.z };
    // 背板（屏幕后面的冰）+ 冰晶框 + 一圈灯泡
    parts.add('rock', box(scrBox.x0 - 0.1, scrBox.x1 + 0.1, scrBox.y0 - 0.1, scrBox.y1 + 0.1, target.z - 0.6, target.z - 0.01));
    const fr = 0.32;
    const frame = [];
    const shard = (x, y, w, h, rz) => {
      const geo = new THREE.OctahedronGeometry(1, 0);
      geo.scale(w, h, 0.3);
      geo.rotateZ(rz);
      geo.translate(x, y, target.z + 0.05);
      frame.push(geo);
    };
    for (let i = 0; i <= 10; i++) {
      const x = scrBox.x0 + ((scrBox.x1 - scrBox.x0) * i) / 10;
      shard(x, scrBox.y1 + fr * 0.6, 0.22, 0.32 + 0.3 * Math.abs(Math.sin(i * 2.7)), 0.2 * Math.sin(i * 5));
      shard(x, scrBox.y0 - fr * 0.6, 0.22, 0.25 + 0.15 * Math.abs(Math.sin(i * 3.1)), 0.2 * Math.sin(i * 4));
    }
    for (let i = 0; i <= 8; i++) {
      const y = scrBox.y0 + ((scrBox.y1 - scrBox.y0) * i) / 8;
      shard(scrBox.x0 - fr * 0.6, y, 0.3 + 0.25 * Math.abs(Math.sin(i * 1.9)), 0.22, Math.PI / 2 + 0.2 * Math.sin(i * 3));
      shard(scrBox.x1 + fr * 0.6, y, 0.3 + 0.25 * Math.abs(Math.sin(i * 2.3)), 0.22, Math.PI / 2 + 0.2 * Math.sin(i * 7));
    }
    parts.add('crystal', merge(frame));
    const zb = target.z + 0.32;
    chainPts([V(scrBox.x0 - 0.55, scrBox.y0 - 0.5, zb), V(scrBox.x0 - 0.55, scrBox.y1 + 0.55, zb), V(scrBox.x1 + 0.55, scrBox.y1 + 0.55, zb), V(scrBox.x1 + 0.55, scrBox.y0 - 0.5, zb)], 0.42);
  }

  // ================= 招牌（英文）：左边主峰上立着的霓虹字 =================
  {
    const sign = neonSign(['SNOW MOUNTAIN', 'LEVEL 5 · COIN STORM'], { color: '#bff6ff', glow: '#1fb6ff', w: 1024, h: 300 });
    const w = 6.2;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w / sign.aspect), new THREE.MeshBasicMaterial({ map: sign.texture, transparent: true, depthWrite: false, toneMapped: false }));
    const sx = 0;
    const sz = wallZ - L.len - 0.35;
    const sy = WALL_TOP + 0.95;
    m.position.set(sx, sy, sz);
    m.renderOrder = 6;
    root.add(m);
    // 招牌立在冰壁顶上：两根支架插进冰里
    for (const dx of [-2.2, 2.2]) parts.add('chrome', rod(V(dx, WALL_TOP - 0.3, sz - 0.05), V(dx, sy + 0.4, sz - 0.05), 0.06));
    root.userData.sign = m;
  }

  // ================= 金库的岩座、进料斗和雪槽 =================
  // 金库（冻在冰块里，冰块和换皮在 view.js 的 skinFinale）坐在右肩挖出来的平台上：冰块下面垫一圈岩座 + 雪堆，不再有伸到地下的腿。
  // 提升管藏在背后的岩壁里，币从岩壁上的冰洞出来，经一截带顶的雪槽进柜顶的进料斗（提升管的最后一个点就在进料斗里，
  // 币在里面才出现，看到的只是它从斗底掉进柜子）
  if (vc && sim.vault) {
    const G = sim.vault.geo;
    const W2 = G.w / 2 + 0.55; // 和 view.js 的冰块一样大
    const D2 = G.d / 2 + 0.5;
    const y0 = G.gateY - 0.55;
    const py = vaultPad.y;
    parts.add('rock', box(G.x - W2 - 0.12, G.x + W2 + 0.12, py - 0.8, y0 - 0.01, G.z - D2 - 0.12, G.z + D2 + 0.12));
    // 平台前沿外面山坡掉下去了：岩座往下接一截往外撇的岩根，从正面低处看不会像悬在半空
    parts.add('rock', lathe([[1.3, py - 4.5], [0.95, py - 0.75], [0, py - 0.75]], 7).scale(W2 + 0.9, 1, D2 + 0.6).translate(G.x, 0, G.z + 0.2));
    parts.add('neonC', box(G.x - W2 - 0.13, G.x + W2 + 0.13, y0 - 0.09, y0 - 0.03, G.z + D2 + 0.1, G.z + D2 + 0.15));
    // 岩座脚下的雪堆（一团团压扁的球）
    const lumps = [];
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * TAU;
      const r = 0.45 + 0.2 * Math.abs(Math.sin(i * 2.1));
      const g2 = new THREE.SphereGeometry(r, 10, 7);
      g2.scale(1.4, 0.6, 1.1);
      g2.translate(G.x + Math.cos(a) * (W2 + 0.2), py + 0.05, G.z + Math.sin(a) * (D2 + 0.2));
      lumps.push(g2);
    }
    parts.add('snow', merge(lumps));
    // 进料斗：柜顶入口上面一个带顶的冰斗，后面一截带顶的雪槽钻进岩壁
    const lh = G.lidHole || { x: G.x, z: G.z };
    const hy0 = G.top + 0.01;
    const hy1 = G.top + 0.95;
    parts.add('ice', box(lh.x - 0.5, lh.x + 0.5, hy0, hy1, lh.z - 0.5, lh.z + 0.5));
    parts.add('snow', box(lh.x - 0.58, lh.x + 0.58, hy1, hy1 + 0.14, lh.z - 0.58, lh.z + 0.58));
    parts.add('neonC', box(lh.x - 0.52, lh.x + 0.52, hy1 - 0.12, hy1 - 0.06, lh.z + 0.5, lh.z + 0.53));
    const cz1 = vaultPad.cliffZ - 1.1;
    parts.add('ice', box(lh.x - 0.36, lh.x + 0.36, hy1 - 0.62, hy1 - 0.05, cz1, lh.z - 0.45));
    parts.add('snow', box(lh.x - 0.46, lh.x + 0.46, hy1 - 0.05, hy1 + 0.1, cz1, lh.z - 0.4));
    // 雪槽两侧一串小灯（顺着送币的方向追逐）
    chainPts([V(lh.x + 0.42, hy1 + 0.12, cz1 + 0.2), V(lh.x + 0.42, hy1 + 0.12, lh.z - 0.45), V(lh.x + 0.6, hy1 + 0.2, lh.z + 0.45)], 0.3);
  }

  // ================= 飘台的冰台：左边主峰削平的峰顶上 =================
  if (deckPad) {
    const { x, z, top } = deckPad;
    // 冰台：九棱的冰柱（棱面反光，像一块凿出来的冰），根部往外撇、埋进山里，外面一圈积雪
    parts.add('ice', lathe([[2.9, deckPad.y - 2.6], [2.2, deckPad.y - 0.6], [1.75, deckPad.y + 0.1], [1.62, top - 0.1], [1.5, top], [0, top]], 9).rotateY(0.2).translate(x, 0, z));
    parts.add('snow', lathe([[2.5, deckPad.y - 0.5], [2.15, deckPad.y + 0.25], [1.85, deckPad.y + 0.35], [1.75, deckPad.y + 0.15]], 18).translate(x, 0, z));
    parts.add('neonGold', ring(1.52, 0.04, V(x, top + 0.005, z), UP, 56, 6));
    // 一圈往外斜的冰晶（比飘台的盘大一圈，转起来碰不到）
    const cr = [];
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * TAU + 0.3;
      const hgt = 0.9 + 0.5 * Math.abs(Math.sin(i * 2.7));
      const geo = new THREE.CylinderGeometry(0, 0.18, hgt, 6);
      geo.translate(0, hgt / 2, 0);
      geo.rotateZ(-0.35);
      geo.rotateY(-a);
      geo.translate(x + Math.cos(a) * 1.95, deckPad.y + 0.2, z + Math.sin(a) * 1.95);
      cr.push(geo);
    }
    parts.add('crystal', merge(cr));
  }

  // ================= 冰晶（山上发光的大冰晶簇）=================
  {
    const spots = [
      [-9.5, -6.5, 1.6],
      [-4.2, -16, 2.2],
      [9.6, -6.5, 1.3],
      [11.5, -11, 1.8],
      [-13, -7.5, 1.4],
      [3.8, -16.5, 1.5],
      [-6.6, -5.6, 1.0],
      [7.6, -5.4, 0.9],
    ];
    const geos = [];
    spots.forEach(([x, z, s], k) => {
      const y = H(x, z);
      if (y < -10) return;
      for (let i = 0; i < 4; i++) {
        const geo = new THREE.CylinderGeometry(0, 0.28 * s, 1.6 * s * (0.6 + 0.4 * Math.abs(Math.sin(k * 3 + i))), 6);
        geo.translate(0, 0.7 * s, 0);
        geo.rotateZ(0.5 * Math.sin(k * 7 + i * 2.3));
        geo.rotateX(0.45 * Math.cos(k * 5 + i * 1.7));
        geo.translate(x + 0.25 * Math.sin(i * 2), y - 0.1, z + 0.25 * Math.cos(i * 2));
        geos.push(geo);
      }
    });
    parts.add('crystal', merge(geos));
  }

  // ================= 雪松（scenery/pine.js：下垂的分瓣枝裙 + 着色器积雪，整片林子一次绘制）=================
  // [x, z, 大小, 挂不挂灯串]。高 = 3.1 × 大小。避开冰沟（|x| < 5.2）、沟沿灯带的山脊线（x ≈ ±5.6 ~ 6.8）、金库平台、
  // 飘台的冰台、两翼背后的冰崖；近处几棵挂灯串，远处的只是树
  const pineList = [
    [-7.6, -4.6, 0.95, 1],
    [-8.9, -6.3, 1.2, 1],
    [-7.9, -8.3, 0.8, 0],
    [7.4, -4.4, 0.9, 1],
    [8.7, -6.1, 1.1, 1],
    [-10.6, -10.4, 1.0, 0],
    [-11.4, -12.6, 1.4, 1],
    [-13.0, -11.0, 0.85, 0],
    [11.4, -11.4, 1.0, 0],
    [12.8, -13.2, 1.3, 1],
    [14.2, -11.6, 0.9, 0],
    [-15.6, -14.2, 1.5, 1],
    [-17.2, -12.8, 1.0, 0],
    [16.2, -15.0, 1.4, 1],
    [-18.6, -6.8, 1.3, 1],
    [-20.0, -9.0, 1.0, 0],
    [18.6, -6.4, 1.2, 1],
    [20.0, -9.4, 1.0, 0],
  ].filter(([x, z]) => H(x, z) > -10);
  // 一棵树在画面上一百来个像素：比画质档低一档（high 档每棵约 2600 个三角形，十几棵 4.7 万；按 high 是 12.5 万）
  const pines = createPines({
    trees: pineList.map(([x, z, s], k) => ({ x, z, y: H(x, z) - 0.15, height: 3.1 * s, seed: 101 + k * 17 })),
    snow: 0.85,
    seed: 5,
    quality: quality === 'high' ? 'mid' : 'low',
    // 夜里冷光下的雪松：针叶偏蓝绿、暗一点，和冰蓝的山体对得上
    colors: { needle: 0x1b4a3e, tip: 0x3f7f66, trunk: 0x3b2c26 },
  });
  root.add(pines.mesh);
  pineList.forEach(([, , , lights], i) => {
    if (lights) chainPts(pines.garland(i, { turns: 2.3, phase: i * 1.7, out: 0.03 }), 0.36);
  });

  // ================= 雪岩（scenery/rocks.js 的 kind: 'snow'）=================
  // 沿山脚切口（机身两侧、接币板后面、冰湖外圈）撒一串，盖住山体网格和机身 / 两翼之间的锯齿缝；
  // 再在雪松脚下、冰晶簇旁边零星放几块。冰沟里带碰撞的雪包、冰棱是物理网格，不在这里
  let rocks = null;
  {
    const rnd = mulberry(29);
    const items = [];
    const near = (x, z, d) => items.some((it) => Math.hypot(it.x - x, it.z - z) < d);
    for (const p of seam) {
      // 冰崖顶（沟口那一排）不撒：那是推币机正后方
      if (Math.abs(p.gx) < 5.4) continue;
      if (near(p.x, p.z, 0.85)) continue;
      const size = 0.38 + 0.5 * rnd() ** 1.5;
      items.push({ x: p.x, z: p.z, y: p.y - 0.3 * size, size, squash: 0.75 + 0.3 * rnd() });
    }
    // 机身和左翼之间那道楔形的空档（山脚在那里只有 −5 ~ −8 高，侧面低角度看是个黑坑）：堆一堆大雪岩，顶到左翼雪堆的高度
    for (let z = -4.1; z < -0.6; z += 0.75) {
      for (let x = -5.6; x > -8.5; x -= 0.8) {
        const dx = x - bc.origin.x;
        const dz = z - bc.origin.z;
        if (dx * cb - dz * sb < W_WING + 0.15) continue; // 不伸到接币板前面
        const size = 0.8 + 0.6 * rnd();
        items.push({ x: x + 0.25 * (rnd() - 0.5), z: z + 0.25 * (rnd() - 0.5), y: -5.6 + 0.5 * rnd(), size, squash: 0.8 + 0.3 * rnd() });
      }
    }
    // 雪松脚下、冰晶旁边
    const extra = [
      ...pineList.map(([x, z, s]) => [x + 0.9 * s, z + 0.6 * s, 0.35 * s]),
      [-9.0, -5.6, 0.5], [9.2, -5.4, 0.45], [-12.4, -7.2, 0.6], [11.2, -8.6, 0.5], [-6.9, -10.5, 0.45], [7.4, -12.6, 0.4],
    ];
    for (const [x, z, size] of extra) {
      const y = H(x, z);
      if (y < -10) continue;
      items.push({ x, z, y: y - 0.25 * size, size });
    }
    // 小石头在画面上只有十几个像素：比画质档低一档就够（high 档每块 320 个三角形）
    const rq = quality === 'high' ? 'mid' : 'low';
    rocks = createRocks({ items, kind: 'snow', seed: 13, quality: rq, topColor: 0xe8f1ff });
    root.add(rocks.mesh);
  }

  // ================= 两条山脊上的灯串 =================
  {
    const ridgeLine = (x0, z0, x1, z1, n) => {
      const pts = [];
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const x = x0 + (x1 - x0) * t;
        const z = z0 + (z1 - z0) * t;
        pts.push(V(x, H(x, z) + 0.25, z));
      }
      return pts;
    };
    chainPts(ridgeLine(-5.6, -4.6, -6.8, -13.5, 30), 0.5);
    chainPts(ridgeLine(5.6, -4.6, 5.9, -10.0, 20), 0.5);
  }

  // ================= 雪花 =================
  const FLAKES = 520;
  const flakeGeo = new THREE.BufferGeometry();
  const fpos = new Float32Array(FLAKES * 3);
  const fvel = new Float32Array(FLAKES * 2);
  const rand = mulberry(17);
  for (let i = 0; i < FLAKES; i++) {
    fpos[i * 3] = (rand() * 2 - 1) * 21;
    fpos[i * 3 + 1] = -3 + rand() * 24;
    fpos[i * 3 + 2] = -18 + rand() * 24;
    fvel[i * 2] = 0.6 + rand() * 0.9;
    fvel[i * 2 + 1] = rand() * TAU;
  }
  flakeGeo.setAttribute('position', new THREE.BufferAttribute(fpos, 3));
  const flakes = new THREE.Points(
    flakeGeo,
    new THREE.PointsMaterial({ map: flakeTexture(), size: 0.26, transparent: true, depthWrite: false, opacity: 0.85, color: 0xeaf8ff, sizeAttenuation: true }),
  );
  flakes.frustumCulled = false;
  flakes.renderOrder = 9;
  root.add(flakes);

  // ================= 极光（山后面，加法混合，慢慢流动）=================
  // 两条带子合成一个网格、一个材质（一次绘制）；第二条的 uv 错开半张贴图，看起来不是同一条
  const aurora = [];
  {
    const t = auroraTexture();
    t.repeat.set(1.3, 1);
    const mat = new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
    const geos = [];
    for (const [x, y, z, w, h, ry, k] of [
      [-6, 15, -24, 46, 12, 0.08, 0],
      [8, 17, -26, 40, 10, -0.1, 1],
    ]) {
      const geo = new THREE.PlaneGeometry(w, h, 40, 1);
      // 弯成波浪形的带子
      const p = geo.attributes.position;
      for (let i = 0; i < p.count; i++) p.setZ(i, 2.5 * Math.sin(p.getX(i) * 0.22 + k));
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) * (k ? 0.85 : 1) + k * 0.5);
      geo.rotateY(ry);
      geo.translate(x, y, z);
      geos.push(geo);
    }
    const m = new THREE.Mesh(merge(geos), mat);
    m.renderOrder = -30;
    m.frustumCulled = false;
    root.add(m);
    aurora.push({ m, t, k: 0 });
  }

  // ================= 灯 =================
  const summitLamp = new THREE.PointLight(0x9fe8ff, 30, 16, 1.4);
  summitLamp.position.set(0, P.y + 3, P.z + 3.5);
  const leftLamp = new THREE.PointLight(0x48d0ff, 40, 26, 1.3);
  leftLamp.position.set(-9, 12, -4);
  const rightLamp = new THREE.PointLight(0xff5ad8, 30, 22, 1.3);
  rightLamp.position.set(9, 11, -4);
  root.add(summitLamp, leftLamp, rightLamp);

  // ---------- 取景 ----------
  const framePoints = [V(-7, 15.5, -12), V(0, WALL_TOP + 1.9, wallZ - L.len - 0.35), V(6.5, 14.8, -9.6)];

  // ---------- 小工具（函数声明会被提升）----------
  function chainPts(pts, spacing) {
    const id = bulbs.chainId = (bulbs.chainId || 100) + 1;
    let k = 0;
    let carry = 0;
    const t = new THREE.Vector3();
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const len = a.distanceTo(b);
      let s = carry;
      while (s <= len + 1e-6) {
        t.copy(a).lerp(b, len ? s / len : 0);
        bulbs.push({ x: t.x, y: t.y, z: t.z, chain: id, k: k++ });
        s += spacing;
      }
      carry = s - len;
    }
  }
  function tubeGeo(pts, r) {
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), pts.length * 3, r, 6, false);
  }

  let time = 0;
  return {
    mats,
    framePoints,
    turret,
    H,
    pines,
    rocks,
    update(dt, rules) {
      time += dt;
      // 雪炮的姿态
      turret.rotation.y = cannon.yaw * DEG;
      barrel.rotation.x = cannon.pitch * DEG;
      barrel.position.z = -0.12 * cannon.kick;
      muzzleMat.color.setRGB(0.6, 0.95, 1).multiplyScalar(0.8 + 1.6 * cannon.kick + 0.2 * Math.sin(time * 5));
      ringMat.color.setRGB(0.3, 0.95, 1).multiplyScalar(0.6 + 0.8 * cannon.steering + 0.3 * Math.sin(time * 3));
      // 雪花：慢慢飘落、左右晃，落到底回到顶上
      const pa = flakeGeo.attributes.position;
      for (let i = 0; i < FLAKES; i++) {
        const v = fvel[i * 2];
        fpos[i * 3 + 1] -= v * dt;
        fpos[i * 3] += Math.sin(time * 0.7 + fvel[i * 2 + 1]) * 0.25 * dt;
        if (fpos[i * 3 + 1] < -3.5) fpos[i * 3 + 1] += 24;
      }
      pa.needsUpdate = true;
      for (const a of aurora) {
        a.t.offset.x = (time * (0.012 + 0.006 * a.k)) % 1;
        a.m.material.opacity = 0.42 + 0.16 * Math.sin(time * 0.5 + a.k * 2);
      }
      const sb = (rules && rules.superBlend) || 0;
      summitLamp.intensity = 26 + 30 * cannon.kick + 20 * sb;
    },
  };
}

// 冰沟的材质：雪（粗糙 0.75、没有清漆）和冰（粗糙 0.08、清漆）按顶点属性 aIce 混。
// 以前整条沟都是光冰（清漆 + 自发光），环境反射把雪包的明暗全冲掉了。
// 露头的岩石在片元里按和物理完全相同的形状函数（snow.js 的 bumps.rocks：带棱角的半径）算遮罩，边缘是清楚的，
// 不会像顶点色那样糊成一团；岩石上用面法线（按屏幕导数算的平面法线）显出碎面的棱角，再加一点明暗噪声
const MAX_ROCKS = 24;
function slopeMaterial(map, rocks, wallZ) {
  const mat = new THREE.MeshPhysicalMaterial({
    map,
    color: 0xffffff,
    vertexColors: true,
    roughness: 0.75,
    metalness: 0.0,
    clearcoat: 1,
    clearcoatRoughness: 0.06,
    emissive: 0x0a2a50,
    emissiveIntensity: 0.12,
    envMapIntensity: 0.55,
  });
  const list = rocks.slice(0, MAX_ROCKS).map(([x, s, r, , seed = 0]) => new THREE.Vector4(x, s, r, seed));
  while (list.length < MAX_ROCKS) list.push(new THREE.Vector4(0, -100, 0.001, 0));
  const uniforms = { uRocks: { value: list }, uWallZ: { value: wallZ } };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aIce;\nvarying float vIce;\nvarying vec3 vWPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvIce = aIce;\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying float vIce;
varying vec3 vWPos;
uniform vec4 uRocks[${MAX_ROCKS}];
uniform float uWallZ;
float m5Hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float m5Noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(m5Hash(i), m5Hash(i + vec2(1.0, 0.0)), u.x), mix(m5Hash(i + vec2(0.0, 1.0)), m5Hash(i + vec2(1.0, 1.0)), u.x), u.y);
}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float rockM = 0.0;
{
  vec2 q = vec2(vWPos.x, uWallZ - vWPos.z);
  float t = 0.0;
  for (int k = 0; k < ${MAX_ROCKS}; k++) {
    vec4 r = uRocks[k];
    vec2 d = q - r.xy;
    if (dot(d, d) > r.z * r.z * 2.6) continue;
    // 和 snow.js 的 rockT 一模一样：六条边的多边形范数
    float m = 0.0;
    for (int i = 0; i < 6; i++) {
      float fi = float(i);
      float a = r.w * 1.7 + fi * 1.0471976 + 0.35 * sin(r.w * 3.1 + fi * 2.3);
      float ri = r.z * (0.8 + 0.35 * (0.5 + 0.5 * sin(r.w * 5.3 + fi * 1.9)));
      m = max(m, dot(d, vec2(cos(a), sin(a))) / ri);
    }
    t = max(t, 1.0 - m);
  }
  // 岩石露出来的部分（离边缘一小段以内是雪盖住的岩脚）
  rockM = smoothstep(0.1, 0.2, t);
  float n = m5Noise(vWPos.xz * 7.0) * 0.6 + m5Noise(vWPos.xz * 19.0) * 0.4;
  vec3 rockC = vec3(0.085, 0.1, 0.14) * (0.6 + 0.7 * n);
  // 岩脚一圈被风刮出来的蓝色阴影
  float foot = smoothstep(0.0, 0.1, t) * (1.0 - rockM);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.72, 0.8, 0.95), foot);
  diffuseColor.rgb = mix(diffuseColor.rgb, rockC, rockM);
}`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(roughnessFactor, 0.08, vIce), 0.9, rockM);')
      .replace(
        '#include <normal_fragment_begin>',
        `#include <normal_fragment_begin>
{
  vec3 fn = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
  normal = normalize(mix(normal, fn, rockM * 0.85));
}`,
      )
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat *= vIce * (1.0 - rockM);\n#endif');
  };
  mat.customProgramCacheKey = () => 'm5-slope';
  return mat;
}

// 雪炮风扇罩的红白斜条纹
function stripeTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#f4f8ff';
  g.fillRect(0, 0, 256, 64);
  g.fillStyle = '#e8203c';
  for (let x = -64; x < 320; x += 48) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x + 24, 0);
    g.lineTo(x + 48, 64);
    g.lineTo(x + 24, 64);
    g.closePath();
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function mulberry(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
