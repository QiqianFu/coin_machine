// 第五关的程序贴图（canvas 画的，全部是原创的抽象图形）。每张只在建场景时画一次，
// 唯一会重画的是接币板顶上的计数牌（signCanvas），而且只在内容变了的时候画。
//
// 机身上所有印刷的图案（两翼的背板、招牌、铭牌、立柱的花纹……）画在同一张 2048 × 2048 的贴图集里，
// 画面那边按 ATLAS 里的矩形取 uv，合并成一两个网格（见 view.js）。
import * as THREE from 'three';

const FONT_CJK = '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", "Helvetica Neue", sans-serif';
const FONT_EN = '"Arial Black", "Helvetica Neue", Impact, sans-serif';
const TAU = Math.PI * 2;

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

function tex(c) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function mix(a, b, k) {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const ch = (s) => Math.round(((pa >> s) & 255) * (1 - k) + ((pb >> s) & 255) * k);
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}

function rgba(hex, a) {
  const p = parseInt(hex.slice(1), 16);
  return `rgba(${(p >> 16) & 255},${(p >> 8) & 255},${p & 255},${a})`;
}

function star(ctx, cx, cy, r, inner = 0.45, points = 5) {
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const a = (i * Math.PI) / points - Math.PI / 2;
    const rr = i % 2 ? r * inner : r;
    ctx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  ctx.closePath();
}

function crown(ctx, cx, cy, r) {
  ctx.beginPath();
  ctx.moveTo(cx - r, cy + r * 0.6);
  ctx.lineTo(cx - r, cy - r * 0.45);
  ctx.lineTo(cx - r * 0.5, cy + r * 0.05);
  ctx.lineTo(cx, cy - r * 0.7);
  ctx.lineTo(cx + r * 0.5, cy + r * 0.05);
  ctx.lineTo(cx + r, cy - r * 0.45);
  ctx.lineTo(cx + r, cy + r * 0.6);
  ctx.closePath();
}

// 雨滴（尖朝上）
function drop(ctx, cx, cy, r) {
  ctx.beginPath();
  ctx.moveTo(cx, cy - r * 1.7);
  ctx.bezierCurveTo(cx + r * 0.3, cy - r * 0.9, cx + r, cy - r * 0.3, cx + r, cy + r * 0.25);
  ctx.arc(cx, cy + r * 0.25, r, 0, Math.PI);
  ctx.bezierCurveTo(cx - r, cy - r * 0.3, cx - r * 0.3, cy - r * 0.9, cx, cy - r * 1.7);
  ctx.closePath();
}

// 一枚小硬币（金色圆片 + 星）
function coinIcon(ctx, cx, cy, r) {
  const g = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.1, cx, cy, r);
  g.addColorStop(0, '#fff3b0');
  g.addColorStop(0.6, '#ffc02a');
  g.addColorStop(1, '#b06a00');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = '#7a4500';
  ctx.lineWidth = Math.max(1, r * 0.1);
  ctx.stroke();
  ctx.fillStyle = '#a05c00';
  star(ctx, cx, cy, r * 0.55);
  ctx.fill();
}

