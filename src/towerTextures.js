// 转盘塔（towerView.js）用的程序贴图。和 textures.js 一样不依赖外部图片，全部是原创的抽象图形。
// 每张贴图只在建塔时画一次，之后的动画全靠转网格、改材质颜色。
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

function tex(c, { srgb = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// 两个 #rrggbb 颜色按 k 混合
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

// 一个洞的奖励 → 它在塔上的颜色。硬币 = 金（数额越大越亮），红球 = 红，蓝球 = 蓝，通洞 = 紫，头奖 = 玫红
export function prizeStyle(item) {
  const r = (item && item.reward) || {};
  if (r.super) return { kind: 'pass', color: '#b65cff', text: '#f3e2ff' };
  if (item && item.jackpot) return { kind: 'jackpot', color: '#ff2d6f', text: '#fff3c4' };
  if (r.ball === 'red') return { kind: 'red', color: '#ff3040', text: '#ffe1e1' };
  if (r.ball === 'blue') return { kind: 'blue', color: '#3a8cff', text: '#e0eeff' };
  if (r.ball === 'gold') return { kind: 'gold', color: '#ffb400', text: '#fff6d0' };
  const n = r.coins || 0;
  const color = n >= 50 ? '#ffe45c' : n >= 30 ? '#ffd040' : n >= 20 ? '#ffb92e' : n >= 10 ? '#ffc23a' : '#f5a623';
  return { kind: 'coin', color, text: '#fff6d8' };
}

// 盘面的俯视贴图：每个洞一块扇形色块，洞口一圈亮边，轴帽上（够大的话）写奖励。
// 画布坐标就是盘的局部坐标：画布 x ↔ 盘的 x，画布 y ↔ 盘的 z，整张图的半宽 = 盘的外半径 t.band.r1
export function discTexture(t, items) {
  const SIZE = 512;
  const C = SIZE / 2;
  const S = C / t.band.r1;
  const n = t.holes.length;
  const half = Math.PI / n;
  const [c, ctx] = canvas(SIZE, SIZE);
  ctx.fillStyle = '#15161c';
  ctx.fillRect(0, 0, SIZE, SIZE);

  t.holes.forEach((h, k) => {
    const st = prizeStyle(items[k]);
    const g = ctx.createRadialGradient(C, C, t.band.r0 * S, C, C, C);
    g.addColorStop(0, mix(st.color, '#000000', 0.6));
    g.addColorStop(0.55, mix(st.color, '#000000', 0.3));
    g.addColorStop(1, mix(st.color, '#000000', 0.08));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(C, C);
    ctx.arc(C, C, C * 1.5, h.angle - half, h.angle + half);
    ctx.closePath();
    ctx.fill();
  });

  // 洞与洞之间的脊：一条亮线
  ctx.strokeStyle = 'rgba(255,255,255,0.6)';
  ctx.lineWidth = 3;
  t.holes.forEach((h) => {
    const a = h.angle + half;
    ctx.beginPath();
    ctx.moveTo(C + Math.cos(a) * t.band.r0 * S, C + Math.sin(a) * t.band.r0 * S);
    ctx.lineTo(C + Math.cos(a) * C, C + Math.sin(a) * C);
    ctx.stroke();
  });

  // 洞口的亮边（洞壁的那圈套筒也采样这里的颜色）
  t.holes.forEach((h, k) => {
    const st = prizeStyle(items[k]);
    ctx.strokeStyle = mix(st.color, '#ffffff', 0.18);
    ctx.lineWidth = 0.09 * S;
    ctx.beginPath();
    ctx.arc(C + h.x * S, C + h.z * S, (t.holeR + 0.035) * S, 0, TAU);
    ctx.stroke();
  });

  // 轴帽：压暗一点，外沿一圈金边，中心一颗金色的盖
  const hubR = t.hub.r * S;
  ctx.fillStyle = 'rgba(0,0,0,0.38)';
  ctx.beginPath();
  ctx.arc(C, C, hubR, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = '#ffd98a';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(C, C, hubR - 2, 0, TAU);
  ctx.stroke();
  if (t.hub.r >= 0.6) {
    // 轴帽够大：每个扇形里写上奖励（字头朝轴心，从外面往里看是正的）
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    t.holes.forEach((h, k) => {
      const st = prizeStyle(items[k]);
      // 文字可以用 '\n' 分行（「5分\n5币」）：几行上下排开，中心还在原来的位置
      const lines = String(items[k].text ?? '').split('\n');
      const longest = Math.max(...lines.map((l) => l.length));
      const fs = Math.round(hubR * (lines.length > 1 ? 0.12 : longest > 3 ? 0.15 : 0.18));
      ctx.save();
      ctx.translate(C + Math.cos(h.angle) * hubR * 0.72, C + Math.sin(h.angle) * hubR * 0.72);
      ctx.rotate(h.angle - Math.PI / 2);
      ctx.font = `900 ${fs}px ${FONT_EN}, ${FONT_CJK}`;
      ctx.fillStyle = mix(st.color, '#ffffff', 0.7);
      lines.forEach((l, i) => ctx.fillText(l, 0, (i - (lines.length - 1) / 2) * fs * 1.05));
      ctx.restore();
    });
  } else {
    t.holes.forEach((h, k) => {
      const st = prizeStyle(items[k]);
      ctx.fillStyle = mix(st.color, '#ffffff', 0.5);
      ctx.beginPath();
      ctx.arc(C + Math.cos(h.angle) * hubR * 0.7, C + Math.sin(h.angle) * hubR * 0.7, hubR * 0.13, 0, TAU);
      ctx.fill();
    });
  }
  const cap = ctx.createRadialGradient(C - 4, C - 4, 2, C, C, hubR * 0.3);
  cap.addColorStop(0, '#fff4c8');
  cap.addColorStop(1, '#c98a1a');
  ctx.fillStyle = cap;
  ctx.beginPath();
  ctx.arc(C, C, hubR * 0.3, 0, TAU);
  ctx.fill();
  return tex(c);
}

// 奖牌环（盘沿下面那圈跟着盘转的灯牌）的贴图：一格一个洞，写着这个洞的奖励。
// 底色是半透明的（透过它还能看见后面的漏斗），字和边框是实的。
// 第 k 个洞画在从右往左数的第 k 格：环的贴图坐标沿「从外面看的从左到右」排，而洞的角度是反着长的
export function bandTexture(items, aspect) {
  const W = 2048;
  const H = Math.max(48, Math.round(W / aspect));
  const n = items.length;
  const cw = W / n;
  const [c, ctx] = canvas(W, H);
  ctx.clearRect(0, 0, W, H);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  items.forEach((item, k) => {
    const st = prizeStyle(item);
    const x0 = (n - 1 - k) * cw;
    const cx = x0 + cw / 2;
    const special = st.kind === 'pass' || st.kind === 'jackpot';
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, rgba(st.color, special ? 0.62 : 0.4));
    g.addColorStop(1, rgba(st.color, special ? 0.3 : 0.12));
    ctx.fillStyle = g;
    ctx.fillRect(x0, 0, cw, H);
    // 上下两条亮边 + 格子之间的分隔
    ctx.fillStyle = mix(st.color, '#ffffff', 0.35);
    ctx.fillRect(x0, 0, cw, Math.max(3, H * 0.07));
    ctx.fillRect(x0, H - Math.max(3, H * 0.07), cw, Math.max(3, H * 0.07));
    ctx.fillStyle = 'rgba(8,8,14,0.9)';
    ctx.fillRect(x0 - 3, 0, 6, H);
    ctx.fillRect(x0 + cw - 3, 0, 6, H);

    // 环带只有一行高：分行的文字（「5分\n5币」）并成一行，太宽就缩字号
    const text = String(item.text ?? '').replace(/\n/g, ' ');
    let size = Math.round(H * 0.7);
    const cjk = /[^\x00-\xff×]/.test(text);
    ctx.font = `900 ${size}px ${cjk ? FONT_CJK : FONT_EN}`;
    const fitW = cw * 0.62; // 两侧还要留给小图标
    const w0 = ctx.measureText(text).width;
    if (w0 > fitW) {
      size = Math.floor((size * fitW) / w0);
      ctx.font = `900 ${size}px ${cjk ? FONT_CJK : FONT_EN}`;
    }
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(6,6,12,0.95)';
    ctx.lineWidth = size * 0.2;
    ctx.strokeText(text, cx, H * 0.53);
    ctx.shadowColor = st.color;
    ctx.shadowBlur = size * 0.35;
    ctx.fillStyle = st.text;
    ctx.fillText(text, cx, H * 0.53);
    ctx.shadowBlur = 0;

    // 两侧的小图标：通洞是往下的箭头，头奖是皇冠，其余是一颗和奖励同色的圆点
    const tw = ctx.measureText(text).width;
    for (const s of [-1, 1]) {
      const ix = cx + s * (tw / 2 + H * 0.5);
      if (Math.abs(ix - cx) > cw / 2 - H * 0.3) continue;
      const iy = H * 0.52;
      const ir = H * 0.2;
      ctx.fillStyle = st.text;
      if (st.kind === 'pass') {
        ctx.beginPath();
        ctx.moveTo(ix - ir, iy - ir * 0.8);
        ctx.lineTo(ix + ir, iy - ir * 0.8);
        ctx.lineTo(ix, iy + ir);
        ctx.closePath();
        ctx.fill();
      } else if (st.kind === 'jackpot') {
        crown(ctx, ix, iy, ir * 1.15);
        ctx.fillStyle = '#ffd24a';
        ctx.fill();
      } else {
        ctx.fillStyle = mix(st.color, '#ffffff', 0.25);
        ctx.beginPath();
        ctx.arc(ix, iy, ir * 0.6, 0, TAU);
        ctx.fill();
      }
    }
  });
  const t = tex(c);
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

// 底座正面的铭牌：塔的名字 + 颜色图例。water（第二关水上乐园）：碧蓝底 + 白边、名字换成 SPLASH TOWER
export function plateTexture(water = false) {
  const W = 512;
  const H = 640;
  const [c, ctx] = canvas(W, H);
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, water ? '#0a5a8a' : '#0d0b22');
  bg.addColorStop(1, water ? '#042a4a' : '#05050c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // 霓虹边框
  const frame = (inset, color, width) => {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.shadowColor = color;
    ctx.shadowBlur = width * 3;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.roundRect(inset, inset, W - inset * 2, H - inset * 2, 22);
    ctx.stroke();
    ctx.restore();
  };
  frame(14, water ? '#ffffff' : '#35e6ff', 6);
  frame(30, water ? '#ff4a5a' : '#ff3fb4', 3);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const glow = (text, y, size, fill, glowColor, font = FONT_EN) => {
    ctx.save();
    ctx.font = `900 ${size}px ${font}`;
    ctx.shadowColor = glowColor;
    ctx.shadowBlur = size * 0.45;
    ctx.fillStyle = fill;
    ctx.fillText(text, W / 2, y);
    ctx.fillText(text, W / 2, y);
    ctx.restore();
  };
  glow(water ? 'SPLASH' : 'TWIN', 92, 64, '#eaffff', '#35e6ff');
  glow(water ? 'TOWER' : 'ROULETTE', 160, 60, water ? '#fff6d0' : '#fff0fa', water ? '#ffb020' : '#ff3fb4');
  glow('★  LEVEL 2  ★', 226, 34, '#ffe9a8', '#ffb020'); // 不写中文关名（用户觉得难看）

  // 中间的装饰：一个带洞的小盘
  const cy = 318;
  ctx.save();
  ctx.strokeStyle = '#ffd24a';
  ctx.shadowColor = '#ffb020';
  ctx.shadowBlur = 14;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(W / 2, cy, 50, 0, TAU);
  ctx.stroke();
  const dots = ['#ffc23a', '#ff3040', '#ffc23a', '#3a8cff', '#ffc23a', '#b65cff'];
  dots.forEach((col, i) => {
    const a = (i / dots.length) * TAU - Math.PI / 2;
    ctx.fillStyle = col;
    ctx.shadowColor = col;
    ctx.beginPath();
    ctx.arc(W / 2 + Math.cos(a) * 31, cy + Math.sin(a) * 31, 9, 0, TAU);
    ctx.fill();
  });
  ctx.restore();

  // 图例
  const rows = [
    ['#ffc23a', '金洞', '积分 + 硬币'],
    ['#ff3040', '红洞', '红色小球'],
    ['#3a8cff', '蓝洞', '蓝色小球'],
    ['#b65cff', '紫洞', '掉进第二层'],
  ];
  rows.forEach(([col, name, what], i) => {
    const y = 412 + i * 50;
    ctx.save();
    ctx.fillStyle = col;
    ctx.shadowColor = col;
    ctx.shadowBlur = 16;
    ctx.beginPath();
    ctx.arc(92, y, 15, 0, TAU);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#0a0a12';
    ctx.beginPath();
    ctx.arc(92, y, 7, 0, TAU);
    ctx.fill();
    ctx.textAlign = 'left';
    ctx.font = `800 30px ${FONT_CJK}`;
    ctx.fillStyle = col;
    ctx.fillText(name, 124, y + 1);
    ctx.font = `600 27px ${FONT_CJK}`;
    ctx.fillStyle = '#d5dcf0';
    ctx.fillText(what, 212, y + 1);
  });
  return tex(c);
}

// 钢珠：很浅的灰底上一条金色腰线和两颗小圆点。镀铬球本身看不出在滚，有了这点花纹才看得出来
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

// 碗面：深浅相间的放射条纹（灰度，靠材质颜色上色），沿圆周重复
export function wedgeTexture(repeat = 16) {
  const [c, ctx] = canvas(64, 8);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, 32, 8);
  ctx.fillStyle = '#9da0aa';
  ctx.fillRect(32, 0, 32, 8);
  ctx.fillStyle = '#e9d9a0';
  ctx.fillRect(0, 0, 2, 8);
  ctx.fillRect(31, 0, 2, 8);
  ctx.fillRect(62, 0, 2, 8);
  const t = tex(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, 1);
  return t;
}
