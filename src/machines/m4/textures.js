// 第四关的程序贴图（全部用 canvas 画，只画一次）。配色走「游戏厅」那一路：紫、品红、青、橙、金，到处是星星和灯。
// 画面上的字和图案都是自己编的，没有用任何现成的商标、角色。
import * as THREE from 'three';

const TAU = Math.PI * 2;
export const FONT_CJK = '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", "Helvetica Neue", sans-serif';
export const FONT_EN = '"Arial Black", "Helvetica Neue", Impact, sans-serif';

export const C_RED = '#d2202a';
export const C_BLACK = '#15161c';
export const C_GREEN = '#0d9a4a';

export function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

export function texture(c, { repeat = false, srgb = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function seeded(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function star(x, cx, cy, r, inner = 0.45, points = 5, rot = -Math.PI / 2) {
  x.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const a = rot + (i / (points * 2)) * TAU;
    const rr = i % 2 ? r * inner : r;
    x.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  x.closePath();
}

function diamond(x, cx, cy, w, h) {
  x.beginPath();
  x.moveTo(cx, cy - h);
  x.lineTo(cx + w, cy);
  x.lineTo(cx, cy + h);
  x.lineTo(cx - w, cy);
  x.closePath();
}

// 带描边和辉光的粗体字
export function glowText(x, text, px, py, size, fill, glow, { font = FONT_CJK, maxW = Infinity, stroke = 'rgba(0,0,0,0.8)', align = 'center' } = {}) {
  x.save();
  x.textAlign = align;
  x.textBaseline = 'middle';
  x.font = `900 ${size}px ${font}`;
  const tw = x.measureText(text).width;
  if (tw > maxW) x.font = `900 ${Math.floor((size * maxW) / tw)}px ${font}`;
  x.lineJoin = 'round';
  x.lineWidth = Math.max(4, size * 0.16);
  x.strokeStyle = stroke;
  x.strokeText(text, px, py);
  if (glow) {
    x.shadowColor = glow;
    x.shadowBlur = size * 0.4;
  }
  x.fillStyle = fill;
  x.fillText(text, px, py);
  x.restore();
}

// ---------- 背景板：以轮盘为中心的放射条纹 ----------
// spec: { u0, u1, y0, y1（板子的范围）, cu, cy（放射中心 = 轮盘背后那一点）, ru, ry（光环的椭圆半径） }
// 贴图铺满 u0..u1 × y0..y1，返回 { map, toUV(u, y) }
export function boardTexture(spec) {
  const W = 1536;
  const H = Math.round((W * (spec.y1 - spec.y0)) / (spec.u1 - spec.u0));
  const [c, x] = canvas(W, H);
  const k = W / (spec.u1 - spec.u0);
  const px = (u) => (u - spec.u0) * k;
  const py = (y) => (spec.y1 - y) * k;
  const cx = px(spec.cu);
  const cy = py(spec.cy);
  const rnd = seeded(7);

  const g = x.createRadialGradient(cx, cy, 40, cx, cy, W * 0.72);
  g.addColorStop(0, '#7a1fb8');
  g.addColorStop(0.35, '#4a1490');
  g.addColorStop(0.7, '#2a0c62');
  g.addColorStop(1, '#14063a');
  x.fillStyle = g;
  x.fillRect(0, 0, W, H);

  // 放射条纹：三种颜色轮着来
  const rays = 36;
  const cols = ['rgba(255, 63, 180, 0.34)', 'rgba(53, 230, 255, 0.22)', 'rgba(255, 170, 40, 0.3)'];
  for (let i = 0; i < rays; i++) {
    const a0 = (i / rays) * TAU;
    const a1 = ((i + 0.5) / rays) * TAU;
    x.fillStyle = cols[i % 3];
    x.beginPath();
    x.moveTo(cx, cy);
    x.lineTo(cx + Math.cos(a0) * W * 1.4, cy + Math.sin(a0) * W * 1.4);
    x.lineTo(cx + Math.cos(a1) * W * 1.4, cy + Math.sin(a1) * W * 1.4);
    x.closePath();
    x.fill();
  }

  // 轮盘背后的光环：几圈同心的椭圆色带（画面上被轮盘挡住大半，只露出外面一圈）
  const ring = (s, w, color) => {
    x.strokeStyle = color;
    x.lineWidth = w;
    x.beginPath();
    x.ellipse(cx, cy, spec.ru * k * s, spec.ry * k * s, 0, 0, TAU);
    x.stroke();
  };
  ring(0.985, 34, '#ffd24a');
  ring(0.93, 26, '#ff3fb4');
  ring(0.885, 16, '#35e6ff');
  ring(1.045, 8, 'rgba(255,255,255,0.75)');
  // 光环上一圈菱形
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * TAU;
    x.fillStyle = i % 2 ? '#7a1fb8' : '#ff8a1e';
    diamond(x, cx + Math.cos(a) * spec.ru * k * 0.985, cy + Math.sin(a) * spec.ry * k * 0.985, 9, 13);
    x.fill();
  }

  // 满天星 + 小圆点
  for (let i = 0; i < 150; i++) {
    const sx = rnd() * W;
    const sy = rnd() * H;
    const r = 3 + rnd() * 11;
    x.fillStyle = ['#ffe27a', '#ffffff', '#7fe8ff', '#ff9ad8'][Math.floor(rnd() * 4)];
    x.globalAlpha = 0.35 + rnd() * 0.6;
    if (rnd() < 0.6) star(x, sx, sy, r, 0.42, rnd() < 0.5 ? 4 : 5, rnd() * TAU);
    else {
      x.beginPath();
      x.arc(sx, sy, r * 0.4, 0, TAU);
    }
    x.fill();
  }
  x.globalAlpha = 1;

  // 下半截：一排菱形格的裙边（大部分被推币机挡住，露出来的地方不至于空着）
  const skirtY = py(spec.y0 + 3.2);
  const sg = x.createLinearGradient(0, skirtY, 0, H);
  sg.addColorStop(0, 'rgba(10, 4, 36, 0)');
  sg.addColorStop(1, 'rgba(10, 4, 36, 0.85)');
  x.fillStyle = sg;
  x.fillRect(0, skirtY, W, H - skirtY);
  const dw = 46;
  for (let i = 0; i * dw < W + dw; i++) {
    x.fillStyle = ['#ff3fb4', '#ffc23a', '#35e6ff'][i % 3];
    x.globalAlpha = 0.55;
    diamond(x, i * dw, H - 70, dw * 0.42, 52);
    x.fill();
  }
  x.globalAlpha = 1;

  // 压暗四角
  const vg = x.createRadialGradient(cx, cy, W * 0.3, cx, cy, W * 0.85);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.5)');
  x.fillStyle = vg;
  x.fillRect(0, 0, W, H);

  return { map: texture(c), toUV: (u, y) => [(u - spec.u0) / (spec.u1 - spec.u0), (y - spec.y0) / (spec.y1 - spec.y0)] };
}

// ---------- 地台：深色的菱形格地毯（重复平铺） ----------
export function floorTexture() {
  const S = 256;
  const [c, x] = canvas(S, S);
  x.fillStyle = '#0d0620';
  x.fillRect(0, 0, S, S);
  // 斜着的菱形格：两种深浅
  for (let i = -1; i <= 2; i++) {
    for (let j = -1; j <= 2; j++) {
      const cx = i * (S / 2) + ((j & 1) ? S / 4 : 0);
      const cy = j * (S / 4);
      x.fillStyle = (i + j) & 1 ? '#170a38' : '#11072a';
      diamond(x, cx, cy, S / 4 - 3, S / 4 - 3);
      x.fill();
    }
  }
  x.strokeStyle = 'rgba(190, 120, 255, 0.28)';
  x.lineWidth = 2;
  for (let i = -2; i <= 4; i++) {
    x.beginPath();
    x.moveTo(i * (S / 2), 0);
    x.lineTo(i * (S / 2) + S, S);
    x.moveTo(i * (S / 2) + S, 0);
    x.lineTo(i * (S / 2), S);
    x.stroke();
  }
  x.fillStyle = 'rgba(255, 194, 58, 0.55)';
  for (const [px, py] of [[0, 0], [S / 2, 0], [S, 0], [S / 4, S / 2], [(S * 3) / 4, S / 2], [0, S], [S / 2, S], [S, S]]) {
    x.beginPath();
    x.arc(px, py, 4, 0, TAU);
    x.fill();
  }
  return texture(c, { repeat: true });
}

// ---------- 面板花纹（重复平铺，贴在盒子上；一个贴图单位 = 世界里的 tile） ----------
// kind: 'check' 紫 / 品红的菱形格；'stripe' 红白斜条；'chevron' 青 / 深蓝的人字纹
export function panelTexture(kind) {
  const S = 128;
  const [c, x] = canvas(S, S);
  if (kind === 'check') {
    x.fillStyle = '#35128a';
    x.fillRect(0, 0, S, S);
    x.fillStyle = '#5a1fc0';
    diamond(x, S / 2, S / 2, S / 2, S / 2);
    x.fill();
    x.fillStyle = '#ffd24a';
    for (const [px, py] of [[0, 0], [S, 0], [0, S], [S, S], [S / 2, S / 2]]) {
      star(x, px, py, 10, 0.45, 4, 0);
      x.fill();
    }
    x.strokeStyle = 'rgba(255, 110, 210, 0.7)';
    x.lineWidth = 3;
    diamond(x, S / 2, S / 2, S / 2 - 8, S / 2 - 8);
    x.stroke();
  } else if (kind === 'stripe') {
    x.fillStyle = '#f4f0e6';
    x.fillRect(0, 0, S, S);
    x.fillStyle = '#e0203a';
    for (let i = -2; i < 4; i++) {
      x.beginPath();
      x.moveTo(i * 64, S);
      x.lineTo(i * 64 + 32, S);
      x.lineTo(i * 64 + 32 + S, 0);
      x.lineTo(i * 64 + S, 0);
      x.closePath();
      x.fill();
    }
  } else {
    x.fillStyle = '#0b3f78';
    x.fillRect(0, 0, S, S);
    x.strokeStyle = '#19d0c8';
    x.lineWidth = 16;
    for (let j = -1; j < 4; j++) {
      x.beginPath();
      x.moveTo(-10, j * 48 + 40);
      x.lineTo(S / 2, j * 48);
      x.lineTo(S + 10, j * 48 + 40);
      x.stroke();
    }
    x.strokeStyle = 'rgba(255, 226, 122, 0.9)';
    x.lineWidth = 3;
    for (let j = -1; j < 4; j++) {
      x.beginPath();
      x.moveTo(-10, j * 48 + 53);
      x.lineTo(S / 2, j * 48 + 13);
      x.lineTo(S + 10, j * 48 + 53);
      x.stroke();
    }
  }
  return texture(c, { repeat: true });
}

// ---------- 轮盘：一圈 37 格的贴图（给 LatheGeometry 用：u 沿圆周，v 沿剖面从里到外） ----------
// three 的 LatheGeometry 里 phi 处的点是 (r·sin φ, r·cos φ)，所以盘上方位角 a（从 +x 往 +z 量）对应 u = (π/2 − a) / 2π
export function pocketRingTexture(segs, { w = 4096, h = 256, numbers = true, font = 120, numY = 0.5 } = {}) {
  const [c, x] = canvas(w, h);
  const n = segs.length;
  const cw = w / n;
  for (let k = 0; k < n; k++) {
    const s = segs[k];
    let u = (0.25 - k / n) % 1;
    if (u < 0) u += 1;
    for (const off of [-w, 0, w]) {
      const cx = u * w + off;
      if (cx < -cw || cx > w + cw) continue;
      const base = s.color === 'red' ? C_RED : s.color === 'green' ? C_GREEN : C_BLACK;
      const g = x.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, base);
      g.addColorStop(1, s.color === 'red' ? '#f0364a' : s.color === 'green' ? '#1fc868' : '#2b2d3a');
      x.fillStyle = g;
      x.fillRect(cx - cw / 2, 0, cw + 1, h);
      // 格子之间的金线
      x.fillStyle = '#f0c868';
      x.fillRect(cx - cw / 2, 0, 3, h);
      if (numbers) {
        x.save();
        x.translate(cx, h * (1 - numY));
        x.scale(-1, 1); // 贴图在 lathe 上是镜像的，字要反着写
        x.fillStyle = '#fff6dc';
        x.font = `bold ${font}px "Helvetica Neue", Arial, sans-serif`;
        x.textAlign = 'center';
        x.textBaseline = 'middle';
        const txt = String(s.num);
        const sc = Math.min(1, (cw * 0.92) / x.measureText(txt).width);
        x.scale(sc, 1);
        x.fillText(txt, 0, 0);
        x.restore();
      }
    }
  }
  return texture(c);
}