// 发光的字：先描深色的边，再带着光晕填两遍
function glowText(ctx, text, x, y, size, fill, glow, { font = FONT_EN, stroke = 'rgba(8,4,20,0.95)', strokeW = 0.16, weight = 900, align = 'center' } = {}) {
  ctx.save();
  ctx.font = `${weight} ${size}px ${font}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = size * strokeW;
    ctx.strokeText(text, x, y);
  }
  ctx.shadowColor = glow;
  ctx.shadowBlur = size * 0.4;
  ctx.fillStyle = fill;
  ctx.fillText(text, x, y);
  ctx.shadowBlur = size * 0.15;
  ctx.fillText(text, x, y);
  ctx.restore();
}

// 可以分行的发光字（text 里用 '\n' 分行，例如「5分\n5币」）：几行上下排开，中心在 (x, y)；
// 最宽的一行超过 maxW、或者总高超过 maxH 就缩字号
function glowLines(ctx, text, x, y, size, fill, glow, opts = {}, maxW = Infinity, maxH = Infinity) {
  const lines = String(text).split('\n');
  ctx.save();
  ctx.font = `${opts.weight || 900} ${size}px ${opts.font || FONT_EN}`;
  const w = Math.max(...lines.map((l) => ctx.measureText(l).width));
  ctx.restore();
  const lh = 1.05;
  const k = Math.min(1, maxW / Math.max(1, w), maxH / (size * lh * lines.length));
  const fs = Math.max(8, Math.floor(size * k));
  lines.forEach((l, i) => glowText(ctx, l, x, y + (i - (lines.length - 1) / 2) * fs * lh, fs, fill, glow, opts));
}

function neonFrame(ctx, x, y, w, h, r, color, width) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = width * 3;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.stroke();
  ctx.restore();
}

// 一圈放射条纹（两种颜色相间）
function rays(ctx, cx, cy, radius, n, colors, a0 = 0) {
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = colors[i % colors.length];
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radius, a0 + (i / n) * TAU, a0 + ((i + 1) / n) * TAU);
    ctx.closePath();
    ctx.fill();
  }
}

// 菱形格（小丑服那种花纹）
function harlequin(ctx, x, y, w, h, cell, colors) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  let k = 0;
  for (let j = -1; j * cell * 1.6 < h + cell * 2; j++) {
    for (let i = -1; i * cell < w + cell; i++) {
      for (const half of [0, 1]) {
        const cx = x + i * cell + (half ? cell / 2 : 0) + cell / 2;
        const cy = y + j * cell * 1.6 + (half ? cell * 0.8 : 0) + cell * 0.8;
        ctx.fillStyle = colors[(i + j * 2 + half * 3 + 60) % colors.length];
        ctx.beginPath();
        ctx.moveTo(cx, cy - cell * 0.8);
        ctx.lineTo(cx + cell / 2, cy);
        ctx.lineTo(cx, cy + cell * 0.8);
        ctx.lineTo(cx - cell / 2, cy);
        ctx.closePath();
        ctx.fill();
        k++;
      }
    }
  }
  ctx.restore();
  return k;
}

// 斜条纹
function stripes(ctx, x, y, w, h, pitch, colors, slant = 1) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  let i = 0;
  for (let s = -h - pitch; s < w + h + pitch; s += pitch) {
    ctx.fillStyle = colors[i++ % colors.length];
    ctx.beginPath();
    ctx.moveTo(x + s, y + h);
    ctx.lineTo(x + s + pitch, y + h);
    ctx.lineTo(x + s + pitch + slant * h, y);
    ctx.lineTo(x + s + slant * h, y);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

// ---------- 奖励的颜色 ----------

// 大奖盘上一个洞的奖励 → 它的颜色（盘面的扇形、盘沿下的奖牌环、右翼的奖励表、洞口的光环都用这一套）
export function prizeColor(item) {
  const r = (item && item.reward) || {};
  if (item && item.storm) return { color: '#a45cff', text: '#f3e2ff', kind: 'storm' };
  if (item && item.jackpot) return { color: '#ff2d8a', text: '#fff3c4', kind: 'jackpot' };
  if (r.ball === 'red') return { color: '#ff3348', text: '#ffe6e6', kind: 'red' };
  if (r.ball === 'blue') return { color: '#2f86ff', text: '#e0eeff', kind: 'blue' };
  const n = r.coins || 0;
  const color = n >= 80 ? '#ff7a1a' : n >= 60 ? '#19c8c8' : n >= 50 ? '#37d67a' : '#ffb020';
  return { color, text: '#fffbe0', kind: 'coin' };
}

// ---------- 贴图集 ----------

// 各块在贴图集里的位置（像素，左上角为原点）
const SIZE = 2048;
const REGIONS = {
  boardBack: [0, 0, 512, 1024], // 接币板的背板
  discPanel: [512, 0, 512, 1024], // 右翼的灯牌
  crown: [1024, 0, 1024, 208], // 中间顶上的拱形招牌
  railBack: [1024, 352, 1024, 440], // 进币轨后面那块背板
  baseL: [1024, 792, 1024, 208], // 左翼底座上的铭牌
  baseR: [1024, 1000, 1024, 208], // 右翼底座上的铭牌
  crestL: [0, 1024, 1024, 168], // 左翼顶上的弧形牌
  crestR: [0, 1232, 1024, 168], // 右翼顶上的弧形牌
  pylon: [1024, 1216, 160, 832], // 立柱正面的菱形花纹
  post: [1200, 1216, 96, 832], // 两翼边框正面的斜条纹
  hinge: [1312, 1216, 96, 832], // 折页柱上的彩环
  trim: [0, 1440, 1024, 96], // 横着的彩色饰条（底座台沿、帽檐）
  plinth: [0, 1536, 1024, 512], // 底座正面的大花纹
};

// 贴图集里的一块 → [u0, v0, u1, v1]（往里收半个像素，避免采到隔壁）
export function atlasUV(name) {
  const [x, y, w, h] = REGIONS[name];
  const e = 0.75;
  return [(x + e) / SIZE, 1 - (y + h - e) / SIZE, (x + w - e) / SIZE, 1 - (y + e) / SIZE];
}

// info: { board: 接币板的配置, pegs: [{x, y}], prizes: 大奖盘的奖励表, discY: 盘心在右翼灯牌上的高度（灯牌局部坐标）,
//         title: 关卡英文名, name: 关卡中文名, level: 关卡号 }
export function buildAtlas(info) {
  const [c, ctx] = canvas(SIZE, SIZE);
  ctx.fillStyle = '#0a0814';
  ctx.fillRect(0, 0, SIZE, SIZE);
  const region = (name, draw) => {
    const [x, y, w, h] = REGIONS[name];
    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();
    ctx.translate(x, y);
    draw(w, h);
    ctx.restore();
  };
  region('boardBack', (w, h) => drawBoardBack(ctx, w, h, info));
  region('discPanel', (w, h) => drawDiscPanel(ctx, w, h, info));
  region('crown', (w, h) => drawCrown(ctx, w, h, info));
  region('railBack', (w, h) => drawRailBack(ctx, w, h));
  // 两翼底座的铭牌只当招牌（玩法说明在新手教程里，src/tutorial.js）
  region('baseL', (w, h) => drawPlate(ctx, w, h, '#35e6ff', '#ff3fb4', ['◀', '▶'], '接住硬币雨', 'CATCH THE COIN RAIN'));
  region('baseR', (w, h) => drawPlate(ctx, w, h, '#ffc23a', '#ff3348', ['●'], '银球大奖', 'SILVER BALL JACKPOT'));
  region('crestL', (w, h) => drawCrest(ctx, w, h, '接 币 板', 'COIN RAIN', ['#0b2a7a', '#1466d8', '#35e6ff'], '#35e6ff'));
  region('crestR', (w, h) => drawCrest(ctx, w, h, '大 奖 盘', 'JACKPOT DISC', ['#7a0b2a', '#e02a4a', '#ffb020'], '#ffc23a'));
  region('pylon', (w, h) => {
    ctx.fillStyle = '#140a2c';
    ctx.fillRect(0, 0, w, h);
    harlequin(ctx, 0, 0, w, h, w / 2, ['#ff3348', '#ffc23a', '#2f86ff', '#37d67a', '#ff3fb4', '#a45cff']);
    // 中线上一串星
    for (let y = 40; y < h; y += 104) {
      ctx.fillStyle = '#fff6c8';
      ctx.shadowColor = '#ffffff';
      ctx.shadowBlur = 10;
      star(ctx, w / 2, y, 15);
      ctx.fill();
    }
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(10,4,24,0.35)';
    ctx.fillRect(0, 0, 10, h);
    ctx.fillRect(w - 10, 0, 10, h);
  });
  region('post', (w, h) => stripes(ctx, 0, 0, w, h, 52, ['#ffd23a', '#ff3fb4', '#fff6e0', '#35c8ff'], 0.9));
  region('hinge', (w, h) => {
    const cols = ['#ff3348', '#ffc23a', '#37d67a', '#2f86ff', '#a45cff', '#ff3fb4'];
    for (let i = 0; i * 52 < h; i++) {
      ctx.fillStyle = cols[i % cols.length];
      ctx.fillRect(0, i * 52, w, 52);
      ctx.fillStyle = 'rgba(255,255,255,0.75)';
      ctx.fillRect(0, i * 52, w, 5);
    }
  });
  region('trim', (w, h) => {
    stripes(ctx, 0, 0, w, h, 64, ['#ff3348', '#fff6e0', '#2f86ff', '#fff6e0', '#ffc23a', '#fff6e0', '#37d67a', '#fff6e0'], 1);
  });
  region('plinth', (w, h) => drawPlinth(ctx, w, h));
  return tex(c);
}

// 接币板的背板：夜空一样的深色渐变，每颗钉子底下一圈彩色的光晕，斜着的雨丝，板底一条「接币区」
function drawBoardBack(ctx, w, h, info) {
  const bc = info.board;
  const W = bc.halfW;
  const Y0 = -0.9; // 贴图覆盖的范围（板面局部坐标）：y 从 −0.9 到板顶
  const Y1 = bc.height;
  const px = (x) => ((x + W) / (2 * W)) * w;
  const py = (y) => ((Y1 - y) / (Y1 - Y0)) * h;
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#0c1550');
  g.addColorStop(0.45, '#24106a');
  g.addColorStop(0.8, '#4a0f5e');
  g.addColorStop(1, '#2a0a34');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // 一道一道往下收的彩色拱（像彩虹的一角），淡淡的
  const arcs = ['#ff3348', '#ff9a1a', '#ffd23a', '#37d67a', '#2f86ff', '#a45cff'];
  arcs.forEach((col, i) => {
    ctx.strokeStyle = rgba(col, 0.16);
    ctx.lineWidth = 26;
    ctx.beginPath();
    ctx.arc(w / 2, py(14.9) + 40, 120 + i * 62, 0, Math.PI);
    ctx.stroke();
  });
  // 雨丝
  ctx.lineCap = 'round';
  for (let i = 0; i < 150; i++) {
    const x = (i * 197.3) % w;
    const y = (i * 331.7) % h;
    const len = 18 + ((i * 37) % 30);
    ctx.strokeStyle = `rgba(190,225,255,${0.07 + ((i * 13) % 10) / 90})`;
    ctx.lineWidth = 2 + (i % 3);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x - len * 0.18, y + len);
    ctx.stroke();
  }
  // 钉子底下的光晕：一排一个颜色
  const rowCols = ['#35e6ff', '#ff3fb4', '#ffd23a', '#37d67a', '#ff7a1a', '#a45cff'];
  for (const p of info.pegs) {
    const row = Math.round((bc.rowTop - p.y) / bc.rowPitch);
    const col = rowCols[row % rowCols.length];
    const x = px(p.x);
    const y = py(p.y);
    const rg = ctx.createRadialGradient(x, y, 2, x, y, 22);
    rg.addColorStop(0, rgba(col, 0.95));
    rg.addColorStop(0.35, rgba(col, 0.5));
    rg.addColorStop(1, rgba(col, 0));
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(x, y, 22, 0, TAU);
    ctx.fill();
    ctx.strokeStyle = rgba(col, 0.9);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, 11, 0, TAU);
    ctx.stroke();
  }
  // 板底的接币区：篮子走的那一条
  const zy0 = py(bc.basket.y + 1.25);
  const zy1 = py(-0.9);
  const zg = ctx.createLinearGradient(0, zy0, 0, zy1);
  zg.addColorStop(0, 'rgba(255,190,40,0)');
  zg.addColorStop(0.35, 'rgba(255,170,30,0.3)');
  zg.addColorStop(1, 'rgba(255,90,40,0.5)');
  ctx.fillStyle = zg;
  ctx.fillRect(0, zy0, w, zy1 - zy0);
  ctx.fillStyle = 'rgba(255,236,150,0.8)';
  for (let x = 28; x < w; x += 57) {
    const y = py(bc.basket.y + 0.72);
    ctx.beginPath();
    ctx.moveTo(x - 13, y - 9);
    ctx.lineTo(x + 13, y - 9);
    ctx.lineTo(x, y + 11);
    ctx.closePath();
    ctx.fill();
  }
  // 最底下漏币口上方的警示条
  stripes(ctx, 0, py(0.02), w, py(-0.28) - py(0.02), 26, ['#ffd23a', '#1a1020'], 1);
  // 顶上给计数牌留的深色底
  const sy0 = py(bc.height - 0.12);
  const sy1 = py(bc.spawnY - 0.95);
  ctx.fillStyle = 'rgba(6,4,22,0.82)';
  ctx.beginPath();
  ctx.roundRect(10, sy0, w - 20, sy1 - sy0, 16);
  ctx.fill();
  neonFrame(ctx, 10, sy0, w - 20, sy1 - sy0, 16, '#35e6ff', 3);
}

// 右翼的灯牌：从盘心放射出去的彩条，上半截是奖励表
function drawDiscPanel(ctx, w, h, info) {
  const bc = info.board;
  const W = bc.halfW;
  const Y0 = -0.9;
  const Y1 = bc.height;
  const px = (x) => ((x + W) / (2 * W)) * w;
  const py = (y) => ((Y1 - y) / (Y1 - Y0)) * h;
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#3a0a4a');
  g.addColorStop(0.5, '#6a0f2c');
  g.addColorStop(1, '#2a0820');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // 放射条
  const cx = px(0);
  const cy = py(info.discY);
  ctx.save();
  ctx.globalAlpha = 0.85;
  rays(ctx, cx, cy, h * 1.2, 28, ['#ff8a1a', '#c8142c', '#ffb020', '#a0103c'], -Math.PI / 28);
  ctx.restore();
  const shade = ctx.createRadialGradient(cx, cy, 30, cx, cy, h * 0.75);
  shade.addColorStop(0, 'rgba(255,240,170,0.75)');
  shade.addColorStop(0.25, 'rgba(255,160,40,0.15)');
  shade.addColorStop(1, 'rgba(20,4,30,0.8)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, w, h);
  // 散落的星
  for (let i = 0; i < 26; i++) {
    const x = 24 + ((i * 173) % (w - 48));
    const y = py(12.9) + ((i * 331) % (h - py(12.9) - 30));
    ctx.fillStyle = ['#fff6c8', '#ffd23a', '#ffffff'][i % 3];
    star(ctx, x, y, 7 + (i % 4) * 3);
    ctx.fill();
  }

  // 奖励表：每个洞一格（2 行 × 5 列），颜色和盘面的扇形一致
  const prizes = info.prizes;
  const ty0 = py(Y1 - 0.25);
  const ty1 = py(13.45);
  ctx.fillStyle = 'rgba(8,4,22,0.9)';
  ctx.beginPath();
  ctx.roundRect(8, ty0, w - 16, ty1 - ty0, 18);
  ctx.fill();
  neonFrame(ctx, 8, ty0, w - 16, ty1 - ty0, 18, '#ffc23a', 4);
  glowText(ctx, '大 奖 一 览', w / 2, ty0 + 24, 24, '#fff3c4', '#ffb020', { font: FONT_CJK, strokeW: 0.1 });
  const cols = 5;
  const rows = Math.ceil(prizes.length / cols);
  const gx = 16;
  const gy = ty0 + 42;
  const cw = (w - gx * 2) / cols;
  const ch = (ty1 - gy - 10) / rows;
  prizes.forEach((item, k) => {
    const st = prizeColor(item);
    const x = gx + (k % cols) * cw;
    const y = gy + Math.floor(k / cols) * ch;
    const cg = ctx.createLinearGradient(0, y, 0, y + ch);
    cg.addColorStop(0, mix(st.color, '#ffffff', 0.25));
    cg.addColorStop(1, mix(st.color, '#000000', 0.35));
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.roundRect(x + 4, y + 4, cw - 8, ch - 8, 12);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 3;
    ctx.stroke();
    const text = String(item.text ?? '');
    const cjk = /[^\x00-\xff×]/.test(text);
    const longest = Math.max(...text.split('\n').map((l) => l.length));
    const size = longest > 3 ? 27 : 34;
    glowLines(ctx, text, x + cw / 2, y + ch / 2 + 2, size, '#ffffff', st.color, { font: cjk ? FONT_CJK : FONT_EN, strokeW: 0.22 }, cw - 16, ch - 14);
  });
}

// 中间的拱形招牌（扁的：宽 : 高 ≈ 5 : 1）
function drawCrown(ctx, w, h, info) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#2a0a66');
  g.addColorStop(1, '#0e0630');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.globalAlpha = 0.9;
  rays(ctx, w / 2, h * 1.3, w, 44, ['#ff3348', '#ff9a1a', '#ffd23a', '#ff3fb4'], Math.PI);
  ctx.restore();
  const sh = ctx.createRadialGradient(w / 2, h * 1.2, 30, w / 2, h * 1.2, w * 0.6);
  sh.addColorStop(0, 'rgba(255,250,200,0.9)');
  sh.addColorStop(0.3, 'rgba(255,170,40,0.25)');
  sh.addColorStop(1, 'rgba(20,6,60,0.85)');
  ctx.fillStyle = sh;
  ctx.fillRect(0, 0, w, h);
  // 两边落下来的硬币和雨滴
  for (let i = 0; i < 6; i++) {
    for (const s of [-1, 1]) {
      const x = w / 2 + s * (345 + i * 26);
      const y = h * 0.42 + ((i * 67) % (h * 0.5));
      if (i % 3 === 2) {
        ctx.fillStyle = '#7fe0ff';
        drop(ctx, x, y, 9);
        ctx.fill();
      } else coinIcon(ctx, x, y, 14 + (i % 3) * 5);
    }
  }
  // 标题
  const title = String(info.title || 'COIN STORM');
  const size = h * 0.5;
  ctx.save();
  ctx.translate(w / 2, h * 0.46);
  ctx.transform(1, 0, -0.14, 1, 0, 0); // 往右斜一点
  glowText(ctx, title, 0, 0, size, '#ffffff', '#ff3fb4', { stroke: '#2a0a66', strokeW: 0.22 });
  const tg = ctx.createLinearGradient(0, -size / 2, 0, size / 2);
  tg.addColorStop(0, '#fffbe0');
  tg.addColorStop(0.5, '#ffd23a');
  tg.addColorStop(1, '#ff7a1a');
  ctx.font = `900 ${size}px ${FONT_EN}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = tg;
  ctx.fillText(title, 0, 0);
  ctx.restore();
  // 机身上不写中文关名（用户觉得难看），只写英文关卡号
  glowText(ctx, `LEVEL ${info.level}`, w / 2, h * 0.86, h * 0.17, '#eaffff', '#35e6ff', { font: FONT_EN, strokeW: 0.14 });
}

