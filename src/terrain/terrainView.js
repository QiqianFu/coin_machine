// 主题地形的画面工具（第一关火山、第二关水上乐园共用）。只读 terrain.js 的几何，不参与物理。
//
//   surfaceGeometry(T)            物理那张地表网格本身（顶点一模一样），uv = 世界 (x, z) / uvScale
//   heightGeometry(f, box, opts)  任意高度函数 y = f(x, z) 采样成网格（山体、肩部、背景的远山）
//   rockGeometry(rocks, rnd)      圆石：每块一个轻微变形的二十面球（变形只往里收，看起来不会比碰撞球大）
//   hoopGeometry(hoop, tube)      筐的圈管（沿圈的中心线扫一圈圆管），可选的裙边
//   fieldTexture(w, h, fn)        逐像素画一张 canvas 贴图：fn(u, v) → [r, g, b, a]（0~255）
//   merge(list)                   合并几何（静态零件按材质合并，省 draw call）
//   bulbs(points, mats)           一串灯泡（两组交替亮，InstancedMesh）
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from './terrain.js';

export function merge(list) {
  return mergeGeometries(
    list.map((g) => {
      const n = g.index ? g.toNonIndexed() : g;
      // mergeGeometries 要求属性一致：没有 uv 的补一个
      if (!n.attributes.uv) n.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((n.attributes.position.count) * 2), 2));
      if (!n.attributes.normal) n.computeVertexNormals();
      for (const k of Object.keys(n.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) n.deleteAttribute(k);
      return n;
    }),
    false,
  );
}

// 物理地表网格。color(x, y, z, ny) → [r, g, b]（0~1），给了就写顶点色。
// skipCliff：不画断崖那一条竖直面（崖边一行 → 崖底一行之间的三角形；关卡自己用 cliffGeometry 画有层次的崖壁）
export function surfaceGeometry(T, { uvScale = 1, color, skipCliff = false } = {}) {
  const s = T.surface;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(s.vertices, 3));
  const uv = [];
  for (let i = 0; i < s.vertices.length; i += 3) uv.push(s.vertices[i] / uvScale, -s.vertices[i + 2] / uvScale);
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  let idx = s.indices;
  if (skipCliff) {
    const { ledge, base, nx } = T.rows;
    const inRow = (v, r) => v >= r && v <= r + nx;
    idx = [];
    for (let i = 0; i < s.indices.length; i += 3) {
      const t = [s.indices[i], s.indices[i + 1], s.indices[i + 2]];
      if (t.some((v) => inRow(v, ledge)) && t.some((v) => inRow(v, base))) continue;
      idx.push(...t);
    }
  }
  g.setIndex(idx);
  // 断崖和山脚的竖直面和坡面共用顶点会把法线抹圆：拆开顶点，各面自己的法线（平滑交给贴图）
  const out = g.toNonIndexed();
  out.computeVertexNormals();
  smoothNormals(out, 0.6);
  if (color) paint(out, color);
  return out;
}

// 把位置相同、法线夹角小于 acos(cosMin) 的顶点法线平均（坡面是平滑的，断崖的棱是硬的）
function smoothNormals(g, cosMin) {
  const p = g.attributes.position;
  const n = g.attributes.normal;
  const key = (i) => `${Math.round(p.getX(i) * 1e3)},${Math.round(p.getY(i) * 1e3)},${Math.round(p.getZ(i) * 1e3)}`;
  const groups = new Map();
  for (let i = 0; i < p.count; i++) {
    const k = key(i);
    let l = groups.get(k);
    if (!l) groups.set(k, (l = []));
    l.push(i);
  }
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const sum = new THREE.Vector3();
  const res = new Float32Array(n.array.length);
  for (const l of groups.values()) {
    for (const i of l) {
      a.fromBufferAttribute(n, i);
      sum.set(0, 0, 0);
      for (const j of l) {
        b.fromBufferAttribute(n, j);
        if (a.dot(b) >= cosMin) sum.add(b);
      }
      sum.normalize();
      res[i * 3] = sum.x;
      res[i * 3 + 1] = sum.y;
      res[i * 3 + 2] = sum.z;
    }
  }
  n.array.set(res);
  n.needsUpdate = true;
}

function paint(g, color) {
  const p = g.attributes.position;
  const n = g.attributes.normal;
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    // color 给的是 sRGB 的值（和调色板上看到的一样），顶点色要的是线性值
    const c = color(p.getX(i), p.getY(i), p.getZ(i), n.getY(i), n.getZ(i));
    col[i * 3] = Math.pow(Math.max(0, c[0]), 2.2);
    col[i * 3 + 1] = Math.pow(Math.max(0, c[1]), 2.2);
    col[i * 3 + 2] = Math.pow(Math.max(0, c[2]), 2.2);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
}

