// 第四关「藏宝岛」的地形和风景（只有画面）：海、岛（沙滩 + 草地 + 山）、山上凿出来的沟、悬崖和石唇、
// 棕榈树、礁石、海鸥。山的高度直接用物理那边的 heightAt()（mountain.js），沟和石唇看到的就是硬币碰到的。
//
// 地面是一整张高度场网格（顶点色：湿沙 / 沙 / 草 / 岩石 / 沟底），推币机占的地方挖掉（核心画的机身就立在那个洞里）；
// 海岸线上一圈会动的浪花是在地面材质的着色器里加的（onBeforeCompile，按世界高度画一条白边）。
// 第四期换成共用景物工具（src/scenery/）：棕榈 createPalms、地面的沙子 patchSand（沙纹 + 湿沙带，只贴在沙色的地方）、
// 礁石 createRocks({ kind: 'reef' })；海还是自己的（按水深图上色，岸线和地形严格一致），网格降到 2 个三角形。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { heightAt, grooveHeight, massifHeight } from './mountain.js';
import { rockTexture, waveNormalTexture, grainTexture } from './islandTextures.js';
import { createPalms, patchSand, createRocks, noiseTexture } from '../../scenery/index.js';
import { loadPerfMode } from '../../perf.js';

const TAU = Math.PI * 2;

function seeded(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// 平滑的 max（两个面接起来没有折痕）
function smax(a, b, k) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + (h * h * k) / 4;
}

// 圆角矩形的有向距离（里面是负的）
function sdRoundBox(x, z, b) {
  const qx = Math.abs(x - b.cx) - (b.hx - b.r);
  const qz = Math.abs(z - b.cz) - (b.hz - b.r);
  return Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - b.r;
}

const warp = (x, z) => Math.sin(x * 0.37 + 1.1) * Math.cos(z * 0.29 - 0.4) + 0.45 * Math.sin(x * 0.81 - z * 0.63 + 2.3) + 0.25 * Math.sin(z * 1.37 + x * 0.21);

// 岛的轮廓（有向距离，海岸线 = 0）
export function islandDist(isl, x, z) {
  const a = sdRoundBox(x, z, isl.main);
  const b = Math.hypot(x - isl.islet.cx, z - isl.islet.cz) - isl.islet.r;
  return Math.min(a, b) + isl.warp * warp(x, z);
}

// 地面高度：岛（平台 + 沙滩斜到海底）和山取平滑的 max；离岛远的地方山不算（山体的底在海平面以上）
export function groundAt(cfg, x, z) {
  const isl = cfg.island;
  const m = cfg.mountain;
  const d = islandDist(isl, x, z);
  let y = isl.top + 0.1 * Math.sin(x * 0.9 + z * 0.4) * Math.cos(z * 0.7);
  if (d > -isl.beach) {
    const t = smoothstep(-isl.beach, 0.9, d);
    y = y + (isl.seaY - 0.9 - y) * t;
    if (d > 0.9) y = Math.max(isl.seaY - 2.4, isl.seaY - 0.9 - (d - 0.9) * 0.35);
  }
  const inland = 1 - smoothstep(-isl.beach - 1.5, -isl.beach + 0.3, d);
  const hm = heightAt(m, x, z);
  return caveCut(m, x, z, smax(y, hm - (1 - inland) * 12, 2.2));
}

// 山顶的洞（只是画面）：沟头那堵岩壁上往山里凿进去一截，洞底接着沟底的坡往里走（不带沟头翘起来的那一项），
// 两边和尽头是陡壁；上面盖一个石拱（m4/view.js 的 _buildSpout）。硬币不会到这里（都在木滑槽里），物理的山不动
export function caveBox(m) {
  const p = m.spout.pivot;
  return { cx: p.x, hw: 1.35, zf: m.headZ + 0.15, zb: p.z - 1.8 };
}
function caveCut(m, x, z, y) {
  if (!m.spout) return y;
  const c = caveBox(m);
  if (z > c.zf + 0.05 || z < c.zb - 0.4 || Math.abs(x - c.cx) > c.hw + 0.3) return y;
  const u = m.lip.z - z;
  const w = m.wTop;
  const ax = Math.abs(x - c.cx);
  const floor = m.lip.y + m.slope0 * u + m.curve * u * u + m.dish * Math.min(1, (ax / w) * (ax / w)) - 0.04;
  const k = smoothstep(c.hw + 0.25, c.hw - 0.05, ax) * smoothstep(c.zb - 0.35, c.zb, z);
  return Math.min(y, y + (floor - y) * k);
}

// 推币机（核心画的机身）占的俯视轮廓：这块地挖掉。悬崖面（z = cliffZ）往后是山。
// 轮廓就是机身外壳的外侧面（直墙外壳 |x| = 5.5、腰外壁、前角实心块 |x| = outerHalfW、前挡板外沿），
// 往里缩 inset：地面的切口藏在 0.3 厚的外壳里面（近侧的外壳是透明亚克力，看得见切口是一条直线贴着墙）。
// 轮廓是凸多边形（俯视逆时针 / 顺时针都行，clipOutside 自己判断）
function machineOutline(sim, inset = 0) {
  const g = sim.cfg.geo;
  const L = sim.layout;
  const BACK = g.halfW + g.sideT + 0.3 - inset;
  const OUT = L.outerHalfW - inset;
  const FRONT = L.trayZ + 0.3 - inset;
  const cz = sim.cfg.mountain.cliffZ;
  return [
    [-BACK, cz],
    [BACK, cz],
    [BACK, g.flareZ0],
    [OUT, g.bedFrontZ],
    [OUT, FRONT],
    [-OUT, FRONT],
    [-OUT, g.bedFrontZ],
    [-BACK, g.flareZ0],
  ];
}