// 轮盘外面那一圈灯箱：一段一段的彩色亚克力片（u 沿圆周），灯泡另外用实体小球
export function lightRingTexture(panels = 18) {
  const W = 2048;
  const H = 96;
  const [c, x] = canvas(W, H);
  const cols = ['#ff5ec4', '#ffe6f6', '#35e6ff', '#ffe6f6', '#ffb02e', '#ffe6f6'];
  const pw = W / panels;
  for (let i = 0; i < panels; i++) {
    const g = x.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, cols[i % cols.length]);
    g.addColorStop(0.5, '#ffffff');
    g.addColorStop(1, cols[i % cols.length]);
    x.fillStyle = g;
    x.fillRect(i * pw, 0, pw, H);
    // 片上的细格栅
    x.fillStyle = 'rgba(90, 20, 110, 0.22)';
    for (let k = 0; k < 6; k++) x.fillRect(i * pw + 14 + k * ((pw - 28) / 6), 8, 5, H - 16);
    // 片和片之间的金属压条
    x.fillStyle = '#6a5a8a';
    x.fillRect(i * pw - 5, 0, 10, H);
    x.fillStyle = '#e8e2f4';
    x.fillRect(i * pw - 2, 0, 4, H);
  }
  return texture(c, { repeat: true });
}

