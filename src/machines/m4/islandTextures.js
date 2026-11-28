// 第四关「藏宝岛」的程序贴图（全部 canvas 画，只画一次）：木板、石板、岩石、船帆、棕榈叶、海面的法线、招牌。
// 图案和字都是自己编的，没有用任何现成作品的形象。
import * as THREE from 'three';
import { canvas, texture } from './textures.js';

const TAU = Math.PI * 2;
const SERIF = '"Georgia", "Times New Roman", "Songti SC", serif';

function seeded(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

// 木板（码头 / 甲板 / 木桶 / 滑槽）：一条条横着的板，木纹 + 钉子。tone：'warm' 浅色、'dark' 深色、'red' / 'black' 酒桶的漆
export function plankTexture(tone = 'warm', { boards = 6, nails = true } = {}) {
  const W = 512;
  const H = 512;
  const [c, x] = canvas(W, H);
  const rnd = seeded(tone.length * 97 + boards);
  const base = { warm: [150, 98, 52], dark: [78, 46, 26], red: [150, 34, 30], black: [36, 32, 34], sand: [176, 132, 80] }[tone] || [150, 98, 52];
  const bh = H / boards;
  for (let i = 0; i < boards; i++) {
    const k = 0.82 + rnd() * 0.3;
    x.fillStyle = `rgb(${base[0] * k | 0},${base[1] * k | 0},${base[2] * k | 0})`;
    x.fillRect(0, i * bh, W, bh);
    // 木纹
    for (let j = 0; j < 22; j++) {
      const y = i * bh + rnd() * bh;
      x.strokeStyle = `rgba(30,14,4,${0.08 + rnd() * 0.14})`;
      x.lineWidth = 1 + rnd() * 2;
      x.beginPath();
      x.moveTo(0, y);
      for (let px = 0; px <= W; px += 32) x.lineTo(px, y + Math.sin(px * 0.02 + j) * 2.5 + (rnd() - 0.5) * 2);
      x.stroke();
    }
    // 节疤
    for (let j = 0; j < 2; j++) {
      const cx = rnd() * W;
      const cy = i * bh + bh * (0.3 + rnd() * 0.4);
      x.strokeStyle = 'rgba(40,18,6,0.35)';
      x.lineWidth = 2;
      for (let r = 3; r < 14; r += 4) {
        x.beginPath();
        x.ellipse(cx, cy, r * 2.2, r * 0.7, 0, 0, TAU);
        x.stroke();
      }
    }
    // 板缝
    x.fillStyle = 'rgba(20,8,2,0.75)';
    x.fillRect(0, i * bh, W, 3);
    if (nails) {
      x.fillStyle = 'rgba(40,40,44,0.9)';
      for (const px of [24, W / 2 + 10, W - 30]) {
        x.beginPath();
        x.arc(px, i * bh + 10, 3.2, 0, TAU);
        x.arc(px, i * bh + bh - 10, 3.2, 0, TAU);
        x.fill();
      }
    }
  }
  return texture(c, { repeat: true });
}

// 凿出来的石板（推板顶面 / 第一层）：大块的方石 + 苔藓 + 刻纹
export function stoneTexture({ moss = 0.5, seed = 3 } = {}) {
  const S = 512;
  const [c, x] = canvas(S, S);
  const rnd = seeded(seed);
  x.fillStyle = '#7c7266';
  x.fillRect(0, 0, S, S);
  const rows = 4;
  const rh = S / rows;
  for (let r = 0; r < rows; r++) {
    let px = r % 2 ? -rh * 0.5 : 0;
    while (px < S) {
      const w = rh * (0.9 + rnd() * 0.8);
      const k = 0.78 + rnd() * 0.32;
      x.fillStyle = `rgb(${128 * k | 0},${118 * k | 0},${104 * k | 0})`;
      x.fillRect(px + 3, r * rh + 3, w - 6, rh - 6);
      // 斑点
      for (let i = 0; i < 60; i++) {
        x.fillStyle = `rgba(${rnd() < 0.5 ? '40,34,28' : '200,190,170'},${0.06 + rnd() * 0.1})`;
        x.fillRect(px + rnd() * w, r * rh + rnd() * rh, 2 + rnd() * 5, 2 + rnd() * 5);
      }
      px += w;
    }
  }
  // 缝里的苔藓
  if (moss > 0) {
    for (let i = 0; i < 260 * moss; i++) {
      const gx = rnd() * S;
      const gy = Math.round(rnd() * rows) * rh + (rnd() - 0.5) * 14;
      x.fillStyle = `rgba(${60 + rnd() * 40 | 0},${110 + rnd() * 50 | 0},${40 + rnd() * 20 | 0},${0.35 + rnd() * 0.4})`;
      x.beginPath();
      x.arc(gx, gy, 2 + rnd() * 6, 0, TAU);
      x.fill();
    }
  }
  return texture(c, { repeat: true });
}

// 粗糙的岩石（核心画的墙 / 机壳换成这个）
export function rockTexture(seed = 11, tint = [104, 92, 80]) {
  const S = 256;
  const [c, x] = canvas(S, S);
  const rnd = seeded(seed);
  x.fillStyle = `rgb(${tint[0]},${tint[1]},${tint[2]})`;
  x.fillRect(0, 0, S, S);
  for (let i = 0; i < 900; i++) {
    const k = rnd();
    x.fillStyle = k < 0.5 ? `rgba(30,24,20,${0.1 + rnd() * 0.2})` : `rgba(220,206,180,${0.05 + rnd() * 0.12})`;
    const w = 3 + rnd() * 18;
    x.beginPath();
    x.ellipse(rnd() * S, rnd() * S, w, w * (0.3 + rnd() * 0.5), rnd() * TAU, 0, TAU);
    x.fill();
  }
  // 裂缝
  x.strokeStyle = 'rgba(20,14,10,0.5)';
  for (let i = 0; i < 14; i++) {
    x.lineWidth = 1 + rnd() * 2;
    x.beginPath();
    let px = rnd() * S;
    let py = rnd() * S;
    x.moveTo(px, py);
    for (let j = 0; j < 6; j++) {
      px += (rnd() - 0.5) * 50;
      py += (rnd() - 0.5) * 50;
      x.lineTo(px, py);
    }
    x.stroke();
  }
  return texture(c, { repeat: true });
}

// 地面的细颗粒（乘在顶点色上，很淡）：浅色底 + 细小的明暗斑点
export function grainTexture() {
  const S = 256;
  const [c, x] = canvas(S, S);
  const rnd = seeded(91);
  x.fillStyle = 'rgb(238,236,232)';
  x.fillRect(0, 0, S, S);
  for (let i = 0; i < 2600; i++) {
    const d = rnd() < 0.55;
    x.fillStyle = d ? `rgba(90,80,70,${0.05 + rnd() * 0.1})` : `rgba(255,255,255,${0.1 + rnd() * 0.2})`;
    const r = 0.6 + rnd() * 1.8;
    x.fillRect(rnd() * S, rnd() * S, r, r);
  }
  for (let i = 0; i < 40; i++) {
    x.fillStyle = `rgba(80,70,60,${0.03 + rnd() * 0.05})`;
    x.beginPath();
    x.ellipse(rnd() * S, rnd() * S, 6 + rnd() * 20, 4 + rnd() * 12, rnd() * TAU, 0, TAU);
    x.fill();
  }
  return texture(c, { repeat: true });
}

// 推板前脸：一排刻出来的骷髅 / 星星 / 波浪纹的石头饰带，中间嵌一条金线
export function friezeTexture() {
  const W = 1024;
  const H = 128;
  const [c, x] = canvas(W, H);
  x.fillStyle = '#6e6458';
  x.fillRect(0, 0, W, H);
  const rnd = seeded(5);
  for (let i = 0; i < 400; i++) {
    x.fillStyle = `rgba(${rnd() < 0.5 ? '30,24,20' : '210,200,180'},${0.05 + rnd() * 0.12})`;
    x.fillRect(rnd() * W, rnd() * H, 2 + rnd() * 6, 2 + rnd() * 6);
  }
  x.fillStyle = '#d9a640';
  x.fillRect(0, H * 0.44, W, H * 0.1);
  for (let i = 0; i < 16; i++) {
    const cx = (i + 0.5) * (W / 16);
    x.fillStyle = 'rgba(30,24,20,0.55)';
    if (i % 2) {
      // 一个小罗盘星
      x.beginPath();
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * TAU;
        const r = k % 2 ? 9 : 22;
        x.lineTo(cx + Math.cos(a) * r, H * 0.49 + Math.sin(a) * r);
      }
      x.closePath();
      x.fill();
    } else {
      // 一道浪
      x.lineWidth = 6;
      x.strokeStyle = 'rgba(30,24,20,0.55)';
      x.beginPath();
      x.arc(cx - 12, H * 0.5, 14, Math.PI, 0);
      x.arc(cx + 16, H * 0.5, 14, Math.PI, 0, true);
      x.stroke();
    }
  }
  return texture(c, { repeat: true });
}

