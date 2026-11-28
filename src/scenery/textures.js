// 景物共用的程序贴图（载入时在 CPU 上烘一次，按「种类 + 种子 + 尺寸」缓存，全关共用）。
// 都是可平铺的、带 mipmap 和各向异性（util.finishTexture）。尺寸按画质档取：high 512 / mid 256 / low 128 左右。
//
//   noiseTexture(seed, size)        RGBA 四个通道是四种尺度的可平铺噪声（r 粗 → a 细）。着色器里按世界坐标采样，
//                                   代替逐像素算 fbm（岩石的色斑、沙面的大块深浅、泡沫的碎边、雪的斑驳都用它）
//   sandTextures(seed, size)        { map, normalMap }：风成沙纹（迎风缓、背风陡的不对称波纹，谷里的深色细沙）+ 沙粒 + 零星的贝壳碎
//   barkTextures(seed, size)        { map, normalMap }：棕榈树干，一圈圈的叶痕（略斜、带波动）+ 竖向纤维；纵向一张贴图 = 4 节
//   frondTexture(seed, size)        远处棕榈叶用的「整片羽状叶」透明贴图（中脉在 u = 0.5，小叶斜着伸向叶尖），白底灰度乘顶点色
//   waveNormalTexture(seed, size)   水面的可平铺法线贴图（几组不同方向的波 + 噪声）
import * as THREE from 'three';
import { cached, finishTexture, normalFromHeight, tfbm, rng, clamp01 } from './util.js';

export function noiseTexture(seed = 7, size = 256) {
  return cached(`noise:${seed}:${size}`, () => {
    const d = new Uint8Array(size * size * 4);
    const P = [4, 8, 16, 32];
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const k = (y * size + x) * 4;
        for (let c = 0; c < 4; c++) {
          const p = P[c];
          d[k + c] = clamp01(tfbm((x / size) * p, (y / size) * p, p, 3, seed + c * 101) * 1.6 - 0.3) * 255;
        }
      }
    }
    return finishTexture(new THREE.DataTexture(d, size, size, THREE.RGBAFormat), { srgb: false });
  });
}

export function sandTextures(seed = 11, size = 256) {
  const map = bakeSand(seed, size);
  return { map, normalMap: map.userData.normalMap };
}
function bakeSand(seed, size) {
  return cached(`sand:${seed}:${size}`, () => {
    const r = rng(seed);
    const h = new Float32Array(size * size);
    const col = new Uint8Array(size * size * 4);
    const K = 7; // 一张贴图里横向几道沙纹
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const v = y / size;
        // 沙纹的相位：主方向沿 u，用两层可平铺噪声扭弯（沙纹会分叉、错开）
        const warp = tfbm(u * 3, v * 3, 3, 3, seed) * 1.6 + tfbm(u * 8, v * 8, 8, 2, seed + 5) * 0.35;
        const ph = u * K + warp + v * 1; // v * 1：整数，保证上下也能接上
        const p = ph - Math.floor(ph);
        // 不对称的波：迎风面占 75% 缓缓爬升，背风面 25% 陡落
        let w = p < 0.75 ? p / 0.75 : (1 - p) / 0.25;
        w = w * w * (3 - 2 * w);
        const grain = tfbm(u * 64, v * 64, 64, 2, seed + 9);
        const big = tfbm(u * 2, v * 2, 2, 3, seed + 13);
        h[y * size + x] = w * 0.8 + grain * 0.18 + big * 0.1;
        // 颜色：浅暖的沙；沙纹的谷里攒着深色细沙，坡上浅；细颗粒明暗
        const trough = 1 - w;
        let R = 236 - 26 * trough * trough - 22 * (1 - big) + (grain - 0.5) * 40;
        let G = 214 - 26 * trough * trough - 20 * (1 - big) + (grain - 0.5) * 36;
        let B = 168 - 22 * trough * trough - 14 * (1 - big) + (grain - 0.5) * 30;
        col[(y * size + x) * 4] = R;
        col[(y * size + x) * 4 + 1] = G;
        col[(y * size + x) * 4 + 2] = B;
        col[(y * size + x) * 4 + 3] = 255;
      }
    }
    // 零星的贝壳碎 / 深色小石子（几个像素的小点）
    const dots = Math.round(size * size * 0.0007);
    for (let i = 0; i < dots; i++) {
      const cx = Math.floor(r() * size);
      const cy = Math.floor(r() * size);
      const shell = r() < 0.55;
      const rad = 0.6 + r() * (size / 256) * 1.4;
      const R = Math.ceil(rad);
      for (let yy = -R; yy <= R; yy++) {
        for (let xx = -R; xx <= R; xx++) {
          if (xx * xx + yy * yy > rad * rad) continue;
          const q = ((((cy + yy) % size) + size) % size) * size + ((((cx + xx) % size) + size) % size);
          if (shell) {
            col[q * 4] = 250;
            col[q * 4 + 1] = 238;
            col[q * 4 + 2] = 222;
          } else {
            col[q * 4] = 120;
            col[q * 4 + 1] = 104;
            col[q * 4 + 2] = 88;
          }
          h[q] += 0.15;
        }
      }
    }
    const map = finishTexture(new THREE.DataTexture(col, size, size, THREE.RGBAFormat));
    const normalMap = normalFromHeight(h, size, size / 64);
    map.userData.normalMap = normalMap;
    return map;
  });
}