// 轮盘斜坡（apron）：深红色的漆面 + 放射的细金线（u 沿圆周）
export function apronTexture() {
  const W = 1024;
  const H = 64;
  const [c, x] = canvas(W, H);
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#8a1026');
  g.addColorStop(1, '#4a0614');
  x.fillStyle = g;
  x.fillRect(0, 0, W, H);
  for (let i = 0; i < 72; i++) {
    x.fillStyle = i % 2 ? 'rgba(255, 210, 110, 0.5)' : 'rgba(0, 0, 0, 0.25)';
    x.fillRect((i / 72) * W, 0, i % 2 ? 2 : 6, H);
  }
  return texture(c, { repeat: true });
}

// ---------- 招牌 ----------
export function titleSignTexture(cfg) {
  const W = 1024;
  const H = 600;
  const [c, x] = canvas(W, H);
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#2a0a5a');
  g.addColorStop(0.55, '#5a1090');
  g.addColorStop(1, '#1a063c');
  x.fillStyle = g;
  x.fillRect(0, 0, W, H);
  // 斜条光带
  x.save();
  x.rotate(-0.35);
  for (let i = -4; i < 14; i += 2) {
    x.fillStyle = 'rgba(255, 63, 180, 0.16)';
    x.fillRect(-300, i * 70, 1800, 70);
  }
  x.restore();
  const rnd = seeded(19);
  for (let i = 0; i < 46; i++) {
    x.fillStyle = `rgba(255, ${200 + rnd() * 55}, ${120 + rnd() * 120}, ${0.3 + rnd() * 0.6})`;
    star(x, rnd() * W, rnd() * H, 4 + rnd() * 10, 0.4, 4, rnd() * TAU);
    x.fill();
  }
  // 内框
  x.lineWidth = 10;
  x.strokeStyle = '#ffd24a';
  x.beginPath();
  x.roundRect(22, 22, W - 44, H - 44, 36);
  x.stroke();
  x.lineWidth = 4;
  x.strokeStyle = '#35e6ff';
  x.beginPath();
  x.roundRect(40, 40, W - 80, H - 80, 26);
  x.stroke();

  glowText(x, `第 ${cfg.id} 关`, W / 2, 112, 64, '#7fe8ff', '#35e6ff');
  // 大标题：金色渐变字
  x.save();
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.font = `900 168px ${FONT_CJK}`;
  x.lineJoin = 'round';
  x.lineWidth = 26;
  x.strokeStyle = '#3a0a00';
  x.strokeText(cfg.name, W / 2, 268);
  x.lineWidth = 10;
  x.strokeStyle = '#ff3fb4';
  x.strokeText(cfg.name, W / 2, 268);
  const tg = x.createLinearGradient(0, 190, 0, 350);
  tg.addColorStop(0, '#fff8c8');
  tg.addColorStop(0.5, '#ffd24a');
  tg.addColorStop(1, '#ff8a1e');
  x.fillStyle = tg;
  x.shadowColor = '#ffb02e';
  x.shadowBlur = 30;
  x.fillText(cfg.name, W / 2, 268);
  x.restore();
  glowText(x, cfg.subtitle || '', W / 2, 400, 50, '#ffe9b0', '#ff3fb4', { font: FONT_EN, maxW: W - 140 });
  // 底下一行：三个彩色的圆点 + 说明
  const ly = 500;
  const dot = (px, color, hi) => {
    const dg = x.createRadialGradient(px - 9, ly - 9, 3, px, ly, 30);
    dg.addColorStop(0, hi);
    dg.addColorStop(1, color);
    x.fillStyle = dg;
    x.beginPath();
    x.arc(px, ly, 30, 0, TAU);
    x.fill();
    x.lineWidth = 4;
    x.strokeStyle = 'rgba(255,255,255,0.8)';
    x.stroke();
  };
  dot(150, '#c0101e', '#ff9aa0');
  glowText(x, '红格送红球', 300, ly, 44, '#ffd0d0', null, { maxW: 220 });
  dot(470, '#0a0a10', '#8a90a4');
  glowText(x, '黑格送黑球', 620, ly, 44, '#e6eaf4', null, { maxW: 220 });
  dot(790, '#0a8a40', '#9affc0');
  glowText(x, '0 超级', 905, ly, 44, '#b8ffd0', null, { maxW: 150 });
  return texture(c);
}