// 海面的法线贴图（几层正弦叠的小浪，平铺）。每一层在 u、v 上的频率都是整数，贴图四边首尾相接：
// 以前有非整数的频率，平铺的接缝在海面上连成一张斜格子（远处特别明显）
export function waveNormalTexture() {
  const S = 256;
  const [c, x] = canvas(S, S);
  const img = x.createImageData(S, S);
  // 很多个方向不同的小浪叠起来（频率都是整数，振幅 ∝ 1 / 频率），看起来是碎的水纹，没有一眼看得出的方向和格子
  const rnd = seeded(2024);
  const waves = [];
  for (let i = 0; i < 28; i++) {
    let a = 0;
    let b = 0;
    while (a === 0 && b === 0) {
      a = Math.round((rnd() - 0.5) * 18);
      b = Math.round((rnd() - 0.5) * 18);
    }
    waves.push([a, b, rnd() * TAU, 1 / Math.hypot(a, b)]);
  }
  const h = (u, v) => {
    let s = 0;
    for (const [a, b, ph, k] of waves) s += Math.sin((a * u + b * v) * TAU + ph) * k;
    return s * 2.2;
  };
  const e = 1 / S;
  for (let j = 0; j < S; j++) {
    for (let i = 0; i < S; i++) {
      const u = i / S;
      const v = j / S;
      const dx = (h(u + e, v) - h(u - e, v)) / (2 * e);
      const dy = (h(u, v + e) - h(u, v - e)) / (2 * e);
      let nx = -dx * 0.02;
      let ny = -dy * 0.02;
      const l = Math.hypot(nx, ny, 1);
      const k = (j * S + i) * 4;
      img.data[k] = ((nx / l) * 0.5 + 0.5) * 255;
      img.data[k + 1] = ((ny / l) * 0.5 + 0.5) * 255;
      img.data[k + 2] = ((1 / l) * 0.5 + 0.5) * 255;
      img.data[k + 3] = 255;
    }
  }
  x.putImageData(img, 0, 0);
  return texture(c, { repeat: true, srgb: false });
}