export function barkTextures(seed = 21, size = 128) {
  const map = cached(`bark:${seed}:${size}`, () => {
    const W = size;
    const H = size * 2;
    const h = new Float32Array(W * W); // 法线用的高度：取正方形（纵向压一半），简单起见用 W×W
    const col = new Uint8Array(W * H * 4);
    const RINGS = 4;
    const hh = new Float32Array(W * H);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const u = x / W;
        const v = y / H;
        // 叶痕：每节一道，略斜（随 u 起伏），节与节之间是鼓起的一截
        const wob = (tfbm(u * 4, v * 4, 4, 2, seed) - 0.5) * 0.18 + Math.sin(u * Math.PI * 2) * 0.04;
        const ph = v * RINGS + wob;
        const p = ph - Math.floor(ph);
        const scar = Math.exp(-Math.pow((p - 0.06) / 0.035, 2)); // 痕：一道窄的深沟
        const swell = Math.sin(p * Math.PI); // 一节中间鼓
        const fiber = tfbm(u * 32, v * 4, 32, 2, seed + 3); // 竖向纤维（u 方向细、v 方向长）
        const flake = tfbm(u * 8, v * 8, 8, 3, seed + 7);
        const height = swell * 0.5 - scar * 0.6 + fiber * 0.25 + flake * 0.1;
        hh[y * W + x] = height;
        const t = 0.55 + 0.35 * swell + (fiber - 0.5) * 0.35 + (flake - 0.5) * 0.25 - scar * 0.55;
        const k = (y * W + x) * 4;
        // 灰褐色，节上偏灰白，叶痕深褐
        col[k] = clamp01(0.42 * t + 0.12) * 255;
        col[k + 1] = clamp01(0.36 * t + 0.1) * 255;
        col[k + 2] = clamp01(0.29 * t + 0.08) * 255;
        col[k + 3] = 255;
      }
    }
    // 法线贴图用同样的 W×H（normalFromHeight 只收正方形：把高度按 2 行取 1 压成 W×W）
    for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) h[y * W + x] = hh[y * 2 * W + x];
    const tex = finishTexture(new THREE.DataTexture(col, W, H, THREE.RGBAFormat));
    tex.userData.normalMap = normalFromHeight(h, W, W / 24);
    return tex;
  });
  return { map, normalMap: map.userData.normalMap, rings: 4 };
}

export function frondTexture(seed = 31, size = 256) {
  return cached(`frond:${seed}:${size}`, () => {
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size * 2;
    const g = c.getContext('2d');
    const r = rng(seed);
    const W = size;
    const H = size * 2;
    g.clearRect(0, 0, W, H);
    // 小叶：从中脉两侧斜着伸向叶尖（v 增大的方向 = 叶尖），中段最长，两头短
    const N = 34;
    for (let i = 0; i < N; i++) {
      const t = (i + 0.5) / N;
      const y0 = (0.04 + t * 0.94) * H;
      const len = Math.pow(Math.sin(Math.PI * (0.08 + t * 0.86)), 0.7) * W * 0.5 * (0.85 + r() * 0.15);
      for (const s of [-1, 1]) {
        if (r() < 0.06) continue; // 偶尔缺一片，叶子不那么整齐
        const x0 = W / 2;
        const x1 = x0 + s * len;
        const y1 = y0 + len * 0.55; // 斜向叶尖
        const w = 6 * (size / 256) * (1 - t * 0.5);
        const shade = 150 + Math.floor(r() * 90);
        g.fillStyle = `rgb(${shade},${shade},${shade})`;
        g.beginPath();
        g.moveTo(x0, y0 - w);
        g.quadraticCurveTo((x0 + x1) / 2, (y0 + y1) / 2 - w * 1.4 + s * 0, x1, y1);
        g.quadraticCurveTo((x0 + x1) / 2, (y0 + y1) / 2 + w * 1.2, x0, y0 + w);
        g.closePath();
        g.fill();
      }
    }
    // 中脉
    g.fillStyle = 'rgb(235,225,170)';
    g.beginPath();
    g.moveTo(W / 2 - 3 * (size / 256), 0);
    g.lineTo(W / 2 + 3 * (size / 256), 0);
    g.lineTo(W / 2 + 0.6, H);
    g.lineTo(W / 2 - 0.6, H);
    g.fill();
    const tex = new THREE.CanvasTexture(c);
    tex.flipY = false; // 画布的 y 向下 = v 增大 = 叶尖方向
    finishTexture(tex, { repeat: false });
    tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
    return tex;
  });
}

export function waveNormalTexture(seed = 41, size = 256) {
  return cached(`wave:${seed}:${size}`, () => {
    const h = new Float32Array(size * size);
    const r = rng(seed);
    const waves = [];
    for (let i = 0; i < 6; i++) {
      // 整数波数，保证可平铺
      waves.push([Math.round(1 + r() * 4) * (r() < 0.5 ? -1 : 1), Math.round(1 + r() * 4), r() * Math.PI * 2, 0.4 + r() * 0.6]);
    }
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const v = y / size;
        let s = 0;
        for (const [kx, ky, ph, a] of waves) s += a * Math.sin((kx * u + ky * v) * Math.PI * 2 + ph);
        s = s * 0.12 + tfbm(u * 8, v * 8, 8, 3, seed) * 0.6;
        h[y * size + x] = s;
      }
    }
    return normalFromHeight(h, size, size / 48);
  });
}
