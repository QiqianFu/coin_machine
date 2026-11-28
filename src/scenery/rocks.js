// 岩石 / 礁石：几块「原型」石头（球面 + 三维噪声起伏 + 几刀平面切出的棱面 + 压平的底），每块摆放时随机挑一个原型、
// 随机转、随机拉伸，全部按材质合并成一个网格（静态的东西合并比实例化省：一次绘制，着色器里不用乘实例矩阵）。
// 颜色：顶点色里烘了「缝里暗、棱上亮」的遮蔽（按邻点比较凹凸），着色器里再按世界坐标加色斑、
// 按世界法线给顶面加苔 / 雪 / 沙，按水面高度给水线以下加湿痕和海藻；熔岩石的缝里发光。
//
// 用法：
//   import { createRocks } from '../../scenery/rocks.js';
//   const rocks = createRocks({
//     items: [{ x, z, size: 0.8 }, { x, z, y: 1.2, size: 1.4, squash: 0.6, sink: 0.3, rot: 0.5 }, ...],
//     ground: (x, z) => y,     // y 没写就贴地（再往下埋 sink × size）
//     kind: 'granite',         // 'granite' 灰白花岗岩 | 'basalt' 黑玄武岩（棱角多）| 'reef' 礁石（水下发绿、有藤壶）
//                              // | 'snow' 顶上积雪的岩石 | 'lava' 黑石、缝里透红光 | 'redrock' 红砂岩（第六关，顶上落一层浅色的沙）
//     waterY: -2,              // 有水时：水线附近湿、以下长海藻（reef / granite 都用得上）
//     seed: 9, quality: 'high',
//   });
//   scene.add(rocks.mesh);  每帧 rocks.update(t)（只有 lava 的缝要呼吸，别的可以不调）
//   scatterAlong(line, { count, spacing, offset, size, seed }) → items：沿一条线（岸线、坡脚）撒一串，大小不一、成簇
//
// 一次绘制（+ 阴影一次）。high 每块约 1280 个三角形（icosahedron 细分 3），mid 320，low 80。
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rng, tier, TAU, lin, hash2, resample, frames, toXZ, merge } from './util.js';
import { noiseTexture } from './textures.js';

const Q = {
  high: { detail: 3, protos: 6 },
  mid: { detail: 2, protos: 5 },
  low: { detail: 1, protos: 4 },
};

const KIND = {
  granite: { base: 0xa39d92, dark: 0x4a4641, top: 0x7d8a52, topAmt: 0.45, cuts: 5, cutK: 0.85, bump: 0.22, squash: 0.72 },
  basalt: { base: 0x5a5450, dark: 0x24211f, flat: true, top: 0x5a5148, topAmt: 0.2, cuts: 9, cutK: 1, bump: 0.12, squash: 0.8, vertical: true },
  reef: { base: 0x948774, dark: 0x3a332c, top: 0xcfc4a4, topAmt: 0.35, cuts: 4, cutK: 0.7, bump: 0.3, squash: 0.6 },
  snow: { base: 0x5d6878, dark: 0x2b3240, top: 0xf2f6ff, topAmt: 0.9, cuts: 6, cutK: 0.9, bump: 0.2, squash: 0.75 },
  redrock: { base: 0xb8603e, dark: 0x4e2014, flat: true, top: 0xdca06a, topAmt: 0.4, cuts: 7, cutK: 0.95, bump: 0.16, squash: 0.72 },
  lava: { base: 0x3a3330, dark: 0x141110, flat: true, top: 0x3d3532, topAmt: 0.1, cuts: 7, cutK: 1, bump: 0.25, squash: 0.7, glow: 0xff7a24 },
};

// 三维值噪声（原型的起伏用）
function n3(x, y, z, s) {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const k = Math.floor(z);
  let u = x - i;
  let v = y - j;
  let w = z - k;
  u = u * u * (3 - 2 * u);
  v = v * v * (3 - 2 * v);
  w = w * w * (3 - 2 * w);
  const h = (a, b, c) => hash2(a * 7919 + c * 104729, b, s);
  const l = (a, b, t) => a + (b - a) * t;
  return l(l(l(h(i, j, k), h(i + 1, j, k), u), l(h(i, j + 1, k), h(i + 1, j + 1, k), u), v), l(l(h(i, j, k + 1), h(i + 1, j, k + 1), u), l(h(i, j + 1, k + 1), h(i + 1, j + 1, k + 1), u), v), w);
}
function f3(x, y, z, s, oct = 3) {
  let a = 0.5;
  let f = 1;
  let t = 0;
  let n = 0;
  for (let o = 0; o < oct; o++) {
    t += a * n3(x * f, y * f, z * f, s + o * 13);
    n += a;
    a *= 0.5;
    f *= 2.1;
  }
  return t / n;
}