// 进币轨后面那块背板：深色底 + 彩色菱格边 + 往下的箭头
function drawRailBack(ctx, w, h) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#0a2a5e');
  g.addColorStop(1, '#06143a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.globalAlpha = 0.5;
  rays(ctx, w / 2, -h * 0.4, w, 36, ['#1466d8', '#0b2a7a'], 0);
  ctx.restore();
  // 上下两条彩色菱格
  harlequin(ctx, 0, 0, w, 54, 44, ['#ff3348', '#ffc23a', '#37d67a', '#ff3fb4', '#35c8ff']);
  ctx.fillStyle = '#fff6e0';
  ctx.fillRect(0, 54, w, 6);
  // 一排往下的箭头（硬币往下落）
  for (let i = 0; i < 9; i++) {
    const x = 60 + i * ((w - 120) / 8);
    const col = ['#ffd23a', '#ff3fb4', '#35e6ff'][i % 3];
    ctx.fillStyle = rgba(col, 0.55);
    for (let k = 0; k < 3; k++) {
      const y = 120 + k * 78;
      ctx.beginPath();
      ctx.moveTo(x - 30, y);
      ctx.lineTo(x, y + 30);
      ctx.lineTo(x + 30, y);
      ctx.lineTo(x + 30, y + 22);
      ctx.lineTo(x, y + 52);
      ctx.lineTo(x - 30, y + 22);
      ctx.closePath();
      ctx.fill();
    }
  }
  glowText(ctx, '投 币', w * 0.82, h * 0.3, 60, '#fffbe0', '#ffb020', { font: FONT_CJK, strokeW: 0.14 });
  glowText(ctx, 'COIN IN', w * 0.82, h * 0.52, 40, '#eaffff', '#35e6ff', { strokeW: 0.16 });
  stripes(ctx, 0, h - 26, w, 26, 30, ['#ffd23a', '#1a1020'], 1);
}