// ---------- 黑球：亮面黑 + 一圈发亮的条纹（贴在核心的小球网格上） ----------
// 返回 { map, emissiveMap }：赤道上一条宽的亮带，两边各一条细线；球一滚，条纹跟着翻，在金色币堆里一眼能认出来
export function blackBallTextures() {
  const W = 256;
  const H = 128;
  const make = (bg, band, line) => {
    const [c, x] = canvas(W, H);
    x.fillStyle = bg;
    x.fillRect(0, 0, W, H);
    x.fillStyle = band;
    x.fillRect(0, H * 0.5 - 13, W, 26);
    x.fillStyle = line;
    x.fillRect(0, H * 0.5 - 27, W, 5);
    x.fillRect(0, H * 0.5 + 22, W, 5);
    // 亮带上一排黑菱形，滚起来更明显
    x.fillStyle = bg;
    for (let i = 0; i < 8; i++) {
      diamond(x, (i + 0.5) * (W / 8), H / 2, 9, 9);
      x.fill();
    }
    return texture(c);
  };
  return {
    map: make('#0a0a10', '#f4f8ff', '#ffc94a'),
    emissiveMap: make('#05050a', '#9ad8ff', '#a06a10'),
  };
}

// ---------- 显示屏（m4/display.js）用的几张底图 ----------

