// 松树 / 雪松：一层层往下垂的「枝裙」（每层按枝数分瓣、边缘参差，上面一层面、下面一层底，有厚度），
// 往上越来越小、越密，顶上一根尖梢；树干细、下粗上细。积雪在着色器里按世界法线 + 噪声盖在每层枝的上表面，
// uSnow 一个数就能从 0（夏天）调到 1（厚雪）。所有树（连树干）合并成一个网格、一个材质：一次绘制（+ 阴影一次）。
//
// 用法：
//   import { createPines } from '../../scenery/pine.js';
//   const pines = createPines({
//     trees: [{ x: -7, z: -4, height: 3.2 }, { x, z, y, height, width?, seed? }, ...],
//     ground: (x, z) => y,    // y 不写就贴地
//     snow: 0.8,              // 积雪 0..1（之后 pines.setSnow(v) 也能调）
//     seed: 4, quality: 'high',
//     colors: { needle: 0x1f5a3c, tip: 0x4f8a4a, trunk: 0x4a3426 },
//   });
//   scene.add(pines.mesh);
//   pines.tops            每棵树的树梢（Vector3），挂星星 / 灯串用
//   pines.surface(i, t)   第 i 棵树在高度比例 t（0 底 .. 1 顶）处的枝裙外沿半径，绕灯串用
//
// 每棵树的三角形：high 约 2000（8 层 × 9 枝），mid 约 900，low 约 350。没有远近细节（棵数少，三角形便宜，切 LOD 反而多一次绘制）。
import * as THREE from 'three';
import { rng, tier, TAU, lin, mixc, GeoBuilder } from './util.js';
import { noiseTexture } from './textures.js';

const Q = {
  high: { tiers: 8, seg: 54, rings: 4 },
  mid: { tiers: 6, seg: 36, rings: 3 },
  low: { tiers: 4, seg: 22, rings: 2 },
};

function buildPine(T, q, B, C, r) {
  const h = T.height;
  const w = T.width ?? h * 0.36; // 最下一层枝裙的半径
  const base = [T.x, T.y, T.z];
  const lean = [(r() - 0.5) * 0.04 * h, (r() - 0.5) * 0.04 * h];
  const axis = (t) => [base[0] + lean[0] * t, base[1] + h * t, base[2] + lean[1] * t];
  const radAt = (t) => w * Math.pow(1 - t, 0.95);
  // ---- 树干：只露出最下面一截，往上藏在枝裙里
  {
    const n = 7;
    const rows = [
      [-0.05, 0.075],
      [0.25, 0.05],
      [0.7, 0.02],
    ];
    let last = -1;
    for (const [t, rr] of rows) {
      const c = axis(t);
      const R = rr * h * 0.55;
      const first = B.count;
      for (let j = 0; j <= n; j++) {
        const a = (j / n) * TAU;
        const nx = Math.cos(a);
        const nz = Math.sin(a);
        B.v([c[0] + nx * R, c[1], c[2] + nz * R], [nx, 0, nz], [j / n, t], { color: C.trunk, aSnow: 0 });
      }
      if (last >= 0) for (let j = 0; j < n; j++) B.quad(last + j, first + j, first + j + 1, last + j + 1);
      last = first;
    }
  }
  // ---- 枝裙：每层是一个往下垂的带瓣圆锥面（上表面 + 下表面），层与层叠着
  const nT = q.tiers;
  const branches = 7 + Math.floor(r() * 4);
  const rot0 = r() * TAU;
  for (let k = 0; k < nT; k++) {
    const f = k / nT; // 0 最下层
    const t0 = 0.16 + 0.78 * Math.pow(f, 0.92); // 这层枝从树干上哪里长出来
    const R = radAt(t0) * (0.92 + 0.16 * r()) + 0.12 * h * (1 - f) * 0.2;
    const droop = (0.34 + 0.2 * (1 - f)) * h * 0.55; // 外沿比根部低多少
    const lift = 0.06 * h; // 根部比外沿高
    const thick = 0.05 * h * (1 - 0.5 * f); // 枝裙厚度（下表面比上表面低）
    const c0 = axis(t0);
    const rot = rot0 + k * 0.9;
    const nb = Math.max(5, branches - Math.floor(f * 3));
    const M = q.seg;
    const rings = q.rings;
    const top = [];
    const bot = [];
    for (let i = 0; i <= M; i++) {
      const a = (i / M) * TAU;
      // 瓣：每根枝一个尖，枝间凹进去；再加一点随机的参差
      const ph = ((a + rot) * nb) / TAU;
      const lobe = Math.pow(Math.abs(Math.cos(Math.PI * (ph - Math.floor(ph) - 0.5))), 0.6);
      const jag = 0.88 + 0.12 * Math.sin(a * 23 + k * 3.1) * Math.sin(a * 11 + rot);
      const rr = R * (0.62 + 0.38 * lobe) * jag;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      for (let g = 0; g <= rings; g++) {
        const s = g / rings; // 0 树干 → 1 外沿
        const rad = rr * s;
        // 断面：根部往上翘一点、外沿垂下去（下垂的枝）
        const y = c0[1] + lift * (1 - s) - droop * Math.pow(s, 1.6) + (g === rings ? -0.02 * h * lobe : 0);
        const px = c0[0] + ca * rad;
        const pz = c0[2] + sa * rad;
        // 上表面法线：朝外上方（随坡度）
        const slope = (lift + droop * 1.6 * Math.pow(Math.max(s, 0.05), 0.6)) / Math.max(rr, 0.01);
        const nl = Math.hypot(slope, 1);
        const tipC = mixc(C.needle, C.tip, s * s * (0.6 + 0.4 * lobe));
        const shade = 0.85 + 0.25 * r();
        top.push(B.v([px, y, pz], [(ca * slope) / nl, 1 / nl, (sa * slope) / nl], [s, f], { color: tipC.map((x) => x * shade), aSnow: s > 0.05 ? 1 - 0.75 * s * s : 0 }));
        // 下表面：比上表面低 thick（外沿合在一起），颜色更暗
        const yb = y - thick * (1 - s * s) - 0.02 * h * (1 - s);
        bot.push(B.v([px, yb, pz], [-ca * 0.3, -1, -sa * 0.3], [s, f], { color: C.needle.map((x) => x * 0.45 * shade), aSnow: 0 }));
      }
    }
    const R1 = rings + 1;
    for (let i = 0; i < M; i++) {
      for (let g = 0; g < rings; g++) {
        const a = i * R1 + g;
        const b = (i + 1) * R1 + g;
        // 上表面朝上
        B.quad(top[a], top[b], top[b + 1], top[a + 1]);
        // 下表面朝下（反过来）
        B.quad(bot[a], bot[a + 1], bot[b + 1], bot[b]);
      }
    }
  }
  // ---- 尖梢
  {
    const c = axis(0.8);
    const tip = axis(1.04);
    const n = 6;
    const first = B.count;
    for (let j = 0; j < n; j++) {
      const a = (j / n) * TAU;
      B.v([c[0] + Math.cos(a) * 0.05 * h, c[1], c[2] + Math.sin(a) * 0.05 * h], [Math.cos(a), 0.3, Math.sin(a)], [0, 0], { color: C.needle, aSnow: 0 });
    }
    const ti = B.v(tip, [0, 1, 0], [0, 1], { color: C.tip, aSnow: 0.6 });
    for (let j = 0; j < n; j++) B.tri(first + j, ti, first + ((j + 1) % n));
  }
  return { top: new THREE.Vector3(...axis(1.04)), radAt };
}