// 高度函数采样成网格：box = { x0, x1, z0, z1 }，nx / nz 段数。f 返回 null 的格子不建（挖洞用）。
// zRows：额外插进去的几行 z（断崖、山脚出口这种高度突变的地方要有一行正好落在上面，否则网格会斜着跨过去、留缝）
export function heightGeometry(f, box, { nx = 60, nz = 60, uvScale = 1, color, zRows = [] } = {}) {
  const pos = [];
  const ys = [];
  const zl = [];
  for (let j = 0; j <= nz; j++) zl.push(box.z0 + ((box.z1 - box.z0) * j) / nz);
  for (const z of zRows) if (z > box.z0 && z < box.z1) zl.push(z);
  zl.sort((a, b) => a - b);
  const zs = zl.filter((z, i) => i === 0 || z - zl[i - 1] > 1e-4);
  nz = zs.length - 1;
  for (let j = 0; j <= nz; j++) {
    const z = zs[j];
    for (let i = 0; i <= nx; i++) {
      const x = box.x0 + ((box.x1 - box.x0) * i) / nx;
      const y = f(x, z);
      ys.push(y);
      pos.push(x, y ?? 0, z);
    }
  }
  const idx = [];
  const at = (i, j) => j * (nx + 1) + i;
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const a0 = at(i, j);
      const a1 = at(i + 1, j);
      const b0 = at(i, j + 1);
      const b1 = at(i + 1, j + 1);
      if (ys[a0] == null || ys[a1] == null || ys[b0] == null || ys[b1] == null) continue;
      idx.push(a0, b0, a1, a1, b0, b1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const uv = [];
  for (let i = 0; i < pos.length; i += 3) uv.push(pos[i] / uvScale, -pos[i + 2] / uvScale);
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  if (color) paint(g, color);
  return g;
}

// 断崖的崖壁（只有画面；物理那面竖直的墙照旧在 z = zE，见 surfaceGeometry 的 skipCliff）。
// x 沿物理网格的列再细分 sub 份，竖直方向 ny 段：顶边 = 崖边那一行、底边 = 崖底那一行，和地表的棱重合，不留缝。
// recess(x, y, t) → 这一点往崖里收进去多少（≥ 0；t = 0 崖顶、1 崖底）。顶边、底边、左右两端（x = ±halfW）要回到 0
// 才能和地表 / 山体接上；收进去的地方就是岩层的凹槽 / 柱缝 / 轨道槽。不会往外凸（往外凸会挡住掉下来的硬币和筐）。
// color(x, y, z, ny, nz) → 顶点色（sRGB）；uv = (x, y) / uvScale。面是平面着色（拆开顶点），岩面的棱角是硬的
export function cliffGeometry(T, { recess = () => 0, ny = 24, sub = 2, color, uvScale = 1, flat = true } = {}) {
  const xs = [];
  for (let i = 0; i < T.xs.length - 1; i++) for (let k = 0; k < sub; k++) xs.push(T.xs[i] + ((T.xs[i + 1] - T.xs[i]) * k) / sub);
  xs.push(T.xs[T.xs.length - 1]);
  const zE = T.zE;
  const pos = [];
  const uv = [];
  for (let j = 0; j <= ny; j++) {
    const t = j / ny;
    for (const x of xs) {
      const yu = T.H(x, zE, 'upper');
      const yl = T.H(x, zE, 'lower');
      const y = yu + (yl - yu) * t;
      pos.push(x, y, zE - Math.max(0, recess(x, y, t)));
      uv.push(x / uvScale, y / uvScale);
    }
  }
  const n = xs.length;
  const idx = [];
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < n - 1; i++) {
      const a = j * n + i;
      const b = a + n;
      idx.push(a, b, a + 1, a + 1, b, b + 1); // 法线朝 +z（朝玩家）
    }
  }
  let g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  if (flat) g = g.toNonIndexed();
  g.computeVertexNormals();
  if (color) paint(g, color);
  return g;
}