function screenBase(x, W, H, top, mid, bottom, ray) {
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, top);
  g.addColorStop(0.5, mid);
  g.addColorStop(1, bottom);
  x.fillStyle = g;
  x.fillRect(0, 0, W, H);
  x.save();
  x.translate(W / 2, H / 2);
  for (let i = 0; i < 24; i += 2) {
    x.fillStyle = ray;
    x.beginPath();
    x.moveTo(0, 0);
    x.lineTo(Math.cos((i / 24) * TAU) * 1200, Math.sin((i / 24) * TAU) * 1200);
    x.lineTo(Math.cos(((i + 1) / 24) * TAU) * 1200, Math.sin(((i + 1) / 24) * TAU) * 1200);
    x.closePath();
    x.fill();
  }
  x.restore();
}

function screenVignette(x, W, H) {
  const vg = x.createRadialGradient(W / 2, H / 2, H * 0.4, W / 2, H / 2, W * 0.62);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.55)');
  x.fillStyle = vg;
  x.fillRect(0, 0, W, H);
}

function ballDot(x, px, py, r, color, hi) {
  const dg = x.createRadialGradient(px - r * 0.3, py - r * 0.3, r * 0.1, px, py, r);
  dg.addColorStop(0, hi);
  dg.addColorStop(1, color);
  x.fillStyle = dg;
  x.beginPath();
  x.arc(px, py, r, 0, TAU);
  x.fill();
  x.lineWidth = 3;
  x.strokeStyle = 'rgba(255,255,255,0.75)';
  x.stroke();
}