// 凸多边形 P 被直线 (a → b) 分成两半：side > 0 的一侧和另一侧（Sutherland–Hodgman）
function splitByLine(P, a, b, sign) {
  const ex = b[0] - a[0];
  const ez = b[1] - a[1];
  const f = (p) => sign * (ex * (p[1] - a[1]) - ez * (p[0] - a[0])); // > 0 = 多边形里面那一侧
  const ins = [];
  const outs = [];
  for (let i = 0; i < P.length; i++) {
    const p = P[i];
    const q = P[(i + 1) % P.length];
    const fp = f(p);
    const fq = f(q);
    if (fp >= 0) ins.push(p);
    if (fp <= 0) outs.push(p);
    if ((fp > 0 && fq < 0) || (fp < 0 && fq > 0)) {
      const t = fp / (fp - fq);
      const r = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
      ins.push(r);
      outs.push(r);
    }
  }
  return [ins, outs];
}

const polyArea = (P) => {
  let s = 0;
  for (let i = 0; i < P.length; i++) {
    const p = P[i];
    const q = P[(i + 1) % P.length];
    s += p[0] * q[1] - q[0] * p[1];
  }
  return s / 2;
};

// 一个凸多边形（这里是网格的三角形）减去凸多边形 poly：返回落在 poly 外面的几块凸多边形
function clipOutside(tri, poly, sign) {
  const outs = [];
  let rest = tri;
  for (let i = 0; i < poly.length && rest.length >= 3; i++) {
    const [ins, out] = splitByLine(rest, poly[i], poly[(i + 1) % poly.length], sign);
    if (out.length >= 3 && Math.abs(polyArea(out)) > 1e-7) outs.push(out);
    rest = ins;
  }
  return outs;
}

