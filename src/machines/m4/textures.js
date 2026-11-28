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

// ---------- 地台：深色的菱形格地毯（重复平铺） ----------
export function floorTexture() {
  const S = 256;
  const [c, x] = canvas(S, S);
  x.fillStyle = '#1a0838';
  x.fillRect(0, 0, S, S);
  // 斜着的菱形格：两种深浅
  for (let i = -1; i <= 2; i++) {
    for (let j = -1; j <= 2; j++) {
      const cx = i * (S / 2) + ((j & 1) ? S / 4 : 0);
      const cy = j * (S / 4);
      x.fillStyle = (i + j) & 1 ? '#3a1076' : '#24094e';
      diamond(x, cx, cy, S / 4 - 3, S / 4 - 3);
      x.fill();
    }
  }
  x.strokeStyle = 'rgba(255, 90, 200, 0.5)';
  x.lineWidth = 3;
  for (let i = -2; i <= 4; i++) {
    x.beginPath();
    x.moveTo(i * (S / 2), 0);
    x.lineTo(i * (S / 2) + S, S);
    x.moveTo(i * (S / 2) + S, 0);
    x.lineTo(i * (S / 2), S);
    x.stroke();
  }
  x.fillStyle = 'rgba(255, 194, 58, 0.85)';
  for (const [px, py] of [[0, 0], [S / 2, 0], [S, 0], [S / 4, S / 2], [(S * 3) / 4, S / 2], [0, S], [S / 2, S], [S, S]]) {
    star(x, px, py, 9, 0.42, 4, 0);
    x.fill();
  }
  // 菱形格中间的青色小星
  x.fillStyle = 'rgba(53, 230, 255, 0.55)';
  for (const [px, py] of [[S / 4, 0], [(S * 3) / 4, 0], [0, S / 2], [S / 2, S / 2], [S, S / 2], [S / 4, S], [(S * 3) / 4, S]]) {
    star(x, px, py, 5, 0.45, 4, 0);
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
// three 的 LatheGeometry 里 phi 处的点是 (r·sin φ, r·cos φ)，所以盘上方位角 a（从 +x 往 +z 量）对应 u = (π/2 − a) / 2π。
// 每格写 s.num（这一格实际发的数字）；marks = true 时，送小球的格子（s.ball）在数字靠里的一侧画一颗小球（ballY 是它的位置）；
// gold = true 是超级阶段那一张：格子里一圈金框、数字是金色的
export function pocketRingTexture(segs, { w = 4096, h = 256, numbers = true, font = 120, numY = 0.5, marks = false, ballY = 0.4, gold = false } = {}) {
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
      if (gold) {
        x.strokeStyle = '#ffd24a';
        x.lineWidth = Math.max(4, cw * 0.06);
        x.strokeRect(cx - cw / 2 + 6, 6, cw - 12, h - 12);
      }
      // 格子之间的金线
      x.fillStyle = '#f0c868';
      x.fillRect(cx - cw / 2, 0, 3, h);
      if (numbers) {
        x.save();
        x.translate(cx, h * (1 - numY));
        x.scale(-1, 1); // 贴图在 lathe 上是镜像的，字要反着写
        x.font = `900 ${font}px "Helvetica Neue", Arial, sans-serif`;
        x.textAlign = 'center';
        x.textBaseline = 'middle';
        const txt = String(s.num);
        const sc = Math.min(1, (cw * 0.9) / x.measureText(txt).width);
        x.scale(sc, 1);
        x.lineJoin = 'round';
        x.lineWidth = font * 0.12;
        x.strokeStyle = 'rgba(0,0,0,0.55)';
        x.strokeText(txt, 0, 0);
        x.fillStyle = gold ? '#ffe27a' : '#fff6dc';
        x.fillText(txt, 0, 0);
        x.restore();
      }
      if (marks && s.ball) {
        // 送小球的格子：一颗带白边的小球
        const r = Math.min(cw * 0.22, h * 0.1);
        const py = h * (1 - ballY);
        x.beginPath();
        x.arc(cx, py, r + 5, 0, TAU);
        x.fillStyle = '#ffffff';
        x.fill();
        const bg = x.createRadialGradient(cx - r * 0.3, py - r * 0.3, r * 0.1, cx, py, r);
        bg.addColorStop(0, s.color === 'red' ? '#ffb0b4' : '#8a90a4');
        bg.addColorStop(1, s.color === 'red' ? '#d0101e' : '#06060a');
        x.beginPath();
        x.arc(cx, py, r, 0, TAU);
        x.fillStyle = bg;
        x.fill();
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

// ---------- 标题灯牌：控制台顶上的一长条。只写关号和英文名（不写中文关名），下面一行是玩法说明 ----------
export const TITLE_W = 2048;
export const TITLE_H = 360;
export function titleStripTexture(cfg) {
  const W = TITLE_W;
  const H = TITLE_H;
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
  for (let i = -4; i < 30; i += 2) {
    x.fillStyle = 'rgba(255, 63, 180, 0.16)';
    x.fillRect(-300, i * 60, 3000, 60);
  }
  x.restore();
  const rnd = seeded(19);
  for (let i = 0; i < 60; i++) {
    x.fillStyle = `rgba(255, ${200 + rnd() * 55}, ${120 + rnd() * 120}, ${0.3 + rnd() * 0.6})`;
    star(x, rnd() * W, rnd() * H, 4 + rnd() * 10, 0.4, 4, rnd() * TAU);
    x.fill();
  }
  // 内框
  x.lineWidth = 10;
  x.strokeStyle = '#ffd24a';
  x.beginPath();
  x.roundRect(18, 18, W - 36, H - 36, 40);
  x.stroke();
  x.lineWidth = 4;
  x.strokeStyle = '#35e6ff';
  x.beginPath();
  x.roundRect(34, 34, W - 68, H - 68, 30);
  x.stroke();

  // 左边：关号；右边：英文大标题（金色渐变字）
  glowText(x, `LEVEL ${cfg.id}`, 250, 132, 78, '#7fe8ff', '#35e6ff', { font: FONT_EN, maxW: 360 });
  x.save();
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  const title = cfg.subtitle || '';
  let size = 124;
  x.font = `900 ${size}px ${FONT_EN}`;
  const maxW = W - 600;
  const tw = x.measureText(title).width;
  if (tw > maxW) {
    size = Math.floor((size * maxW) / tw);
    x.font = `900 ${size}px ${FONT_EN}`;
  }
  const tx = W / 2 + 200;
  const ty = 132;
  x.lineJoin = 'round';
  x.lineWidth = 22;
  x.strokeStyle = '#3a0a00';
  x.strokeText(title, tx, ty);
  x.lineWidth = 9;
  x.strokeStyle = '#ff3fb4';
  x.strokeText(title, tx, ty);
  const tg = x.createLinearGradient(0, ty - 60, 0, ty + 60);
  tg.addColorStop(0, '#fff8c8');
  tg.addColorStop(0.5, '#ffd24a');
  tg.addColorStop(1, '#ff8a1e');
  x.fillStyle = tg;
  x.shadowColor = '#ffb02e';
  x.shadowBlur = 30;
  x.fillText(title, tx, ty);
  x.restore();
  // 底下一行：三个彩色的圆点 + 说明（红是币、黑是分、0 是超级）
  const ly = 268;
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
  const cols = [
    ['#c0101e', '#ff9aa0', '红格数字 = 硬币', '#ffd0d0'],
    ['#0a0a10', '#8a90a4', '黑格数字 = 积分', '#e6eaf4'],
    ['#0a8a40', '#9affc0', '绿 0 = 超级轮盘', '#b8ffd0'],
  ];
  cols.forEach(([c0, c1, text, fill], i) => {
    const px = 200 + i * 620;
    dot(px, c0, c1);
    glowText(x, text, px + 50, ly, 62, fill, null, { maxW: 500, align: 'left' });
  });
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

// ---------- 帆上的规则屏（m4/display.js）：藏宝图 / 羊皮纸画风 ----------
// 第三期：原来是霓虹机柜的紫底发光字，和藏宝岛不搭。现在四个画面（平时、超级、红色狂热、黑色老虎机）
// 统一成一张旧羊皮纸：做旧的底色、水渍、烧焦的毛边、淡淡的经纬线和罗盘玫瑰水印，字是深褐色的墨水衬线字，
// 红 / 黑 / 绿三种格子画成三枚火漆印。横幅是一条羊皮纸飘带，「出币 ×N」是一块烙字的小木牌，数字也是墨水字。

const SERIF = '"Georgia", "Times New Roman", "Songti SC", "STSong", serif';
const INK = '#3a2210';
const INK_RED = '#9a1a12';

export const SCREEN_W = 1024;
export const SCREEN_H = 592;

// 羊皮纸底：tone 给整张纸染一点色（超级 = 偏金、狂热 = 偏红、老虎机 = 偏灰）
function parchment(x, W, H, seed, tone = null) {
  const rnd = seeded(seed);
  const g = x.createRadialGradient(W / 2, H / 2, H * 0.15, W / 2, H / 2, W * 0.65);
  g.addColorStop(0, '#f4e6c4');
  g.addColorStop(0.65, '#e6cf9e');
  g.addColorStop(1, '#b98d55');
  x.fillStyle = g;
  x.fillRect(0, 0, W, H);
  if (tone) {
    x.fillStyle = tone;
    x.fillRect(0, 0, W, H);
  }
  // 纤维 + 斑点
  for (let i = 0; i < 900; i++) {
    x.fillStyle = rnd() < 0.5 ? `rgba(120,80,30,${0.03 + rnd() * 0.05})` : `rgba(255,248,225,${0.05 + rnd() * 0.08})`;
    const w = 2 + rnd() * 14;
    x.fillRect(rnd() * W, rnd() * H, w, 1 + rnd() * 2);
  }
  // 水渍（几个淡褐色的圈）
  for (let i = 0; i < 6; i++) {
    const cx = rnd() * W;
    const cy = rnd() * H;
    const r = 30 + rnd() * 90;
    const sg = x.createRadialGradient(cx, cy, r * 0.6, cx, cy, r);
    sg.addColorStop(0, 'rgba(150,100,40,0.0)');
    sg.addColorStop(0.85, 'rgba(150,100,40,0.10)');
    sg.addColorStop(1, 'rgba(150,100,40,0)');
    x.fillStyle = sg;
    x.fillRect(cx - r, cy - r, r * 2, r * 2);
  }
  // 淡淡的经纬线
  x.strokeStyle = 'rgba(110,70,30,0.12)';
  x.lineWidth = 1.5;
  for (let i = 1; i < 8; i++) {
    x.beginPath();
    x.moveTo((i * W) / 8, 0);
    x.lineTo((i * W) / 8, H);
    x.stroke();
  }
  for (let i = 1; i < 5; i++) {
    x.beginPath();
    x.moveTo(0, (i * H) / 5);
    x.lineTo(W, (i * H) / 5);
    x.stroke();
  }
  // 右下角的罗盘玫瑰水印
  compassRose(x, W - 120, H - 110, 92, 'rgba(110,70,30,0.16)');
  // 烧焦的毛边：沿四边一圈不规则的深色，再往外一点更黑
  const edge = (d, col) => {
    x.fillStyle = col;
    x.beginPath();
    const pts = [];
    const n = 80;
    for (let i = 0; i < n; i++) pts.push([(i / n) * W, d + rnd() * d * 0.9]);
    for (let i = 0; i < n; i++) pts.push([W - d - rnd() * d * 0.9, (i / n) * H]);
    for (let i = 0; i < n; i++) pts.push([W - (i / n) * W, H - d - rnd() * d * 0.9]);
    for (let i = 0; i < n; i++) pts.push([d + rnd() * d * 0.9, H - (i / n) * H]);
    x.rect(0, 0, W, H);
    x.moveTo(pts[0][0], pts[0][1]);
    for (const p of pts.reverse()) x.lineTo(p[0], p[1]);
    x.closePath();
    x.fill('evenodd');
  };
  edge(26, 'rgba(120,70,25,0.35)');
  edge(12, 'rgba(60,30,8,0.75)');
  // 内框：两道墨线
  x.strokeStyle = 'rgba(70,40,15,0.55)';
  x.lineWidth = 3;
  x.strokeRect(46, 40, W - 92, H - 80);
  x.lineWidth = 1.5;
  x.strokeRect(56, 50, W - 112, H - 100);
}

// 罗盘玫瑰（十六个尖）
function compassRose(x, cx, cy, r, col) {
  x.save();
  x.fillStyle = col;
  x.strokeStyle = col;
  x.lineWidth = 2;
  x.beginPath();
  x.arc(cx, cy, r * 0.78, 0, TAU);
  x.stroke();
  x.beginPath();
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * TAU - Math.PI / 2;
    const rr = k % 4 === 0 ? r : k % 2 === 0 ? r * 0.62 : r * 0.38;
    x.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
    const b = a + TAU / 32;
    x.lineTo(cx + Math.cos(b) * r * 0.12, cy + Math.sin(b) * r * 0.12);
  }
  x.closePath();
  x.fill();
  x.restore();
}

// 墨水衬线字（一层很淡的晕开 + 实字）
function ink(x, text, px, py, size, color = INK, { align = 'center', maxW = Infinity, weight = 700, font = SERIF } = {}) {
  x.save();
  x.textAlign = align;
  x.textBaseline = 'middle';
  x.font = `${weight} ${size}px ${font}`;
  const tw = x.measureText(text).width;
  if (tw > maxW) x.font = `${weight} ${Math.floor((size * maxW) / tw)}px ${font}`;
  x.globalAlpha = 0.25;
  x.lineJoin = 'round';
  x.lineWidth = Math.max(2, size * 0.06);
  x.strokeStyle = color;
  x.strokeText(text, px, py);
  x.globalAlpha = 1;
  x.fillStyle = color;
  x.fillText(text, px, py);
  x.restore();
}

// 一条两头卷起来的花饰横线（标题下面）
function flourish(x, cx, y, w, col = 'rgba(70,40,15,0.7)') {
  x.save();
  x.strokeStyle = col;
  x.lineWidth = 3;
  x.beginPath();
  x.moveTo(cx - w / 2, y);
  x.lineTo(cx + w / 2, y);
  x.stroke();
  for (const s of [-1, 1]) {
    x.beginPath();
    x.arc(cx + (s * w) / 2 + s * 10, y - 4, 10, 0, TAU);
    x.stroke();
  }
  x.fillStyle = col;
  x.beginPath();
  x.moveTo(cx, y - 9);
  x.lineTo(cx + 14, y);
  x.lineTo(cx, y + 9);
  x.lineTo(cx - 14, y);
  x.closePath();
  x.fill();
  x.restore();
}

// 火漆印：一团不规则的蜡 + 压出来的圆 + 中间的字 / 记号
function waxSeal(x, cx, cy, r, base, hi, mark = '', markCol = 'rgba(255,240,220,0.85)') {
  x.save();
  x.fillStyle = base;
  x.beginPath();
  for (let k = 0; k < 18; k++) {
    const a = (k / 18) * TAU;
    const rr = r * (1 + 0.1 * Math.sin(k * 2.7) + 0.06 * Math.cos(k * 5.1));
    x.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  x.closePath();
  x.fill();
  const g = x.createRadialGradient(cx - r * 0.3, cy - r * 0.35, r * 0.1, cx, cy, r * 0.8);
  g.addColorStop(0, hi);
  g.addColorStop(1, base);
  x.fillStyle = g;
  x.beginPath();
  x.arc(cx, cy, r * 0.74, 0, TAU);
  x.fill();
  x.strokeStyle = 'rgba(0,0,0,0.35)';
  x.lineWidth = 3;
  x.stroke();
  if (mark) {
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.font = `700 ${Math.round(r * 0.9)}px ${SERIF}`;
    x.fillStyle = markCol;
    x.fillText(mark, cx, cy + r * 0.05);
  } else {
    compassRose(x, cx, cy, r * 0.55, 'rgba(255,240,220,0.35)');
  }
  x.restore();
}

const SEAL = {
  red: ['#a3151a', '#e8606a'],
  black: ['#1a1716', '#6a625a'],
  green: ['#13693a', '#5cc48a'],
  gold: ['#a8740e', '#ffd86a'],
};

// 平时：很短的图例（红 = 币、黑 = 分、绿 0 = 超级）。规则的完整说明在新手教程里（src/tutorial.js），屏幕上不写大段字
export function idleScreenTexture(wheelCfg) {
  void wheelCfg;
  const W = SCREEN_W;
  const H = SCREEN_H;
  const [c, x] = canvas(W, H);
  parchment(x, W, H, 11);
  ink(x, '轮盘奖励', W / 2, 104, 64, INK, { weight: 800 });
  flourish(x, W / 2, 150, 360);
  const row = (y, seal, mark, text) => {
    waxSeal(x, 250, y, 42, SEAL[seal][0], SEAL[seal][1], mark);
    ink(x, text, 330, y + 2, 56, INK, { align: 'left', maxW: W - 420, weight: 700 });
    // 一条虚线的「航线」从印到字
    x.save();
    x.setLineDash([6, 8]);
    x.strokeStyle = 'rgba(70,40,15,0.35)';
    x.lineWidth = 2;
    x.beginPath();
    x.moveTo(120, y);
    x.lineTo(200, y);
    x.stroke();
    x.restore();
  };
  row(232, 'red', '', '红格 = 硬币');
  row(348, 'black', '', '黑格 = 积分');
  row(464, 'green', '0', '绿 0 = 超级轮盘');
  return texture(c);
}

// 超级阶段：纸染成偏金，四角描金
export function superScreenTexture(wheelCfg) {
  const W = SCREEN_W;
  const H = SCREEN_H;
  const [c, x] = canvas(W, H);
  parchment(x, W, H, 23, 'rgba(255,190,60,0.16)');
  x.strokeStyle = '#b8860b';
  x.lineWidth = 7;
  x.strokeRect(64, 58, W - 128, H - 116);
  for (const [px, py] of [[64, 58], [W - 64, 58], [64, H - 58], [W - 64, H - 58]]) waxSeal(x, px, py, 22, SEAL.gold[0], SEAL.gold[1]);
  ink(x, wheelCfg.superName, W / 2, 128, 96, INK_RED, { weight: 800 });
  flourish(x, W / 2, 188, 420, 'rgba(150,30,20,0.7)');
  ink(x, `${wheelCfg.superBalls} 球齐发 · 盘上数字 ×${wheelCfg.superMult}`, W / 2, 268, 52, INK, { maxW: W - 200 });
  ink(x, '红 = 币　黑 = 分　绿 0 = 再来一批', W / 2, 360, 50, INK, { maxW: W - 200 });
  const cb = wheelCfg.combo;
  if (cb) ink(x, `${cb.need} 球同色：红 +${cb.coins} 币 · 黑 +${cb.points} 分`, W / 2, 448, 46, INK_RED, { maxW: W - 200 });
  return texture(c);
}

// 红色狂热：纸边染红；中间留给一排火漆印（连射灯）和累计数字（display.js 里用网格摆）
export function feverScreenTexture(red) {
  const W = SCREEN_W;
  const H = SCREEN_H;
  const [c, x] = canvas(W, H);
  parchment(x, W, H, 37, 'rgba(200,40,20,0.10)');
  ink(x, red.name, W / 2, 112, 88, INK_RED, { weight: 800 });
  flourish(x, W / 2, 166, 380, 'rgba(150,30,20,0.7)');
  ink(x, `免费连射 ${red.shots} 枚 · 护栏升起`, W / 2, 210, 40, INK, { maxW: W - 200 });
  ink(x, `进筐每枚 +${red.perBasket} ${red.payAs === 'points' ? '分' : '枚硬币'}`, W / 2, 500, 46, INK_RED, { maxW: W - 200 });
  return texture(c);
}

// 黑色老虎机：纸上画一个木框的窗口（窗口里面留黑，转轮的网格盖在上面）
// win: { x0, y0, x1, y1 }（0 ~ 1，贴图坐标，y 从上往下）
export function slotScreenTexture(blue, win) {
  const W = SCREEN_W;
  const H = SCREEN_H;
  const [c, x] = canvas(W, H);
  parchment(x, W, H, 51, 'rgba(60,60,70,0.10)');
  ink(x, blue.name, W / 2, 74, 52, INK, { weight: 800 });
  const fx = win.x0 * W - 16;
  const fy = win.y0 * H - 16;
  const fw = (win.x1 - win.x0) * W + 32;
  const fh = (win.y1 - win.y0) * H + 32;
  // 木框
  const wg = x.createLinearGradient(0, fy, 0, fy + fh);
  wg.addColorStop(0, '#7a4a22');
  wg.addColorStop(0.5, '#5a3214');
  wg.addColorStop(1, '#3e220c');
  x.fillStyle = wg;
  x.beginPath();
  x.roundRect(fx - 10, fy - 10, fw + 20, fh + 20, 14);
  x.fill();
  x.fillStyle = '#120a04';
  x.fillRect(fx + 6, fy + 6, fw - 12, fh - 12);
  // 框上的铆钉
  x.fillStyle = '#c89a48';
  for (const [px, py] of [[fx, fy], [fx + fw, fy], [fx, fy + fh], [fx + fw, fy + fh]]) {
    x.beginPath();
    x.arc(px, py, 7, 0, TAU);
    x.fill();
  }
  // 中线两头的红墨箭头
  const ly = ((win.y0 + win.y1) / 2) * H;
  x.fillStyle = INK_RED;
  for (const [ax, dir] of [[fx - 14, 1], [fx + fw + 14, -1]]) {
    x.beginPath();
    x.moveTo(ax, ly);
    x.lineTo(ax - dir * 30, ly - 20);
    x.lineTo(ax - dir * 30, ly + 20);
    x.closePath();
    x.fill();
  }
  ink(x, `三连 ×${blue.tripleMult}`, W / 2, H - 66, 40, INK_RED, { maxW: W - 200 });
  return texture(c);
}

// 老虎机的转轮带：象牙色的骨牌 + 墨水数字，最大的数字贴金箔。贴图里第 k 格的中心在 v = (k + 0.5) / n（k 越大越靠上）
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
      g.addColorStop(0.5, '#e8b83a');
      g.addColorStop(1, '#6a4a04');
    } else {
      g.addColorStop(0, '#6a5a44');
      g.addColorStop(0.5, k % 2 ? '#f2e6cc' : '#e6d6b4');
      g.addColorStop(1, '#6a5a44');
    }
    x.fillStyle = g;
    x.fillRect(0, y0, CW, CH);
    x.fillStyle = 'rgba(40,20,6,0.7)';
    x.fillRect(0, y0, CW, 3);
    x.fillRect(0, y0 + CH - 3, CW, 3);
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.font = `800 100px ${SERIF}`;
    x.fillStyle = top ? '#3a1a00' : INK;
    x.fillText(String(v), CW / 2, y0 + CH / 2 + 6);
  });
  const t = texture(c);
  t.wrapT = THREE.RepeatWrapping;
  return t;
}

// 结果横幅：一条两头卷起来的羊皮纸飘带，每换一条内容重画一次（不是每帧）。
// style: normal | super | red | blue（这一关的 blue 是黑球）：只换墨色和飘带边的颜色
const BANNER_STYLES = {
  normal: [INK, '#6a3c14'],
  super: ['#8a1a0e', '#b8860b'],
  red: ['#9a1a12', '#9a1a12'],
  blue: ['#141210', '#3a3632'],
};
export function makeBanner() {
  const W = 1024;
  const H = 200;
  const [c, x] = canvas(W, H);
  const tex = texture(c);
  const draw = (text, style = 'normal') => {
    const [inkCol, edge] = BANNER_STYLES[style] || BANNER_STYLES.normal;
    x.clearRect(0, 0, W, H);
    // 两头卷起来的尾巴（颜色深一点，在后面）
    for (const s of [-1, 1]) {
      const ex = s < 0 ? 0 : W;
      x.fillStyle = '#b48a52';
      x.beginPath();
      x.moveTo(ex + -s * 110, 50);
      x.lineTo(ex + -s * 4, 46);
      x.lineTo(ex + -s * 40, 100);
      x.lineTo(ex + -s * 4, 156);
      x.lineTo(ex + -s * 110, 152);
      x.closePath();
      x.fill();
    }
    // 飘带本体：上下两条略弯的边
    const g = x.createLinearGradient(0, 24, 0, 176);
    g.addColorStop(0, '#f2e2bc');
    g.addColorStop(0.5, '#ead4a2');
    g.addColorStop(1, '#cfae74');
    x.fillStyle = g;
    x.beginPath();
    x.moveTo(70, 34);
    x.quadraticCurveTo(W / 2, 14, W - 70, 34);
    x.lineTo(W - 70, 166);
    x.quadraticCurveTo(W / 2, 186, 70, 166);
    x.closePath();
    x.fill();
    x.lineWidth = 6;
    x.strokeStyle = edge;
    x.stroke();
    // 卷口的阴影
    for (const s of [-1, 1]) {
      const ex = s < 0 ? 70 : W - 70;
      x.fillStyle = 'rgba(80,45,15,0.35)';
      x.fillRect(ex - (s < 0 ? 0 : 14), 34, 14, 132);
    }
    ink(x, text, W / 2, H / 2 + 4, 92, inkCol, { maxW: W - 220, weight: 800 });
    tex.needsUpdate = true;
  };
  return { texture: tex, draw, aspect: W / H };
}

// 「出币 ×N」的小木牌：深色木板 + 烙出来的字 + 一枚金币。返回的格式和核心的 payoutPlateTexture 一样
export function plankPlateTexture() {
  const W = 768;
  const H = 176;
  const [c, x] = canvas(W, H);
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#8a5a2c');
  g.addColorStop(1, '#5a3618');
  x.fillStyle = g;
  x.beginPath();
  x.roundRect(10, 14, W - 20, H - 28, 18);
  x.fill();
  const rnd = seeded(77);
  for (let i = 0; i < 26; i++) {
    x.strokeStyle = `rgba(40,20,6,${0.1 + rnd() * 0.15})`;
    x.lineWidth = 1 + rnd() * 2;
    const y = 20 + rnd() * (H - 40);
    x.beginPath();
    x.moveTo(14, y);
    x.bezierCurveTo(W * 0.3, y + 4, W * 0.6, y - 4, W - 14, y + 2);
    x.stroke();
  }
  x.lineWidth = 6;
  x.strokeStyle = '#2e1a08';
  x.stroke();
  // 金币
  const cg = x.createRadialGradient(80, H / 2 - 12, 6, 92, H / 2, 50);
  cg.addColorStop(0, '#fff2b0');
  cg.addColorStop(1, '#c8901a');
  x.fillStyle = cg;
  x.beginPath();
  x.arc(92, H / 2, 46, 0, TAU);
  x.fill();
  x.strokeStyle = '#7a5208';
  x.lineWidth = 4;
  x.stroke();
  star(x, 92, H / 2, 24);
  x.fillStyle = '#a8740e';
  x.fill();
  ink(x, '出币', 160, H / 2 + 4, 74, '#f0d8a8', { align: 'left', weight: 800 });
  return { texture: texture(c), aspect: W / H, digitsX: 0.7 };
}

// 数字贴图集（墨水衬线字）：格子顺序和核心 textures.js 的 DIGIT_GLYPHS 一样（display.js 按下标取字），
// 白字 + 很细的深色描边，颜色靠材质的 color 上（羊皮纸上用深褐 / 暗红，木牌上用米黄）
export function inkDigitAtlasTexture(glyphs) {
  const CW = 96;
  const CH = 128;
  const n = glyphs.length;
  const [c, x] = canvas(CW * n, CH);
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.lineJoin = 'round';
  for (let i = 0; i < n; i++) {
    const ch = glyphs[i];
    const cx = CW * i + CW / 2;
    x.font = /[一-鿿]/.test(ch) ? `800 78px ${SERIF}` : `800 112px ${SERIF}`;
    x.save();
    x.beginPath();
    x.rect(CW * i, 0, CW, CH);
    x.clip();
    x.lineWidth = 5;
    x.strokeStyle = 'rgba(40,20,6,0.5)';
    x.strokeText(ch, cx, CH / 2 + 6);
    x.fillStyle = '#ffffff';
    x.fillText(ch, cx, CH / 2 + 6);
    x.restore();
  }
  return { texture: texture(c), count: n, aspect: CW / CH };
}