export const SCREEN_W = 1024;
export const SCREEN_H = 592;

// 平时：奖励说明
export function idleScreenTexture(wheelCfg) {
  const W = SCREEN_W;
  const H = SCREEN_H;
  const [c, x] = canvas(W, H);
  screenBase(x, W, H, '#1a0a4a', '#0e0630', '#1c0a3c', 'rgba(120, 80, 255, 0.10)');
  glowText(x, '轮盘奖励', W / 2, 62, 62, '#fff2c8', '#ffb02e');
  const row = (y, draw, text, color, glow) => {
    x.fillStyle = 'rgba(255,255,255,0.07)';
    x.beginPath();
    x.roundRect(60, y - 52, W - 120, 104, 22);
    x.fill();
    draw(150, y);
    glowText(x, text, 230, y + 2, 54, color, glow, { align: 'left', maxW: W - 320 });
  };
  row(176, (px, py) => ballDot(x, px, py, 38, '#c0101e', '#ff9aa0'), '落进红格：硬币 + 红球', '#ffd6d6', '#ff3a4c');
  row(298, (px, py) => ballDot(x, px, py, 38, '#0a0a10', '#8a90a4'), '落进黑格：硬币 + 黑球', '#eef2ff', '#8a9ad0');
  row(420, (px, py) => {
    ballDot(x, px, py, 38, '#0a8a40', '#9affc0');
    glowText(x, '0', px, py + 2, 44, '#ffffff', null);
  }, `落进绿 0：超级轮盘 ${wheelCfg.superBalls} 球齐发`, '#c8ffd8', '#1fc868');
  const g = wheelCfg.ballGoal;
  glowText(x, `集齐 ${g} 个红球 → ${wheelCfg.red.name}　集齐 ${g} 个黑球 → ${wheelCfg.blue.name}`, W / 2, 530, 34, '#ffe9a0', null, { maxW: W - 90 });
  screenVignette(x, W, H);
  return texture(c);
}