// ---------- 地面 ----------
// 高度场网格，推币机占的地方**按轮廓精确地切掉**（以前是整格整格地删，切口是一级一级的台阶，
// 透过近侧的亚克力还能看到台阶缝里的海）：完全在轮廓外的格子原样保留，压在轮廓线上的三角形
// 用 clipOutside 切成几块，新顶点的高度照样按 groundAt 算。轮廓里面另铺一块平的「机底」（buildFloor）。
function buildGround(cfg, sim, uniforms, quality) {
  const isl = cfg.island;
  const m = cfg.mountain;
  const poly = machineOutline(sim, 0.1);
  const sign = Math.sign(polyArea(poly));
  const dom = isl.grid;
  const H = (x, z) => groundAt(cfg, x, z);
  const nx = Math.round((dom.x1 - dom.x0) / dom.dx);
  const nz = Math.round((dom.z1 - dom.z0) / dom.dz);
  const verts = [];
  for (let j = 0; j <= nz; j++) {
    const z = dom.z0 + ((dom.z1 - dom.z0) * j) / nz;
    for (let i = 0; i <= nx; i++) {
      const x = dom.x0 + ((dom.x1 - dom.x0) * i) / nx;
      verts.push(x, H(x, z), z);
    }
  }
  const id = (i, j) => j * (nx + 1) + i;
  // 轮廓的包围盒：盒子外面的格子直接保留
  let bx0 = Infinity;
  let bx1 = -Infinity;
  let bz0 = Infinity;
  let bz1 = -Infinity;
  for (const [x, z] of poly) {
    bx0 = Math.min(bx0, x);
    bx1 = Math.max(bx1, x);
    bz0 = Math.min(bz0, z);
    bz1 = Math.max(bz1, z);
  }
  const inside = (x, z) => {
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      if (sign * ((b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (x - a[0])) < 0) return false;
    }
    return true;
  };
  const extra = new Map(); // 切出来的新顶点：按坐标去重
  const vid = (x, z) => {
    const k = `${Math.round(x * 1e4)},${Math.round(z * 1e4)}`;
    let v = extra.get(k);
    if (v === undefined) {
      v = verts.length / 3;
      verts.push(x, H(x, z), z);
      extra.set(k, v);
    }
    return v;
  };
  const indices = [];
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const a = id(i, j);
      const b = id(i + 1, j);
      const c = id(i, j + 1);
      const d = id(i + 1, j + 1);
      const x0 = verts[a * 3];
      const x1 = verts[b * 3];
      const z0 = verts[a * 3 + 2];
      const z1 = verts[c * 3 + 2];
      if (x1 < bx0 || x0 > bx1 || z1 < bz0 || z0 > bz1) {
        indices.push(a, c, b, b, c, d);
        continue;
      }
      for (const t of [[a, c, b], [b, c, d]]) {
        const P = t.map((k) => [verts[k * 3], verts[k * 3 + 2]]);
        const allIn = P.every(([x, z]) => inside(x, z));
        if (allIn) continue;
        const pieces = clipOutside(P, poly, sign);
        // 整个三角形都在外面：原样保留（共用网格顶点，法线连续）
        if (pieces.length === 1 && pieces[0].length === 3 && Math.abs(Math.abs(polyArea(pieces[0])) - Math.abs(polyArea(P))) < 1e-6) {
          indices.push(...t);
          continue;
        }
        for (const piece of pieces) {
          // 切出来的块保持和原三角形同样的绕向（法线朝上）
          const pts = Math.sign(polyArea(piece)) === Math.sign(polyArea(P)) ? piece : piece.slice().reverse();
          const ids = pts.map(([x, z]) => vid(x, z));
          for (let k = 1; k + 1 < ids.length; k++) indices.push(ids[0], ids[k], ids[k + 1]);
        }
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  // 切出来的新顶点只连着几个小三角形，算出来的法线不准：改成按高度函数差分的法线
  {
    const nor = geo.attributes.normal;
    const e = 0.08;
    for (const v of extra.values()) {
      const x = verts[v * 3];
      const z = verts[v * 3 + 2];
      const n = new THREE.Vector3(H(x - e, z) - H(x + e, z), 2 * e, H(x, z - e) - H(x, z + e)).normalize();
      nor.setXYZ(v, n.x, n.y, n.z);
    }
  }
  // 顶点色
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  const col = new Float32Array(pos.count * 3);
  const low = new Float32Array(pos.count * 3);
  const lin = (k) => { const q = k.clone().convertSRGBToLinear(); return new THREE.Vector3(q.r, q.g, q.b); };
  const c = new THREE.Color();
  const c2 = new THREE.Color();
  const c3 = new THREE.Color();
  const sand = new THREE.Color(0.9, 0.78, 0.55);
  const wet = new THREE.Color(0.62, 0.5, 0.33);
  const seabed = new THREE.Color(0.32, 0.62, 0.6);
  const grass = new THREE.Color(0.32, 0.6, 0.22);
  const grass2 = new THREE.Color(0.2, 0.46, 0.18);
  const rock = new THREE.Color(0.5, 0.46, 0.42);
  const rockDark = new THREE.Color(0.3, 0.26, 0.24);
  const moss = new THREE.Color(0.3, 0.47, 0.2);
  const groove = new THREE.Color(0.66, 0.34, 0.2);
  const sea = isl.seaY;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const ny = nor.getY(i);
    const d = islandDist(isl, x, z);
    const n1 = 0.5 + 0.5 * Math.sin(x * 1.7 + z * 0.9) * Math.cos(z * 1.3 - x * 0.5);
    // 颜色都按高度连续过渡（以前按高度分档、档与档之间是跳变，0.25 的网格上每个三角形跨两档，低角度看是一排锯齿）：
    // 海底 → 湿沙 → 沙（+ 草）→ 山（苔藓 / 岩石 / 沟底），山顶的洞单独涂暗
    const g = smoothstep(-isl.beach - 0.6, -isl.beach - 2.2, d) * smoothstep(0.35, 0.6, n1);
    // 「低处」的颜色（沙 / 草）单独存一份（colorLow），海底 → 湿沙 → 沙 → 山的过渡在着色器里按像素的世界高度混合：
    // 陡坡上一个三角形跨好几档高度，按顶点插值的话等高线跟着三角形走，低角度看是锯齿
    c2.copy(sand).lerp(n1 > 0.75 ? grass2 : grass, g).convertSRGBToLinear();
    low[i * 3] = c2.r;
    low[i * 3 + 1] = c2.g;
    low[i * 3 + 2] = c2.b;
    {
      if (y < heightAt(m, x, z) - 0.08) {
        // 山顶的洞（caveCut 凿下去的地方）：越往里越暗
        c3.setRGB(0.24, 0.17, 0.12).multiplyScalar(0.5 + 0.5 * smoothstep(-10.2, -8.6, z));
      } else {
        // 山：陡的地方是岩石，缓的地方长苔藓；沟底是压实的红褐色土石
        const steep = smoothstep(0.9, 0.7, ny);
        c3.copy(moss).lerp(rock, Math.max(steep, smoothstep(5.5, 8, y)));
        c3.lerp(rockDark, 0.35 * (1 - n1) * steep);
        const inGroove = grooveHeight(m, x, z) <= massifHeight(m, x, z) && Math.abs(y - heightAt(m, x, z)) < 0.05;
        if (inGroove) {
          const u = m.lip.z - z;
          const w = m.wLip + (m.wTop - m.wLip) * Math.min(1, Math.max(0, u / (m.lip.z - m.headZ)));
          const k = 1 - smoothstep(w - 0.2, w + 0.5, Math.abs(x));
          c3.lerp(groove, k * 0.85);
        }
        // 一层层的岩层（按高度的明暗条纹）
        c3.multiplyScalar(0.88 + 0.12 * Math.sin(y * 3.3 + Math.sin(x * 0.7) * 1.5));
      }
      c.copy(c3);
    }
    c.convertSRGBToLinear(); // 上面的颜色是按 sRGB 写的，顶点色要线性的
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('colorLow', new THREE.BufferAttribute(low, 3));
  // 一张浅色的颗粒贴图按世界 x / z 平铺（沙粒、岩石的斑点），乘在顶点色上
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    uv[i * 2] = pos.getX(i) * 0.3;
    uv[i * 2 + 1] = pos.getZ(i) * 0.3 + pos.getY(i) * 0.15;
  }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  const grain = grainTexture();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, map: grain, roughness: 0.9, metalness: 0.0 });
  // 海岸线上的浪花：按世界高度在海平面附近画一条会动的白边
  mat.onBeforeCompile = (sh) => {
    // 叫 uGTime：patchSand 自己有一个 uTime（湿沙带的涨落），同名会重复声明
    sh.uniforms.uGTime = uniforms.uTime;
    sh.uniforms.uSea = { value: sea };
    sh.uniforms.uTop = { value: isl.top };
    sh.uniforms.uSeabed = { value: lin(seabed) };
    sh.uniforms.uWet = { value: lin(wet) };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP;\nattribute vec3 colorLow;\nvarying vec3 vLow;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvLow = colorLow;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWP;\nvarying vec3 vLow;\nuniform float uGTime;\nuniform float uSea;\nuniform float uTop;\nuniform vec3 uSeabed;\nuniform vec3 uWet;\nfloat m4Sand;')
      // m4Sand has to be ready before map_fragment (patchSand reads it there; map_fragment comes before color_fragment)
      .replace(
        '#include <map_fragment>',
        `{
          float mtn0 = smoothstep(uTop + 0.2, uTop + 0.95, vWP.y);
          m4Sand = smoothstep(0.1, 0.32, vLow.r - vLow.b * 1.25) * smoothstep(uSea - 0.75, uSea - 0.25, vWP.y) * (1.0 - mtn0);
        }
        #include <map_fragment>`,
      )
      .replace(
        '#include <color_fragment>',
        `{
          float hy = vWP.y;
          float mtn = smoothstep(uTop + 0.2, uTop + 0.95, hy);
          vec3 lowC = mix(uSeabed, uWet, smoothstep(uSea - 1.4, uSea - 0.35, hy));
          lowC = mix(lowC, vLow, smoothstep(uSea, uSea + 0.45, hy));
          // where the low colour is sand (not grass, not mountain, not deep seabed) patchSand takes over:
          // the vertex colour goes to near-white and the sand texture / ripples / wet band supply the colour
          lowC = mix(lowC, vec3(1.0, 0.93, 0.8), m4Sand);
          diffuseColor.rgb *= mix(lowC, vColor.rgb, mtn);
        }
        {
          float sw = sin(uGTime * 1.3 + vWP.x * 0.35 + vWP.z * 0.27) * 0.07;
          float b = vWP.y - (uSea + sw);
          float foam = smoothstep(-0.16, -0.02, b) * (1.0 - smoothstep(0.02, 0.2, b));
          float lace = 0.55 + 0.45 * sin(vWP.x * 3.1 + vWP.z * 2.3 - uGTime * 2.2);
          // 主要的泡沫在海面着色器里画（按水深）；这里只在沙子上留一道淡淡的湿边
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 1.0, 0.97), foam * lace * 0.35);
        }`,
      );
  };
  // 沙子（第四期）：共用的 patchSand 在同一个地面材质上贴沙纹法线、沙的贴图、湿沙带（随浪涨落）和高潮线，
  // 只贴在 m4Sand（上面算的「沙色、不在山上、不在深水里」）处。不另建沙面网格：两张网格相交的那条线是锯齿（方案第 7 节）
  patchSand(mat, { waterY: sea, wetBand: 0.4, tile: 2.4, normalScale: 0.55, mask: 'm4Sand', quality, seed: 11 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  // 地面里有山（山体在沙滩上的影子是「一明一暗」的来源），所以整张地面还是投影
  mesh.castShadow = true;
  return mesh;
}

// 推币机轮廓里面的「机底」：一块平的深色湿沙（低过台面底、篮子的网兜），透过近侧的亚克力看进去、
// 从漏币槽口往下看，看到的是它而不是海；轮廓的两侧和前面再从地面高度垂一圈「裙边」下来接到机底（都藏在外壳里）
function buildFloor(cfg, sim) {
  const poly = machineOutline(sim, 0.1);
  const fy = -1.62;
  const pos = [];
  const tri = (a, b, c) => pos.push(...a, ...b, ...c);
  const sign = Math.sign(polyArea(poly));
  const P = poly.map(([x, z]) => [x, fy, z]);
  for (let k = 1; k + 1 < P.length; k++) {
    // 俯视看要朝上：按轮廓的绕向决定顶点顺序
    if (sign > 0) tri(P[0], P[k + 1], P[k]);
    else tri(P[0], P[k], P[k + 1]);
  }
  // 裙边：第 0 条边是悬崖脚（悬崖面自己画），其余每条边按 0.25 一段
  for (let i = 1; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.25));
    for (let k = 0; k < n; k++) {
      const p = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n];
      const q = [a[0] + ((b[0] - a[0]) * (k + 1)) / n, a[1] + ((b[1] - a[1]) * (k + 1)) / n];
      const p1 = [p[0], groundAt(cfg, p[0], p[1]), p[1]];
      const q1 = [q[0], groundAt(cfg, q[0], q[1]), q[1]];
      const p0 = [p[0], fy, p[1]];
      const q0 = [q[0], fy, q[1]];
      tri(p1, p0, q1);
      tri(q1, p0, q0);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ color: 0x7a6446, roughness: 1, metalness: 0, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

// 水深图：把「海平面 − 地面高度」烘成一张贴图（只在岛的地面网格范围里），海面着色器按它画浅水的颜色、
// 透明度和岸边的泡沫。按像素插值，岸线是平滑的曲线，和网格的疏密无关
function depthTexture(cfg, sim) {
  const isl = cfg.island;
  const dom = isl.grid;
  const poly = machineOutline(sim, -0.4);
  const NX = 448;
  const NZ = Math.round((NX * (dom.z1 - dom.z0)) / (dom.x1 - dom.x0));
  const data = new Uint8Array(NX * NZ * 4);
  for (let j = 0; j < NZ; j++) {
    const z = dom.z0 + ((j + 0.5) / NZ) * (dom.z1 - dom.z0);
    for (let i = 0; i < NX; i++) {
      const x = dom.x0 + ((i + 0.5) / NX) * (dom.x1 - dom.x0);
      // 机身占的地方算陆地（海面在那里完全不画）
      const d = inPoly(poly, x, z) ? -1 : isl.seaY - groundAt(cfg, x, z);
      const k = (j * NX + i) * 4;
      // r：水深（−0.5 ~ 3.5 映射到 0 ~ 255）
      data[k] = Math.max(0, Math.min(255, Math.round(((d + 0.5) / 4) * 255)));
      data[k + 1] = 0;
      data[k + 2] = 0;
      data[k + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, NX, NZ, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return { tex, dom };
}

function inPoly(poly, x, z) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

// ---------- 悬崖面 + 石唇 ----------
// 悬崖面：z = cliffZ 那一排，从地面高度垂到推板顶面（|x| < 推板半宽）/ 侧墙顶（再往外），石唇那一段垂到石唇底面。
// 石唇：顶面就是物理那张网格（两个世界都有的那一截），前脸和两侧落到底面，底面朝下
function buildCliff(cfg, sim, mountain, rockMat) {
  const m = cfg.mountain;
  const g = cfg.geo;
  const cz = m.cliffZ - 0.004;
  const BACK = g.halfW + g.sideT + 0.3;
  const lw = m.phys.lipHalfW;
  const under = mountain.lipUnderY;
  const pos = [];
  const uv = [];
  const quad = (a, b, c, d) => {
    // a b 上沿，c d 下沿（同一个面朝外的顺序：a → c → b，b → c → d）
    for (const p of [a, c, b, b, c, d]) {
      pos.push(p[0], p[1], p[2]);
      uv.push(p[0] * 0.5 + p[2] * 0.5, p[1] * 0.5);
    }
  };
  const step = 0.2;
  for (let x = -BACK; x < BACK - 1e-6; x += step) {
    const x1 = Math.min(BACK, x + step);
    const bot = (xx) => (Math.abs(xx) <= lw + 1e-6 ? under : Math.abs(xx) <= g.halfW + 1e-6 ? g.shelfTopY : g.sideH - 0.05);
    const xm = (x + x1) / 2;
    const b0 = bot(xm);
    // 悬崖面从地面高度往下（朝 +z）
    quad([x, heightAt(m, x, cz), cz], [x1, heightAt(m, x1, cz), cz], [x, b0, cz], [x1, b0, cz]);
    // 石唇下面那一截：从石唇底面垂到推板顶面
    if (Math.abs(xm) < lw) quad([x, under, cz], [x1, under, cz], [x, g.shelfTopY, cz], [x1, g.shelfTopY, cz]);
  }
  // 石唇的前脸、两侧、底面
  const lz = m.lip.z;
  for (let x = -lw; x < lw - 1e-6; x += step) {
    const x1 = Math.min(lw, x + step);
    quad([x, heightAt(m, x, lz) - 0.002, lz], [x1, heightAt(m, x1, lz) - 0.002, lz], [x, under, lz], [x1, under, lz]);
    // 底面（朝下）：a b 是后沿，c d 是前沿
    for (const p of [[x, under, cz], [x1, under, cz], [x, under, lz], [x1, under, cz], [x1, under, lz], [x, under, lz]]) {
      pos.push(p[0], p[1], p[2]);
      uv.push(p[0] * 0.5, p[2] * 0.5);
    }
  }
  for (const s of [-1, 1]) {
    const x = s * lw;
    const steps = 4;
    for (let k = 0; k < steps; k++) {
      const z0 = cz + ((lz - cz) * k) / steps;
      const z1 = cz + ((lz - cz) * (k + 1)) / steps;
      const A = [x, heightAt(m, x, z0), z0];
      const B = [x, heightAt(m, x, z1), z1];
      const C = [x, under, z0];
      const D = [x, under, z1];
      if (s > 0) quad(B, A, D, C);
      else quad(A, B, C, D);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  const parts = [geo];
  // 石唇的顶面：物理那一截网格（沟底的颜色）
  const st = mountain.lipStrip;
  const top = new THREE.BufferGeometry();
  top.setAttribute('position', new THREE.Float32BufferAttribute(st.vertices, 3));
  top.setIndex(st.indices);
  const tg = top.toNonIndexed();
  tg.computeVertexNormals();
  const tuv = [];
  const tp = tg.attributes.position;
  for (let i = 0; i < tp.count; i++) tuv.push(tp.getX(i) * 0.5, tp.getZ(i) * 0.5);
  tg.setAttribute('uv', new THREE.Float32BufferAttribute(tuv, 2));
  const cliff = new THREE.Mesh(mergeGeometries(parts), rockMat);
  cliff.castShadow = true;
  cliff.receiveShadow = true;
  const lipMat = new THREE.MeshStandardMaterial({ color: 0x9a6440, map: rockMat.map, roughness: 0.85 });
  const lipTop = new THREE.Mesh(tg, lipMat);
  lipTop.receiveShadow = true;
  return [cliff, lipTop];
}

// ---------- 海 ----------

// 第四期：网格从 128×128 细分（3.3 万三角形）降到 2 个三角形。原来顶点色里的「近岸青 → 外海深蓝」
// （按到岛的距离 islandDist，范围 0~40，比水深图的范围大得多）改在着色器里按同一个解析式逐像素算（几十条算术指令）。
// 和共用的 createWater 比过（NOTES 第 20 节第四期）：它的泡沫只看离岸距离、岸线要先提成折线再烘 256² 的距离图，
// 这里按真实水深烘 448 宽的图，岸线和地面网格严格一致、泡沫宽度跟着坡度变；两者都是一张透明平面，片元代价一样。
// 从 createWater 借了「共用噪声贴图把泡沫边打碎、呼吸」的做法
function buildSea(cfg, sim, uniforms) {
  const isl = cfg.island;
  const depth = depthTexture(cfg, sim);
  const S = 460; // 远处的海边一直伸到相机的远裁剪面外面（低角度看也看不到海的边），远处被雾吃掉
  const geo = new THREE.PlaneGeometry(S, S, 1, 1);
  geo.rotateX(-Math.PI / 2);
  const lin3 = (r, g, b) => {
    const k = new THREE.Color(r, g, b).convertSRGBToLinear();
    return new THREE.Vector3(k.r, k.g, k.b);
  };
  const nm = waveNormalTexture();
  nm.repeat.set(S / 9, S / 9);
  const mat = new THREE.MeshStandardMaterial({
    roughness: 0.32,
    metalness: 0.05,
    normalMap: nm,
    normalScale: new THREE.Vector2(0.17, 0.17),
    transparent: true,
    opacity: 0.84,
    depthWrite: false,
  });
  // 按水深图（depthTexture）上色：岸边透明、浅水青绿、深一点变蓝，岸线上一道会动的白泡沫 + 外面一两道往岸上推的浪线；
  // 波纹的法线贴图两层反向滚动
  const dom = depth.dom;
  const mn = isl.main;
  const it = isl.islet;
  const seaU = {
    uDepth: { value: depth.tex },
    uDom: { value: new THREE.Vector4(dom.x0, dom.z0, 1 / (dom.x1 - dom.x0), 1 / (dom.z1 - dom.z0)) },
    uMain: { value: new THREE.Vector4(mn.cx, mn.cz, mn.hx, mn.hz) },
    uMainR: { value: mn.r },
    uIslet: { value: new THREE.Vector3(it.cx, it.cz, it.r) },
    uWarp: { value: isl.warp },
    uNear: { value: lin3(0.16, 0.7, 0.72) },
    uMid: { value: lin3(0.04, 0.42, 0.62) },
    uFar: { value: lin3(0.02, 0.16, 0.36) },
    uScNoise: { value: noiseTexture(7, 256) },
  };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = uniforms.uTime;
    Object.assign(sh.uniforms, seaU);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSeaWP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSeaWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uTime; uniform sampler2D uDepth; uniform vec4 uDom; varying vec3 vSeaWP;
uniform vec4 uMain; uniform float uMainR; uniform vec3 uIslet; uniform float uWarp;
uniform vec3 uNear; uniform vec3 uMid; uniform vec3 uFar; uniform sampler2D uScNoise;
// same as islandDist() in island.js: rounded box + islet circle, warped by a few sines
float m4IslandDist(vec2 p) {
  vec2 q = abs(p - uMain.xy) - (uMain.zw - uMainR);
  float a = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uMainR;
  float b = length(p - uIslet.xy) - uIslet.z;
  float w = sin(p.x * 0.37 + 1.1) * cos(p.y * 0.29 - 0.4) + 0.45 * sin(p.x * 0.81 - p.y * 0.63 + 2.3) + 0.25 * sin(p.y * 1.37 + p.x * 0.21);
  return min(a, b) + uWarp * w;
}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        {
          // open-sea colour by distance from the island (was a vertex colour on a 128x128 grid)
          float di = m4IslandDist(vSeaWP.xz);
          vec3 baseC = mix(mix(uNear, uMid, smoothstep(0.0, 9.0, di)), uFar, smoothstep(9.0, 40.0, di));
          vec2 duv = vec2((vSeaWP.x - uDom.x) * uDom.z, (vSeaWP.z - uDom.y) * uDom.w);
          // 网格范围的边上地面已经到最深（海平面以下 2.4），往外按 2.4 接上，不留一圈色差
          vec2 edge = min(duv, 1.0 - duv);
          float inDom = smoothstep(0.0, 0.03, min(edge.x, edge.y));
          float dep = mix(2.4, texture2D(uDepth, clamp(duv, 0.0, 1.0)).r * 4.0 - 0.5, inDom);
          vec4 nz = texture2D(uScNoise, vSeaWP.xz / 9.0 + vec2(uTime * 0.011, -uTime * 0.007));
          vec4 nz2 = texture2D(uScNoise, vSeaWP.xz / 3.1 - vec2(uTime * 0.02, uTime * 0.013));
          // 浪：水深在岸边来回涨落一点
          float swell = 0.05 * sin(uTime * 1.3 + vSeaWP.x * 0.35 + vSeaWP.z * 0.27);
          float d = dep - swell;
          vec3 shallow = vec3(0.30, 0.78, 0.70);
          vec3 lagoon = vec3(0.05, 0.55, 0.62);
          vec3 col = mix(shallow, lagoon, smoothstep(0.05, 1.3, d + (nz.r - 0.5) * 0.35));
          col = mix(col, baseC, smoothstep(0.9, 2.2, d));
          // 岸线上的泡沫：宽度随噪声呼吸，边被噪声打碎（借自 scenery/water.js）
          float lace = 0.55 + 0.45 * sin(vSeaWP.x * 3.1 + vSeaWP.z * 2.3 - uTime * 2.2) * sin(vSeaWP.z * 2.7 - vSeaWP.x * 1.3 + uTime * 1.4);
          float fw = 0.2 * (0.6 + 0.8 * nz.g) * (0.85 + 0.15 * sin(uTime * 1.3 + nz.b * 6.0));
          float foam = (1.0 - smoothstep(fw * 0.3, fw, d)) * smoothstep(-0.06, 0.02, d);
          foam *= smoothstep(0.2, 0.5, nz2.a + foam * 0.45);
          // 往岸上推的浪线（离岸越近越密，深水里没有），被噪声切成一段一段
          float wl = sin(d * 9.0 + uTime * 2.4);
          foam += smoothstep(0.82, 0.97, wl) * (1.0 - smoothstep(0.15, 0.75, d)) * 0.6 * lace * smoothstep(0.35, 0.65, nz2.g + 0.15);
          col = mix(col, vec3(0.97, 0.99, 1.0), clamp(foam * (0.6 + 0.4 * lace), 0.0, 1.0));
          diffuseColor.rgb = col;
          // 岸边（水很浅）透明，水下的沙子看得见；离岸越远越不透明
          diffuseColor.a = clamp(mix(0.18, opacity, smoothstep(0.0, 1.1, d)) + foam * 0.8, 0.0, 1.0) * smoothstep(-0.08, 0.0, d);
        }`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `vec3 mapN = texture2D( normalMap, vNormalMapUv + vec2(uTime * 0.012, uTime * 0.007) ).xyz * 2.0 - 1.0;
        vec3 mapN2 = texture2D( normalMap, vNormalMapUv * 1.7 - vec2(uTime * 0.009, -uTime * 0.013) ).xyz * 2.0 - 1.0;
        mapN = normalize(mapN + mapN2);
        mapN.xy *= normalScale;
        normal = normalize( tbn * mapN );`,
      );
  };
  const m = new THREE.Mesh(geo, mat);
  m.position.set(isl.main.cx, isl.seaY, isl.main.cz - 4);
  m.renderOrder = 1;
  m.receiveShadow = true;
  return m;
}

// ---------- 棕榈树（第四期：共用的 createPalms）----------
// 原来是 9 段圆柱叠起来 + 一圈圈游泳圈似的节 + 一条带透明贴图的叶带。现在：弯干带叶痕环节、羽状叶（中脉 + 两排折成 V 形
// 的下垂小叶）、新叶朝上老叶下垂发黄、冠下的枯叶和椰子；风在顶点着色器里，影子跟着摆。俯视镜头离树 25~40，
// 一片叶子在画面上 100 像素以上，按默认的 lod 一直是细模（粗模那个网格整个不画，见 palm.js 的 update）。
// 树根：createPalms 自己往地下埋 0.3·(高/5)，根部张开，这里再往下压 0.05，坡上也不会露出底
function buildPalms(cfg, quality) {
  const isl = cfg.island;
  return createPalms({
    trees: isl.palms.map(([x, z, h, lean, dir]) => ({ x, z, height: h, lean, dir })),
    ground: (x, z) => groundAt(cfg, x, z) - 0.05,
    windDir: [0.6, -1], // 海风从远侧（+z、画面左边）吹过来，叶子往画面右边摆
    wind: 0.9,
    seed: 4,
    quality,
  });
}

// ---------- 礁石（第四期：共用的 createRocks，kind 'reef'）----------
// 岸边和海里的石头（原来是十二面体的胖球，大多整个沉在水下）。礁石在海里时按水深把它拉高，让顶露出水面 0.2~0.35 个大小：
// 水线上有湿痕、以下发绿长藤壶；每块旁边再撒一两块小的成簇。罗经台礁石柱脚下的三块碎石（原来在 m4/view.js）也并进来。
// 一次绘制 + 一次阴影
function buildRocks(cfg, quality) {
  const isl = cfg.island;
  const sea = isl.seaY;
  const H = (x, z) => groundAt(cfg, x, z);
  const rnd = seeded(4321);
  const items = [];
  const add = (x, z, s) => {
    const g = H(x, z);
    // 原型的高 ≈ 0.7 × 大小 × squash；底埋进地面 0.08 × 大小
    const want = sea + (0.2 + 0.15 * rnd()) * s - (g - 0.08 * s);
    const squash = Math.max(0.8, Math.min(2.4, want / (0.7 * s)));
    items.push({ x, z, size: s, squash: g < sea + 0.3 ? squash : 1 });
  };
  for (const [x, z, s] of isl.rocks) {
    add(x, z, s);
    const n = 1 + Math.floor(rnd() * 2);
    for (let k = 0; k < n; k++) {
      const a = rnd() * TAU;
      const r = s * (1.0 + rnd() * 0.5);
      add(x + Math.cos(a) * r, z + Math.sin(a) * r, s * (0.3 + rnd() * 0.25));
    }
  }
  const dk = cfg.finale && cfg.finale.deck;
  if (dk) for (const [dx, dz, r] of [[1.9, 1.4, 0.55], [-1.7, 1.9, 0.45], [2.2, -1.2, 0.4]]) add(dk.x + dx, dk.z + dz, r * 1.5);
  return createRocks({ items, ground: H, kind: 'reef', waterY: sea, seed: 12, quality });
}

// ---------- 海鸥：几只 V 字形的小鸟绕着圈飞，翅膀扇动 ----------
function buildGulls() {
  const g = new THREE.BufferGeometry();
  // 一只鸟：身子 + 两只翅膀（两段折线）
  const v = [0, 0, -0.18, 0, 0.04, 0.2, 0.06, 0, 0, -0.06, 0, 0, 0.62, 0.12, -0.08, 0.3, 0.08, 0.05, -0.62, 0.12, -0.08, -0.3, 0.08, 0.05];
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  g.setIndex([0, 2, 1, 0, 1, 3, 2, 4, 5, 2, 5, 1, 3, 1, 7, 3, 7, 6]);
  g.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ color: 0xf6f6f2, roughness: 0.8, side: THREE.DoubleSide });
  const birds = [];
  const specs = [
    [-3, 13, -2, 5.5, 0.32, 0],
    [-1, 14.5, 4, 6.5, -0.26, 2],
    [6, 12, -9, 4.2, 0.4, 4],
    [-10, 16.5, -3, 3.6, -0.35, 1], // 原来在 y 11.5 绕圈，会从金库的玻璃柜里穿过去
  ];
  // 第四期：四只鸟合成一个 InstancedMesh（原来各是一个网格：4 次绘制 + 4 次阴影 → 1 + 1）
  const mesh = new THREE.InstancedMesh(g, mat, specs.length);
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  for (const [cx, cy, cz, r, w, ph] of specs) birds.push({ cx, cy, cz, r, w, ph });
  const o3 = new THREE.Object3D();
  const grp = new THREE.Group();
  grp.add(mesh);
  return {
    group: grp,
    update(t) {
      birds.forEach((o, i) => {
        const a = o.ph + t * o.w;
        o3.position.set(o.cx + Math.cos(a) * o.r, o.cy + Math.sin(t * 0.7 + o.ph) * 0.4, o.cz + Math.sin(a) * o.r);
        o3.rotation.set(0, -a + (o.w > 0 ? 0 : Math.PI), Math.sin(t * 0.9 + o.ph) * 0.25 * Math.sign(o.w));
        o3.scale.set(1.3, 1.3 * (1 + 0.6 * Math.sin(t * 7 + o.ph * 3)), 1.3);
        o3.updateMatrix();
        mesh.setMatrixAt(i, o3.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

// 天空 + 远处的海雾（第三期）：以前背景是页面的黑底，把镜头压低就能看到海的边缘和一片黑。
// 天空是一个跟着相机走的大球（半径小于相机的远裁剪面），地平线的颜色 = 雾的颜色，远处的海被雾吃掉、和天空接上
const HAZE = 0xbfe3ef;
function buildSky(scene) {
  scene.fog = new THREE.Fog(HAZE, 80, 175);
  const hz = new THREE.Color(HAZE);
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(180, 32, 16),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: { uHaze: { value: new THREE.Vector3(hz.r, hz.g, hz.b) } },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader:
        'uniform vec3 uHaze; varying vec3 vP; void main(){ float h = vP.y; vec3 top = vec3(0.10,0.36,0.72); vec3 c = mix(uHaze, top, smoothstep(0.0, 0.55, h)); c = mix(c, uHaze, smoothstep(0.0, -0.08, h)); gl_FragColor = vec4(c, 1.0);\n#include <colorspace_fragment>\n}',
    }),
  );
  sky.renderOrder = -100;
  sky.frustumCulled = false;
  sky.onBeforeRender = (r, s, cam) => {
    sky.position.copy(cam.position);
    sky.updateMatrixWorld();
  };
  return sky;
}

// camera：给了的话棕榈按它切远近细节（俯视下一直是细模）。quality：景物的画质档，默认跟设置面板的性能档（换档会整页重载）
export function buildIsland({ scene, sim, cfg, camera = null, quality = loadPerfMode() }) {
  const uniforms = { uTime: { value: 0 } };
  const rockMap = rockTexture(23, [112, 98, 84]);
  rockMap.repeat.set(1, 1);
  const rockMat = new THREE.MeshStandardMaterial({ map: rockMap, color: 0xb8aa98, roughness: 0.92 });
  const ground = buildGround(cfg, sim, uniforms, quality);
  const floor = buildFloor(cfg, sim);
  const sea = buildSea(cfg, sim, uniforms);
  const [cliff, lipTop] = buildCliff(cfg, sim, sim.ext.mountain, rockMat);
  const palms = buildPalms(cfg, quality);
  const rocks = buildRocks(cfg, quality);
  const gulls = buildGulls();
  const sky = buildSky(scene);
  scene.add(ground, floor, sea, cliff, lipTop, palms.group, rocks.mesh, gulls.group, sky);
  const sand = ground.material.userData.sand;
  return {
    ground,
    sea,
    rockMat,
    palms,
    rocks,
    palmTops: palms.tops,
    height: (x, z) => groundAt(cfg, x, z),
    update(dt, t) {
      uniforms.uTime.value = t;
      sand.uTime.value = t;
      palms.update(t, camera);
      gulls.update(t);
    },
  };
}
