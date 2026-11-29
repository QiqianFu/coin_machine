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
// 峡谷坡面（坡面打磨轮）：台面上的浅沙、冲沟里的深色、大卵石的外皮 / 磨亮的顶
const SHELF_SAND = C(0xe2b07a);
const GULLY = C(0x5a2a1c);
const BOULDER = C(0x9a4a2c);
const BOULDER_TOP = C(0xd89466);
const RISER_A = C(0xf0be8a);
const RISER_B = C(0xa65434);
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

// 三向投影贴图（美术轮）：砂岩颗粒贴图按世界坐标从 x / y / z 三个方向各投一次、按法线混合。
// 原来按 UV 贴，陡的崖面和峡谷两壁上颗粒被拉成一道道的长条（近看像糊掉的木纹）；顶面那一路降低对比（层理线只该在崖面上）。
// mat 必须有 map；scale = 每世界单位多少个贴图周期
export function triplanar(mat, scale = 0.33, key = 'm6tri') {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTriS = { value: scale };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTpW;\nvarying vec3 vTpN;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvTpW = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvTpN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTriS;\nvarying vec3 vTpW;\nvarying vec3 vTpN;')
      .replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
        {
          vec3 bw = pow(abs(normalize(vTpN)), vec3(4.0));
          bw /= (bw.x + bw.y + bw.z + 1e-5);
          vec3 p = vTpW * uTriS;
          vec4 tx = texture2D(map, p.zy);
          vec4 tz = texture2D(map, p.xy + vec2(0.37, 0.11));
          // top: two scales mixed, low contrast (no strata lines on flats)
          vec4 ty = mix(texture2D(map, p.xz * 0.61 + 0.5), texture2D(map, p.zx * 1.7), 0.5);
          ty = mix(ty, vec4(0.84), 0.45);
          diffuseColor *= tx * bw.x + ty * bw.y + tz * bw.z;
        }
        #endif`,
      );
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}

