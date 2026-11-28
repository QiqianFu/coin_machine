// 点光源「出了照射范围就不算」（第四期，性能，五关通用）：three 的光照循环对每个片元把每盏点光源 / 聚光灯的
// BRDF 都完整算一遍，哪怕这个片元早在灯的 distance 外面（three 这时已经把 directLight.visible 置假、颜色是 0）。
// 这里在 THREE.ShaderChunk.lights_fragment_begin 里给每次 RE_Direct 前加一句 `if ( directLight.visible )`：
// 画面逐像素不变（照不到时 RE_Direct 加的本来就是 0），只是跳过了不必要的计算。第四关量过：约 4.6ms → 2.4ms。
// view.js 最开头 import 这个文件，在任何材质编译之前生效。格式和第四关的 m4/lightCull.js 约好了：
// 它看到 chunk 里已经有 `if ( directLight.visible ) { RE_Direct(...) }` 就什么都不做，不会重复打补丁。
import * as THREE from 'three';

const NEEDLE = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
const WRAPPED = `if ( directLight.visible ) { ${NEEDLE} }`;

export function installLightCull() {
  const s = THREE.ShaderChunk.lights_fragment_begin;
  if (s.includes(WRAPPED)) return true; // 已经改过
  if (!s.includes(NEEDLE)) {
    // three 升级后这段文本变了：不改，但要说出来，别静默失效
    console.warn('[lightCull] three 的 lights_fragment_begin 里没找到 RE_Direct 那一行，点光源范围剔除没有生效');
    return false;
  }
  THREE.ShaderChunk.lights_fragment_begin = s.split(NEEDLE).join(WRAPPED);
  return true;
}

// 地址里带 ?nocull 关掉（对比用）
export const lightCullOn = !(typeof location !== 'undefined' && location.search.includes('nocull')) && installLightCull();