// 超级阶段：金色的底 + 奖励说明
export function superScreenTexture(wheelCfg) {
  const W = SCREEN_W;
  const H = SCREEN_H;
  const [c, x] = canvas(W, H);
  screenBase(x, W, H, '#7a2a00', '#4a1200', '#6a1a06', 'rgba(255, 200, 60, 0.16)');
  glowText(x, wheelCfg.superName, W / 2, 96, 104, '#fff2a8', '#ffb02e');
  glowText(x, `${wheelCfg.superBalls} 球齐发 · 每个球都是大奖`, W / 2, 226, 56, '#ffe9c0', '#ff7a1a', { maxW: W - 100 });
  glowText(x, '单数 ×10　双数 ×15　绿 0 = ×100', W / 2, 336, 58, '#ffffff', '#ff7a1a', { maxW: W - 100 });
  const cb = wheelCfg.combo;
  if (cb) glowText(x, `${cb.need} 个球同色：同色连击 +${cb.coins}`, W / 2, 446, 54, '#ffe27a', '#ff3fb4', { maxW: W - 100 });
  glowText(x, '大奖直接入账', W / 2, 536, 38, '#ffd0a0', null);
  screenVignette(x, W, H);
  return texture(c);
}

// 红色狂热：标题在上，中间留给一排连射灯和累计数字（display.js 里用网格摆）
// lay: { lampsY, digitsY }（0 ~ 1，从上往下）
export function feverScreenTexture(red) {
  const W = SCREEN_W;
  const H = SCREEN_H;
  const [c, x] = canvas(W, H);
  screenBase(x, W, H, '#5a0612', '#2a040c', '#4a0a06', 'rgba(255, 70, 60, 0.12)');
  glowText(x, red.name, W / 2, 84, 96, '#fff0e8', '#ff3a4c');
  glowText(x, `免费连射 ${red.shots} 枚 · 护栏升起`, W / 2, 180, 44, '#ffd0d0', '#ff3a4c', { maxW: W - 100 });
  glowText(x, `进筐每枚 +${red.perBasket}`, W / 2, 530, 50, '#ffe9a0', '#ff7a1a', { maxW: W - 100 });
  screenVignette(x, W, H);
  return texture(c);
}

// 黑色老虎机：标题、转轮窗口的外框（窗口里面留黑，转轮的网格盖在上面）
// win: { x0, y0, x1, y1 }（0 ~ 1，贴图坐标，y 从上往下）
export function slotScreenTexture(blue, win) {
  const W = SCREEN_W;
  const H = SCREEN_H;
  const [c, x] = canvas(W, H);
  screenBase(x, W, H, '#1c1e2a', '#0a0b12', '#20222e', 'rgba(210, 220, 255, 0.07)');
  glowText(x, blue.name, W / 2, 62, 70, '#f4f6ff', '#9ab0ff');
  const fx = win.x0 * W - 14;
  const fy = win.y0 * H - 14;
  const fw = (win.x1 - win.x0) * W + 28;
  const fh = (win.y1 - win.y0) * H + 28;
  x.fillStyle = '#000000';
  x.beginPath();
  x.roundRect(fx, fy, fw, fh, 20);
  x.fill();
  x.lineWidth = 12;
  x.strokeStyle = '#ffc94a';
  x.stroke();
  x.lineWidth = 4;
  x.strokeStyle = '#fff6d0';
  x.stroke();
  // 中线两头的箭头
  const ly = ((win.y0 + win.y1) / 2) * H;
  x.fillStyle = '#ff3fb4';
  for (const [ax, dir] of [[fx - 6, 1], [fx + fw + 6, -1]]) {
    x.beginPath();
    x.moveTo(ax, ly);
    x.lineTo(ax - dir * 30, ly - 22);
    x.lineTo(ax - dir * 30, ly + 22);
    x.closePath();
    x.fill();
  }
  glowText(x, `三个数相加 = 出币数　三个一样再 ×${blue.tripleMult}`, W / 2, H - 44, 40, '#ffe9a0', null, { maxW: W - 90 });
  screenVignette(x, W, H);
  return texture(c);
}