// 棕榈叶（带透明，一片羽状叶）
export function frondTexture() {
  const W = 128;
  const H = 512;
  const [c, x] = canvas(W, H);
  x.clearRect(0, 0, W, H);
  // 叶脉
  x.strokeStyle = '#3f6b1e';
  x.lineWidth = 6;
  x.beginPath();
  x.moveTo(W / 2, H);
  x.lineTo(W / 2, 0);
  x.stroke();
  // 两边一条条小叶
  for (let i = 0; i < 26; i++) {
    const y = H - 20 - i * 18.5;
    const len = (W / 2 - 4) * Math.sin(((i + 2) / 30) * Math.PI);
    for (const s of [-1, 1]) {
      const g = x.createLinearGradient(W / 2, y, W / 2 + s * len, y - 30);
      g.addColorStop(0, '#2f7a24');
      g.addColorStop(1, '#7fc23a');
      x.fillStyle = g;
      x.beginPath();
      x.moveTo(W / 2, y);
      x.quadraticCurveTo(W / 2 + s * len * 0.6, y - 4, W / 2 + s * len, y - 34);
      x.quadraticCurveTo(W / 2 + s * len * 0.5, y - 14, W / 2, y - 12);
      x.closePath();
      x.fill();
    }
  }
  const t = texture(c);
  return t;
}

// 船帆（显示屏的底布）：米黄色的帆布 + 补丁 + 缝线 + 一个罗盘星的徽记
export function sailTexture() {
  const W = 512;
  const H = 512;
  const [c, x] = canvas(W, H);
  const g = x.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#efe0bc');
  g.addColorStop(1, '#cdb88c');
  x.fillStyle = g;
  x.fillRect(0, 0, W, H);
  x.strokeStyle = 'rgba(110,80,40,0.35)';
  x.lineWidth = 2;
  for (let i = 1; i < 6; i++) {
    x.setLineDash([8, 6]);
    x.beginPath();
    x.moveTo((i * W) / 6, 0);
    x.lineTo((i * W) / 6, H);
    x.stroke();
  }
  x.setLineDash([]);
  // 补丁
  x.fillStyle = 'rgba(180,140,90,0.5)';
  x.fillRect(60, 380, 90, 70);
  x.fillStyle = 'rgba(200,170,120,0.6)';
  x.fillRect(380, 60, 70, 60);
  // 边上的绳子
  x.strokeStyle = '#7a5a2a';
  x.lineWidth = 14;
  x.strokeRect(7, 7, W - 14, H - 14);
  return texture(c);
}

