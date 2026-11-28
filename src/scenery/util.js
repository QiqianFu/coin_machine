// 景物工具的公共小件：固定种子的随机数、值噪声、画质档、折线（轮廓）工具、几何合并、贴图收尾。
// 只依赖 three；所有随机都走 rng(seed)，同一个种子每次生成的东西逐字节相同。
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const TAU = Math.PI * 2;

// ---------------------------------------------------------------- 画质档
// 每样景物按档位取自己的数（叶片数、贴图尺寸、细分……），各文件里有一张 Q 表。
// 档位名和 perf.js 的性能档位同名：high / mid / low，关卡里可以直接 quality: loadPerfMode()。
export function tier(q) {
  return q === 'low' || q === 'mid' ? q : 'high';
}

// ---------------------------------------------------------------- 随机数 / 噪声
/** mulberry32：给一个整数种子，返回 0..1 的随机数函数 */
export function rng(seed = 1) {
  let a = (seed | 0) ^ 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 整数格点的哈希 → 0..1 */
export function hash2(i, j, seed = 0) {
  let h = (i * 374761393 + j * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
export const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const lerp = (a, b, t) => a + (b - a) * t;

/** 二维值噪声（0..1），格距 1 */
export function vnoise(x, y, seed = 0) {
  const i = Math.floor(x);
  const j = Math.floor(y);
  let u = x - i;
  let v = y - j;
  u = u * u * (3 - 2 * u);
  v = v * v * (3 - 2 * v);
  const a = hash2(i, j, seed);
  const b = hash2(i + 1, j, seed);
  const c = hash2(i, j + 1, seed);
  const d = hash2(i + 1, j + 1, seed);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

/** 分形值噪声（0..1 左右） */
export function fbm(x, y, oct = 4, seed = 0) {
  let s = 0;
  let a = 0.5;
  let f = 1;
  let n = 0;
  for (let k = 0; k < oct; k++) {
    s += a * vnoise(x * f, y * f, seed + k * 17);
    n += a;
    a *= 0.5;
    f *= 2.03;
  }
  return s / n;
}

/** 可平铺的值噪声：周期 p（格数），用来烘无缝贴图 */
export function tnoise(x, y, p, seed = 0) {
  const i = Math.floor(x);
  const j = Math.floor(y);
  let u = x - i;
  let v = y - j;
  u = u * u * (3 - 2 * u);
  v = v * v * (3 - 2 * v);
  const w = (k) => ((k % p) + p) % p;
  const a = hash2(w(i), w(j), seed);
  const b = hash2(w(i + 1), w(j), seed);
  const c = hash2(w(i), w(j + 1), seed);
  const d = hash2(w(i + 1), w(j + 1), seed);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}
export function tfbm(x, y, p, oct = 4, seed = 0) {
  let s = 0;
  let a = 0.5;
  let f = 1;
  let n = 0;
  for (let k = 0; k < oct; k++) {
    s += a * tnoise(x * f, y * f, p * f, seed + k * 31);
    n += a;
    a *= 0.5;
    f *= 2;
  }
  return s / n;
}

// ---------------------------------------------------------------- 颜色
const _c = new THREE.Color();
/** sRGB 的 0xRRGGBB → 线性 [r, g, b]（顶点色要线性值，NOTES 第 20、21 节踩过） */
export function lin(hex) {
  _c.setHex(hex).convertSRGBToLinear();
  return [_c.r, _c.g, _c.b];
}
export function mixc(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

// ---------------------------------------------------------------- 几何
/** 合并几何（自动把有索引 / 无索引的统一成无索引的，属性取交集之外的会报错，所以各件要同一套属性） */
export function merge(list) {
  if (!list.length) return new THREE.BufferGeometry();
  const anyIndexed = list.some((g) => g.index);
  const allIndexed = list.every((g) => g.index);
  const src = anyIndexed && !allIndexed ? list.map((g) => (g.index ? g.toNonIndexed() : g)) : list;
  const g = mergeGeometries(src, false);
  if (!g) throw new Error('scenery merge：几何属性不一致');
  return g;
}

/**
 * 简单的几何构造器：push 顶点 / 三角形，最后 build()。
 * attrs：额外属性的分量数，比如 { color: 3, aWind: 4 }
 */
export class GeoBuilder {
  constructor(attrs = {}) {
    this.pos = [];
    this.nor = [];
    this.uv = [];
    this.idx = [];
    this.extra = {};
    this.sizes = attrs;
    for (const k of Object.keys(attrs)) this.extra[k] = [];
  }
  get count() {
    return this.pos.length / 3;
  }
  /** 加一个顶点，返回它的编号。n 可以是 null（之后 computeVertexNormals） */
  v(p, n, uv, ex = {}) {
    this.pos.push(p[0], p[1], p[2]);
    if (n) this.nor.push(n[0], n[1], n[2]);
    this.uv.push(uv ? uv[0] : 0, uv ? uv[1] : 0);
    for (const k of Object.keys(this.sizes)) {
      const val = ex[k];
      const s = this.sizes[k];
      if (s === 1) this.extra[k].push(val ?? 0);
      else for (let i = 0; i < s; i++) this.extra[k].push(val ? val[i] : 0);
    }
    return this.count - 1;
  }
  tri(a, b, c) {
    this.idx.push(a, b, c);
  }
  quad(a, b, c, d) {
    this.idx.push(a, b, c, a, c, d);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    for (const k of Object.keys(this.sizes)) g.setAttribute(k, new THREE.Float32BufferAttribute(this.extra[k], this.sizes[k]));
    const n = this.count;
    g.setIndex(n > 65535 ? new THREE.Uint32BufferAttribute(this.idx, 1) : new THREE.Uint16BufferAttribute(this.idx, 1));
    if (this.nor.length === this.pos.length) g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    else g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

// ---------------------------------------------------------------- 贴图收尾
/** 烘出来的贴图统一收尾：可平铺、mipmap、各向异性（远处不闪、缓存命中好，见方案第 4 条） */
export function finishTexture(tex, { repeat = true, srgb = true, aniso = 4 } = {}) {
  if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = aniso;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/** 由一张 size×size 的高度数组（0..1，可平铺）算法线贴图（RGBA8，线性） */
export function normalFromHeight(h, size, strength = 2) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const xm = (x + size - 1) % size;
      const xp = (x + 1) % size;
      const ym = (y + size - 1) % size;
      const yp = (y + 1) % size;
      const dx = (h[y * size + xp] - h[y * size + xm]) * strength;
      const dy = (h[yp * size + x] - h[ym * size + x]) * strength;
      const l = Math.hypot(dx, dy, 1);
      const k = (y * size + x) * 4;
      data[k] = (0.5 - 0.5 * (dx / l)) * 255;
      data[k + 1] = (0.5 - 0.5 * (dy / l)) * 255;
      data[k + 2] = (0.5 + 0.5 / l) * 255;
      data[k + 3] = 255;
    }
  }
  return finishTexture(new THREE.DataTexture(data, size, size, THREE.RGBAFormat), { srgb: false });
}

/** 按 key 缓存的贴图：同一种贴图（种类 + 种子 + 尺寸）全关只烘一次 */
const cache = new Map();
export function cached(key, make) {
  let t = cache.get(key);
  if (!t) {
    const t0 = performance.now();
    t = make();
    const ms = performance.now() - t0;
    if (t && t.userData) t.userData.bakeMs = ms;
    cache.set(key, t);
  }
  return t;
}
export function bakeLog() {
  return [...cache.entries()].map(([k, t]) => ({ key: k, ms: +(t.userData?.bakeMs ?? 0).toFixed(1) }));
}

// ---------------------------------------------------------------- 折线 / 轮廓
/** 点：{x, z} 或 [x, z]，统一成 [x, z] */
export function toXZ(p) {
  return Array.isArray(p) ? [p[0], p[1]] : [p.x, p.z];
}

/** 按弧长重新采样（间距约 step），closed 时首尾相接 */
export function resample(pts, step, closed = false) {
  const P = pts.map(toXZ);
  if (closed) P.push(P[0]);
  const out = [];
  for (let i = 0; i < P.length - 1; i++) {
    const [ax, az] = P[i];
    const [bx, bz] = P[i + 1];
    const L = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.ceil(L / step));
    for (let k = 0; k < n; k++) out.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  }
  if (!closed) out.push(P[P.length - 1]);
  return out;
}

/** Chaikin 圆角：把折线的尖角磨圆（iter 次），控制点少的手写轮廓先过一遍 */
export function chaikin(pts, iter = 2, closed = false) {
  let P = pts.map(toXZ);
  for (let it = 0; it < iter; it++) {
    const Q = [];
    const n = P.length;
    const m = closed ? n : n - 1;
    if (!closed) Q.push(P[0]);
    for (let i = 0; i < m; i++) {
      const a = P[i];
      const b = P[(i + 1) % n];
      Q.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    if (!closed) Q.push(P[n - 1]);
    P = Q;
  }
  return P;
}

/**
 * 折线的有向距离场：返回 f(x, z) → 有向距离。
 * side = +1：沿折线前进方向的左手边为正（陆地一侧），−1 反过来。closed 时按点在多边形内外定号（inside 为正，side = −1 翻转）。
 * 点很多时用格子加速（cell）。
 */
export function polylineSDF(pts, { closed = false, side = 1, cell = 2 } = {}) {
  const P = pts.map(toXZ);
  if (closed && (P[0][0] !== P[P.length - 1][0] || P[0][1] !== P[P.length - 1][1])) P.push(P[0]);
  const segs = [];
  for (let i = 0; i < P.length - 1; i++) segs.push([P[i][0], P[i][1], P[i + 1][0], P[i + 1][1]]);
  // 格子：每格记下离它够近的线段
  let x0 = Infinity;
  let z0 = Infinity;
  let x1 = -Infinity;
  let z1 = -Infinity;
  for (const [x, z] of P) {
    x0 = Math.min(x0, x);
    z0 = Math.min(z0, z);
    x1 = Math.max(x1, x);
    z1 = Math.max(z1, z);
  }
  const nearest = (x, z) => {
    let best = Infinity;
    let bs = 0;
    let bt = 0;
    for (let i = 0; i < segs.length; i++) {
      const [ax, az, bx, bz] = segs[i];
      const dx = bx - ax;
      const dz = bz - az;
      const L2 = dx * dx + dz * dz || 1e-9;
      let t = ((x - ax) * dx + (z - az) * dz) / L2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = x - (ax + dx * t);
      const ez = z - (az + dz * t);
      const d2 = ex * ex + ez * ez;
      if (d2 < best - 1e-12) {
        best = d2;
        bs = i;
        bt = t;
      }
    }
    return { d: Math.sqrt(best), i: bs, t: bt };
  };
  const inside = (x, z) => {
    let c = false;
    for (const [ax, az, bx, bz] of segs) {
      if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) c = !c;
    }
    return c;
  };
  const sideOf = (x, z, n) => {
    // 开放折线：最近线段的左右；落在线段端点上时用两段法线的平均（伪法线）
    const [ax, az, bx, bz] = segs[n.i];
    let nx = -(bz - az);
    let nz = bx - ax;
    const endA = n.t <= 1e-6 && n.i > 0;
    const endB = n.t >= 1 - 1e-6 && n.i < segs.length - 1;
    if (endA || endB) {
      const o = segs[endA ? n.i - 1 : n.i + 1];
      nx += -(o[3] - o[1]);
      nz += o[2] - o[0];
    }
    const px = n.t <= 1e-6 ? ax : n.t >= 1 - 1e-6 ? bx : ax + (bx - ax) * n.t;
    const pz = n.t <= 1e-6 ? az : n.t >= 1 - 1e-6 ? bz : az + (bz - az) * n.t;
    return (x - px) * nx + (z - pz) * nz >= 0 ? 1 : -1;
  };
  const f = (x, z) => {
    const n = nearest(x, z);
    const s = closed ? (inside(x, z) ? 1 : -1) : sideOf(x, z, n);
    return n.d * s * side;
  };
  f.bounds = { x0, z0, x1, z1 };
  f.nearest = nearest;
  void cell;
  return f;
}

/** 沿折线每个点的切线和（向左的）法线，法线做 k 次平滑，避免尖角处的偏移线打结 */
export function frames(P, closed = false, smooth = 2) {
  const n = P.length;
  let N = P.map((p, i) => {
    const a = P[closed ? (i - 1 + n) % n : Math.max(0, i - 1)];
    const b = P[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    const tx = b[0] - a[0];
    const tz = b[1] - a[1];
    const l = Math.hypot(tx, tz) || 1;
    return [-tz / l, tx / l];
  });
  for (let it = 0; it < smooth; it++) {
    N = N.map((q, i) => {
      const a = N[closed ? (i - 1 + n) % n : Math.max(0, i - 1)];
      const b = N[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
      const x = a[0] + 2 * q[0] + b[0];
      const z = a[1] + 2 * q[1] + b[1];
      const l = Math.hypot(x, z) || 1;
      return [x / l, z / l];
    });
  }
  return N;
}

/** 着色器里通用的一段：GLSL 值噪声（hash + vnoise），给各材质的 onBeforeCompile 用。注释只用 ASCII */
export const GLSL_NOISE = /* glsl */ `
float scHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float scNoise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(scHash(i), scHash(i + vec2(1.0, 0.0)), f.x), mix(scHash(i + vec2(0.0, 1.0)), scHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
`;