// 老虎机的转轮带（黑银配色，最大的数字是金色）。贴图里第 k 格的中心在 v = (k + 0.5) / n（k 越大越靠上）
export function reelStripTexture(values) {
  const CW = 200;
  const CH = 128;
  const n = values.length;
  const [c, x] = canvas(CW, CH * n);
  const max = Math.max(...values);
  values.forEach((v, k) => {
    const y0 = (n - 1 - k) * CH;
    const top = v === max;
    const g = x.createLinearGradient(0, y0, 0, y0 + CH);
    if (top) {
      g.addColorStop(0, '#6a4a04');
      g.addColorStop(0.5, '#d8a418');
      g.addColorStop(1, '#6a4a04');
    } else {
      g.addColorStop(0, k % 2 ? '#2a2c3a' : '#1c1d28');
      g.addColorStop(0.5, k % 2 ? '#e8ecf6' : '#cfd4e2');
      g.addColorStop(1, k % 2 ? '#2a2c3a' : '#1c1d28');
    }
    x.fillStyle = g;
    x.fillRect(0, y0, CW, CH);
    x.fillStyle = 'rgba(0,0,0,0.6)';
    x.fillRect(0, y0, CW, 3);
    x.fillRect(0, y0 + CH - 3, CW, 3);
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.font = `900 104px ${FONT_EN}`;
    x.lineJoin = 'round';
    x.lineWidth = 12;
    x.strokeStyle = top ? '#3a2400' : '#ffffff';
    x.strokeText(String(v), CW / 2, y0 + CH / 2 + 6);
    x.fillStyle = top ? '#fff6c0' : '#14151c';
    x.fillText(String(v), CW / 2, y0 + CH / 2 + 6);
  });
  const t = texture(c);
  t.wrapT = THREE.RepeatWrapping;
  return t;
}

// 结果横幅：每换一条内容重画一次（不是每帧）。style: normal | super | red | blue（这一关的 blue 是黑球，用黑银配色）
const BANNER_STYLES = {
  normal: ['rgba(40, 20, 110, 0.96)', 'rgba(14, 10, 56, 0.96)', '#35e6ff', '#ffffff'],
  super: ['rgba(130, 40, 0, 0.96)', 'rgba(70, 8, 10, 0.96)', '#ffd24a', '#ffe9a0'],
  red: ['rgba(140, 10, 30, 0.96)', 'rgba(66, 4, 16, 0.96)', '#ff6a7a', '#ffe4e6'],
  blue: ['rgba(52, 54, 68, 0.97)', 'rgba(8, 8, 14, 0.97)', '#e6ecff', '#ffffff'],
};
export function makeBanner() {
  const W = 1024;
  const H = 200;
  const [c, x] = canvas(W, H);
  const tex = texture(c);
  const draw = (text, style = 'normal') => {
    const [top, bottom, stroke, fill] = BANNER_STYLES[style] || BANNER_STYLES.normal;
    x.clearRect(0, 0, W, H);
    x.beginPath();
    x.roundRect(10, 10, W - 20, H - 20, 44);
    const g = x.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, top);
    g.addColorStop(1, bottom);
    x.fillStyle = g;
    x.fill();
    x.lineWidth = 9;
    x.strokeStyle = stroke;
    x.stroke();
    glowText(x, text, W / 2, H / 2 + 4, 104, fill, null, { maxW: W - 90 });
    tex.needsUpdate = true;
  };
  return { texture: tex, draw, aspect: W / H };
}
