// 第六关的程序贴图（canvas 画，只画一次）：砂岩颗粒、木板、靶面、铁罐、仙人掌、气球上的奖品标签、招牌、天空。
// 都用固定种子，生成结果每次一样。
import * as THREE from 'three';

function rnd(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a * 1664525 + 1013904223) >>> 0;
    return a / 4294967296;
  };
}
function cv(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}
function tex(c, { repeat = null, srgb = true, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
  }
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}
const FONT = '"Rockwell","Georgia","Times New Roman",serif';
const FONT_CN = '"PingFang SC","Microsoft YaHei",sans-serif';

// 五角星路径
function starPath(g, cx, cy, r, inner = 0.45, n = 5) {
  g.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / n;
    const rr = i % 2 ? r * inner : r;
    g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  g.closePath();
}

// 砂岩的颗粒 + 横向的细层理（灰度，乘在顶点色上；能平铺）
let _rock = null;
export function rockGrainTexture() {
  if (_rock) return _rock;
  const S = 256;
  const [c, g] = cv(S, S);
  const r = rnd(61);
  g.fillStyle = '#d8d0c4';
  g.fillRect(0, 0, S, S);
  for (let i = 0; i < 2600; i++) {
    const k = 0.6 + r() * 0.5;
    g.fillStyle = `rgba(${200 * k},${185 * k},${170 * k},${0.25 + r() * 0.3})`;
    const x = r() * S;
    const y = r() * S;
    const s = 1 + r() * 3;
    g.fillRect(x, y, s, s);
    // 平铺：边上的点在对边再画一次
    if (x > S - 4) g.fillRect(x - S, y, s, s);
    if (y > S - 4) g.fillRect(x, y - S, s, s);
  }
  for (let j = 0; j < 14; j++) {
    const y = r() * S;
    g.strokeStyle = `rgba(${r() < 0.5 ? '255,240,220' : '90,60,40'},${0.12 + r() * 0.15})`;
    g.lineWidth = 1 + r() * 2.5;
    g.beginPath();
    for (let x = 0; x <= S; x += 8) g.lineTo(x, y + Math.sin((x / S) * Math.PI * 2 * 2 + j) * 3);
    g.stroke();
  }
  _rock = tex(c, { repeat: [1, 1] });
  return _rock;
}

// 木板（竖向的板条，能平铺）
const _wood = new Map();
export function woodTexture(tone = 'mid') {
  if (_wood.has(tone)) return _wood.get(tone);
  const S = 256;
  const [c, g] = cv(S, S);
  const r = rnd(tone === 'dark' ? 71 : tone === 'light' ? 73 : 77);
  const base = tone === 'dark' ? [92, 58, 34] : tone === 'light' ? [196, 150, 98] : [150, 98, 56];
  const n = 4;
  const w = S / n;
  for (let i = 0; i < n; i++) {
    const k = 0.82 + r() * 0.3;
    g.fillStyle = `rgb(${base[0] * k},${base[1] * k},${base[2] * k})`;
    g.fillRect(i * w, 0, w, S);
    for (let j = 0; j < 12; j++) {
      g.strokeStyle = `rgba(40,22,8,${0.12 + r() * 0.22})`;
      g.lineWidth = 0.8 + r() * 1.4;
      const x0 = i * w + 2 + r() * (w - 4);
      g.beginPath();
      g.moveTo(x0, 0);
      for (let y = 0; y <= S; y += 8) g.lineTo(x0 + Math.sin((y / S) * Math.PI * 4 + j) * 1.8, y);
      g.stroke();
    }
    // 木节
    if (r() < 0.7) {
      const kx = i * w + w * (0.3 + r() * 0.4);
      const ky = r() * S;
      g.strokeStyle = 'rgba(50,26,10,0.5)';
      g.lineWidth = 1.5;
      for (let q = 1; q < 4; q++) {
        g.beginPath();
        g.ellipse(kx, ky, q * 2.2, q * 4, 0, 0, 7);
        g.stroke();
      }
    }
    g.fillStyle = 'rgba(25,12,4,0.85)';
    g.fillRect(i * w, 0, 2, S);
  }
  const t = tex(c, { repeat: [1, 1] });
  _wood.set(tone, t);
  return t;
}

