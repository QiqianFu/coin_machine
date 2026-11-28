// 第五关右翼的冰湖（大奖盘的碗嵌在中间）：一圈平的冰面，着色器里分出层次——
//   · 离岸近（外圈的雪岸、里圈的盘座）：结霜发白、积着被风吹过来的雪，粗糙
//   · 离岸远：透亮的冰，底下是深青色的湖水；冰下的气泡 / 暗纹按视线方向往下错开一段（视差），看起来在冰面以下
//   · 冰面上一道道白色的裂纹，光滑的地方反光（低粗糙度，吃环境贴图）
// 「离岸多远」是圆环里的解析式（到内外两个圆的距离取小），不用像 scenery/water.js 那样烘距离贴图。
// 不透明，一次绘制，只接收阴影。噪声贴图和景物工具共用一张（scenery/textures.js 的 noiseTexture，按种子缓存）。
import * as THREE from 'three';
import { noiseTexture } from '../../scenery/textures.js';

export function buildIceLake({ center, y, r0, r1 }) {
  const geo = new THREE.RingGeometry(r0, r1, 96, 3);
  geo.rotateX(-Math.PI / 2);
  geo.translate(center.x, y, center.z);
  const u = {
    uScNoise: { value: noiseTexture(7, 256) },
    uLake: { value: new THREE.Vector4(center.x, center.z, r0, r1) },
    uTime: { value: 0 },
  };
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.12, metalness: 0.0, envMapIntensity: 0.9, emissive: 0x000000 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLkW;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLkW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vLkW;
uniform sampler2D uScNoise; uniform vec4 uLake; uniform float uTime;
float lkFrost; float lkDeep;`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec2 rel = vLkW.xz - uLake.xy;
  float r = length(rel);
  float d = min(r - uLake.z, uLake.w - r);          // distance to the nearer shore
  float dOut = uLake.w - r;                          // distance to the snow bank
  vec4 n1 = texture2D(uScNoise, vLkW.xz / 2.6);
  vec4 n2 = texture2D(uScNoise, vLkW.xz / 0.7);
  // depth below the ice: shallow near either shore, deepest in the middle of the ring
  lkDeep = smoothstep(0.02, 0.42, d + (n1.r - 0.5) * 0.2);
  // parallax layer: bubbles and dark weed streaks seen through the ice, shifted along the view ray
  vec3 V = normalize(vLkW - cameraPosition);
  vec2 under = vLkW.xz + V.xz / max(-V.y, 0.25) * (0.12 + 0.3 * lkDeep);
  vec4 nu = texture2D(uScNoise, under / 1.1 + vec2(uTime * 0.004, 0.0));
  vec4 nb = texture2D(uScNoise, under / 0.33);
  vec3 shallow = vec3(0.36, 0.62, 0.78);
  vec3 deep = vec3(0.025, 0.13, 0.22);
  vec3 c = mix(shallow, deep, lkDeep);
  c *= 0.75 + 0.5 * nu.g;                           // murky streaks under the ice
  float bub = smoothstep(0.78, 0.86, nb.a) * lkDeep; // trapped bubbles
  c = mix(c, vec3(0.75, 0.9, 1.0), bub * 0.55);
  // cracks: thin bright lines from ridged noise
  float rid = 1.0 - abs(n1.g * 2.0 - 1.0);
  float rid2 = 1.0 - abs(n2.b * 2.0 - 1.0);
  float crack = smoothstep(0.955, 0.99, rid) + 0.5 * smoothstep(0.97, 0.995, rid2) * lkDeep;
  c = mix(c, vec3(0.85, 0.95, 1.0), clamp(crack, 0.0, 1.0) * 0.5);
  // frost and blown snow near the shores (wider and patchier against the snow bank)
  float fw = 0.1 + 0.2 * n1.b + 0.22 * smoothstep(0.35, 0.0, dOut);
  lkFrost = 1.0 - smoothstep(fw * 0.25, fw, d + (n1.r - 0.5) * 0.1);
  vec4 n3 = texture2D(uScNoise, vLkW.xz / 4.5 + 0.37);
  lkFrost = max(lkFrost, smoothstep(0.74, 0.86, n3.a) * 0.55);
  c = mix(c, vec3(0.8, 0.88, 0.97) * (0.92 + 0.08 * n1.a), lkFrost);
  diffuseColor.rgb = c;
}`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(0.06 + 0.1 * texture2D(uScNoise, vLkW.xz / 0.9).r, 0.75, lkFrost);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(0.0, 0.035, 0.06) * lkDeep * (1.0 - lkFrost);');
  };
  mat.customProgramCacheKey = () => 'm5-icelake';
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'iceLake';
  mesh.receiveShadow = true;
  return {
    mesh,
    update(t) {
      u.uTime.value = t;
    },
  };
}
