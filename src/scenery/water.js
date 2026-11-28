// 带岸线泡沫的水面：一张平面（矩形或任意多边形），颜色由「离岸多远」决定（岸边浅青透明 → 远处深蓝），
// 岸边一圈碎边的白泡沫，外面一道道往岸上推的浪线，两层反向滚动的波纹法线。
// 「离岸多远」是载入时烘的一张距离贴图（方案第 3 条：着色器只看得到这一个像素，看不到岸在哪；烘焙看得到），
// 所以水面网格可以只有两个三角形，泡沫照样贴着任意形状的岸。
//
// 用法：
//   import { createWater } from '../../scenery/water.js';
//   const water = createWater({
//     y: -2,                                   // 水面高
//     bounds: { x0: -30, z0: -30, x1: 30, z1: 30 },   // 矩形水面；或者 shape: [[x, z], ...]（多边形）
//     shores: [beach.line, { line: 池壁轮廓, closed: true }],  // 岸线（折线或 {line, closed}），可以几条
//     colors: { shallow: 0x46d2c8, deep: 0x0d4f78, foam: 0xffffff },
//     deepAt: 4,        // 离岸多远变成全深色
//     foamWidth: 0.6,   // 岸边泡沫宽
//     opacity: [0.55, 0.92],   // 岸边 / 远处的不透明度
//     seed: 2, quality: 'high',
//   });
//   scene.add(water.mesh);  每帧 water.update(t)
//   water.distanceAt(x, z)   到最近岸线的距离（烘焙时同一个函数）
//
// 一次绘制（透明、不写深度，renderOrder = 1）。距离贴图 high 256² / mid 160² / low 96²，烘焙几十毫秒（缓存不了：每关的岸不一样）。
import * as THREE from 'three';
import { tier, resample, toXZ, lin } from './util.js';
import { waveNormalTexture, noiseTexture } from './textures.js';

const Q = {
  high: { res: 256, wave: 256 },
  mid: { res: 160, wave: 256 },
  low: { res: 96, wave: 128 },
};

/** 一组折线 → 到最近线段的距离函数（不带符号）。按格子分桶加速 */
function distanceTo(lines, cell = 2) {
  const segs = [];
  for (const L of lines) {
    const pts = (Array.isArray(L) ? L : L.line).map(toXZ);
    const closed = !Array.isArray(L) && L.closed;
    const P = resample(pts, 0.5, closed);
    if (closed) P.push(P[0]);
    for (let i = 0; i < P.length - 1; i++) segs.push([P[i][0], P[i][1], P[i + 1][0], P[i + 1][1]]);
  }
  const buckets = new Map();
  const key = (i, j) => i * 100003 + j;
  for (const s of segs) {
    const i0 = Math.floor(Math.min(s[0], s[2]) / cell);
    const i1 = Math.floor(Math.max(s[0], s[2]) / cell);
    const j0 = Math.floor(Math.min(s[1], s[3]) / cell);
    const j1 = Math.floor(Math.max(s[1], s[3]) / cell);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const k = key(i, j);
      if (!buckets.has(k)) buckets.set(k, []);
      buckets.get(k).push(s);
    }
  }
  const segD = (x, z, s) => {
    const dx = s[2] - s[0];
    const dz = s[3] - s[1];
    const L2 = dx * dx + dz * dz || 1e-9;
    let t = ((x - s[0]) * dx + (z - s[1]) * dz) / L2;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const ex = x - s[0] - dx * t;
    const ez = z - s[1] - dz * t;
    return ex * ex + ez * ez;
  };
  return (x, z, maxD = 1e9) => {
    if (!segs.length) return maxD;
    const ci = Math.floor(x / cell);
    const cj = Math.floor(z / cell);
    let best = Infinity;
    // 一圈圈往外找，找到的距离小于下一圈的最近可能距离就停
    for (let ring = 0; ring < 64; ring++) {
      for (let i = ci - ring; i <= ci + ring; i++) {
        for (let j = cj - ring; j <= cj + ring; j++) {
          if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== ring) continue;
          const b = buckets.get(key(i, j));
          if (b) for (const s of b) best = Math.min(best, segD(x, z, s));
        }
      }
      const reach = ring * cell;
      if (best <= reach * reach || reach > maxD) break;
    }
    return Math.min(Math.sqrt(best), maxD);
  };
}