// 底座上的铭牌：霓虹边框 + 一行大字 + 一行小字
function drawPlate(ctx, w, h, c1, c2, icons, big, small) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#120a2c');
  g.addColorStop(1, '#06040e');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  neonFrame(ctx, 12, 12, w - 24, h - 24, 26, c1, 7);
  neonFrame(ctx, 28, 28, w - 56, h - 56, 18, c2, 3);
  // 左边的图标
  const ix = 130;
  if (icons.length === 2) {
    // 两个键帽
    icons.forEach((t, i) => {
      const x = ix - 58 + i * 116;
      ctx.fillStyle = '#f2f6ff';
      ctx.beginPath();
      ctx.roundRect(x - 48, h / 2 - 48, 96, 96, 16);
      ctx.fill();
      ctx.fillStyle = '#c6cfe6';
      ctx.fillRect(x - 48, h / 2 + 30, 96, 10);
      ctx.fillStyle = '#16122e';
      ctx.font = `900 58px ${FONT_EN}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(t, x, h / 2 - 4);
    });
  } else {
    // 一个银球
    const rg = ctx.createRadialGradient(ix - 18, h / 2 - 20, 6, ix, h / 2, 56);
    rg.addColorStop(0, '#ffffff');
    rg.addColorStop(0.5, '#c8d2e6');
    rg.addColorStop(1, '#5a6480');
    ctx.fillStyle = rg;
    ctx.beginPath();
    ctx.arc(ix, h / 2, 56, 0, TAU);
    ctx.fill();
  }
  glowText(ctx, big, w / 2 + 110, h * 0.4, 66, '#fffbe0', c1, { font: FONT_CJK, strokeW: 0.12 });
  glowText(ctx, small, w / 2 + 110, h * 0.74, 38, '#ffffff', c2, { font: FONT_CJK, strokeW: 0.12, weight: 700 });
}

// 两翼顶上的弧形牌
function drawCrest(ctx, w, h, cn, en, grad, glow) {
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, grad[1]);
  g.addColorStop(1, grad[0]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.globalAlpha = 0.35;
  rays(ctx, w / 2, h * 1.6, w, 44, [grad[2], grad[0]], Math.PI);
  ctx.restore();
  glowText(ctx, cn, w * 0.3, h * 0.58, h * 0.5, '#ffffff', glow, { font: FONT_CJK, strokeW: 0.14 });
  glowText(ctx, en, w * 0.69, h * 0.6, h * 0.33, '#fffbe0', glow, { strokeW: 0.18 });
  for (const x of [34, w - 34]) {
    ctx.fillStyle = '#fff6c8';
    star(ctx, x, h * 0.66, h * 0.1);
    ctx.fill();
  }
}

// 底座正面的大花纹：深色底上的彩色大菱格和星
function drawPlinth(ctx, w, h) {
  ctx.fillStyle = '#0e0a22';
  ctx.fillRect(0, 0, w, h);
  harlequin(ctx, 0, 0, w, h, 128, ['#3a1466', '#141a5a', '#5a1050', '#0f3a6a', '#4a0f2c', '#1f1a66']);
  const cols = ['#ff3348', '#ffc23a', '#37d67a', '#2f86ff', '#ff3fb4', '#a45cff'];
  for (let i = 0; i < 8; i++) {
    const x = 64 + i * 128;
    for (let j = 0; j < 3; j++) {
      const y = 70 + j * 190 + (i % 2) * 95;
      ctx.fillStyle = cols[(i + j) % cols.length];
      ctx.shadowColor = ctx.fillStyle;
      ctx.shadowBlur = 16;
      star(ctx, x, y, 26);
      ctx.fill();
    }
  }
  ctx.shadowBlur = 0;
}

// ---------- 斜坡 ----------

// 推板前端带洞的斜坡：紫红渐变的烤漆面，每个洞外面一圈金边和放射条，洞与洞之间写着进洞的效果。
// holes: 洞心的 x（斜坡局部坐标），halfW: 斜坡的半宽，len: 沿坡面的长度，holeR: 洞的半径
export function slopeTexture({ holes, halfW, len, holeR }) {
  const w = 2048;
  const h = Math.round((w * len) / (2 * halfW) / 2) * 2;
  const [c, ctx] = canvas(w, h);
  const S = w / (2 * halfW);
  const g = ctx.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0, '#2a1a9a');
  g.addColorStop(0.25, '#8a1aa8');
  g.addColorStop(0.5, '#e0245a');
  g.addColorStop(0.75, '#8a1aa8');
  g.addColorStop(1, '#2a1a9a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.save();
  ctx.globalAlpha = 0.16;
  stripes(ctx, 0, 0, w, h, 40, ['#ffffff', 'rgba(0,0,0,0)'], 1);
  ctx.restore();
  // 上下两条金边
  ctx.fillStyle = '#ffd86a';
  ctx.fillRect(0, 0, w, 10);
  ctx.fillRect(0, h - 12, w, 12);
  for (const hx of holes) {
    const cx = (hx + halfW) * S;
    const cy = h / 2;
    const r = holeR * S;
    // 洞外面的放射条
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.45, 0, TAU);
    ctx.clip();
    rays(ctx, cx, cy, r * 1.5, 20, ['#ffd23a', '#ff7a1a'], 0);
    ctx.restore();
    // 金边
    ctx.strokeStyle = '#fff3b0';
    ctx.lineWidth = r * 0.16;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.1, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = '#8a4a00';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, r * 1.45, 0, TAU);
    ctx.stroke();
  }
  // 洞与洞之间、两头：字和朝洞的箭头
  const sorted = [...holes].sort((a, b) => a - b);
  const mids = [];
  for (let k = 0; k + 1 < sorted.length; k++) mids.push((sorted[k] + sorted[k + 1]) / 2);
  for (const mx of mids) {
    // 两个洞之间只有一枚多硬币宽：分两行写
    glowText(ctx, '进洞', (mx + halfW) * S, h * 0.3, h * 0.3, '#ffffff', '#ffd23a', { font: FONT_CJK, strokeW: 0.16 });
    glowText(ctx, '下雨', (mx + halfW) * S, h * 0.7, h * 0.3, '#fff3b0', '#ff7a1a', { font: FONT_CJK, strokeW: 0.16 });
  }
  for (const s of [-1, 1]) {
    const edge = s < 0 ? sorted[0] : sorted[sorted.length - 1];
    const x = (edge + s * (halfW - Math.abs(edge)) * 0.55 + halfW) * S;
    ctx.fillStyle = '#fff3b0';
    for (let k = 0; k < 3; k++) {
      const xx = x + s * (k - 1) * 62;
      ctx.globalAlpha = 0.45 + 0.25 * (s < 0 ? k : 2 - k);
      ctx.beginPath();
      ctx.moveTo(xx - s * 22, h * 0.24);
      ctx.lineTo(xx + s * 6, h * 0.24);
      ctx.lineTo(xx - s * 22 + s * 50, h / 2);
      ctx.lineTo(xx + s * 6, h * 0.76);
      ctx.lineTo(xx - s * 22, h * 0.76);
      ctx.lineTo(xx - s * 22 + s * 22, h / 2);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  return tex(c);
}

// ---------- 大奖盘 ----------

// 盘面的俯视贴图：每个洞一块扇形色块，洞口一圈亮边，轴帽上写着奖励（做法同 towerTextures.js 的 discTexture，换了一套配色）。
// 画布坐标就是盘的局部坐标：画布 x ↔ 盘的 x，画布 y ↔ 盘的 z，整张图的半宽 = 盘的外半径 t.band.r1
export function discTexture(t, items) {
  const SZ = 1024;
  const C = SZ / 2;
  const S = C / t.band.r1;
  const n = t.holes.length;
  const half = Math.PI / n;
  const [c, ctx] = canvas(SZ, SZ);
  ctx.fillStyle = '#15161c';
  ctx.fillRect(0, 0, SZ, SZ);
  t.holes.forEach((h, k) => {
    const st = prizeColor(items[k]);
    const g = ctx.createRadialGradient(C, C, t.band.r0 * S, C, C, C);
    g.addColorStop(0, mix(st.color, '#000000', 0.5));
    g.addColorStop(0.5, mix(st.color, '#000000', 0.15));
    g.addColorStop(1, mix(st.color, '#ffffff', 0.12));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(C, C);
    ctx.arc(C, C, C * 1.5, h.angle - half, h.angle + half);
    ctx.closePath();
    ctx.fill();
  });
  // 洞与洞之间的脊：一条亮线
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 5;
  t.holes.forEach((h) => {
    const a = h.angle + half;
    ctx.beginPath();
    ctx.moveTo(C + Math.cos(a) * t.band.r0 * S, C + Math.sin(a) * t.band.r0 * S);
    ctx.lineTo(C + Math.cos(a) * C, C + Math.sin(a) * C);
    ctx.stroke();
  });
  // 洞口的亮边（洞壁的那圈套筒也采样这里的颜色）
  t.holes.forEach((h, k) => {
    const st = prizeColor(items[k]);
    ctx.strokeStyle = mix(st.color, '#ffffff', 0.45);
    ctx.lineWidth = 0.1 * S;
    ctx.beginPath();
    ctx.arc(C + h.x * S, C + h.z * S, (t.holeR + 0.04) * S, 0, TAU);
    ctx.stroke();
  });
  // 轴帽：压暗一点，外沿一圈金边，每个扇形里写上奖励（字头朝轴心，从外面往里看是正的）
  const hubR = t.hub.r * S;
  ctx.fillStyle = 'rgba(0,0,0,0.42)';
  ctx.beginPath();
  ctx.arc(C, C, hubR, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = '#ffd98a';
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(C, C, hubR - 3, 0, TAU);
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  t.holes.forEach((h, k) => {
    const st = prizeColor(items[k]);
    // 文字可以用 '\n' 分行（「15分\n15币」）：几行上下排开，中心还在原来的位置
    const lines = String((items[k] && items[k].text) ?? '').split('\n');
    const longest = Math.max(...lines.map((l) => l.length));
    const fs = Math.round(hubR * (lines.length > 1 ? 0.11 : longest > 3 ? 0.15 : 0.19));
    ctx.save();
    ctx.translate(C + Math.cos(h.angle) * hubR * 0.72, C + Math.sin(h.angle) * hubR * 0.72);
    ctx.rotate(h.angle - Math.PI / 2);
    ctx.font = `900 ${fs}px ${FONT_EN}, ${FONT_CJK}`;
    ctx.fillStyle = mix(st.color, '#ffffff', 0.75);
    lines.forEach((l, i) => ctx.fillText(l, 0, (i - (lines.length - 1) / 2) * fs * 1.05));
    ctx.restore();
  });
  const cap = ctx.createRadialGradient(C - 6, C - 6, 3, C, C, hubR * 0.3);
  cap.addColorStop(0, '#fff4c8');
  cap.addColorStop(1, '#c98a1a');
  ctx.fillStyle = cap;
  ctx.beginPath();
  ctx.arc(C, C, hubR * 0.3, 0, TAU);
  ctx.fill();
  return tex(c);
}

// 奖牌环（盘沿下面那圈跟着盘转的灯牌）：一格一个洞，写着这个洞的奖励。
// 第 k 个洞画在从右往左数的第 k 格：环的贴图坐标沿「从外面看的从左到右」排，而洞的角度是反着长的（同 towerTextures.js）
export function bandTexture(items, aspect) {
  const W = 2048;
  const H = Math.max(64, Math.round(W / aspect));
  const n = items.length;
  const cw = W / n;
  const [c, ctx] = canvas(W, H);
  ctx.clearRect(0, 0, W, H);
  items.forEach((item, k) => {
    const st = prizeColor(item);
    const x0 = (n - 1 - k) * cw;
    const cx = x0 + cw / 2;
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, mix(st.color, '#ffffff', 0.1));
    g.addColorStop(1, mix(st.color, '#000000', 0.45));
    ctx.fillStyle = g;
    ctx.fillRect(x0, 0, cw, H);
    ctx.fillStyle = mix(st.color, '#ffffff', 0.6);
    ctx.fillRect(x0, 0, cw, Math.max(4, H * 0.08));
    ctx.fillRect(x0, H - Math.max(4, H * 0.08), cw, Math.max(4, H * 0.08));
    ctx.fillStyle = 'rgba(8,8,14,0.95)';
    ctx.fillRect(x0 - 3, 0, 6, H);
    ctx.fillRect(x0 + cw - 3, 0, 6, H);
    // 环带只有一行高：分行的文字（「15分\n15币」）并成一行，太宽就缩字号
    const text = String(item.text ?? '').replace(/\n/g, ' ');
    const cjk = /[^\x00-\xff×]/.test(text);
    let size = Math.round(H * 0.66);
    ctx.save();
    ctx.font = `900 ${size}px ${cjk ? FONT_CJK : FONT_EN}`;
    const w0 = ctx.measureText(text).width;
    ctx.restore();
    const fitW = cw * (st.kind === 'jackpot' ? 0.6 : 0.86); // 头奖两侧还要画皇冠
    if (w0 > fitW) size = Math.floor((size * fitW) / w0);
    glowText(ctx, text, cx, H * 0.53, size, '#ffffff', st.color, { font: cjk ? FONT_CJK : FONT_EN, strokeW: 0.2 });
    if (st.kind === 'jackpot') {
      const tw = Math.min(w0 * (size / Math.round(H * 0.66)), size * 0.62 * text.length);
      for (const s of [-1, 1]) {
        crown(ctx, cx + s * (tw / 2 + H * 0.3), H * 0.5, H * 0.2);
        ctx.fillStyle = '#ffd24a';
        ctx.fill();
      }
    }
  });
  const t = tex(c);
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

// 碗面：一圈彩色的放射楔形（灰度太素，这里直接上色），沿圆周重复
export function bowlTexture(repeat = 10) {
  const [c, ctx] = canvas(256, 8);
  const cols = ['#ff3348', '#ffc23a', '#2f86ff', '#37d67a'];
  cols.forEach((col, i) => {
    ctx.fillStyle = col;
    ctx.fillRect(i * 64, 0, 64, 8);
    ctx.fillStyle = '#fff6e0';
    ctx.fillRect(i * 64, 0, 5, 8);
  });
  const t = tex(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, 1);
  return t;
}

// 钢珠：浅灰底上一条金色腰线和两对小圆点。镀铬球本身看不出在滚，有了这点花纹才看得出来
export function ballTexture() {
  const W = 256;
  const H = 128;
  const [c, ctx] = canvas(W, H);
  ctx.fillStyle = '#f1f3f7';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#e2b24a';
  ctx.fillRect(0, H * 0.455, W, H * 0.09);
  ctx.fillStyle = '#8f96a6';
  ctx.fillRect(0, H * 0.44, W, 2);
  ctx.fillRect(0, H * 0.545, W, 2);
  for (const u of [0.25, 0.75]) {
    ctx.fillStyle = '#7a8194';
    ctx.beginPath();
    ctx.ellipse(u * W, H * 0.25, 12, 9, 0, 0, TAU);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse((u + 0.25) * W, H * 0.75, 12, 9, 0, 0, TAU);
    ctx.fill();
  }
  return tex(c);
}

// ---------- 接币板顶上的计数牌 ----------

// 返回 { texture, draw(title, big, sub, color) }。draw 只在内容和上次不一样时才重画
export function signCanvas() {
  const W = 1024;
  const H = 208;
  const [c, ctx] = canvas(W, H);
  const texture = tex(c);
  let last = '';
  return {
    texture,
    aspect: W / H,
    draw(title, big, sub, color) {
      const key = `${title}|${big}|${sub}|${color}`;
      if (key === last) return false;
      last = key;
      ctx.clearRect(0, 0, W, H);
      // 左边：标题 + 说明；右边：大数字
      glowText(ctx, title, 30, 62, 62, color, color, { font: FONT_CJK, strokeW: 0.1, align: 'left' });
      glowText(ctx, sub, 32, 150, 38, '#ffffff', '#35e6ff', { font: FONT_CJK, strokeW: 0.12, weight: 700, align: 'left' });
      glowText(ctx, big, W - 30, H / 2 + 4, 132, '#fffbe0', color, { strokeW: 0.1, align: 'right', font: `${FONT_EN}, ${FONT_CJK}` });
      texture.needsUpdate = true;
      return true;
    },
  };
}
