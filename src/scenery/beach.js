// 沙滩：沿一条「接触线」（沙子和水面 / 池壁 / 岩石相接的那条线，可以是任意折线或闭合轮廓）生成一条沙带。
// 沙面有起伏（大沙丘 + 细沙纹），接触线那一侧往下伸进水里 / 墙里（under），外沿往下接到地面里（ground + tuck），
// 两边各垂一截裙边：从哪个角度看都不会看穿缝。湿沙带（水面以上 wetBand 内变深、变亮滑，还随浪轻轻涨落）、
// 沙纹、贝壳碎都在材质里按世界坐标贴，所以同一个材质也能直接给别的网格用（比如第四关岛的地面，见 patchSand）。
//
// 用法：
//   import { createBeach, patchSand } from '../../scenery/beach.js';
//   const beach = createBeach({
//     line: [[-8, 2], [-3, 3.2], [2, 2.6], [7, 3.5]],  // 接触线（[x, z] 或 {x, z}），会先磨圆（chaikin）再按 step 重采样
//     closed: false,          // 闭合轮廓（比如一圈池壁）写 true
//     land: 'left',           // 沙子在哪边：开放折线写 'left' | 'right'（站在线上、头朝 +y、面朝前进方向的左 / 右手）；
//                             // 闭合轮廓写 'outside'（默认，池子外面一圈）| 'inside'（湖心岛）
//     width: 4,               // 沙带宽（从接触线往陆地量）
//     under: 1.0,             // 往水 / 墙那一侧再伸多少（藏在水下或墙里）
//     edgeY: -1.95,           // 接触线处沙面的高度。水边：水面高 + 0.03；贴墙：墙脚高度（under 那截会钻进墙里）
//     underDrop: 0.5,         // 伸进水里那一截一共降多少（贴墙时写 0）
//     rise: 0.45,             // 从接触线到外沿一共抬高多少
//     dunes: 0.12,            // 沙面起伏
//     ground: (x, z) => y,    // 可选：外沿 30% 宽度里过渡到 ground(x, z) − tuck（接上岛 / 草地 / 地形，不留缝）
//     waterY: -2,             // 可选：有水时的水面高（湿沙带）
//     seed: 5, quality: 'high',
//   });
//   scene.add(beach.mesh);
//   beach.heightAt(x, z)      沙面高度（不在沙带上返回 null），种棕榈、放礁石用
//   beach.sdf(x, z)           到接触线的有向距离（陆地为正）
//   beach.update(t)           湿沙带的涨落（可以不调）
//
//   patchSand(material, { waterY, wetBand, tile, seed, quality, mask })
//     给任何 MeshStandardMaterial 加上沙纹法线 + 沙的贴图 + 湿沙带（按世界坐标）。mask 是一段 GLSL 表达式（返回 0..1，
//     能用 vScW（世界坐标）和 vColor（有顶点色时）），只在 mask 处贴沙，比如岛的地面只在沙色的顶点上：
//     mask: 'smoothstep(0.05, 0.2, vColor.r - vColor.b * 1.25)'
import * as THREE from 'three';
import { rng, tier, fbm, smoothstep, chaikin, resample, frames, polylineSDF, toXZ } from './util.js';
import { sandTextures, noiseTexture } from './textures.js';

const Q = {
  high: { step: 0.3, tex: 512, round: 3 },
  mid: { step: 0.45, tex: 256, round: 2 },
  low: { step: 0.7, tex: 128, round: 2 },
};