export function createWater(opts = {}) {
  const q = Q[tier(opts.quality)];
  const y = opts.y ?? 0;
  let geo;
  let b;
  if (opts.shape) {
    const pts = opts.shape.map(toXZ);
    const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
    geo = new THREE.ShapeGeometry(shape, 8);
    geo.rotateX(-Math.PI / 2); // (x, −z) 平面转到 x–z
    let x0 = Infinity;
    let z0 = Infinity;
    let x1 = -Infinity;
    let z1 = -Infinity;
    for (const [x, z] of pts) {
      x0 = Math.min(x0, x);
      z0 = Math.min(z0, z);
      x1 = Math.max(x1, x);
      z1 = Math.max(z1, z);
    }
    b = { x0, z0, x1, z1 };
  } else {
    b = opts.bounds || { x0: -20, z0: -20, x1: 20, z1: 20 };
    geo = new THREE.PlaneGeometry(b.x1 - b.x0, b.z1 - b.z0, 1, 1);
    geo.rotateX(-Math.PI / 2);
    geo.translate((b.x0 + b.x1) / 2, 0, (b.z0 + b.z1) / 2);
  }
  geo.translate(0, y, 0);

  // ---- 离岸距离贴图
  const deepAt = opts.deepAt ?? 4;
  const maxD = Math.max(deepAt, (opts.foamWidth ?? 0.6) * 4) * 1.2;
  const dist = distanceTo(opts.shores || []);
  const W = b.x1 - b.x0;
  const H = b.z1 - b.z0;
  const res = opts.res ?? q.res;
  const rx = Math.max(16, Math.round(W > H ? res : (res * W) / H));
  const rz = Math.max(16, Math.round(H >= W ? res : (res * H) / W));
  const t0 = performance.now();
  const data = new Uint8Array(rx * rz * 4);
  for (let j = 0; j < rz; j++) {
    for (let i = 0; i < rx; i++) {
      const x = b.x0 + ((i + 0.5) / rx) * W;
      const z = b.z0 + ((j + 0.5) / rz) * H;
      const d = dist(x, z, maxD) / maxD;
      const k = (j * rx + i) * 4;
      data[k] = Math.round(d * 255);
      data[k + 1] = data[k];
      data[k + 2] = data[k];
      data[k + 3] = 255;
    }
  }
  const field = new THREE.DataTexture(data, rx, rz, THREE.RGBAFormat);
  field.minFilter = THREE.LinearFilter;
  field.magFilter = THREE.LinearFilter;
  field.wrapS = field.wrapT = THREE.ClampToEdgeWrapping;
  field.generateMipmaps = false;
  field.needsUpdate = true;
  field.userData.bakeMs = performance.now() - t0;

  const C = opts.colors || {};
  const col = (h, d) => new THREE.Vector3(...lin(h ?? d));
  const op = opts.opacity || [0.55, 0.92];
  const u = {
    uTime: { value: 0 },
    uShore: { value: field },
    uShoreB: { value: new THREE.Vector4(b.x0, b.z0, 1 / W, 1 / H) },
    uMaxD: { value: maxD },
    uDeepAt: { value: deepAt },
    uFoamW: { value: opts.foamWidth ?? 0.6 },
    uShallow: { value: col(C.shallow, 0x46d2c8) },
    uDeep: { value: col(C.deep, 0x1c6f9c) },
    uFoam: { value: col(C.foam, 0xffffff) },
    uOp: { value: new THREE.Vector2(op[0], op[1]) },
    uWave: { value: waveNormalTexture(opts.seed ?? 41, q.wave) },
    uWaveTile: { value: opts.waveTile ?? 7 },
    uWaveK: { value: opts.waveStrength ?? 0.22 },
    uSpeed: { value: opts.speed ?? 1 },
    uScNoise: { value: noiseTexture(7, 256) },
  };
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.12, metalness: 0.0, transparent: true, depthWrite: false });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vScW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvScW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vScW;
uniform float uTime; uniform sampler2D uShore; uniform vec4 uShoreB; uniform float uMaxD; uniform float uDeepAt; uniform float uFoamW;
uniform vec3 uShallow; uniform vec3 uDeep; uniform vec3 uFoam; uniform vec2 uOp;
uniform sampler2D uWave; uniform float uWaveTile; uniform float uWaveK; uniform float uSpeed; uniform sampler2D uScNoise;
float wFoam; float wDeep;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  float t = uTime * uSpeed;
  float d = texture2D(uShore, (vScW.xz - uShoreB.xy) * uShoreB.zw).r * uMaxD;
  vec4 nz = texture2D(uScNoise, vScW.xz / 9.0 + vec2(t * 0.011, -t * 0.007));
  vec4 nz2 = texture2D(uScNoise, vScW.xz / 3.1 - vec2(t * 0.02, t * 0.013));
  wDeep = smoothstep(0.0, uDeepAt, d + (nz.r - 0.5) * 0.6);
  vec3 water = mix(uShallow, uDeep, wDeep);
  // foam hugging the shore, with a ragged edge that breathes
  float fw = uFoamW * (0.55 + 0.9 * nz.g) * (0.85 + 0.15 * sin(t * 1.3 + nz.b * 6.0));
  float edge = 1.0 - smoothstep(fw * 0.35, fw, d);
  edge *= smoothstep(0.25, 0.6, nz2.a + edge * 0.45);
  // lines of surf running in toward the shore, broken up by noise, fading out further away
  float ph = fract(d / (uFoamW * 2.4) + t * 0.22);
  float line = smoothstep(0.78, 0.9, ph) * (1.0 - smoothstep(0.93, 1.0, ph));
  line *= (1.0 - smoothstep(uFoamW * 1.2, uFoamW * 4.0, d)) * smoothstep(0.4, 0.7, nz2.g + 0.15);
  wFoam = clamp(max(edge, line * 0.45), 0.0, 1.0);
  diffuseColor.rgb = mix(water, uFoam, wFoam);
  diffuseColor.a = mix(mix(uOp.x, uOp.y, wDeep), 0.95, wFoam);
}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.85, wFoam);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
{
  float t = uTime * uSpeed;
  vec3 a = texture2D(uWave, vScW.xz / uWaveTile + vec2(t * 0.021, t * 0.013)).xyz * 2.0 - 1.0;
  vec3 c = texture2D(uWave, vScW.xz / (uWaveTile * 0.57) - vec2(t * 0.017, -t * 0.024)).xyz * 2.0 - 1.0;
  vec2 g = (a.xy + c.xy) * uWaveK * (1.0 - 0.7 * wFoam);
  vec3 tv = normalize(mat3(viewMatrix) * vec3(1.0, 0.0, 0.0));
  vec3 bv = normalize(mat3(viewMatrix) * vec3(0.0, 0.0, 1.0));
  normal = normalize(normal + tv * g.x + bv * g.y);
}`,
      );
  };
  mat.customProgramCacheKey = () => 'scenery-water';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'water';
  mesh.renderOrder = 1;
  mesh.receiveShadow = true;
  return {
    mesh,
    field,
    distanceAt: (x, z) => dist(x, z, maxD),
    update(t) {
      u.uTime.value = t;
    },
    dispose() {
      geo.dispose();
      mat.dispose();
      field.dispose();
    },
  };
}