// 圆靶：红白靶心 + 一圈铆钉，背面是锈铁（一张贴图左右两半：u < 0.5 正面，u > 0.5 背面）
let _bull = null;
export function bullseyeTexture() {
  if (_bull) return _bull;
  const [c, g] = cv(512, 256);
  const cx = 128;
  const cy = 128;
  const rings = ['#f6efe2', '#d8202a', '#f6efe2', '#d8202a', '#f6efe2', '#d8202a'];
  for (let i = 0; i < rings.length; i++) {
    g.fillStyle = rings[i];
    g.beginPath();
    g.arc(cx, cy, 124 - i * 20, 0, 7);
    g.fill();
  }
  g.fillStyle = '#ffd040';
  g.beginPath();
  g.arc(cx, cy, 10, 0, 7);
  g.fill();
  g.fillStyle = '#5a5048';
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    g.beginPath();
    g.arc(cx + Math.cos(a) * 116, cy + Math.sin(a) * 116, 3, 0, 7);
    g.fill();
  }
  // 弹痕
  const r = rnd(9);
  for (let i = 0; i < 9; i++) {
    g.fillStyle = 'rgba(40,30,20,0.6)';
    g.beginPath();
    g.arc(cx + (r() - 0.5) * 180, cy + (r() - 0.5) * 180, 2 + r() * 3, 0, 7);
    g.fill();
  }
  // 背面：也画靶心（第二轮：镜头看到的是靶子背对炮台的那一面，要一眼认得出是靶子），带一点锈
  g.drawImage(c, 0, 0, 256, 256, 256, 0, 256, 256);
  for (let i = 0; i < 160; i++) {
    g.fillStyle = `rgba(${120 + r() * 60},${60 + r() * 30},${30},${0.22})`;
    g.fillRect(256 + r() * 256, r() * 256, 2 + r() * 5, 2 + r() * 5);
  }
  _bull = tex(c);
  return _bull;
}

// 淘金盘靶：铜色浅盘，盘底有金砂，正中画一个红色小靶心（两面一样；左右两半同圆靶的 UV 约定）
let _pan = null;
export function panTexture() {
  if (_pan) return _pan;
  const [c, g] = cv(512, 256);
  const r = rnd(13);
  const cx = 128;
  const cy = 128;
  const gr = g.createRadialGradient(cx - 30, cy - 30, 10, cx, cy, 128);
  gr.addColorStop(0, '#e0a868');
  gr.addColorStop(0.6, '#b87038');
  gr.addColorStop(0.86, '#7a4220');
  gr.addColorStop(1, '#4a2410');
  g.fillStyle = gr;
  g.beginPath();
  g.arc(cx, cy, 128, 0, 7);
  g.fill();
  // 盘沿一圈亮边
  g.strokeStyle = '#f0c080';
  g.lineWidth = 6;
  g.beginPath();
  g.arc(cx, cy, 118, 0, 7);
  g.stroke();
  // 金砂
  for (let i = 0; i < 260; i++) {
    const a = r() * Math.PI * 2;
    const d = Math.sqrt(r()) * 96;
    g.fillStyle = r() < 0.6 ? '#ffd84a' : '#fff0a0';
    g.beginPath();
    g.arc(cx + Math.cos(a) * d, cy + Math.sin(a) * d, 1 + r() * 3.2, 0, 7);
    g.fill();
  }
  // 正中的红靶心
  for (const [rr, col] of [[44, '#f6efe2'], [34, '#d8202a'], [22, '#f6efe2'], [12, '#d8202a']]) {
    g.fillStyle = col;
    g.beginPath();
    g.arc(cx, cy, rr, 0, 7);
    g.fill();
  }
  g.drawImage(c, 0, 0, 256, 256, 256, 0, 256, 256);
  _pan = tex(c);
  return _pan;
}

