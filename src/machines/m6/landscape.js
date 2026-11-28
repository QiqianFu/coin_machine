// 第六关的地形画面：峡谷沟（物理那张网格原样画出来）、两边的平顶山、沟头的崖壁、沟口的崖面、沙漠地面、黄昏天空、远处的孤山。
// 物理在 canyon.js；这里按同一份几何画，峡谷沟看到的就是碰到的。
//
// 平顶山是一张高度场网格（x、z 上取样，x 节点里正好有崖脚外沿 ±XO、z 节点里正好有沟口 / 沟头），每个点一个高度 H(x, z)：
//   · 峡谷里（|x| < XO、沟口和沟头之间）：比峡谷网格低 0.5（被峡谷网格盖住，看不见）；x = ±XO 那一列正好等于崖脚外沿的高度，接缝严丝合缝
//   · 两边：从崖脚外沿起一道陡崖升到平顶（左高 PL、右矮 PR），崖面上有几级台阶；往前（+z）先落到一级「台地」，再顺着碎石坡落到沙漠地面
//   · 沟头后面：一道崖壁升到沟头台地（PH，矿洞口就凿在这道崖壁上；第三轮起飘台站在台地上，气球轮挪到了左边台地）
//   · 栈桥两头：崖脚外沿到隧道口之间削出一条和桥面齐平的窄台（火车从隧道口出来），隧道口以外照旧是山
//   · 推币机占的地方（沟口以前、|x| < 机身外沿）：压到地面以下（被机身挡住）
// 顶点色：按高度分层的红砂岩（深红 / 橙 / 奶白 / 紫褐交替），平的地方（台地、平顶）是浅黄的沙土；再乘一张能平铺的颗粒贴图。
import * as THREE from 'three';
import { rockGrainTexture, skyTexture, dotSprite } from './art.js';
import { WALL_W } from './canyon.js';

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const lerp = (a, b, t) => a + (b - a) * t;
function hash(i, j) {
  let h = (i * 374761393 + j * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, y) {
  const i = Math.floor(x);
  const j = Math.floor(y);
  let u = x - i;
  let v = y - j;
  u = u * u * (3 - 2 * u);
  v = v * v * (3 - 2 * v);
  return lerp(lerp(hash(i, j), hash(i + 1, j), u), lerp(hash(i, j + 1), hash(i + 1, j + 1), u), v);
}
const fbm = (x, y) => vnoise(x, y) * 0.55 + vnoise(x * 2.1 + 7, y * 2.1 + 3) * 0.3 + vnoise(x * 4.3 + 1, y * 4.3 + 9) * 0.15;

// 线性空间的颜色
const C = (hex) => new THREE.Color(hex).convertSRGBToLinear();
const STRATA = [C(0x7a3020), C(0xa04a28), C(0xc0744a), C(0xd8aa80), C(0x8e3e24), C(0x5e2a20), C(0xb0603a), C(0xe0bc90)];
const SAND = C(0xc09060);
const SCRUB = C(0x8a7a4a);
const tmpC = new THREE.Color();

// 按高度取砂岩层的颜色（层厚 0.9 ~ 1.6，层界有一点起伏）
function strataColor(x, y, z, out) {
  const w = y + 0.35 * Math.sin(x * 0.21 + z * 0.13) + 0.25 * fbm(x * 0.3, z * 0.3);
  const k = Math.floor(w / 1.15);
  const f = w / 1.15 - k;
  const a = STRATA[((k % STRATA.length) + STRATA.length) % STRATA.length];
  const b = STRATA[(((k + 1) % STRATA.length) + STRATA.length) % STRATA.length];
  out.copy(a).lerp(b, smooth(0.82, 1.0, f));
  const n = 0.82 + 0.3 * fbm(x * 0.7 + y * 0.3, z * 0.7 - y * 0.2);
  out.multiplyScalar(n);
  return out;
}

export function buildLandscape({ scene, sim, cfg, root }) {
  const canyon = sim.ext.canyon;
  const L = canyon.L;
  const g = cfg.geo;
  const br = cfg.canyon.bridge;
  const train = sim.ext.train;
  const XO = L.outerW;
  const wallZ = L.wallZ;
  const headZ = wallZ - L.len;
  const GROUND = -3.55;
  const PL = 16.4; // 左边平顶山
  const PR = 12.6; // 右边平顶山
  const PH = 12.9; // 沟头后面的台地
  const BL = 6.2; // 左边的台地（显示器广告牌站在上面）
  const BR = 5.6; // 右边的台地
  const zb = train.z;
  const portalX = train.portalX;
  const deckLedge = br.deckY - 0.35; // 栈桥两头窄台的高度（= 崖脚压低后的高度）
  const machineW = g.bedFrontHalfW + g.sideT + 0.35 + 0.35; // 机身外沿再让一点

  // 某一侧（side = −1 左 / 1 右）崖顶以上的「顶面」高度：平顶 → 台地 → 碎石坡落到地面
  const topAt = (side, x, z) => {
    const P = side < 0 ? PL : PR;
    const B = side < 0 ? BL : BR;
    const zc = side < 0 ? -8.6 : -7.0; // 平顶的前沿
    const zf = side < 0 ? -3.6 : -3.2; // 台地的前沿
    let h;
    if (z < zc) h = P;
    else if (z < zc + 0.9) h = lerp(P, B, smooth(zc, zc + 0.9, z));
    else if (z < zf) h = B;
    else h = lerp(B, GROUND, smooth(zf, zf + 5.5, z) ** 0.8);
    // 平顶的后面和外侧往下落（转着看时不是一块无限大的平板）
    const ax = Math.abs(x);
    h = lerp(h, GROUND + 2, smooth(26, 34, ax));
    h = lerp(h, GROUND + 4, smooth(-27, -36, z));
    // 顶面的起伏 + 几座小石丘
    h += 0.35 * (fbm(x * 0.15, z * 0.15) - 0.5) * smooth(0.5, 3, ax - XO);
    return h;
  };

  // 高度场
  const H = (x, z) => {
    const ax = Math.abs(x);
    const side = x < 0 ? -1 : 1;
    // 推币机的地方
    if (z > wallZ - 0.02 && ax < machineW) return GROUND - 0.05;
    const inCanyonZ = z <= wallZ + 1e-6 && z >= headZ - 1e-6;
    if (inCanyonZ && ax < XO - 1e-6) return L.heightAt(x, z) - 0.5;
    if (inCanyonZ) {
      const s = wallZ - z;
      const rim = L.floorY(s) + L.bankY(side * XO, s);
      const d = ax - XO;
      let top = topAt(side, x, z);
      // 崖面：几级台阶（陡 → 缓 → 陡），宽 cliffW
      const cliffW = 1.4 + 0.6 * fbm(z * 0.3, side * 3);
      const u = Math.min(1, d / cliffW);
      const shape = u < 0.45 ? smooth(0, 0.45, u) * 0.55 : 0.55 + 0.45 * smooth(0.6, 1, u);
      let h = rim + (Math.max(top, rim) - rim) * shape;
      // 栈桥两头：崖脚外沿到隧道口之间是和桥面齐平的窄台，隧道口往外才是山
      const dz = Math.abs(z - zb);
      if (dz < 1.7 && ax < portalX + 0.4) {
        const k = smooth(1.7, 1.2, dz);
        h = lerp(h, Math.min(h, deckLedge), k);
      }
      return h;
    }
    // 沟头后面：崖壁升到台地
    if (z < headZ) {
      const top = ax < XO + 1 ? PH : lerp(PH, topAt(side, x, z), smooth(XO + 1, XO + 4, ax));
      const edge = ax < XO ? L.heightAt(x, headZ) : L.floorY(L.len) + L.bankY(side * XO, L.len);
      return lerp(edge, top, smooth(headZ, headZ - 0.45, z));
    }
    // 沟口以前、机身两边：从崖脚外沿的高度往外 / 往前落下去
    const rim0 = L.floorY(0) + L.bankY(side * XO, 0);
    const top = topAt(side, x, z);
    const out = smooth(machineW, machineW + 1.2, ax);
    return lerp(GROUND, Math.max(top, lerp(rim0, GROUND, smooth(wallZ, wallZ + 5, z))), out);
  };

  // x 节点：外面 0.5 一格，里面 0.6 一格，正好有 ±XO
  const xs = [];
  for (let x = -38; x < -XO - 0.25; x += 0.5) xs.push(x);
  xs.push(-XO);
  for (let x = -XO + 0.59; x < XO - 0.3; x += 0.59) xs.push(x);
  xs.push(XO);
  for (let x = XO + 0.5; x <= 38; x += 0.5) xs.push(x);
  // z 节点：0.5 一格，对齐沟口（wallZ）和沟头（headZ）
  const zs = [];
  for (let z = wallZ - Math.ceil((wallZ + 42) / 0.5) * 0.5; z <= 16; z += 0.5) zs.push(+z.toFixed(4));
  if (!zs.some((z) => Math.abs(z - headZ) < 1e-4)) zs.push(headZ);
  zs.sort((a, b) => a - b);
  const nx = xs.length;
  const nz = zs.length;
  const pos = new Float32Array(nx * nz * 3);
  const col = new Float32Array(nx * nz * 3);
  const uv = new Float32Array(nx * nz * 2);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      const x = xs[i];
      const z = zs[j];
      const y = H(x, z);
      pos[k * 3] = x;
      pos[k * 3 + 1] = y;
      pos[k * 3 + 2] = z;
      uv[k * 2] = (x + z * 0.3) / 5;
      uv[k * 2 + 1] = y / 5 + z * 0.05;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  const idx = [];
  for (let j = 0; j + 1 < nz; j++) {
    for (let i = 0; i + 1 < nx; i++) {
      const a = j * nx + i;
      const b = a + 1;
      const c = a + nx;
      const d = c + 1;
      // 推币机那块（四个角都压在地面以下）不画
      const yy = [a, b, c, d].map((q) => pos[q * 3 + 1]);
      if (yy.every((v) => v < GROUND - 0.01) && zs[j] > wallZ - 0.1) continue;
      idx.push(a, c, b, b, c, d);
    }
  }
  geo.setIndex(idx);
  geo.computeVertexNormals();
  // 顶点色：陡的地方是砂岩层，平的是沙土（再按法线朝上的程度混）
  const nrm = geo.attributes.normal;
  for (let k = 0; k < nx * nz; k++) {
    const x = pos[k * 3];
    const y = pos[k * 3 + 1];
    const z = pos[k * 3 + 2];
    strataColor(x, y, z, tmpC);
    const up = nrm.getY(k);
    const flat = smooth(0.82, 0.95, up);
    const sand = tmpC.clone().copy(SAND).lerp(SCRUB, 0.35 * fbm(x * 0.4, z * 0.4)).multiplyScalar(0.85 + 0.25 * fbm(x * 1.3, z * 1.3));
    tmpC.lerp(sand, flat);
    // 地面越低越暗一点（黄昏）
    tmpC.multiplyScalar(0.78 + 0.22 * smooth(-3.5, 6, y));
    col[k * 3] = tmpC.r;
    col[k * 3 + 1] = tmpC.g;
    col[k * 3 + 2] = tmpC.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const grain = rockGrainTexture();
  const terrainMat = new THREE.MeshStandardMaterial({ vertexColors: true, map: grain, roughness: 0.92, metalness: 0, envMapIntensity: 0.4 });
  const mesas = new THREE.Mesh(geo, terrainMat);
  mesas.receiveShadow = true;
  mesas.name = 'mesas';
  root.add(mesas);

  // ---------- 峡谷沟：物理网格原样画 ----------
  const cv = L.mesh.vertices;
  const cg = new THREE.BufferGeometry();
  cg.setAttribute('position', new THREE.Float32BufferAttribute(cv, 3));
  cg.setIndex(L.mesh.indices);
  cg.computeVertexNormals();
  const ccol = new Float32Array(cv.length);
  const cuv = new Float32Array((cv.length / 3) * 2);
  const cn = cg.attributes.normal;
  const FLOOR = C(0xc27a48);
  const FLOOR2 = C(0xe0a670);
  for (let k = 0; k < cv.length / 3; k++) {
    const x = cv[k * 3];
    const y = cv[k * 3 + 1];
    const z = cv[k * 3 + 2];
    const s = wallZ - z;
    const fw = L.floorW(s);
    // 谷底和两侧的缓坡：被水 / 硬币磨光的砂岩（浅橙，中间一条更浅的槽、带一点斑驳），只有陡的崖脚才露出分层的红砂岩
    const up0 = cn.getY(k);
    const inFloor = 1 - smooth(fw - 0.2, fw + 0.6, Math.abs(x));
    tmpC.copy(FLOOR).lerp(FLOOR2, (1 - smooth(0, fw * 0.6, Math.abs(x))) * 0.6 * inFloor).multiplyScalar(0.88 + 0.22 * fbm(x * 0.6, s * 0.6));
    const steep = smooth(0.75, 0.45, up0);
    if (steep > 0) {
      const sc = new THREE.Color();
      strataColor(x, y, z, sc);
      tmpC.lerp(sc, steep);
    }
    // 碎石包（起伏）发亮一点
    const rel = L.reliefAt(x, z);
    tmpC.multiplyScalar(1 + Math.max(0, rel) * 1.2);
    tmpC.multiplyScalar(0.85 + 0.15 * up0);
    ccol[k * 3] = tmpC.r;
    ccol[k * 3 + 1] = tmpC.g;
    ccol[k * 3 + 2] = tmpC.b;
    cuv[k * 2] = x / 3;
    cuv[k * 2 + 1] = s / 3 + y * 0.1;
  }
  cg.setAttribute('color', new THREE.BufferAttribute(ccol, 3));
  cg.setAttribute('uv', new THREE.BufferAttribute(cuv, 2));
  const canyonMat = new THREE.MeshStandardMaterial({ vertexColors: true, map: grain, roughness: 0.55, metalness: 0.05, envMapIntensity: 0.6 });
  const canyonMesh = new THREE.Mesh(cg, canyonMat);
  canyonMesh.receiveShadow = true;
  canyonMesh.castShadow = false;
  canyonMesh.name = 'canyon';
  root.add(canyonMesh);

  // ---------- 沟口的崖面（推板上方，原来后挡板的位置）+ 两边峡谷网格前沿往下的封面 ----------
  // 峡谷网格只有一层皮：沟口那一排顶点往下拉一面墙到推板顶面（推板两侧再往下到地面），从正面看不会是一张薄纸
  {
    const top = [];
    for (let i = 0; i < L.nx; i++) top.push([L.xs[i], L.Y[i]]);
    const p = [];
    const c = [];
    const u = [];
    const W = g.halfW;
    for (let i = 0; i + 1 < top.length; i++) {
      const [x0, y0] = top[i];
      const [x1, y1] = top[i + 1];
      const b0 = Math.abs(x0) < W + 1e-3 && Math.abs(x1) < W + 1e-3 ? g.shelfTopY : GROUND;
      const z = wallZ + 0.002;
      p.push(x0, b0, z, x1, b0, z, x1, y1, z, x0, b0, z, x1, y1, z, x0, y0, z);
      for (const [x, y] of [[x0, b0], [x1, b0], [x1, y1], [x0, b0], [x1, y1], [x0, y0]]) {
        strataColor(x, y, wallZ, tmpC);
        tmpC.multiplyScalar(0.75);
        c.push(tmpC.r, tmpC.g, tmpC.b);
        u.push(x / 3, y / 3);
      }
    }
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    fg.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
    fg.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2));
    fg.computeVertexNormals();
    const face = new THREE.Mesh(fg, terrainMat);
    face.receiveShadow = true;
    face.name = 'lipFace';
    root.add(face);
  }

  // ---------- 沙漠地面（远处）、天空、星星、远处的孤山 ----------
  const desert = new THREE.Mesh(
    new THREE.CircleGeometry(260, 48).rotateX(-Math.PI / 2).translate(0, GROUND - 0.08, -20),
    new THREE.MeshStandardMaterial({ color: 0x9a6a44, roughness: 1, metalness: 0 }),
  );
  desert.name = 'desert';
  root.add(desert);
  const sky = new THREE.Mesh(new THREE.SphereGeometry(230, 32, 16), new THREE.MeshBasicMaterial({ map: skyTexture(), side: THREE.BackSide, depthWrite: false, fog: false, toneMapped: false }));
  // 天空球：贴图的 v 方向是竖直的（上深下橙），地平线压在 y ≈ 0
  {
    const pp = sky.geometry.attributes.position;
    const uvs = sky.geometry.attributes.uv;
    for (let i = 0; i < pp.count; i++) {
      const y = pp.getY(i) / 230;
      uvs.setXY(i, 0.5, Math.min(1, Math.max(0, 1 - (y + 0.08) / 1.0)) * 0.98 + 0.01);
    }
    // three 的 v 是从下往上：上面深、下面亮
    for (let i = 0; i < pp.count; i++) uvs.setY(i, 1 - uvs.getY(i));
  }
  sky.renderOrder = -10;
  sky.name = 'sky';
  scene.add(sky);
  // 星星
  {
    const n = 420;
    const sp = new Float32Array(n * 3);
    let a = 77;
    const r = () => ((a = (a * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < n; i++) {
      const th = r() * Math.PI * 2;
      const ph = 0.18 + r() * 1.25;
      sp.set([Math.cos(th) * Math.cos(ph) * 210, Math.sin(ph) * 210, Math.sin(th) * Math.cos(ph) * 210 - 20], i * 3);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
    const stars = new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xfff2d8, size: 1.3, map: dotSprite(), transparent: true, depthWrite: false, fog: false, sizeAttenuation: true }));
    stars.renderOrder = -9;
    scene.add(stars);
  }
  // 远处的孤山：几座平顶的剪影（暗紫红，被雾吃掉一半）
  {
    const parts = [];
    let a = 5;
    const r = () => ((a = (a * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < 11; i++) {
      const ang = -Math.PI * 0.95 + (i / 10) * Math.PI * 0.9;
      const R = 95 + r() * 50;
      const w = 8 + r() * 14;
      const h = 8 + r() * 16;
      const m = new THREE.CylinderGeometry(w * 0.75, w, h, 7, 1);
      m.translate(Math.cos(ang) * R, GROUND + h / 2 - 0.5, Math.sin(ang) * R - 20);
      parts.push(m);
    }
    const bg = mergeSimple(parts);
    const butte = new THREE.Mesh(bg, new THREE.MeshStandardMaterial({ color: 0x5a2a2a, roughness: 1, metalness: 0, emissive: 0x2a0e14, emissiveIntensity: 0.6 }));
    butte.name = 'buttes';
    root.add(butte);
  }
  // 不设 scene.background：核心「熄灯」的第三遍画聚光层时 autoClear 关着，有背景色会把前两遍整个盖掉（天空球就是背景）
  scene.fog = new THREE.Fog(0x5a3048, 70, 200);

  return {
    sky,
    H,
    GROUND,
    PL,
    PR,
    PH,
    BL,
    BR,
    terrainMat,
    canyonMat,
    mesas,
    canyonMesh,
    framePoints: [new THREE.Vector3(-9, BL, -6), new THREE.Vector3(9, BR, -6), new THREE.Vector3(0, PH, headZ - 1)],
  };
}

function mergeSimple(list) {
  let n = 0;
  for (const g of list) n += (g.index ? g.toNonIndexed() : g).attributes.position.count;
  const pos = new Float32Array(n * 3);
  const nor = new Float32Array(n * 3);
  let o = 0;
  for (let g of list) {
    g = g.index ? g.toNonIndexed() : g;
    g.computeVertexNormals();
    pos.set(g.attributes.position.array, o * 3);
    nor.set(g.attributes.normal.array, o * 3);
    o += g.attributes.position.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return out;
}

export { WALL_W };
