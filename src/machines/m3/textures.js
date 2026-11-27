// 第三关「星轮弹珠机」用的程序贴图。和 src/textures.js 一样不依赖外部图片，全部是原创的抽象图形（星星、放射纹、菱格）。
// 每张贴图只在建场景时画一次，之后的动画全靠转网格、改材质颜色，不重画 canvas。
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

function seeded(seed) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

function mix(a, b, k) {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const ch = (s) => Math.round(((pa >> s) & 255) * (1 - k) + ((pb >> s) & 255) * k);
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}

function star(g, cx, cy, r, inner = 0.45, points = 5, rot = -Math.PI / 2) {
  g.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const a = (i * Math.PI) / points + rot;
    const rr = i % 2 ? r * inner : r;
    g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  g.closePath();
}

// 发光的描边
function neon(g, color, width, path, glow = 3) {
  g.save();
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.strokeStyle = color;
  g.shadowColor = color;
  g.shadowBlur = width * glow;
  g.lineWidth = width;
  g.beginPath();
  path(g);
  g.stroke();
  g.shadowBlur = 0;
  g.strokeStyle = 'rgba(255,255,255,0.85)';
  g.lineWidth = Math.max(1, width * 0.35);
  g.beginPath();
  path(g);
  g.stroke();
  g.restore();
}