// 峡谷坡面的碎石（坡面打磨轮）：在三向投影之后再叠一层程序卵石（世界坐标 xz 上的 Voronoi 格子，每格一颗）：
// 每颗随机明暗 / 偏色，格子边上一道暗缝，朝西北的一侧亮、另一侧暗（像个小圆包）。按顶点属性 aGravel 加权
// （冲沟、台面多，坎面、大石头上没有）；远了（一颗不到两三个像素）淡掉，不闪。只改颜色，几何和碰撞不变（都在 0.05 以下的尺度）
function gravelShader(mat) {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    prev(sh, r);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aGravel;\nvarying float vGravel;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGravel = aGravel;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vGravel;\nvec2 gvH(vec2 p){ p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }').replace(
      '#include <color_fragment>',
      `#include <color_fragment>
        if (vGravel > 0.01) {
          // 两层大小的卵石（每单位 4.2 格 / 9 格），一格最多一颗、按密度随机有没有；石头是格子特征点周围的一个小圆
          for (int L = 0; L < 2; L++) {
            float sc = L == 0 ? 4.2 : 9.0;
            vec2 q = vTpW.xz * sc + (L == 0 ? vec2(0.0) : vec2(17.3, 5.1));
            float fw = fwidth(q.x) + fwidth(q.y);
            float vis = 1.0 - smoothstep(0.25, 0.6, fw);
            if (vis <= 0.0) continue;
            vec2 ip = floor(q);
            vec2 fp = fract(q);
            for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
              vec2 g = vec2(float(i), float(j));
              vec2 h0 = gvH(ip + g);
              vec2 h1 = gvH(ip + g + 31.0);
              if (h1.x > vGravel * (L == 0 ? 0.55 : 0.8)) continue;
              vec2 o = g + 0.2 + 0.6 * h0 - fp;
              float r = 0.2 + 0.16 * h1.y;
              vec2 e = o * vec2(1.0, 1.0 + 0.4 * (h0.x - 0.5));
              float d = length(e) / r;
              // 影子（往右下偏一点）
              float sh = 1.0 - smoothstep(0.75, 1.25, length(e + vec2(-0.07, -0.09)) / r);
              diffuseColor.rgb *= 1.0 - 0.35 * sh * vis * step(1.0, d);
              if (d < 1.0) {
                vec3 pc = mix(vec3(0.58, 0.4, 0.32), vec3(1.25, 1.1, 0.95), h1.y) * mix(vec3(1.0), vec3(1.12, 0.92, 0.82), h0.y);
                float dome = clamp(dot(-e / r, normalize(vec2(-0.6, -0.8))), -1.0, 1.0);
                vec3 pcol = pc * (0.8 + 0.28 * dome) * (1.0 - 0.3 * smoothstep(0.7, 1.0, d));
                diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * pcol * 1.05, vis * (1.0 - smoothstep(0.88, 1.0, d)));
              }
            }
          }
        }`,
    );
  };
  mat.customProgramCacheKey = () => 'm6tri-canyon-gravel';
  return mat;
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
  const pr = cfg.finale && cfg.finale.pour ? cfg.finale.pour.route : null;
  const adit = pr ? pr[pr.length - 1] : { z: 1e9 };

  // 美术轮：崖边不再是一刀切的直线台阶。每道崖的前沿 z 沿 x 用噪声扭成不规则的弯（沟、嘴），
  // 崖面的剖面 = 上面一段陡崖（风化的砂岩壁）+ 下面一段凹的碎石坡（talus），再加竖向的冲沟起伏。
  // 剖面：u = 0 在崖顶边、1 在坡脚；返回 0 → 1（顶 → 底）
  const cliffDrop = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : 0.8 * smooth(0, 0.42, u) + 0.2 * smooth(0.36, 1, u) ** 0.7);
  // 冲沟：只在崖面中段起作用，竖着的一道道（沿 x 高频、沿 z 低频）
  const gully = (x, z, u) => (u <= 0 || u >= 1 ? 0 : ((fbm(x * 0.32 + 3, z * 0.2) - 0.5) * 1.5 + (fbm(x * 1.1, z * 0.5) - 0.5) * 0.35) * Math.sin(Math.PI * u));
  // 各道崖前沿的 z（随 x 弯）。右边平顶山前沿在银行门廊前面，那一段只许小幅度弯（不然门廊悬在崖外）
  const edgeMesa = (side, x) => {
    if (side < 0) return -8.7 + 0.9 * (fbm(x * 0.13 + 4, 1.7) - 0.5) * 2;
    const amp = x < 13 ? 0.25 : 1.2;
    return -6.55 + amp * (fbm(x * 0.13 + 9, 2.3) - 0.5) * 2;
  };
  // 左边：台地（6.2）前面再落一级到低台（气球轮站在上面，第一次美术轮把气球轮挪到了这里）；右边：台地直接落到沙地
  const edgeBench = (x) => -4.4 + 0.7 * (fbm(x * 0.17 + 1, 5.1) - 0.5) * 2;
  const edgeFront = (side, x) => (side < 0 ? 2.9 + 0.9 * (fbm(x * 0.15 + 2, 7.7) - 0.5) * 2 : -3.0 + 0.8 * (fbm(x * 0.15 + 6, 8.3) - 0.5) * 2);
  const BENCH = 2.2; // 左边低台
  const MESA_W = 2.6; // 平顶 → 台地那道崖的宽（含坡）
  const TER_W = 2.2; // 台地 → 低台 / 沙地
  // 某一侧（side = −1 左 / 1 右）崖顶以上的「顶面」高度：平顶 → 台地 →（左边）低台 → 碎石坡落到地面
  const topAt = (side, x, z) => {
    const P = side < 0 ? PL : PR;
    const B = side < 0 ? BL : BR;
    const zc = edgeMesa(side, x);
    let h = P;
    let u = (z - zc) / MESA_W;
    h = lerp(P, B, cliffDrop(u)) + gully(x, z, u);
    if (side < 0) {
      const zb = edgeBench(x);
      const ub = (z - zb) / TER_W;
      if (ub > 0) h = lerp(B, BENCH, cliffDrop(ub)) + gully(x + 7, z, ub);
      const zf = edgeFront(side, x);
      if (z > zf) h = lerp(BENCH, GROUND, smooth(zf, zf + 4.5, z) ** 0.8);
    } else {
      const zf = edgeFront(side, x);
      const uf = (z - zf) / 5.0;
      if (uf > 0) h = lerp(B, GROUND, cliffDrop(uf) ** 0.9) + 0.5 * gully(x - 5, z, uf);
    }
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
    if (z > wallZ - 0.02 && z < g.bedFrontZ + 2.4 && ax < machineW) return GROUND - 0.05;
    const inCanyonZ = z <= wallZ + 1e-6 && z >= headZ - 1e-6;
    if (inCanyonZ && ax < XO - 1e-6) return L.heightAt(x, z) - 0.5;
    if (inCanyonZ) {
      const s = wallZ - z;
      const rim = L.floorY(s) + L.bankY(side * XO, s);
      const d = ax - XO;
      let top = topAt(side, x, z);
      // 崖面（美术轮）：崖脚外沿起一小段缓的碎石坡，再一道风化的陡崖升到顶面；崖宽沿 z 变（1.6 ~ 3.2），
      // 崖面上竖着的冲沟。顶面比崖脚外沿还低（左边前面的低台）时，从外沿往外是一道圆的肩落下去，不是一块和外沿齐平的平台
      const cliffW = 1.6 + 1.6 * fbm(z * 0.22, side * 3);
      const u = Math.min(1, d / cliffW);
      let h;
      if (top >= rim) {
        let shape = 0.12 * smooth(0, 0.3, u) + 0.88 * smooth(0.18, 0.92, u) ** 1.25;
        // 右边崖壁上金库开闸的矿槽口（m6/props.js 的 buildChuteAdit，z ≈ −8.2）：那一段崖面直接立起来，洞口嵌在崖壁里、不悬空
        if (side > 0) shape = lerp(shape, smooth(0.5, 0.72, d), smooth(1.9, 0.9, Math.abs(z - adit.z)));
        h = rim + (top - rim) * shape + (u < 1 ? ((fbm(z * 0.35 + side * 11, d * 0.4) - 0.5) * 1.2 + (fbm(z * 1.2, d) - 0.5) * 0.3) * Math.sin(Math.PI * u) : 0);
      } else {
        h = rim + (top - rim) * smooth(0, 1, Math.min(1, d / 3.2));
      }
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
      let top = ax < XO + 1 ? PH : lerp(PH, topAt(side, x, z), smooth(XO + 1, XO + 4, ax));
      // 矿洞口背后的小山包（美术轮）：把洞口外面包的石块、洞的黑盒子埋进山里，从后面 / 上面看不到盒子
      top += (2.5 + 0.6 * fbm(x * 0.4, z * 0.4)) * (1 - smooth(2.2, 6.5, ax)) * smooth(headZ - 0.55, headZ - 1.7, z) * (1 - smooth(-21, -25, z));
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
  // 美术轮：往前再铺几排（越远越稀），手机竖屏能看到很远的前面，不要在 z = 16 露出地形和远处沙地的接缝
  for (const z of [17.5, 19.5, 22.5, 27, 33, 40]) zs.push(z);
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
  const terrainMat = triplanar(new THREE.MeshStandardMaterial({ vertexColors: true, map: grain, roughness: 0.92, metalness: 0, envMapIntensity: 0.4 }), 0.3, 'm6tri-terrain');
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
  const cgrav = new Float32Array(cv.length / 3);
  const tmpC2 = new THREE.Color();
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
    const rp = L.reliefParts ? L.reliefParts(x, s) : null;
    let grav = 0;
    if (rp && rp.mask > 0) {
      // 坡面打磨轮：让起伏在画面上读得出来
      const nz = cn.getZ(k);
      // 岩阶的坎面（朝下坡、朝镜头的陡面）：露出的新鲜砂岩，浅色、细密的层理
      const riser = smooth(0.6, 0.85, nz) * rp.mask;
      const band = 0.5 + 0.5 * Math.sin(y * 9 + 0.8 * Math.sin(x * 1.3));
      tmpC.lerp(tmpC2.copy(RISER_A).lerp(RISER_B, smooth(0.35, 0.75, band)), riser * 0.8);
      // 台面：积一层浅沙 + 碎石
      const shelf = smooth(-0.06, -0.28, rp.step) * smooth(0.62, 0.45, nz) * rp.mask;
      tmpC.lerp(SHELF_SAND, shelf * 0.35);
      // 冲沟：深色（潮湿、碎石多）；石脊顶：亮
      const gully = smooth(-0.04, -0.24, rp.ridge);
      tmpC.lerp(GULLY, gully * 0.45);
      tmpC.multiplyScalar(1 + 0.35 * smooth(0.06, 0.24, rp.ridge));
      // 大卵石 / 岩包：暗红褐的「沙漠漆」外皮，朝上的一面被磨亮
      const rk = smooth(0.03, 0.12, rp.rock);
      if (rk > 0) {
        tmpC.lerp(BOULDER, rk * 0.8);
        tmpC.lerp(BOULDER_TOP, rk * smooth(0.12, 0.36, rp.rock) * 0.75); // 顶上被风沙磨亮
      }
      // 石头脚下一圈暗（接触阴影），石头读成「鼓出来的」而不是坑
      tmpC.multiplyScalar(1 - 0.28 * smooth(0.0, 0.03, rp.rock) * (1 - smooth(0.03, 0.09, rp.rock)));
      // 凹处更暗一点（像环境光遮蔽）
      tmpC.multiplyScalar(Math.max(0.7, 1 + 0.35 * Math.min(0, rp.total + 0.05)));
      // 碎石（着色器里画一颗颗的卵石，见下面 canyonMat）：谷底一层薄的，冲沟里、台面上多，坎面和大石头上没有
      grav = rp.mask * Math.min(1, 0.4 + 0.6 * gully + 0.5 * shelf) * (1 - riser) * (1 - rk);
    } else {
      // 碎石包（起伏）发亮一点
      const rel = L.reliefAt(x, z);
      tmpC.multiplyScalar(1 + Math.max(0, rel) * 1.2);
    }
    tmpC.multiplyScalar(0.85 + 0.15 * up0);
    ccol[k * 3] = tmpC.r;
    ccol[k * 3 + 1] = tmpC.g;
    ccol[k * 3 + 2] = tmpC.b;
    cgrav[k] = grav;
    cuv[k * 2] = x / 3;
    cuv[k * 2 + 1] = s / 3 + y * 0.1;
  }
  cg.setAttribute('color', new THREE.BufferAttribute(ccol, 3));
  cg.setAttribute('uv', new THREE.BufferAttribute(cuv, 2));
  cg.setAttribute('aGravel', new THREE.BufferAttribute(cgrav, 1));
  const canyonMat = gravelShader(triplanar(new THREE.MeshStandardMaterial({ vertexColors: true, map: grain, roughness: 0.78, metalness: 0.03, envMapIntensity: 0.5 }), 0.42, 'm6tri-canyon'));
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
    // 美术轮：各道崖前沿的位置（view.js 沿着它们撒石头、摆景物）
    edges: { mesa: edgeMesa, bench: edgeBench, front: edgeFront, MESA_W, TER_W, BENCH, XO, headZ, wallZ },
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