// 招牌：木板上写「TREASURE ISLAND」和关号，绳子边框、两头两个罗盘星
export const SIGN_W = 1024;
export const SIGN_H = 256;
export function signTexture(cfg) {
  const W = SIGN_W;
  const H = SIGN_H;
  const [c, x] = canvas(W, H);
  const pl = plankTexture('dark', { boards: 3, nails: false }).image;
  x.drawImage(pl, 0, 0, W, H);
  x.strokeStyle = '#d8b35a';
  x.lineWidth = 10;
  x.strokeRect(14, 14, W - 28, H - 28);
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.font = `900 108px ${SERIF}`;
  x.lineJoin = 'round';
  x.lineWidth = 14;
  x.strokeStyle = 'rgba(30,12,2,0.9)';
  const title = (cfg.subtitle || 'TREASURE ISLAND').toUpperCase();
  // 字太宽就缩（两头还要留出罗盘星的位置）
  const tw = x.measureText(title).width;
  if (tw > W - 260) x.font = `900 ${Math.floor((108 * (W - 260)) / tw)}px ${SERIF}`;
  x.strokeText(title, W / 2, H * 0.43);
  const g = x.createLinearGradient(0, H * 0.2, 0, H * 0.65);
  g.addColorStop(0, '#fff1b0');
  g.addColorStop(0.5, '#ffc23a');
  g.addColorStop(1, '#d07a10');
  x.shadowColor = '#ff9a20';
  x.shadowBlur = 26;
  x.fillStyle = g;
  x.fillText(title, W / 2, H * 0.43);
  x.shadowBlur = 0;
  x.font = `800 44px ${SERIF}`;
  x.fillStyle = '#ffe7a8';
  x.fillText(`— LEVEL ${cfg.id} —`, W / 2, H * 0.8);
  for (const px of [86, W - 86]) {
    x.fillStyle = '#ffc23a';
    x.beginPath();
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * TAU - Math.PI / 2;
      const r = k % 2 ? 14 : k % 4 ? 30 : 50;
      x.lineTo(px + Math.cos(a) * r, H / 2 + Math.sin(a) * r);
    }
    x.closePath();
    x.fill();
  }
  return texture(c);
}

// 罗盘的方位圈（轮盘灯箱圈换成这个）：深蓝底 + 刻度 + N E S W + 一圈金色小星，沿方位角一周
export function compassRingTexture() {
  const W = 4096;
  const H = 128;
  const [c, x] = canvas(W, H);
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#0c2c4a');
  g.addColorStop(1, '#06182c');
  x.fillStyle = g;
  x.fillRect(0, 0, W, H);
  x.fillStyle = '#e8c56a';
  for (let i = 0; i < 360; i += 5) {
    const px = (i / 360) * W;
    const big = i % 45 === 0;
    x.fillRect(px - (big ? 3 : 1.5), 0, big ? 6 : 3, big ? H * 0.42 : i % 15 === 0 ? H * 0.28 : H * 0.16);
  }
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.font = `900 64px ${SERIF}`;
  const names = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'];
  for (let k = 0; k < 8; k++) {
    const px = (k / 8) * W;
    x.fillStyle = k % 2 ? '#bcd6ee' : '#ffd760';
    x.font = `900 ${k % 2 ? 40 : 66}px ${SERIF}`;
    x.fillText(names[k], px, H * 0.72);
    for (const o of [-1, 1]) {
      x.fillStyle = 'rgba(255,215,96,0.7)';
      x.beginPath();
      x.arc(px + o * W / 16, H * 0.7, 6, 0, TAU);
      x.fill();
    }
  }
  return texture(c);
}

// 海图（轮盘碗里那圈斜坡）：深蓝底 + 金色的恒向线 + 小浪纹，沿方位角一周平铺
export function chartTexture() {
  const W = 1024;
  const H = 128;
  const [c, x] = canvas(W, H);
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#123a5e');
  g.addColorStop(1, '#0a2440');
  x.fillStyle = g;
  x.fillRect(0, 0, W, H);
  x.strokeStyle = 'rgba(232,197,106,0.55)';
  x.lineWidth = 2;
  for (let i = 0; i < 16; i++) {
    x.beginPath();
    x.moveTo((i / 16) * W, 0);
    x.lineTo((i / 16) * W + 40, H);
    x.stroke();
  }
  x.strokeStyle = 'rgba(180,220,255,0.35)';
  for (let i = 0; i < 24; i++) {
    const px = ((i * 97) % W) + 10;
    const py = 20 + ((i * 53) % (H - 40));
    x.beginPath();
    x.arc(px, py, 7, Math.PI, 0);
    x.arc(px + 14, py, 7, Math.PI, 0, true);
    x.stroke();
  }
  return texture(c, { repeat: true });
}

// 沙子 / 礁石上的小亮片（藏宝箱旁边的金币堆用金色材质就够了，这里不用）
export function glintTexture() {
  const S = 64;
  const [c, x] = canvas(S, S);
  const g = x.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,230,1)');
  g.addColorStop(0.3, 'rgba(255,220,120,0.6)');
  g.addColorStop(1, 'rgba(255,200,80,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, S, S);
  return texture(c);
}

export { THREE };