/** 给材质加沙：贴图 + 沙纹法线 + 湿沙带。返回同一个材质；uniforms 挂在 material.userData.sand 上（uTime） */
export function patchSand(mat, opts = {}) {
  const q = Q[tier(opts.quality)];
  const seed = opts.seed ?? 11;
  const { map, normalMap } = sandTextures(seed, q.tex);
  const noise = noiseTexture(7, 256);
  const u = {
    uSandMap: { value: map },
    uSandNor: { value: normalMap },
    uScNoise: { value: noise },
    uSandTile: { value: opts.tile ?? 2.2 },
    uWaterY: { value: opts.waterY ?? -1e4 },
    uWetBand: { value: opts.wetBand ?? 0.35 },
    uSandNorK: { value: opts.normalScale ?? 0.6 },
    uTime: { value: 0 },
  };
  const mask = opts.mask || '1.0';
  mat.userData.sand = u;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vScW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvScW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vScW;
uniform sampler2D uSandMap; uniform sampler2D uSandNor; uniform sampler2D uScNoise;
uniform float uSandTile; uniform float uWaterY; uniform float uWetBand; uniform float uSandNorK; uniform float uTime;
float scWet; float scMask;`,
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
{
  scMask = clamp(${mask}, 0.0, 1.0);
  vec2 suv = vScW.xz / uSandTile;
  vec4 nz = texture2D(uScNoise, vScW.xz / 23.0);
  vec3 sand = texture2D(uSandMap, suv).rgb;
  // big patches of darker / paler sand so the tiling does not show
  sand *= 0.88 + 0.24 * nz.r;
  // wet band: the swash rises and falls a little, and reaches further where the noise says so
  float swash = 0.06 * sin(uTime * 0.9 + nz.g * 6.0) + (nz.b - 0.5) * 0.12;
  scWet = 1.0 - smoothstep(uWaterY, uWaterY + uWetBand + swash, vScW.y);
  // just above the wet band: a thin line of darker, damp sand (the last high tide)
  float tide = exp(-pow((vScW.y - (uWaterY + uWetBand * 1.25 + swash * 0.5)) / (uWetBand * 0.08 + 0.01), 2.0)) * 0.25;
  sand = mix(sand, sand * vec3(0.46, 0.45, 0.46), scWet * 0.9);
  sand *= 1.0 - tide * (1.0 - scWet);
  diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * sand, scMask);
}`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, mix(roughnessFactor, 0.22, scWet), scMask);`,
      )
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
{
  vec3 sn = texture2D(uSandNor, vScW.xz / uSandTile).xyz * 2.0 - 1.0;
  float k = uSandNorK * scMask * (1.0 - 0.7 * scWet);
  vec3 tv = normalize(mat3(viewMatrix) * vec3(1.0, 0.0, 0.0));
  vec3 bv = normalize(mat3(viewMatrix) * vec3(0.0, 0.0, 1.0));
  normal = normalize(normal + (tv * sn.x + bv * sn.y) * k);
}`,
      );
  };
  const key = mat.customProgramCacheKey ? mat.customProgramCacheKey() : '';
  mat.customProgramCacheKey = () => `${key}|sand|${mask}`;
  return mat;
}

