// 景物工具的总入口（接口说明见各文件头和 docs/modeling-perf-guide.md）。
//   createPalms   棕榈树（palm.js）
//   createBeach / patchSand   沙滩 / 给任意材质加沙（beach.js）
//   createWater   带岸线泡沫的水面（water.js）
//   createRocks / scatterAlong   岩石、礁石、熔岩石（rocks.js）
//   createPines   松树 / 雪松（pine.js）
//   createCacti   巨柱仙人掌 / 金琥（cactus.js，第六关）
// 公共：rng / fbm / chaikin / polylineSDF ...（util.js），程序贴图（textures.js）
export { createPalms } from './palm.js';
export { createBeach, patchSand } from './beach.js';
export { createWater } from './water.js';
export { createRocks, scatterAlong } from './rocks.js';
export { createPines } from './pine.js';
export { createCacti } from './cactus.js';
export { rng, fbm, chaikin, resample, polylineSDF, bakeLog } from './util.js';
export { noiseTexture, sandTextures, barkTextures, frondTexture, waveNormalTexture } from './textures.js';