/** 一块原型石头（单位大小、底在 y ≈ −0.3） */
function protoRock(seed, detail, K) {
  const r = rng(seed);
  let g = new THREE.IcosahedronGeometry(1, detail);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  g = mergeVertices(g);
  const p = g.attributes.position;
  // 切面：随机方向的平面，凸出去的部分削平（棱面），玄武岩多用竖着的面（柱状节理）
  const cuts = [];
  for (let c = 0; c < K.cuts; c++) {
    let nx = r() * 2 - 1;
    let ny = K.vertical ? (r() - 0.5) * 0.3 : r() * 1.4 - 0.4;
    let nz = r() * 2 - 1;
    const l = Math.hypot(nx, ny, nz) || 1;
    cuts.push([nx / l, ny / l, nz / l, 0.62 + r() * 0.25]);
  }
  const ox = r() * 100;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i);
    let y = p.getY(i);
    let z = p.getZ(i);
    const k = 1 + K.bump * (f3(x * 1.6 + ox, y * 1.6, z * 1.6, seed, 4) - 0.5) * 2;
    x *= k;
    y *= k;
    z *= k;
    for (const [nx, ny, nz, o] of cuts) {
      const d = x * nx + y * ny + z * nz;
      if (d > o) {
        const e = (d - o) * K.cutK;
        x -= nx * e;
        y -= ny * e;
        z -= nz * e;
      }
    }
    // 底压平（坐在地上），整体压扁一点
    if (y < -0.3) y = -0.3 + (y + 0.3) * 0.25;
    y *= K.squash;
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  // 遮蔽：比邻点平均离中心近的（凹的）暗，远的（凸棱）亮
  const idx = g.index.array;
  const sum = new Float32Array(p.count);
  const cnt = new Float32Array(p.count);
  const len = (i) => Math.hypot(p.getX(i), p.getY(i) / K.squash, p.getZ(i));
  for (let t = 0; t < idx.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = idx[t + e];
      const b = idx[t + ((e + 1) % 3)];
      sum[a] += len(b);
      cnt[a]++;
      sum[b] += len(a);
      cnt[b]++;
    }
  }
  const ao = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const c = (len(i) - sum[i] / cnt[i]) * 9;
    // 底部也暗（贴地处）
    const bottom = Math.min(1, Math.max(0, (p.getY(i) / K.squash + 0.3) * 2.2));
    const v = Math.max(0.45, Math.min(1.2, 0.9 + c)) * (0.7 + 0.3 * bottom);
    ao[i * 3] = ao[i * 3 + 1] = ao[i * 3 + 2] = v;
  }
  g.setAttribute('color', new THREE.BufferAttribute(ao, 3));
  return g;
}

/** 沿一条线撒一串石头（成簇、大小不一）：返回 items */
export function scatterAlong(line, { count = 20, offset = 0, spread = 0.8, size = [0.25, 1.0], seed = 3, closed = false } = {}) {
  const r = rng(seed);
  const P = resample(line.map(toXZ), 0.25, closed);
  const N = frames(P, closed, 2);
  const out = [];
  let i = 0;
  while (out.length < count && i < count * 4) {
    i++;
    // 簇：先挑一个簇心，簇里 1~4 块，大的在中间
    const c = Math.floor(r() * P.length);
    const n = 1 + Math.floor(r() * 4);
    for (let k = 0; k < n && out.length < count; k++) {
      const j = Math.min(P.length - 1, Math.max(0, c + Math.round((r() - 0.5) * 6)));
      const off = offset + (r() - 0.5) * 2 * spread;
      const s = size[0] + (size[1] - size[0]) * Math.pow(r(), 1.8) * (k === 0 ? 1 : 0.6);
      out.push({ x: P[j][0] + N[j][0] * off, z: P[j][1] + N[j][1] * off, size: s });
    }
  }
  return out;
}