export function createBeach(opts = {}) {
  const q = Q[tier(opts.quality)];
  const seed = opts.seed ?? 5;
  const closed = !!opts.closed;
  const width = opts.width ?? 4;
  const under = opts.under ?? 1;
  const edgeY = opts.edgeY ?? 0;
  const underDrop = opts.underDrop ?? 0.5;
  const rise = opts.rise ?? 0.45;
  const dunes = opts.dunes ?? 0.12;
  const tuck = opts.tuck ?? 0.04;
  const ground = opts.ground || null;
  const skirt = opts.skirt ?? 0.5;
  const step = opts.step ?? q.step;
  const ns = seed * 13.7;

  const raw = opts.line.map(toXZ);
  const P = resample(chaikin(raw, opts.round ?? q.round, closed), step, closed);
  // sign = +1：沙子在法线 [−tz, tx] 那一侧。y 朝上时沿前进方向的右手边就是这个法线（左手边是 [tz, −tx]）
  let sign;
  let sdfSide;
  if (closed && opts.land !== 'left' && opts.land !== 'right') {
    // 闭合轮廓：land = 'outside'（默认，比如池子外面一圈）或 'inside'（比如湖心岛的沙岸）
    let A = 0;
    for (let i = 0; i < P.length; i++) {
      const a = P[i];
      const b = P[(i + 1) % P.length];
      A += a[0] * b[1] - b[0] * a[1];
    }
    const normalInside = A > 0; // x–z 平面里逆时针时 [−tz, tx] 朝里
    const wantInside = opts.land === 'inside';
    sign = normalInside === wantInside ? 1 : -1;
    sdfSide = wantInside ? 1 : -1; // polylineSDF 闭合时里面为正
  } else {
    sign = opts.land === 'right' ? 1 : -1;
    sdfSide = sign;
  }
  const sdfRaw = polylineSDF(P, { closed, side: sdfSide });
  const sdf = (x, z) => sdfRaw(x, z);

  /** 沙面高度：只由到接触线的有向距离和世界坐标决定（偏移网格在凹角处叠起来时，叠住的两层高度相同，不会互相穿） */
  const profile = (x, z, d) => {
    if (d < 0) {
      const f = Math.min(1, -d / Math.max(under, 1e-3));
      return edgeY - underDrop * (f * f * (3 - 2 * f));
    }
    const f = Math.min(1, d / width);
    let y = edgeY + rise * (1 - (1 - f) * (1 - f));
    const dn = (fbm(x * 0.22 + ns, z * 0.22 - ns, 3, seed) - 0.5) * 2;
    const small = (fbm(x * 0.9 - ns, z * 0.9 + ns, 2, seed + 3) - 0.5) * 0.25;
    y += dunes * (dn + small) * smoothstep(0.08, 0.45, f);
    if (ground) y = THREE.MathUtils.lerp(y, ground(x, z) - tuck, smoothstep(0.7, 1.0, f));
    return y;
  };
  const heightAt = (x, z) => {
    const d = sdf(x, z);
    if (d < -under || d > width) return null;
    return profile(x, z, d);
  };

  // ---- 网格：沿线每个采样点一列，横向一排（接触线附近密）
  const N = frames(P, closed, Math.max(2, Math.round((width / step) * 0.6)));
  const across = [];
  for (let d = -under; d < 0; d += step) across.push(d);
  across.push(0);
  for (let d = step * 0.5; d < width; d += step * (d < 1 ? 0.7 : 1)) across.push(d);
  across.push(width);
  const nA = across.length;
  const cols = P.length;
  const rows = nA + 2; // 两边各一行裙边
  const pos = new Float32Array(cols * rows * 3);
  const uv = new Float32Array(cols * rows * 2);
  let k = 0;
  for (let i = 0; i < cols; i++) {
    const [px, pz] = P[i];
    const [nx, nz] = N[i];
    for (let j = 0; j < rows; j++) {
      const jj = j === 0 ? 0 : j === rows - 1 ? nA - 1 : j - 1;
      const d = across[jj];
      const x = px + nx * d * sign;
      const z = pz + nz * d * sign;
      // 高度用这个点真实的有向距离（不是名义上的 d）
      let y = profile(x, z, Math.max(-under, Math.min(width, sdf(x, z))));
      if (j === 0 || j === rows - 1) y -= skirt;
      pos[k * 3] = x;
      pos[k * 3 + 1] = y;
      pos[k * 3 + 2] = z;
      uv[k * 2] = d;
      uv[k * 2 + 1] = i * step;
      k++;
    }
  }
  const idx = [];
  const cmax = closed ? cols : cols - 1;
  for (let i = 0; i < cmax; i++) {
    const i2 = (i + 1) % cols;
    for (let j = 0; j < rows - 1; j++) {
      const a = i * rows + j;
      const b = i2 * rows + j;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  // 绕向不对（法线朝下）就整体翻过来
  {
    const n = geo.attributes.normal;
    let sy = 0;
    for (let i = 0; i < n.count; i++) sy += n.getY(i);
    if (sy < 0) {
      for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
      geo.setIndex(idx);
      geo.computeVertexNormals();
    }
  }
  geo.computeBoundingSphere();

  const mat = patchSand(new THREE.MeshStandardMaterial({ color: opts.color ?? 0xffffff, roughness: 0.92, metalness: 0 }), {
    waterY: opts.waterY ?? -1e4,
    wetBand: opts.wetBand ?? 0.35,
    seed: seed + 6,
    quality: opts.quality,
    tile: opts.tile,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'beach';
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  void rng;
  return {
    mesh,
    material: mat,
    heightAt,
    sdf,
    line: P,
    update(t) {
      mat.userData.sand.uTime.value = t;
    },
    dispose() {
      geo.dispose();
      mat.dispose();
    },
  };
}