export function createPines(opts = {}) {
  const q = Q[tier(opts.quality)];
  const seed = opts.seed ?? 4;
  const r = rng(seed);
  const ground = opts.ground || (() => 0);
  const CC = opts.colors || {};
  const C = { needle: lin(CC.needle ?? 0x1f5a3c), tip: lin(CC.tip ?? 0x4f8a4a), trunk: lin(CC.trunk ?? 0x4a3426) };
  const B = new GeoBuilder({ color: 3, aSnow: 1 });
  const tops = [];
  const info = [];
  for (const t of opts.trees || []) {
    const T = { x: t.x, z: t.z, y: t.y ?? ground(t.x, t.z), height: t.height ?? 3, width: t.width };
    const tr = rng(t.seed ?? Math.floor(r() * 1e9));
    const res = buildPine(T, q, B, C, tr);
    tops.push(res.top);
    info.push({ T, radAt: res.radAt });
  }
  const geo = B.build();
  const u = { uSnow: { value: opts.snow ?? 0 }, uScNoise: { value: noiseTexture(7, 256) } };
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aSnow; varying float vSnow; varying vec3 vScW; varying vec3 vScN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSnow = aSnow; vScW = (modelMatrix * vec4(transformed, 1.0)).xyz; vScN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uSnow; uniform sampler2D uScNoise; varying float vSnow; varying vec3 vScW; varying vec3 vScN; float pnSnow;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec4 nz = texture2D(uScNoise, vScW.xz / 1.7 + vScW.y * 0.13);
  // snow lies on the upper faces of the boughs, patchy, thicker toward the tips
  float up = normalize(vScN).y;
  pnSnow = smoothstep(0.62, 0.8, up * 0.55 + vSnow * 0.45 + (nz.r - 0.5) * 0.7 + (uSnow - 0.5) * 0.3) * step(0.01, vSnow) * smoothstep(0.0, 0.25, uSnow);
  diffuseColor.rgb = mix(diffuseColor.rgb * (0.85 + 0.3 * nz.a), vec3(0.93, 0.96, 1.0), pnSnow);
}`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.55, pnSnow);');
  };
  mat.customProgramCacheKey = () => 'scenery-pine';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'pines';
  mesh.castShadow = opts.castShadow ?? true;
  mesh.receiveShadow = true;
  return {
    mesh,
    tops,
    triangles: geo.index.count / 3,
    surface: (i, t) => info[i].radAt(t),
    setSnow(v) {
      u.uSnow.value = v;
    },
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}