export function createRocks(opts = {}) {
  const q = Q[tier(opts.quality)];
  const K = KIND[opts.kind || 'granite'] || KIND.granite;
  const seed = opts.seed ?? 9;
  const r = rng(seed);
  const ground = opts.ground || (() => 0);
  const protos = [];
  for (let i = 0; i < q.protos; i++) protos.push(protoRock(seed * 31 + i * 7, q.detail, K));
  const parts = [];
  const m4 = new THREE.Matrix4();
  const qt = new THREE.Quaternion();
  const e = new THREE.Euler();
  const sv = new THREE.Vector3();
  const pv = new THREE.Vector3();
  for (const it of opts.items || []) {
    const g = protos[Math.floor(r() * protos.length)].clone();
    const s = it.size ?? 1;
    const sq = it.squash ?? 1;
    e.set((r() - 0.5) * 0.35, it.rot ?? r() * TAU, (r() - 0.5) * 0.35);
    qt.setFromEuler(e);
    sv.set(s * (0.85 + r() * 0.35), s * sq * (0.8 + r() * 0.4), s * (0.85 + r() * 0.35));
    const y = it.y ?? ground(it.x, it.z) - (it.sink ?? 0.08) * s;
    pv.set(it.x, y + 0.3 * K.squash * sv.y, it.z);
    m4.compose(pv, qt, sv);
    g.applyMatrix4(m4);
    // 每块一点自己的色调（乘在遮蔽上）
    const tint = 0.85 + r() * 0.3;
    const c = g.attributes.color;
    for (let k = 0; k < c.count; k++) c.setXYZ(k, c.getX(k) * tint, c.getY(k) * tint, c.getZ(k) * tint);
    parts.push(g);
  }
  const geo = parts.length ? merge(parts) : new THREE.BufferGeometry();
  geo.computeBoundingSphere();
  const u = {
    uTime: { value: 0 },
    uScNoise: { value: noiseTexture(7, 256) },
    uBase: { value: new THREE.Vector3(...lin(K.base)) },
    uDark: { value: new THREE.Vector3(...lin(K.dark)) },
    uTop: { value: new THREE.Vector3(...lin(opts.topColor ?? K.top)) },
    uTopAmt: { value: opts.topAmount ?? K.topAmt },
    uWaterY: { value: opts.waterY ?? -1e4 },
    uGlow: { value: new THREE.Vector3(...lin(K.glow ?? 0)) },
    uReef: { value: opts.kind === 'reef' ? 1 : 0 },
  };
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: opts.kind === 'basalt' || opts.kind === 'lava' ? 0.75 : 0.9, metalness: 0.02, flatShading: !!K.flat });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vScW; varying vec3 vScN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvScW = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvScN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vScW; varying vec3 vScN;
uniform float uTime; uniform sampler2D uScNoise; uniform vec3 uBase; uniform vec3 uDark; uniform vec3 uTop; uniform float uTopAmt;
uniform float uWaterY; uniform vec3 uGlow; uniform float uReef;
float rkAO;`,
      )
      .replace(
        '#include <color_fragment>',
        `{
  rkAO = vColor.r;
  vec3 N = normalize(vScN);
  // world-space mottling: two scales from the shared noise texture, projected the way the face points
  vec3 aw = abs(N);
  vec2 puv = aw.y > 0.6 ? vScW.xz : (aw.x > aw.z ? vScW.zy : vScW.xy);
  vec4 n1 = texture2D(uScNoise, puv / 2.3);
  vec4 n2 = texture2D(uScNoise, puv / 0.55);
  vec3 c = mix(uDark, uBase, clamp(0.35 + n1.r * 0.7 + n2.a * 0.3, 0.0, 1.0));
  c *= 0.8 + 0.4 * n2.b;
  // strata: faint horizontal bands
  c *= 0.92 + 0.08 * sin(vScW.y * 9.0 + n1.g * 4.0);
  // tops: moss / snow / sand dust where the face looks up
  float top = smoothstep(0.45, 0.8, N.y + (n1.a - 0.5) * 0.5) * uTopAmt;
  c = mix(c, uTop, top);
  // waterline: wet and dark near the water, weed and barnacles below
  float wet = 1.0 - smoothstep(uWaterY + 0.05, uWaterY + 0.45 + n1.b * 0.2, vScW.y);
  c = mix(c, c * 0.5, wet);
  float below = 1.0 - smoothstep(uWaterY - 0.1, uWaterY + 0.1, vScW.y);
  c = mix(c, mix(vec3(0.05, 0.09, 0.03), vec3(0.16, 0.2, 0.08), n2.g), below * smoothstep(0.35, 0.7, n1.g) * (0.5 + 0.5 * uReef));
  float barn = step(0.8, texture2D(uScNoise, puv / 0.37).a * 0.55 + texture2D(uScNoise, puv / 0.23 + 0.31).r * 0.45) * uReef * smoothstep(uWaterY + 0.6, uWaterY, vScW.y);
  c = mix(c, vec3(0.62, 0.6, 0.54), barn * 0.6);
  diffuseColor.rgb *= c * rkAO;
}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
{ float wet2 = 1.0 - smoothstep(uWaterY + 0.05, uWaterY + 0.5, vScW.y); roughnessFactor = mix(roughnessFactor, 0.3, wet2); }`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
{
  // lava: the cracks (dark, concave) glow and breathe
  vec3 aw2 = abs(normalize(vScN));
  vec2 puv2 = aw2.y > 0.6 ? vScW.xz : (aw2.x > aw2.z ? vScW.zy : vScW.xy);
  float rid = 1.0 - abs(texture2D(uScNoise, puv2 / 1.3).g * 2.0 - 1.0);
  float vein = smoothstep(0.86, 0.97, rid);
  float crack = vein * (0.45 + 0.55 * smoothstep(0.95, 0.6, rkAO)) + 0.35 * smoothstep(0.7, 0.5, rkAO);
  float pulse = 0.75 + 0.25 * sin(uTime * 1.7 + vScW.x * 0.9 + vScW.z * 0.6);
  totalEmissiveRadiance += uGlow * crack * pulse * 1.8;
}`,
      );
  };
  mat.customProgramCacheKey = () => 'scenery-rock';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = `rocks-${opts.kind || 'granite'}`;
  mesh.castShadow = opts.castShadow ?? true;
  mesh.receiveShadow = true;
  return {
    mesh,
    count: parts.length,
    triangles: geo.index ? geo.index.count / 3 : 0,
    update(t) {
      u.uTime.value = t;
    },
    dispose() {
      geo.dispose();
      mat.dispose();
      for (const p of protos) p.dispose();
    },
  };
}