// 铁罐的标签（绕一圈）
let _can = null;
export function canTexture() {
  if (_can) return _can;
  const [c, g] = cv(512, 128);
  g.fillStyle = '#c8ccd0';
  g.fillRect(0, 0, 512, 128);
  g.fillStyle = '#c0282c';
  g.fillRect(0, 22, 512, 84);
  g.fillStyle = '#f4d860';
  g.fillRect(0, 26, 512, 6);
  g.fillRect(0, 96, 512, 6);
  g.font = `900 46px ${FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#fff4d0';
  for (const x of [128, 384]) g.fillText('BEANS', x, 66);
  const r = rnd(5);
  for (let i = 0; i < 300; i++) {
    g.fillStyle = `rgba(120,70,30,${0.15 + r() * 0.2})`;
    g.fillRect(r() * 512, r() * 128, 2 + r() * 5, 1 + r() * 3);
  }
  _can = tex(c);
  return _can;
}

// 仙人掌剪影靶（正面：绿色带竖纹 + 白边；透明底）
let _cac = null;
export function cactusTexture() {
  if (_cac) return _cac;
  const [c, g] = cv(256, 256);
  g.fillStyle = '#3f8a3a';
  g.fillRect(0, 0, 256, 256);
  for (let x = 0; x < 256; x += 10) {
    g.fillStyle = x % 20 ? 'rgba(20,60,20,0.35)' : 'rgba(160,220,120,0.2)';
    g.fillRect(x, 0, 4, 256);
  }
  g.strokeStyle = '#f4ecd0';
  g.lineWidth = 10;
  g.strokeRect(5, 5, 246, 246);
  g.fillStyle = '#d8202a';
  g.beginPath();
  g.arc(128, 100, 26, 0, 7);
  g.fill();
  g.fillStyle = '#f6efe2';
  g.beginPath();
  g.arc(128, 100, 14, 0, 7);
  g.fill();
  _cac = tex(c);
  return _cac;
}

// 气球上的奖品标签图集：上下两排（0 = 普通表、1 = 超级表），每排 n 格。每格：圆形白底 + 顶上一个小图标 + 大字（一两行）。
// 美术轮：格子 128 → 256px、字从 22 ~ 30px 放大到占格子的一半高（气球上读得清），字带白描边；气球在画面里一直是正的（view.js）
export function balloonAtlas(normal, superT) {
  const n = Math.max(normal.length, superT.length);
  const CW = 256;
  const [c, g] = cv(CW * n, CW * 2);
  g.clearRect(0, 0, c.width, c.height);
  const draw = (seg, i, row) => {
    const x0 = i * CW;
    const y0 = row * CW;
    const cx = x0 + CW / 2;
    if (!seg) return;
    const sup = row === 1;
    // 圆形白底 + 描边
    g.fillStyle = sup ? 'rgba(255,248,220,0.96)' : 'rgba(255,255,255,0.94)';
    g.beginPath();
    g.arc(cx, y0 + 128, 122, 0, 7);
    g.fill();
    g.lineWidth = 8;
    g.strokeStyle = sup ? '#b8860b' : '#3a2412';
    g.stroke();
    const icon = seg.icon || 'coin';
    const ink = sup ? '#6a3a00' : '#2a1206';
    const iy = y0 + 40; // 小图标的中心
    if (seg.reward && seg.reward.super) {
      g.fillStyle = '#ffb800';
      starPath(g, cx, iy + 4, 30);
      g.fill();
      g.lineWidth = 4;
      g.strokeStyle = '#7a4a00';
      g.stroke();
    } else if (icon.startsWith('ball')) {
      const col = icon === 'ballRed' ? '#e8182c' : icon === 'ballBlue' ? '#1c6cf0' : '#ffb81c';
      const gr = g.createRadialGradient(cx - 7, iy - 6, 2, cx, iy, 24);
      gr.addColorStop(0, '#ffffff');
      gr.addColorStop(0.3, col);
      gr.addColorStop(1, '#000000');
      g.fillStyle = gr;
      g.beginPath();
      g.arc(cx, iy, 22, 0, 7);
      g.fill();
    } else if (icon === 'crown') {
      g.fillStyle = '#ffc020';
      g.beginPath();
      g.moveTo(cx - 30, iy + 16);
      g.lineTo(cx - 30, iy - 12);
      g.lineTo(cx - 15, iy + 2);
      g.lineTo(cx, iy - 20);
      g.lineTo(cx + 15, iy + 2);
      g.lineTo(cx + 30, iy - 12);
      g.lineTo(cx + 30, iy + 16);
      g.closePath();
      g.fill();
    } else {
      // 金币（一枚或一摞）
      const k = icon === 'coins' ? 3 : 1;
      for (let q = 0; q < k; q++) {
        g.fillStyle = '#f0b020';
        g.beginPath();
        g.ellipse(cx + (q - (k - 1) / 2) * 20, iy + q * -2, 17, 17, 0, 0, 7);
        g.fill();
        g.strokeStyle = '#8a5a00';
        g.lineWidth = 3;
        g.stroke();
      }
    }
    // 文字（大字 + 白描边）
    const text = (seg.text || '').split('\n');
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    const line = (t, y, px) => {
      g.font = `900 ${px}px ${FONT_CN}`;
      g.lineWidth = px * 0.16;
      g.strokeStyle = '#ffffff';
      g.strokeText(t, cx, y);
      g.fillStyle = ink;
      g.fillText(t, cx, y);
    };
    if (text.length > 1) {
      line(text[0], y0 + 120, 64);
      line(text[1], y0 + 186, 64);
    } else {
      const px = text[0].length > 3 ? 54 : text[0].length > 2 ? 64 : 78;
      line(text[0], y0 + 148, px);
    }
  };
  normal.forEach((s, i) => draw(s, i, 0));
  superT.forEach((s, i) => draw(s, i, 1));
  const t = tex(c);
  t.anisotropy = 8;
  return { texture: t, n };
}

// 气球的颜色：每格一种鲜艳的颜色（普通表按奖品的类别配，超级表全是金色系）
const BALLOON_COLORS = [0xff3a4a, 0x2ab8ff, 0xffd23a, 0x6cff5a, 0xff6af0, 0xff8a1a, 0x8a5aff, 0x1affd0, 0xff3a8a, 0x3a6aff, 0xffb02a, 0x5affa0];
export function balloonColor(i, seg, sup) {
  if (sup) return seg && seg.jackpot ? 0xfff0a0 : [0xffc020, 0xffb000, 0xffd860][i % 3];
  if (seg && seg.reward && seg.reward.super) return 0xffd23a;
  if (seg && seg.reward && seg.reward.ball === 'red') return 0xff2a3a;
  if (seg && seg.reward && seg.reward.ball === 'blue') return 0x2a7aff;
  if (seg && seg.reward && seg.reward.ball === 'gold') return 0xffb81c;
  return BALLOON_COLORS[i % BALLOON_COLORS.length];
}

// 招牌（木板底 + 霓虹字）：lines = ['GOLD RUSH CANYON', 'LEVEL 6']
export function signTexture(lines, { w = 1024, h = 320, color = '#ffe8b0', glow = '#ff9a2a', wood = true } = {}) {
  const [c, g] = cv(w, h);
  g.clearRect(0, 0, w, h);
  if (wood) {
    const r = rnd(33);
    const n = 4;
    for (let i = 0; i < n; i++) {
      const k = 0.8 + r() * 0.25;
      g.fillStyle = `rgb(${110 * k},${66 * k},${34 * k})`;
      g.fillRect(0, (i * h) / n, w, h / n);
      g.fillStyle = 'rgba(20,10,4,0.8)';
      g.fillRect(0, ((i + 1) * h) / n - 4, w, 4);
      for (let j = 0; j < 10; j++) {
        g.strokeStyle = `rgba(40,20,6,${0.15 + r() * 0.2})`;
        g.lineWidth = 1.5;
        const y = (i * h) / n + 6 + r() * (h / n - 12);
        g.beginPath();
        g.moveTo(0, y);
        for (let x = 0; x <= w; x += 40) g.lineTo(x, y + Math.sin(x * 0.01 + j) * 3);
        g.stroke();
      }
    }
    g.strokeStyle = '#2a1406';
    g.lineWidth = 14;
    g.strokeRect(7, 7, w - 14, h - 14);
    g.strokeStyle = glow;
    g.lineWidth = 4;
    g.strokeRect(20, 20, w - 40, h - 40);
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const sizes = lines.length > 1 ? [h * 0.36, h * 0.2] : [h * 0.5];
  const ys = lines.length > 1 ? [h * 0.4, h * 0.76] : [h * 0.52];
  lines.forEach((t, i) => {
    g.font = `900 ${sizes[i]}px ${FONT}`;
    g.lineJoin = 'round';
    g.lineWidth = sizes[i] * 0.14;
    g.strokeStyle = '#2a0e00';
    g.strokeText(t, w / 2, ys[i]);
    g.shadowColor = glow;
    g.shadowBlur = 26;
    g.fillStyle = i === 0 ? color : glow;
    g.fillText(t, w / 2, ys[i]);
    g.shadowBlur = 0;
  });
  const t = tex(c);
  return { texture: t, aspect: w / h };
}

// 黄昏的天空（竖向渐变：头顶深紫蓝 → 地平线橙红），配星星
export function skyTexture() {
  const [c, g] = cv(16, 512);
  const gr = g.createLinearGradient(0, 0, 0, 512);
  gr.addColorStop(0, '#0c0a24');
  gr.addColorStop(0.35, '#2a1a4a');
  gr.addColorStop(0.62, '#7a3a5a');
  gr.addColorStop(0.8, '#e0703a');
  gr.addColorStop(0.9, '#ffb060');
  gr.addColorStop(1, '#ffd890');
  g.fillStyle = gr;
  g.fillRect(0, 0, 16, 512);
  return tex(c, { aniso: 1 });
}

// 圆点精灵（灯泡、星星、火花）
let _dot = null;
export function dotSprite() {
  if (_dot) return _dot;
  const [c, g] = cv(64, 64);
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.45, 'rgba(255,255,255,0.95)');
  gr.addColorStop(0.62, 'rgba(255,255,255,0.4)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  _dot = tex(c, { aniso: 1 });
  return _dot;
}

// 软烟团（火车的烟、沙尘）
let _puff = null;
export function puffSprite() {
  if (_puff) return _puff;
  const [c, g] = cv(64, 64);
  const r = rnd(3);
  for (let i = 0; i < 9; i++) {
    const x = 20 + r() * 24;
    const y = 20 + r() * 24;
    const gr = g.createRadialGradient(x, y, 0, x, y, 18 + r() * 8);
    gr.addColorStop(0, 'rgba(255,255,255,0.35)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
  }
  _puff = tex(c, { aniso: 1 });
  return _puff;
}

// 风向袋：红白相间的条纹
let _sock = null;
export function sockTexture() {
  if (_sock) return _sock;
  const [c, g] = cv(256, 32);
  for (let i = 0; i < 5; i++) {
    g.fillStyle = i % 2 ? '#f4f0e8' : '#ff4a1a';
    g.fillRect((i * 256) / 5, 0, 256 / 5 + 1, 32);
  }
  _sock = tex(c, { aniso: 2 });
  return _sock;
}

// 「BANK」「SALOON」之类的店招（深色木板 + 金字）
export function shopSign(text, { w = 512, h = 128, ink = '#ffd87a', bg = '#2a1608' } = {}) {
  const [c, g] = cv(w, h);
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = ink;
  g.lineWidth = 5;
  g.strokeRect(10, 10, w - 20, h - 20);
  g.font = `900 ${h * 0.55}px ${FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = ink;
  g.shadowColor = '#ff9a2a';
  g.shadowBlur = 10;
  g.fillText(text, w / 2, h * 0.54);
  return tex(c);
}

// 打靶的计分灯牌：「SHOOTING GALLERY」字样（灯由点精灵画）
// 灯座的横坐标（贴图像素，0 ~ 512）：n 盏均匀排在 81 ~ 431 之间（画面上的灯按同一个式子摆）
export const galleryLampU = (i, n) => 81 + (i * 350) / Math.max(1, n - 1);
export function galleryTexture(n = 6) {
  const [c, g] = cv(512, 160);
  g.fillStyle = '#3a1e0c';
  g.fillRect(0, 0, 512, 160);
  g.strokeStyle = '#ffc860';
  g.lineWidth = 5;
  g.strokeRect(8, 8, 496, 144);
  g.font = `900 46px ${FONT}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#ffe0a0';
  g.shadowColor = '#ff9a2a';
  g.shadowBlur = 12;
  g.fillText('SHOOTING GALLERY', 256, 52);
  g.shadowBlur = 0;
  // 灯座（深色圆）
  for (let i = 0; i < n; i++) {
    g.fillStyle = '#140a04';
    g.beginPath();
    g.arc(galleryLampU(i, n), 112, 22, 0, 7);
    g.fill();
  }
  return tex(c);
}