// 圆石：变形只往里收（最多 jag），看到的不会比碰撞球大
export function rockGeometry(rocks, { seed = 3, jag = 0.12, detail = 1, color } = {}) {
  const rnd = mulberry32(seed);
  const list = [];
  for (const r of rocks) {
    const g = new THREE.IcosahedronGeometry(r.r, detail);
    const p = g.attributes.position;
    const k1 = rnd() * 6;
    const k2 = rnd() * 6;
    for (let i = 0; i < p.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(p, i);
      const d = v.clone().normalize();
      const w = 0.5 + 0.5 * Math.sin(d.x * 4.1 + k1) * Math.cos(d.z * 3.3 + k2 + d.y * 2.7);
      v.multiplyScalar(1 - jag * w);
      p.setXYZ(i, v.x, v.y, v.z);
    }
    g.translate(r.x, r.y, r.z);
    const n = g.toNonIndexed();
    n.computeVertexNormals();
    if (color) paint(n, (x, y, z, ny) => color(x, y, z, ny, r));
    list.push(n);
  }
  return list.length ? merge(list) : null;
}

// 筐的圈管：沿 hoop.loop（局部 [x, z]，y = 0）扫一圈半径 tube 的圆管；skirt 给了就再加一圈往下的桶壁（外表面和圈管外沿齐平）
export function hoopGeometry(hoop, { tube = hoop.tube, skirt = 0, radial = 10 } = {}) {
  const pts = hoop.loop.map(([x, z]) => new THREE.Vector3(x, 0, z));
  const curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal', 0.2);
  const list = [new THREE.TubeGeometry(curve, pts.length * 3, tube, radial, true)];
  if (skirt) {
    // 桶壁：沿圈的中心线往外偏 tube - 0.02，从 y = 0 到 -skirt
    const n = pts.length;
    const pos = [];
    for (let i = 0; i < n; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % n];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const l = Math.hypot(dx, dz) || 1;
      const ox = (dz / l) * (tube - 0.02);
      const oz = (-dx / l) * (tube - 0.02);
      const ax = a.x + ox;
      const az = a.z + oz;
      const bx = b.x + ox;
      const bz = b.z + oz;
      pos.push(ax, 0, az, ax, -skirt, az, bx, -skirt, bz, ax, 0, az, bx, -skirt, bz, bx, 0, bz);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    list.push(g);
  }
  return list;
}

// 逐像素的 canvas 贴图
export function fieldTexture(w, h, fn, { repeat = false, srgb = true } = {}) {
  const c = typeof document !== 'undefined' ? document.createElement('canvas') : null;
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(w, h);
  const d = img.data;
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const v = fn(i / (w - 1), j / (h - 1));
      const k = (j * w + i) * 4;
      d[k] = v[0];
      d[k + 1] = v[1];
      d[k + 2] = v[2];
      d[k + 3] = v[3] ?? 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

// canvas 上画字 / 图案的贴图
export function canvasTexture(w, h, draw, { srgb = true } = {}) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// 值噪声（平滑）：给贴图用
export function valueNoise(seed = 1) {
  const rnd = mulberry32(seed);
  const N = 256;
  const tab = new Float32Array(N * N);
  for (let i = 0; i < tab.length; i++) tab[i] = rnd();
  const at = (i, j) => tab[((j & (N - 1)) * N + (i & (N - 1)))];
  const sm = (t) => t * t * (3 - 2 * t);
  const n1 = (x, y) => {
    const i = Math.floor(x);
    const j = Math.floor(y);
    const fx = sm(x - i);
    const fy = sm(y - j);
    const a = at(i, j) + (at(i + 1, j) - at(i, j)) * fx;
    const b = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * fx;
    return a + (b - a) * fy;
  };
  return (x, y, oct = 4) => {
    let s = 0;
    let a = 0.5;
    let f = 1;
    let norm = 0;
    for (let o = 0; o < oct; o++) {
      s += a * n1(x * f, y * f);
      norm += a;
      a *= 0.5;
      f *= 2.03;
    }
    return s / norm;
  };
}

// 一串灯泡：两组交替（追逐灯），返回 { group, mats }，每帧改 mats[k].color
export function bulbs(points, { r = 0.08, color = 0xffffff } = {}) {
  const geo = new THREE.SphereGeometry(r, 8, 6); // 灯泡在画面上只有几个像素，8×6 段（48 个三角形）就够圆
  const mats = [0, 1].map(() => new THREE.MeshBasicMaterial({ color, toneMapped: false }));
  const group = new THREE.Group();
  const m4 = new THREE.Matrix4();
  [0, 1].forEach((k) => {
    const list = points.filter((_, i) => i % 2 === k);
    if (!list.length) return;
    const inst = new THREE.InstancedMesh(geo, mats[k], list.length);
    list.forEach((p, i) => inst.setMatrixAt(i, m4.makeTranslation(p.x, p.y, p.z)));
    group.add(inst);
  });
  return { group, mats };
}

// 平滑的阶梯：0（a 以下）→ 1（b 以上）
export const smooth = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
