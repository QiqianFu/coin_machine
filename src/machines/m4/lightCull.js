// 点光源的「出了范围就不算」（第四期，性能）：three 的光照循环对每个片元把每盏点光源的 BRDF 都算一遍，
// 哪怕这个片元早在灯的 distance 外面（衰减已经是 0、光的颜色是 0）。第四关场景里有 14 盏点光源（核心 5、关卡 5、
// 金库 / 飘台 / 老虎机 4），铺满画面的海、沙滩、山每个像素都要算 14 遍 —— 实测这是这一关渲染最贵的部分。
// 这里给材质的光照循环里每次 RE_Direct 前加一句 `if ( directLight.visible )`（three 在灯照不到时把 visible 置假），
// 结果逐像素完全一样（照不到时 RE_Direct 加的本来就是 0），只是跳过了不必要的计算；GPU 上同一片区域走同一条分支，很划算。
//
// 只在第四关的场景里用（m4/view.js 每秒扫一遍场景，新出现的材质补上）。五关通用的做法应该是核心在
// THREE.ShaderChunk.lights_fragment_begin 上一次改好（见 NOTES 第 20 节第四期），那样这个文件就可以删掉。
import * as THREE from 'three';

const NEEDLE = 'RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );';
let CHUNK;

function chunk() {
  if (CHUNK === undefined) {
    const s = THREE.ShaderChunk.lights_fragment_begin;
    // 核心哪天全局改过了（已经带 if），这里就什么都不做
    CHUNK = s.includes(NEEDLE) && !s.includes(`if ( directLight.visible ) { ${NEEDLE}`) ? s.split(NEEDLE).join(`if ( directLight.visible ) { ${NEEDLE} }`) : null;
  }
  return CHUNK;
}

const done = new WeakSet();

/** 给一个材质打补丁（幂等）。只处理有光照的网格材质 */
export function cullPointLights(mat) {
  if (!mat || done.has(mat)) return false;
  done.add(mat);
  if (!(mat.isMeshStandardMaterial || mat.isMeshPhongMaterial || mat.isMeshLambertMaterial || mat.isMeshToonMaterial)) return false;
  const text = chunk();
  if (!text) return false;
  const prev = mat.onBeforeCompile;
  // 程序缓存键：在换 onBeforeCompile 之前取原来的（默认的键就是 onBeforeCompile 的源码，换了之后所有材质会变成同一个键）
  const key0 = mat.customProgramCacheKey();
  mat.onBeforeCompile = function (sh, r) {
    prev.call(this, sh, r);
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_begin>', text);
  };
  mat.customProgramCacheKey = () => `${key0}|plcull`;
  mat.needsUpdate = true;
  return true;
}

/** 扫一遍场景里所有网格的材质；返回这次新打了几个 */
export function cullSceneLights(scene) {
  let n = 0;
  scene.traverse((o) => {
    if (!o.material) return;
    if (Array.isArray(o.material)) for (const m of o.material) n += cullPointLights(m) ? 1 : 0;
    else n += cullPointLights(o.material) ? 1 : 0;
    if (o.customDepthMaterial) done.add(o.customDepthMaterial);
  });
  return n;
}