// 带描边和光晕的字
function glowText(g, text, x, y, size, fill, glow, font = FONT_EN, stroke = 'rgba(10,6,30,0.95)') {
  g.save();
  g.font = `900 ${size}px ${font}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.lineWidth = size * 0.18;
  g.strokeStyle = stroke;
  g.strokeText(text, x, y);
  g.shadowColor = glow;
  g.shadowBlur = size * 0.4;
  g.fillStyle = fill;
  g.fillText(text, x, y);
  g.shadowBlur = size * 0.15;
  g.fillText(text, x, y);
  g.restore();
}

// ---------- 盘面（钉阵那一块）----------
// 风车一样的放射纹 + 一颗八角大星 + 两个小转盘底下的座圈。画布坐标 = 盘的局部坐标（y 朝下），半宽 = R
// pegs：钉子的位置。每颗钉子根部画一小团往左下拖的暗影（主光源在右上前方），和真的阴影叠在一起，钉子才像是扎在盘面上的
export function fieldTexture(R, spinners, pegs = []) {
  const S = 1024;
  const C = S / 2;
  const k = C / R;
  const [cv, g] = canvas(S, S);
  const bg = g.createRadialGradient(C, C, 0, C, C, C);
  bg.addColorStop(0, '#ff5fb0');
  bg.addColorStop(0.3, '#b13be0');
  bg.addColorStop(0.62, '#4a2bd0');
  bg.addColorStop(1, '#14125c');
  g.fillStyle = bg;
  g.fillRect(0, 0, S, S);

  // 风车：24 片略微弯曲的放射纹，深浅相间
  const N = 24;
  for (let i = 0; i < N; i++) {
    const a0 = (i / N) * TAU;
    const a1 = ((i + 1) / N) * TAU;
    g.beginPath();
    g.moveTo(C, C);
    for (let j = 0; j <= 16; j++) {
      const u = j / 16;
      const r = u * C * 1.05;
      const tw = u * 0.55; // 越往外越扭
      g.lineTo(C + Math.cos(a0 + tw) * r, C + Math.sin(a0 + tw) * r);
    }
    for (let j = 16; j >= 0; j--) {
      const u = j / 16;
      const r = u * C * 1.05;
      const tw = u * 0.55;
      g.lineTo(C + Math.cos(a1 + tw) * r, C + Math.sin(a1 + tw) * r);
    }
    g.closePath();
    g.fillStyle = i % 2 ? 'rgba(255,255,255,0.085)' : 'rgba(10,0,60,0.16)';
    g.fill();
  }

  // 同心的细圈和虚线圈
  g.lineWidth = 3;
  for (const [r, col, dash] of [
    [0.93, 'rgba(255,215,120,0.9)', null],
    [0.86, 'rgba(120,235,255,0.55)', [4, 14]],
    [0.6, 'rgba(255,255,255,0.28)', [2, 12]],
  ]) {
    g.strokeStyle = col;
    g.setLineDash(dash || []);
    g.beginPath();
    g.arc(C, C, r * C, 0, TAU);
    g.stroke();
  }
  g.setLineDash([]);

  // 中间的八角大星：两层，金边
  const big = (r, inner, rot, fill, edge) => {
    star(g, C, C, r, inner, 8, rot);
    g.fillStyle = fill;
    g.fill();
    g.lineWidth = 5;
    g.strokeStyle = edge;
    g.stroke();
  };
  g.save();
  g.shadowColor = '#ffd24a';
  g.shadowBlur = 30;
  big(C * 0.5, 0.42, -Math.PI / 2 + Math.PI / 8, 'rgba(60,20,150,0.55)', 'rgba(140,235,255,0.9)');
  const sg = g.createRadialGradient(C, C, 0, C, C, C * 0.42);
  sg.addColorStop(0, '#fff6c0');
  sg.addColorStop(0.45, '#ffc23a');
  sg.addColorStop(1, '#ff6a1a');
  big(C * 0.42, 0.4, -Math.PI / 2, sg, '#fff1b0');
  g.restore();
  // 星心
  const core = g.createRadialGradient(C - 6, C - 6, 2, C, C, C * 0.11);
  core.addColorStop(0, '#ffffff');
  core.addColorStop(0.5, '#ffe680');
  core.addColorStop(1, '#ff8a1a');
  g.fillStyle = core;
  g.beginPath();
  g.arc(C, C, C * 0.1, 0, TAU);
  g.fill();

  // 散落的小星星
  const rnd = seeded(31);
  for (let i = 0; i < 70; i++) {
    const a = rnd() * TAU;
    const r = (0.25 + rnd() * 0.72) * C;
    const sz = 4 + rnd() * 9;
    g.fillStyle = `rgba(255,${220 + Math.floor(rnd() * 35)},${150 + Math.floor(rnd() * 100)},${0.35 + rnd() * 0.5})`;
    star(g, C + Math.cos(a) * r, C + Math.sin(a) * r, sz, 0.42, rnd() < 0.5 ? 4 : 5, rnd() * TAU);
    g.fill();
  }

  // 钉子根部的暗影
  for (const p of pegs) {
    const x = C + p.x * k;
    const y = C - p.y * k;
    const r = p.r * k * 3.2;
    g.save();
    g.translate(x - r * 0.18, y + r * 0.5);
    g.scale(1, 1.5);
    const sh = g.createRadialGradient(0, 0, 0, 0, 0, r);
    sh.addColorStop(0, 'rgba(10,0,50,0.55)');
    sh.addColorStop(1, 'rgba(10,0,50,0)');
    g.fillStyle = sh;
    g.beginPath();
    g.arc(0, 0, r, 0, TAU);
    g.fill();
    g.restore();
  }

  // 小转盘底下的座圈：一圈深色的凹槽 + 亮边
  for (const s of spinners) {
    const x = C + s.x * k;
    const y = C - s.y * k;
    const r = (s.R + 0.16) * k;
    const sh = g.createRadialGradient(x, y, r * 0.5, x, y, r * 1.25);
    sh.addColorStop(0, 'rgba(8,4,40,0.85)');
    sh.addColorStop(0.8, 'rgba(8,4,40,0.6)');
    sh.addColorStop(1, 'rgba(8,4,40,0)');
    g.fillStyle = sh;
    g.beginPath();
    g.arc(x, y, r * 1.25, 0, TAU);
    g.fill();
    g.lineWidth = 5;
    g.strokeStyle = '#ffe9a0';
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.stroke();
    g.lineWidth = 2;
    g.strokeStyle = 'rgba(120,235,255,0.9)';
    g.beginPath();
    g.arc(x, y, r + 8, 0, TAU);
    g.stroke();
  }
  return tex(cv);
}

// ---------- 外圈（一圈坑）----------
// 正方形画布上画一个圆环，每个坑一个扇区（渐变底色 + 内框 + 文字），RingGeometry 的 UV 正好是平面投影。
// 文字的「上」朝向盘心：坑转到最下面时字是正的
export function ringTexture(items, Rin, Rout) {
  const S = 1024;
  const [cv, g] = canvas(S, S);
  const k = S / 2 / Rout;
  const c = S / 2;
  const n = items.length;
  const step = TAU / n;
  const r0 = Rin * k;
  const r1 = Rout * k;
  for (let i = 0; i < n; i++) {
    const it = items[i];
    const col = it.color || '#888888';
    // 画布 y 向下，所以角度取负
    const a0 = -i * step;
    const a1 = -(i + 1) * step;
    const sector = (ra, rb, pad) => {
      g.beginPath();
      g.arc(c, c, rb, a0 - pad / rb, a1 + pad / rb, true);
      g.arc(c, c, ra, a1 + pad / ra, a0 - pad / ra, false);
      g.closePath();
    };
    const grd = g.createRadialGradient(c, c, r0, c, c, r1);
    grd.addColorStop(0, mix(col, '#000000', 0.5));
    grd.addColorStop(0.5, mix(col, '#000000', 0.08));
    grd.addColorStop(1, mix(col, '#ffffff', 0.12));
    sector(r0, r1, 0);
    g.fillStyle = grd;
    g.fill();
    // 内框：一圈亮线，看起来像一块镶进去的牌子
    sector(r0 + 9, r1 - 7, 9);
    g.lineWidth = 3;
    g.strokeStyle = it.jackpot ? '#fff6b0' : 'rgba(255,255,255,0.55)';
    g.stroke();
    // 文字
    const am = -(i + 0.5) * step;
    const rm = (r0 + r1) / 2 + 3;
    g.save();
    g.translate(c + rm * Math.cos(am), c + rm * Math.sin(am));
    g.rotate(am - Math.PI / 2); // 字的「上」朝盘心
    // 文字可以用 '\n' 分行（「5分\n5币」）：几行上下排开（沿半径方向），中心还在格子正中
    const lines = String(it.text).split('\n');
    const txt = lines.join('');
    const cjk = /[^\x00-\xff×]/.test(txt);
    const longest = Math.max(...lines.map((l) => l.length));
    const size = lines.length > 1 ? 28 : longest > 2 ? 34 : cjk ? 42 : 50;
    g.font = `900 ${size}px ${cjk ? FONT_CJK : FONT_EN}`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.lineWidth = lines.length > 1 ? 6 : 8;
    lines.forEach((l, k) => {
      const ty = (k - (lines.length - 1) / 2) * size * 1.0;
      g.strokeStyle = 'rgba(10,6,30,0.85)';
      g.strokeText(l, 0, ty);
      g.fillStyle = it.jackpot ? '#fff6a0' : '#ffffff';
      g.fillText(l, 0, ty);
    });
    g.restore();
  }
  return tex(cv);
}

// ---------- 玻璃罩上的反光 ----------
// 几道斜着的柔光带，叠加混合贴在玻璃上
export function glareTexture() {
  const S = 512;
  const [cv, g] = canvas(S, S);
  g.fillStyle = '#000';
  g.fillRect(0, 0, S, S);
  g.save();
  g.translate(S / 2, S / 2);
  g.rotate(-0.62);
  for (const [y, h, a] of [
    [-150, 46, 0.5],
    [-92, 14, 0.28],
    [70, 80, 0.2],
    [150, 10, 0.16],
  ]) {
    const grd = g.createLinearGradient(0, y - h, 0, y + h);
    grd.addColorStop(0, 'rgba(255,255,255,0)');
    grd.addColorStop(0.5, `rgba(235,245,255,${a})`);
    grd.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grd;
    g.fillRect(-S, y - h, S * 2, h * 2);
  }
  g.restore();
  // 靠上的一弯月牙形高光
  const hl = g.createRadialGradient(S * 0.5, S * 0.02, S * 0.3, S * 0.5, S * 0.02, S * 0.52);
  hl.addColorStop(0, 'rgba(255,255,255,0)');
  hl.addColorStop(0.75, 'rgba(255,255,255,0.16)');
  hl.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = hl;
  g.fillRect(0, 0, S, S);
  return tex(cv);
}

// ---------- 顶上的招牌 ----------
// outline：招牌的外轮廓 [[x, y], ...]（世界坐标），box：{ x0, x1, y0, y1 } 是它的包围框（贴图铺满包围框）；
// titleW：标题最宽能占多少（世界单位）；marks：[[x, y, 半径], ...] 要画星星的位置（世界坐标）
export function signTexture(outline, box, title, sub, titleW, marks) {
  const W = 1536;
  const H = Math.round((W * (box.y1 - box.y0)) / (box.x1 - box.x0));
  const [cv, g] = canvas(W, H);
  const X = (x) => ((x - box.x0) / (box.x1 - box.x0)) * W;
  const Y = (y) => (1 - (y - box.y0) / (box.y1 - box.y0)) * H;
  const cx = W / 2;

  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#2a0f6e');
  bg.addColorStop(0.55, '#5a1596');
  bg.addColorStop(1, '#c0206e');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);

  // 从底边正中间放射出来的光芒
  const N = 30;
  for (let i = 0; i < N; i++) {
    if (i % 2) continue;
    const a0 = Math.PI + (i / N) * Math.PI;
    const a1 = Math.PI + ((i + 1) / N) * Math.PI;
    g.beginPath();
    g.moveTo(cx, H * 1.05);
    g.lineTo(cx + Math.cos(a0) * W, H * 1.05 + Math.sin(a0) * W);
    g.lineTo(cx + Math.cos(a1) * W, H * 1.05 + Math.sin(a1) * W);
    g.closePath();
    g.fillStyle = 'rgba(255,190,60,0.2)';
    g.fill();
  }
  // 菱格的两翼
  for (const s of [-1, 1]) {
    g.save();
    g.beginPath();
    g.rect(s < 0 ? 0 : W * 0.82, 0, W * 0.18, H);
    g.clip();
    const d = 46;
    for (let yy = -1; yy < H / d + 1; yy++) {
      for (let xx = -1; xx < (W * 0.2) / d + 1; xx++) {
        if ((xx + yy) & 1) continue;
        const px = (s < 0 ? 0 : W * 0.82) + xx * d;
        const py = yy * d;
        g.fillStyle = (xx * 3 + yy) % 3 === 0 ? 'rgba(53,230,255,0.5)' : 'rgba(255,210,74,0.45)';
        g.beginPath();
        g.moveTo(px, py - d * 0.9);
        g.lineTo(px + d * 0.9, py);
        g.lineTo(px, py + d * 0.9);
        g.lineTo(px - d * 0.9, py);
        g.closePath();
        g.fill();
      }
    }
    g.restore();
  }

  // 沿着外轮廓的两道霓虹边
  const trace = (inset) => (ctx) => {
    outline.forEach(([x, y], i) => {
      // 往包围框中心收一点
      const px = X(x) + (X(x) < cx ? inset : X(x) > cx ? -inset : 0);
      const py = Y(y) + (y > (box.y0 + box.y1) / 2 ? inset : -inset);
      if (i) ctx.lineTo(px, py);
      else ctx.moveTo(px, py);
    });
    ctx.closePath();
  };
  neon(g, '#35e6ff', 9, trace(20));
  neon(g, '#ffd24a', 5, trace(40), 2);

  // 标题：字号往下调到放得进拱形中间那一段为止
  const unit = W / (box.x1 - box.x0);
  const ty = Y(box.y0 + (box.y1 - box.y0) * 0.5);
  let size = 170;
  g.font = `900 ${size}px ${FONT_EN}`;
  while (size > 60 && g.measureText(title).width > titleW * unit) {
    size -= 4;
    g.font = `900 ${size}px ${FONT_EN}`;
  }
  const tg = g.createLinearGradient(0, ty - size * 0.5, 0, ty + size * 0.5);
  tg.addColorStop(0, '#fffbe0');
  tg.addColorStop(0.5, '#ffd84a');
  tg.addColorStop(1, '#ff8a1a');
  glowText(g, title, cx, ty, size, tg, '#ff3fb4');
  glowText(g, sub, cx, Y(box.y0 + (box.y1 - box.y0) * 0.17), 70, '#eaffff', '#35e6ff', FONT_CJK);

  // 星星
  g.save();
  g.shadowColor = '#fff1b8';
  g.shadowBlur = 24;
  g.fillStyle = '#fff6c8';
  for (const [x, y, r] of marks) {
    star(g, X(x), Y(y), r * unit);
    g.fill();
  }
  g.restore();
  return tex(cv);
}

// ---------- 装饰图集 ----------
// 一张 1024 × 1024 的图，机身上所有带图案的小面板都从它上面取一块（共用一个材质 = 一个 draw call）。
// 各块在图集里的范围（像素）见 ATLAS；m3/view.js 里按它换算 UV
export const ATLAS = {
  size: 1024,
  pillar: [0, 0, 256, 1024], // 立柱正面：菱格 + 星星
  side: [768, 0, 1024, 1024], // 立柱外侧面：人字纹
  coinL: [256, 0, 512, 256], // 进币盒正面（箭头朝右）
  coinR: [512, 0, 768, 256], // 进币盒正面（箭头朝左）
  lucky: [256, 256, 768, 448], // 接币斗正面的牌子
  silver: [256, 448, 512, 576], // 储球斗座上的小牌：钢球
  gold: [512, 448, 768, 576], // 储球斗座上的小牌：奖励球
  crown: [256, 576, 768, 832], // 盘顶正中、两根管子汇合处的牌子
  stripe: [256, 832, 768, 1024], // 斜条纹（进币盒的侧面和顶面）
};

export function atlasTexture() {
  const S = ATLAS.size;
  const [cv, g] = canvas(S, S);
  g.fillStyle = '#0b0820';
  g.fillRect(0, 0, S, S);
  const region = ([x0, y0, x1, y1], draw) => {
    g.save();
    g.beginPath();
    g.rect(x0, y0, x1 - x0, y1 - y0);
    g.clip();
    g.translate(x0, y0);
    draw(x1 - x0, y1 - y0);
    g.restore();
  };

  // 立柱正面：竖着的菱格（四种颜色轮换），每个菱形中间一颗小星，两边金线
  region(ATLAS.pillar, (w, h) => {
    const bg = g.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#3a148c');
    bg.addColorStop(0.5, '#7a1a9a');
    bg.addColorStop(1, '#3a148c');
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    const cols = ['#ff3fb4', '#35e6ff', '#ffd24a', '#7dff6a'];
    const dh = h / 8;
    for (let i = 0; i < 8; i++) {
      const cy = (i + 0.5) * dh;
      const col = cols[i % 4];
      g.beginPath();
      g.moveTo(w / 2, cy - dh * 0.5);
      g.lineTo(w * 0.86, cy);
      g.lineTo(w / 2, cy + dh * 0.5);
      g.lineTo(w * 0.14, cy);
      g.closePath();
      const dg = g.createLinearGradient(0, cy - dh / 2, 0, cy + dh / 2);
      dg.addColorStop(0, mix(col, '#ffffff', 0.35));
      dg.addColorStop(1, mix(col, '#000000', 0.25));
      g.fillStyle = dg;
      g.fill();
      g.lineWidth = 4;
      g.strokeStyle = 'rgba(255,255,255,0.75)';
      g.stroke();
      g.fillStyle = 'rgba(20,8,60,0.85)';
      star(g, w / 2, cy, dh * 0.22);
      g.fill();
    }
    g.fillStyle = '#ffd24a';
    g.fillRect(8, 0, 7, h);
    g.fillRect(w - 15, 0, 7, h);
  });

  // 立柱外侧面：往上的人字纹
  region(ATLAS.side, (w, h) => {
    g.fillStyle = '#1c1060';
    g.fillRect(0, 0, w, h);
    const cols = ['#35e6ff', '#ff3fb4', '#ffd24a'];
    const d = h / 12;
    for (let i = -1; i < 13; i++) {
      g.beginPath();
      g.moveTo(0, i * d + d);
      g.lineTo(w / 2, i * d + d * 0.35);
      g.lineTo(w, i * d + d);
      g.lineTo(w, i * d + d * 1.4);
      g.lineTo(w / 2, i * d + d * 0.75);
      g.lineTo(0, i * d + d * 1.4);
      g.closePath();
      g.fillStyle = cols[((i % 3) + 3) % 3];
      g.globalAlpha = 0.8;
      g.fill();
    }
    g.globalAlpha = 1;
  });

  // 进币盒正面：一枚硬币 + 指向机器里面的箭头
  const coinPanel = (dir) => (w, h) => {
    const bg = g.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#ff5a3a');
    bg.addColorStop(1, '#c0146e');
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    neon(g, '#ffe680', 6, (c) => c.roundRect(12, 12, w - 24, h - 24, 22), 2);
    // 硬币
    const cx = w / 2 - dir * 46;
    const cy = h * 0.4;
    const cg = g.createRadialGradient(cx - 10, cy - 10, 4, cx, cy, 50);
    cg.addColorStop(0, '#fff6c0');
    cg.addColorStop(0.6, '#ffc23a');
    cg.addColorStop(1, '#c97a10');
    g.fillStyle = cg;
    g.beginPath();
    g.arc(cx, cy, 50, 0, TAU);
    g.fill();
    g.lineWidth = 5;
    g.strokeStyle = '#8a4a00';
    g.stroke();
    g.fillStyle = '#a05a00';
    star(g, cx, cy, 26);
    g.fill();
    // 箭头
    g.save();
    g.translate(w / 2 + dir * 52, cy);
    g.scale(dir, 1);
    g.fillStyle = '#ffffff';
    g.shadowColor = '#ffffff';
    g.shadowBlur = 14;
    g.beginPath();
    g.moveTo(-26, -20);
    g.lineTo(6, -20);
    g.lineTo(6, -42);
    g.lineTo(52, 0);
    g.lineTo(6, 42);
    g.lineTo(6, 20);
    g.lineTo(-26, 20);
    g.closePath();
    g.fill();
    g.restore();
    glowText(g, '投 币', w / 2, h * 0.8, 50, '#fff6c8', '#ffb020', FONT_CJK);
  };
  region(ATLAS.coinL, coinPanel(1));
  region(ATLAS.coinR, coinPanel(-1));

  // 接币斗正面的牌子
  region(ATLAS.lucky, (w, h) => {
    const bg = g.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#ffdf5a');
    bg.addColorStop(1, '#ff9a1a');
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    g.lineWidth = 10;
    g.strokeStyle = '#c0146e';
    g.strokeRect(9, 9, w - 18, h - 18);
    glowText(g, '进 斗 抽 奖', w / 2, h * 0.52, 84, '#ffffff', '#ff2a8a', FONT_CJK, '#7a0a3e');
    g.fillStyle = '#c0146e';
    for (const x of [44, w - 44]) {
      star(g, x, h / 2, 24);
      g.fill();
    }
  });

  // 储球斗座上的小牌
  const tag = (text, c0, c1, glow) => (w, h) => {
    const bg = g.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, c0);
    bg.addColorStop(1, c1);
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    neon(g, '#ffffff', 4, (c) => c.roundRect(8, 8, w - 16, h - 16, 14), 2);
    glowText(g, text, w / 2, h * 0.54, 62, '#ffffff', glow, FONT_CJK);
  };
  region(ATLAS.silver, tag('钢 球', '#2a6cf0', '#12348a', '#35e6ff'));
  region(ATLAS.gold, tag('流 星', '#ff9a1a', '#c0146e', '#ffe680'));

  // 盘顶正中的牌子：一颗大星 + 两边的翅膀形光纹
  region(ATLAS.crown, (w, h) => {
    const bg = g.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#12348a');
    bg.addColorStop(1, '#3a148c');
    g.fillStyle = bg;
    g.fillRect(0, 0, w, h);
    for (const s of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        neon(g, i % 2 ? '#35e6ff' : '#ff3fb4', 6, (c) => {
          c.moveTo(w / 2 + s * 70, h * 0.5 + i * 14 - 20);
          c.quadraticCurveTo(w / 2 + s * 170, h * 0.2 + i * 26, w / 2 + s * 236, h * 0.3 + i * 34);
        });
      }
    }
    g.save();
    g.shadowColor = '#ffd24a';
    g.shadowBlur = 30;
    const sg = g.createRadialGradient(w / 2, h / 2, 4, w / 2, h / 2, 90);
    sg.addColorStop(0, '#ffffff');
    sg.addColorStop(0.5, '#ffe680');
    sg.addColorStop(1, '#ff9a1a');
    g.fillStyle = sg;
    star(g, w / 2, h / 2 + 4, 92);
    g.fill();
    g.restore();
  });

  // 斜条纹
  region(ATLAS.stripe, (w, h) => {
    g.fillStyle = '#ffd24a';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#c0146e';
    const d = 64;
    for (let x = -h; x < w + h; x += d) {
      g.beginPath();
      g.moveTo(x, h);
      g.lineTo(x + d / 2, h);
      g.lineTo(x + d / 2 + h, 0);
      g.lineTo(x + h, 0);
      g.closePath();
      g.fill();
    }
  });
  return tex(cv);
}
