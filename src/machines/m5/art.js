// 第五关的程序贴图（canvas 画的，全部是原创的抽象图形）。每张只在建场景时画一次，
// 唯一会重画的是接币板顶上的计数牌（signCanvas），而且只在内容变了的时候画。
// （原来三联机身用的 2048 × 2048 贴图集在雪山版里没人用了，第三期删掉了。）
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
  if (r.ball === 'gold') return { color: '#ffb400', text: '#fff6d0', kind: 'gold' };
  const n = r.coins || 0;
  const color = n >= 80 ? '#ff7a1a' : n >= 60 ? '#19c8c8' : n >= 50 ? '#37d67a' : '#ffb020';
  return { color, text: '#fffbe0', kind: 'coin' };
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
