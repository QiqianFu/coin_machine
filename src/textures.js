// 程序生成的贴图（不依赖任何外部图片资源）。
// 图案全部是原创的抽象元素：星星、箭头、折线、硬币、小球。
import * as THREE from 'three';

const FONT_CJK = '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", "Helvetica Neue", sans-serif';
const FONT_EN = '"Arial Black", "Helvetica Neue", Impact, sans-serif';

const CYAN = '#35e6ff';
const MAGENTA = '#ff3fb4';
const GOLDC = '#ffd24a';

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}

function tex(c, { repeat, srgb = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(repeat[0], repeat[1]);
  }
  t.anisotropy = 8;
  return t;
}

// 固定种子的随机数：贴图每次生成都一样
function seeded(seed) {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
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

// 霓虹灯管：一层带辉光的彩色粗线 + 一层发白的细芯
function neon(ctx, color, width, path, glow = 3) {
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = color;
  ctx.shadowColor = color;
  ctx.shadowBlur = width * glow;
  ctx.lineWidth = width;
  ctx.beginPath();
  path(ctx);
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  ctx.lineWidth = Math.max(1, width * 0.3);
  ctx.beginPath();
  path(ctx);
  ctx.stroke();
  ctx.restore();
}

function polyline(pts) {
  return (ctx) => {
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  };
}

// 拉丝金属底：一堆很淡的平行细线
function brushed(ctx, w, h, base, { lines = 500, vertical = false, seed = 11, strength = 0.05 } = {}) {
  const rnd = seeded(seed);
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < lines; i++) {
    const v = rnd() > 0.5 ? 255 : 0;
    ctx.fillStyle = `rgba(${v},${v},${v},${rnd() * strength})`;
    if (vertical) ctx.fillRect(rnd() * w, 0, 1 + rnd(), h);
    else ctx.fillRect(0, rnd() * h, w, 1 + rnd());
  }
}

// ---------- 硬币 ----------

// 硬币正反面：颜色贴图（灰度，靠材质颜色上色）+ 凹凸贴图。kind: 'star' 金币 | 'gem' 红宝石币
export function coinFaceTextures(kind = 'star') {
  const S = 256;
  const [c, x] = canvas(S, S);
  const [b, y] = canvas(S, S);
  const m = S / 2;

  x.fillStyle = '#d8d8d8';
  x.fillRect(0, 0, S, S);
  y.fillStyle = '#606060';
  y.fillRect(0, 0, S, S);

  // 外圈凸边
  x.lineWidth = 16;
  x.strokeStyle = '#ffffff';
  x.beginPath();
  x.arc(m, m, m - 8, 0, Math.PI * 2);
  x.stroke();
  y.lineWidth = 18;
  y.strokeStyle = '#ffffff';
  y.beginPath();
  y.arc(m, m, m - 9, 0, Math.PI * 2);
  y.stroke();

  // 内圈点珠
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    const px = m + Math.cos(a) * (m - 30);
    const py = m + Math.sin(a) * (m - 30);
    x.fillStyle = '#f4f4f4';
    x.beginPath();
    x.arc(px, py, 4, 0, Math.PI * 2);
    x.fill();
    y.fillStyle = '#d0d0d0';
    y.beginPath();
    y.arc(px, py, 4.5, 0, Math.PI * 2);
    y.fill();
  }

  if (kind === 'gem') {
    // 中央的切面宝石
    const gem = (ctx) => {
      ctx.beginPath();
      ctx.moveTo(m - 38, m - 46);
      ctx.lineTo(m + 38, m - 46);
      ctx.lineTo(m + 70, m - 10);
      ctx.lineTo(m, m + 66);
      ctx.lineTo(m - 70, m - 10);
      ctx.closePath();
    };
    x.fillStyle = '#ffffff';
    gem(x);
    x.fill();
    x.strokeStyle = '#a0a0a0';
    x.lineWidth = 3;
    x.stroke();
    x.beginPath();
    x.moveTo(m - 70, m - 10);
    x.lineTo(m + 70, m - 10);
    x.moveTo(m - 38, m - 46);
    x.lineTo(m - 22, m - 10);
    x.lineTo(m, m + 66);
    x.lineTo(m + 22, m - 10);
    x.lineTo(m + 38, m - 46);
    x.stroke();
    y.fillStyle = '#f0f0f0';
    gem(y);
    y.fill();
  } else {
    // 中央星形
    x.fillStyle = '#ffffff';
    star(x, m, m + 4, 62);
    x.fill();
    x.strokeStyle = '#b8b8b8';
    x.lineWidth = 3;
    x.stroke();
    y.fillStyle = '#f0f0f0';
    star(y, m, m + 4, 62);
    y.fill();
  }

  return { map: tex(c), bump: tex(b, { srgb: false }) };
}

// 硬币侧面的滚花
export function coinEdgeBump() {
  const [c, x] = canvas(64, 8);
  for (let i = 0; i < 64; i += 4) {
    x.fillStyle = i % 8 ? '#404040' : '#d0d0d0';
    x.fillRect(i, 0, 4, 8);
  }
  return tex(c, { repeat: [10, 1], srgb: false });
}

// ---------- 金属件 ----------

// 第二层台面：拉丝不锈钢
export function steelTexture() {
  const S = 256;
  const [c, x] = canvas(S, S);
  brushed(x, S, S, '#b9c0ca', { lines: 600, strength: 0.06 });
  return tex(c, { repeat: [1, 1] });
}

// 推板顶面：拉丝不锈钢 + 蚀刻的前进箭头
export function shelfTexture() {
  const S = 256;
  const [c, x] = canvas(S, S);
  brushed(x, S, S, '#b4bbc6', { lines: 600, vertical: true, strength: 0.06 });
  x.strokeStyle = 'rgba(40, 48, 66, 0.35)';
  x.lineWidth = 10;
  x.lineJoin = 'miter';
  for (const oy of [40, 168]) {
    x.beginPath();
    x.moveTo(64, oy);
    x.lineTo(128, oy + 44);
    x.lineTo(192, oy);
    x.stroke();
  }
  return tex(c, { repeat: [4, 3.5] });
}

// 推板前脸：横向拉丝 + 底部一条细警示纹
export function pusherFrontTexture() {
  const W = 512;
  const H = 64;
  const [c, x] = canvas(W, H);
  brushed(x, W, H, '#c2c8d2', { lines: 160, strength: 0.08, seed: 5 });
  x.fillStyle = 'rgba(255,255,255,0.18)';
  x.fillRect(0, 0, W, 4);
  // 警示纹
  x.save();
  x.beginPath();
  x.rect(0, H - 12, W, 12);
  x.clip();
  x.fillStyle = '#f2c230';
  x.fillRect(0, H - 12, W, 12);
  x.fillStyle = '#1c1c22';
  for (let i = -H; i < W + H; i += 32) {
    x.beginPath();
    x.moveTo(i, H);
    x.lineTo(i + 16, H);
    x.lineTo(i + 28, H - 12);
    x.lineTo(i + 12, H - 12);
    x.closePath();
    x.fill();
  }
  x.restore();
  return tex(c, { repeat: [2, 1] });
}

// ---------- 钉板后面的屏幕 ----------

// 屏幕背景。geom: { w, h } 屏幕的世界尺寸，{ cx, cy } 转盘中心在贴图里的相对位置（0~1，y 向下），
// r 转盘半径占屏幕宽度的比例。mode: 'normal' 霓虹紫蓝 | 'super' 红金
export function screenTexture(mode, geom, skin = null) {
  if (skin && SCREEN_SKINS[skin]) return skinScreenTexture(mode, geom, SCREEN_SKINS[skin]);
  const W = 512;
  const H = Math.round((W * geom.h) / geom.w);
  const [c, x] = canvas(W, H);
  const cx = geom.cx * W;
  const cy = geom.cy * H;
  const R = geom.r * W;
  const rnd = seeded(mode === 'super' ? 23 : 7);
  const sup = mode === 'super';

  const g = x.createLinearGradient(0, 0, 0, H);
  if (sup) {
    g.addColorStop(0, '#4a0a1c');
    g.addColorStop(0.5, '#2c0612');
    g.addColorStop(1, '#3a1204');
  } else {
    g.addColorStop(0, '#22124f');
    g.addColorStop(0.5, '#141a52');
    g.addColorStop(1, '#0a1238');
  }
  x.fillStyle = g;
  x.fillRect(0, 0, W, H);

  // 从转盘中心放射出去的光带
  x.save();
  x.translate(cx, cy);
  const rays = sup ? 24 : 16;
  for (let i = 0; i < rays; i++) {
    if (i % 2) continue;
    const a0 = (i / rays) * Math.PI * 2;
    const a1 = ((i + 1) / rays) * Math.PI * 2;
    x.fillStyle = sup ? 'rgba(255, 190, 60, 0.10)' : 'rgba(120, 140, 255, 0.05)';
    x.beginPath();
    x.moveTo(0, 0);
    x.lineTo(Math.cos(a0) * 1200, Math.sin(a0) * 1200);
    x.lineTo(Math.cos(a1) * 1200, Math.sin(a1) * 1200);
    x.closePath();
    x.fill();
  }
  x.restore();

  // 霓虹折线：贴着四边走，中间留给转盘
  const A = sup ? GOLDC : MAGENTA;
  const B = sup ? '#ff6a3c' : CYAN;
  const m = 26;
  neon(x, A, 5, polyline([[m, H * 0.36], [m, m + 40], [m + 40, m], [W * 0.3, m]]));
  neon(x, B, 5, polyline([[W - m, H * 0.36], [W - m, m + 40], [W - m - 40, m], [W * 0.7, m]]));
  neon(x, B, 5, polyline([[m, H * 0.66], [m, H - m - 40], [m + 40, H - m], [W * 0.36, H - m]]));
  neon(x, A, 5, polyline([[W - m, H * 0.66], [W - m, H - m - 40], [W - m - 40, H - m], [W * 0.64, H - m]]));
  // 两侧的折线闪电
  neon(x, B, 4, polyline([[m + 30, H * 0.4], [m + 62, H * 0.45], [m + 30, H * 0.5], [m + 62, H * 0.55], [m + 30, H * 0.6]]));
  neon(x, A, 4, polyline([[W - m - 30, H * 0.4], [W - m - 62, H * 0.45], [W - m - 30, H * 0.5], [W - m - 62, H * 0.55], [W - m - 30, H * 0.6]]));
  // 底部指向出口的大箭头
  for (let i = 0; i < 3; i++) {
    const y0 = cy + R + 46 + i * 34;
    if (y0 + 30 > H - m - 10) break;
    neon(x, i % 2 ? A : B, 4, polyline([[cx - 70 + i * 12, y0], [cx, y0 + 26], [cx + 70 - i * 12, y0]]));
  }

  // 顶部标题（两个雨刮器之间）
  x.save();
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.font = `900 34px ${FONT_EN}`;
  x.shadowColor = sup ? '#ff7a1a' : MAGENTA;
  x.shadowBlur = 16;
  x.fillStyle = sup ? '#ffe9a0' : '#ffe0f4';
  x.fillText(sup ? 'SUPER' : 'LUCKY', cx, m + 44);
  x.shadowColor = sup ? GOLDC : CYAN;
  x.fillStyle = sup ? '#fff3c4' : '#d8fbff';
  x.fillText('SPIN', cx, m + 82);
  x.restore();

  // 星星
  for (let i = 0; i < (sup ? 60 : 36); i++) {
    const px = rnd() * W;
    const py = rnd() * H;
    if (Math.hypot(px - cx, py - cy) < R + 12) continue;
    const r = 2 + rnd() * (sup ? 7 : 5);
    x.fillStyle = sup
      ? `rgba(255, ${200 + rnd() * 55}, ${90 + rnd() * 80}, ${0.35 + rnd() * 0.5})`
      : `rgba(${180 + rnd() * 75}, ${200 + rnd() * 55}, 255, ${0.25 + rnd() * 0.45})`;
    star(x, px, py, r, 0.3, 4);
    x.fill();
  }

  // 转盘背后的暗圈 + 一圈光环
  const rg = x.createRadialGradient(cx, cy, R * 0.9, cx, cy, R * 1.25);
  rg.addColorStop(0, 'rgba(0,0,0,0.55)');
  rg.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = rg;
  x.beginPath();
  x.arc(cx, cy, R * 1.25, 0, Math.PI * 2);
  x.fill();
  neon(x, sup ? GOLDC : CYAN, 3, (ctx) => ctx.arc(cx, cy, R + 14, 0, Math.PI * 2), 4);

  // 四周压暗
  const vg = x.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 0.75);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.45)');
  x.fillStyle = vg;
  x.fillRect(0, 0, W, H);

  return tex(c);
}

// ---------- 显示器换皮（第三期：第一关火山、第二关水上乐园的显示器要和场景对上，不能是霓虹机柜的样子）----------
// look.screen.skin = 'volcano' | 'water'。只换底图、盘面、横幅的配色和纹样，排版 / 节目 / 动画都不变。
// variant：'normal' | 'super' | 'red' | 'blue'（转盘普通 / 超级、红色狂热、蓝色老虎机的底图）
export const SCREEN_SKINS = {
  volcano: {
    name: 'volcano',
    // screen.js 用的发光色（光晕、跑马灯、流动箭头、切换节目的闪光）
    tint: { normal: 0xff8a30, super: 0xffd060, red: 0xff4a2a, blue: 0x5ab8ff },
    bg: {
      normal: ['#1c1210', '#0c0707', '#160806'],
      super: ['#4a1606', '#220802', '#3a1004'],
      red: ['#4a0806', '#200404', '#360804'],
      blue: ['#0e1626', '#06080e', '#0c1220'],
    },
    glow: { normal: '#ff7a1a', super: '#ffd04a', red: '#ff3a1a', blue: '#4ab0ff' },
    band: '#2c2422', // 石框的底色
    seg: (i, mode) => (mode === 'super' ? (i % 2 ? ['#c8520c', '#4a1404'] : ['#e09a1c', '#5a2806']) : i % 2 ? ['#4a3a34', '#1a1210'] : ['#7a2a12', '#2a0c06']),
    outer: { normal: '#100a08', super: '#2a0c02' },
    rim: { normal: ['#ff7a1a', '#ffb24a'], super: ['#ffd04a', '#ff7a1a'] },
    line: { normal: 'rgba(255, 150, 70, 0.8)', super: 'rgba(255, 225, 140, 0.9)' },
    pin: { normal: '#ffd8a0', super: '#fff0b0' },
    hub: ['#4a3a34', '#120c0a', '#ffb24a'],
    banner: {
      normal: ['rgba(44, 30, 26, 0.95)', 'rgba(16, 10, 8, 0.95)', '#ff8a2a', '#ffe8c8'],
      super: ['rgba(120, 44, 4, 0.95)', 'rgba(60, 14, 2, 0.95)', '#ffd04a', '#fff0b0'],
    },
    plate: ['rgba(60, 30, 14, 0.95)', 'rgba(24, 10, 4, 0.95)', '#ffb24a'],
    reel: [['#2a1e1a', '#4a3a34'], ['#1e1412', '#3a2a24']],
    title: ['LAVA', 'SPIN'],
  },
  water: {
    name: 'water',
    tint: { normal: 0x5ae8ff, super: 0xffc24a, red: 0xff5a6a, blue: 0x4aa8ff },
    bg: {
      normal: ['#0c6a9a', '#0a4a7e', '#06305a'],
      super: ['#d0602a', '#9a2c4a', '#4a1450'],
      red: ['#a81a2a', '#6a0c1c', '#3a0612'],
      blue: ['#0a4aa0', '#06286a', '#041640'],
    },
    glow: { normal: '#8af4ff', super: '#ffe07a', red: '#ffb0b8', blue: '#9ad8ff' },
    band: '#f4f8fb',
    seg: (i, mode) => (mode === 'super' ? (i % 2 ? ['#ff8a4a', '#a83a1a'] : ['#ffc24a', '#b8700a']) : i % 2 ? ['#1aa8d8', '#0a5a8a'] : ['#10c8b0', '#06706a']),
    outer: { normal: '#e8f4fa', super: '#fff0d8' },
    rim: { normal: ['#ff3a4a', '#ffffff'], super: ['#ff3a4a', '#ffd04a'] },
    line: { normal: 'rgba(255, 255, 255, 0.85)', super: 'rgba(255, 245, 200, 0.9)' },
    pin: { normal: '#ffffff', super: '#fff4c0' },
    hub: ['#ffffff', '#c8dde8', '#ff3a4a'],
    banner: {
      normal: ['rgba(10, 120, 170, 0.95)', 'rgba(4, 60, 110, 0.95)', '#ffffff', '#ffffff'],
      super: ['rgba(220, 100, 40, 0.95)', 'rgba(150, 40, 70, 0.95)', '#ffe07a', '#fff8e0'],
    },
    plate: ['rgba(10, 100, 150, 0.95)', 'rgba(4, 50, 90, 0.95)', '#ffd04a'],
    reel: [['#e8f4fa', '#ffffff'], ['#cfe6f2', '#f0f8fc']],
    reelInk: '#0a4a7e',
    title: ['SPLASH', 'SPIN'],
  },
  // 第六关淘金峡谷：木板广告牌（横木板 + 木纹 + 钉子、刻花木框、四角警长星、油灯的暖光）。
  // noWheel：这一关的屏幕不画转盘（screen: 'plain'），底图上不画转盘的光环 / 指向出口的箭头，正中画一块招牌
  western: {
    name: 'western',
    noWheel: true,
    tint: { normal: 0xffb347, super: 0xffd060, red: 0xff5030, blue: 0x6ac8ff },
    bg: {
      normal: ['#6a4022', '#4a2a14', '#33190a'],
      super: ['#8a5a14', '#5a3608', '#3a2004'],
      red: ['#7a2412', '#4a1208', '#2a0804'],
      blue: ['#24405a', '#162a3e', '#0c1826'],
    },
    glow: { normal: '#ffb347', super: '#ffd84a', red: '#ff6a3a', blue: '#7ad0ff' },
    band: '#2a170a',
    seg: (i, mode) => (mode === 'super' ? (i % 2 ? ['#d8901c', '#6a3a06'] : ['#f0c040', '#7a4a08']) : i % 2 ? ['#8a5a2a', '#3a2010'] : ['#b8402a', '#4a140a']),
    outer: { normal: '#2a170a', super: '#4a2a06' },
    rim: { normal: ['#ffb347', '#ffe0a0'], super: ['#ffd84a', '#ff9a2a'] },
    line: { normal: 'rgba(255, 210, 150, 0.8)', super: 'rgba(255, 235, 160, 0.9)' },
    pin: { normal: '#ffe8c0', super: '#fff2c0' },
    hub: ['#8a5a2a', '#2a170a', '#ffb347'],
    banner: {
      normal: ['rgba(110, 66, 30, 0.96)', 'rgba(52, 28, 12, 0.96)', '#ffc860', '#fff0d0'],
      super: ['rgba(150, 96, 20, 0.96)', 'rgba(80, 46, 6, 0.96)', '#ffe070', '#fff6d8'],
    },
    plate: ['rgba(96, 58, 26, 0.96)', 'rgba(44, 24, 10, 0.96)', '#ffc860'],
    reel: [['#f2e2c0', '#fff6e0'], ['#e6d2a8', '#f8ecd0']],
    reelInk: '#4a2a10',
    title: ['GOLD', 'RUSH'],
  },
};

// 主题底图：渐变 + 纹理（岩石斑块和熔岩裂缝 / 水下光斑和气泡）+ 一圈主题边框（刻纹石框 / 白瓷砖）
function skinBackground(x, W, H, sk, variant) {
  const rnd = seeded(variant === 'super' ? 31 : variant === 'red' ? 37 : variant === 'blue' ? 43 : 29);
  const bg = sk.bg[variant] || sk.bg.normal;
  const glow = sk.glow[variant] || sk.glow.normal;
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, bg[0]);
  g.addColorStop(0.5, bg[1]);
  g.addColorStop(1, bg[2]);
  x.fillStyle = g;
  x.fillRect(0, 0, W, H);
  const m = 24; // 边框宽
  if (sk.name === 'volcano') {
    // 黑曜石的斑块和斜向的玻璃光泽
    for (let i = 0; i < 260; i++) {
      const k = rnd();
      x.fillStyle = `rgba(${90 + 60 * k}, ${70 + 40 * k}, ${60 + 30 * k}, ${0.04 + rnd() * 0.06})`;
      x.beginPath();
      x.arc(rnd() * W, rnd() * H, 6 + rnd() * 30, 0, Math.PI * 2);
      x.fill();
    }
    x.save();
    x.rotate(-0.35);
    for (let i = 0; i < 5; i++) {
      x.fillStyle = 'rgba(255, 235, 220, 0.035)';
      x.fillRect(-200, rnd() * H * 1.2, W * 2, 10 + rnd() * 30);
    }
    x.restore();
    // 熔岩裂缝：折线 + 辉光
    for (let k = 0; k < 9; k++) {
      let px = m + rnd() * (W - 2 * m);
      let py = m + rnd() * (H - 2 * m);
      const pts = [[px, py]];
      for (let j = 0; j < 7; j++) {
        px += (rnd() - 0.5) * 60;
        py += 10 + rnd() * 40;
        pts.push([px, py]);
      }
      neon(x, glow, 1.6 + rnd() * 1.6, polyline(pts), 4);
    }
    // 石框：玄武岩的底 + 倒角 + 刻进去的锯齿纹（填着熔岩）
    x.save();
    x.beginPath();
    x.rect(0, 0, W, H);
    x.rect(m, m, W - 2 * m, H - 2 * m);
    x.clip('evenodd');
    x.fillStyle = sk.band;
    x.fillRect(0, 0, W, H);
    for (let i = 0; i < 400; i++) {
      const k = rnd();
      x.fillStyle = `rgba(${20 + 70 * k}, ${16 + 56 * k}, ${14 + 50 * k}, 0.5)`;
      x.fillRect(rnd() * W, rnd() * H, 2 + rnd() * 5, 2 + rnd() * 5);
    }
    x.restore();
    x.lineWidth = 3;
    x.strokeStyle = 'rgba(255, 230, 210, 0.22)';
    x.strokeRect(3, 3, W - 6, H - 6);
    x.strokeStyle = 'rgba(0, 0, 0, 0.7)';
    x.strokeRect(m - 2, m - 2, W - 2 * m + 4, H - 2 * m + 4);
    const zig = (x0, y0, x1, y1) => {
      const L = Math.hypot(x1 - x0, y1 - y0);
      const n = Math.max(2, Math.round(L / 16));
      const ux = (x1 - x0) / L;
      const uy = (y1 - y0) / L;
      const pts = [];
      for (let i = 0; i <= n; i++) {
        const o = i % 2 ? 5 : -5;
        pts.push([x0 + ((x1 - x0) * i) / n - uy * o, y0 + ((y1 - y0) * i) / n + ux * o]);
      }
      neon(x, glow, 1.4, polyline(pts), 3);
    };
    const c = m / 2;
    zig(c + 8, c, W - c - 8, c);
    zig(c + 8, H - c, W - c - 8, H - c);
    zig(c, c + 8, c, H - c - 8);
    zig(W - c, c + 8, W - c, H - c - 8);
    for (const [cx, cy] of [[c, c], [W - c, c], [c, H - c], [W - c, H - c]]) {
      x.fillStyle = glow;
      x.shadowColor = glow;
      x.shadowBlur = 8;
      star(x, cx, cy, 8, 0.4, 4);
      x.fill();
      x.shadowBlur = 0;
    }
  } else if (sk.name === 'western') {
    // 横木板：每块板一道深色的缝、几条木纹、两头一颗钉子
    const bh = 42;
    for (let y = 0; y < H; y += bh) {
      const k = 0.85 + rnd() * 0.3;
      x.fillStyle = `rgba(${40 * k}, ${22 * k}, ${8 * k}, 0.35)`;
      x.fillRect(0, y, W, bh);
      for (let j = 0; j < 7; j++) {
        x.strokeStyle = `rgba(30, 14, 4, ${0.12 + rnd() * 0.18})`;
        x.lineWidth = 1 + rnd() * 1.5;
        x.beginPath();
        const yy = y + 4 + rnd() * (bh - 8);
        x.moveTo(0, yy);
        for (let px = 0; px <= W; px += 32) x.lineTo(px, yy + Math.sin(px * 0.02 + j) * 2.5);
        x.stroke();
      }
      x.fillStyle = 'rgba(16, 8, 2, 0.75)';
      x.fillRect(0, y + bh - 3, W, 3);
      for (const nx of [m + 14, W - m - 14]) {
        x.fillStyle = 'rgba(40, 30, 24, 0.9)';
        x.beginPath();
        x.arc(nx, y + bh / 2, 3.5, 0, Math.PI * 2);
        x.fill();
        x.fillStyle = 'rgba(200, 180, 150, 0.5)';
        x.beginPath();
        x.arc(nx - 1, y + bh / 2 - 1, 1.4, 0, Math.PI * 2);
        x.fill();
      }
    }
    // 油灯照出来的暖光（中间亮、四周暗）
    const lg = x.createRadialGradient(W / 2, H * 0.35, 20, W / 2, H * 0.45, H * 0.75);
    lg.addColorStop(0, 'rgba(255, 190, 110, 0.22)');
    lg.addColorStop(1, 'rgba(0, 0, 0, 0.35)');
    x.fillStyle = lg;
    x.fillRect(0, 0, W, H);
    // 刻花木框：深色框 + 一道金色细线 + 四角的警长星
    x.save();
    x.beginPath();
    x.rect(0, 0, W, H);
    x.rect(m, m, W - 2 * m, H - 2 * m);
    x.clip('evenodd');
    x.fillStyle = sk.band;
    x.fillRect(0, 0, W, H);
    for (let i = 0; i < 300; i++) {
      x.fillStyle = `rgba(${90 + rnd() * 60}, ${54 + rnd() * 30}, ${20 + rnd() * 20}, 0.25)`;
      x.fillRect(rnd() * W, rnd() * H, 6 + rnd() * 20, 1.5);
    }
    x.restore();
    x.lineWidth = 3;
    x.strokeStyle = glow;
    x.globalAlpha = 0.75;
    x.strokeRect(m - 5, m - 5, W - 2 * m + 10, H - 2 * m + 10);
    x.globalAlpha = 1;
    x.strokeStyle = 'rgba(0, 0, 0, 0.6)';
    x.strokeRect(m - 1, m - 1, W - 2 * m + 2, H - 2 * m + 2);
    const c = m / 2;
    for (const [cx, cy] of [[c, c], [W - c, c], [c, H - c], [W - c, H - c]]) {
      x.fillStyle = glow;
      x.shadowColor = glow;
      x.shadowBlur = 6;
      star(x, cx, cy, 9, 0.45, 5);
      x.fill();
      x.shadowBlur = 0;
    }
  } else {
    // 水下的光斑网（焦散）+ 气泡
    x.save();
    x.globalCompositeOperation = 'lighter';
    for (let k = 0; k < 26; k++) {
      const y0 = rnd() * H;
      const amp = 8 + rnd() * 18;
      const f = 0.01 + rnd() * 0.03;
      const ph = rnd() * 6;
      x.strokeStyle = `rgba(160, 240, 255, ${0.05 + rnd() * 0.08})`;
      x.lineWidth = 2 + rnd() * 3;
      x.beginPath();
      for (let px = 0; px <= W; px += 8) x.lineTo(px, y0 + Math.sin(px * f + ph) * amp + Math.sin(px * f * 2.7 + ph) * amp * 0.4);
      x.stroke();
    }
    x.restore();
    for (let i = 0; i < 40; i++) {
      x.strokeStyle = `rgba(220, 250, 255, ${0.2 + rnd() * 0.35})`;
      x.lineWidth = 1.5;
      x.beginPath();
      x.arc(m + rnd() * (W - 2 * m), m + rnd() * (H - 2 * m), 2 + rnd() * 7, 0, Math.PI * 2);
      x.stroke();
    }
    // 白瓷砖框：方砖 + 砖缝，隔几块一块蓝砖；四个角是红白救生圈
    x.save();
    x.beginPath();
    x.rect(0, 0, W, H);
    x.rect(m, m, W - 2 * m, H - 2 * m);
    x.clip('evenodd');
    x.fillStyle = '#7ab8d0';
    x.fillRect(0, 0, W, H);
    const tw = m / 2;
    for (let ty = 0; ty < H; ty += tw) {
      for (let tx = 0; tx < W; tx += tw) {
        const k = 0.9 + rnd() * 0.1;
        x.fillStyle = (Math.floor(tx / tw) + Math.floor(ty / tw)) % 7 === 0 ? `rgb(${40 * k},${150 * k},${215 * k})` : `rgb(${244 * k},${248 * k},${251 * k})`;
        x.fillRect(tx + 1, ty + 1, tw - 2, tw - 2);
      }
    }
    x.restore();
    x.strokeStyle = 'rgba(0, 40, 70, 0.6)';
    x.lineWidth = 3;
    x.strokeRect(m - 1, m - 1, W - 2 * m + 2, H - 2 * m + 2);
    for (const [cx, cy] of [[m, m], [W - m, m], [m, H - m], [W - m, H - m]]) {
      for (let k = 0; k < 8; k++) {
        x.strokeStyle = k % 2 ? '#ffffff' : '#ff3a4a';
        x.lineWidth = 9;
        x.beginPath();
        x.arc(cx, cy, 15, (k / 8) * Math.PI * 2, ((k + 1) / 8) * Math.PI * 2);
        x.stroke();
      }
    }
  }
}

// 换皮后的转盘底图（排版同 screenTexture：转盘中心 geom.cx / cy，半径 geom.r）
function skinScreenTexture(mode, geom, sk) {
  const W = 512;
  const H = Math.round((W * geom.h) / geom.w);
  const [c, x] = canvas(W, H);
  const cx = geom.cx * W;
  const cy = geom.cy * H;
  const R = geom.r * W;
  const sup = mode === 'super';
  const variant = sup ? 'super' : 'normal';
  skinBackground(x, W, H, sk, variant);
  const glow = sk.glow[variant];
  if (sk.noWheel) {
    // 不画转盘的屏幕（第六关）：正中一块招牌（标题 + 一颗大星 + 一行小星），结果横幅 / 计数牌压在上面
    x.save();
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.lineJoin = 'round';
    x.font = `900 64px ${FONT_EN}`;
    x.lineWidth = 9;
    x.strokeStyle = '#1a0a02';
    x.shadowColor = glow;
    x.shadowBlur = 18;
    const [t1, t2] = sup ? ['SUPER', 'BALLOONS'] : sk.title;
    x.strokeText(t1, W / 2, H * 0.2);
    x.fillStyle = '#ffe8c0';
    x.fillText(t1, W / 2, H * 0.2);
    x.font = `900 ${sup ? 46 : 64}px ${FONT_EN}`;
    x.strokeText(t2, W / 2, H * 0.2 + 70);
    x.fillStyle = glow;
    x.fillText(t2, W / 2, H * 0.2 + 70);
    x.shadowBlur = 24;
    x.fillStyle = glow;
    star(x, W / 2, H * 0.55, 58, 0.45, 5);
    x.fill();
    x.shadowBlur = 0;
    x.fillStyle = '#2a1404';
    star(x, W / 2, H * 0.55, 30, 0.45, 5);
    x.fill();
    for (let i = -2; i <= 2; i++) {
      x.fillStyle = glow;
      star(x, W / 2 + i * 46, H * 0.74, 12, 0.45, 5);
      x.fill();
    }
    x.restore();
    return tex(c);
  }
  // 放射光带（很淡）
  x.save();
  x.translate(cx, cy);
  for (let i = 0; i < 20; i += 2) {
    const a0 = (i / 20) * Math.PI * 2;
    const a1 = ((i + 1) / 20) * Math.PI * 2;
    x.fillStyle = sk.name === 'water' ? 'rgba(255,255,255,0.05)' : sup ? 'rgba(255, 190, 60, 0.08)' : 'rgba(255, 120, 40, 0.05)';
    x.beginPath();
    x.moveTo(0, 0);
    x.lineTo(Math.cos(a0) * 1200, Math.sin(a0) * 1200);
    x.lineTo(Math.cos(a1) * 1200, Math.sin(a1) * 1200);
    x.closePath();
    x.fill();
  }
  x.restore();
  // 底部指向出口的箭头
  for (let i = 0; i < 3; i++) {
    const y0 = cy + R + 46 + i * 34;
    if (y0 + 30 > H - 40) break;
    neon(x, glow, 4, polyline([[cx - 70 + i * 12, y0], [cx, y0 + 26], [cx + 70 - i * 12, y0]]), 3);
  }
  // 标题
  x.save();
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.font = `900 34px ${FONT_EN}`;
  x.lineJoin = 'round';
  x.lineWidth = 6;
  x.strokeStyle = sk.name === 'water' ? '#06305a' : '#1a0804';
  x.shadowColor = glow;
  x.shadowBlur = 14;
  const [t1, t2] = sup ? ['SUPER', 'SPIN'] : sk.title;
  x.strokeText(t1, cx, 70);
  x.fillStyle = sk.name === 'water' ? '#ffffff' : '#ffe0b0';
  x.fillText(t1, cx, 70);
  x.strokeText(t2, cx, 108);
  x.fillStyle = glow;
  x.fillText(t2, cx, 108);
  x.restore();
  // 转盘背后的暗圈 + 一圈光环
  const rg = x.createRadialGradient(cx, cy, R * 0.9, cx, cy, R * 1.25);
  rg.addColorStop(0, 'rgba(0,0,0,0.5)');
  rg.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = rg;
  x.beginPath();
  x.arc(cx, cy, R * 1.25, 0, Math.PI * 2);
  x.fill();
  neon(x, glow, 3, (ctx) => ctx.arc(cx, cy, R + 14, 0, Math.PI * 2), 4);
  const vg = x.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 0.75);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.35)');
  x.fillStyle = vg;
  x.fillRect(0, 0, W, H);
  return tex(c);
}

// 屏幕上往下流动的箭头纹（叠加层，靠改 offset 滚动）
export function screenScrollTexture() {
  const S = 128;
  const [c, x] = canvas(S, S);
  x.fillStyle = '#000';
  x.fillRect(0, 0, S, S);
  x.strokeStyle = '#fff';
  x.lineWidth = 5;
  x.lineJoin = 'miter';
  x.beginPath();
  x.moveTo(34, 44);
  x.lineTo(64, 74);
  x.lineTo(94, 44);
  x.stroke();
  x.fillStyle = '#fff';
  x.fillRect(62, 108, 4, 4);
  return tex(c, { repeat: [5, 7] });
}

// 柔和的圆形光晕（叠加用）
export function glowTexture() {
  const S = 128;
  const [c, x] = canvas(S, S);
  const g = x.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.62, 'rgba(255,255,255,0)');
  g.addColorStop(0.8, 'rgba(255,255,255,0.9)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, S, S);
  return tex(c);
}

// 一头亮一头淡出的光束（瞄准提示）
export function beamTexture() {
  const [c, x] = canvas(8, 64);
  const g = x.createLinearGradient(0, 0, 0, 64);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 8, 64);
  return tex(c);
}

// 篮筐的网兜：透明底上的菱形网格
export function netTexture() {
  const S = 128;
  const [c, x] = canvas(S, S);
  x.strokeStyle = 'rgba(255,255,255,0.95)';
  x.lineWidth = 5;
  const step = S / 4;
  for (let i = -S; i <= S * 2; i += step) {
    x.beginPath();
    x.moveTo(i, 0);
    x.lineTo(i + S * 0.6, S);
    x.moveTo(i, 0);
    x.lineTo(i - S * 0.6, S);
    x.stroke();
  }
  x.lineWidth = 8;
  x.beginPath();
  x.moveTo(0, S - 4);
  x.lineTo(S, S - 4);
  x.stroke();
  return tex(c);
}

// ---------- 转盘 ----------

function coinIcon(ctx, x, y, r) {
  const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
  g.addColorStop(0, '#fff0a8');
  g.addColorStop(1, '#e39a16');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.lineWidth = r * 0.14;
  ctx.strokeStyle = '#7a4a00';
  ctx.stroke();
  ctx.fillStyle = '#fff6c8';
  star(ctx, x, y + r * 0.04, r * 0.55);
  ctx.fill();
}

// 红 / 蓝小球：亮面的实心球
// color: 'red' | 'blue' | 'gold'（金球）
const BALL_TONES = {
  red: ['#ffd0d4', '#ff3a4c', '#8a0618', '#ff4a5a', '#4a0010'],
  blue: ['#d4ecff', '#3a94ff', '#0a2c9a', '#4aa8ff', '#04144a'],
  gold: ['#fff6cc', '#ffc23a', '#a85a00', '#ffd04a', '#4a2600'],
};
function ballIcon(ctx, x, y, r, color) {
  const tone = BALL_TONES[color] || BALL_TONES.blue;
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.38, r * 0.08, x, y, r);
  g.addColorStop(0, tone[0]);
  g.addColorStop(0.35, tone[1]);
  g.addColorStop(1, tone[2]);
  ctx.save();
  ctx.shadowColor = tone[3];
  ctx.shadowBlur = r * 0.5;
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.lineWidth = r * 0.1;
  ctx.strokeStyle = tone[4];
  ctx.stroke();
  // 高光
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath();
  ctx.ellipse(x - r * 0.36, y - r * 0.42, r * 0.24, r * 0.15, -0.6, 0, Math.PI * 2);
  ctx.fill();
}

function starIcon(ctx, x, y, r) {
  ctx.save();
  ctx.shadowColor = '#fff';
  ctx.shadowBlur = r * 0.5;
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(1, '#ffe27a');
  ctx.fillStyle = g;
  star(ctx, x, y, r, 0.48);
  ctx.fill();
  ctx.restore();
  ctx.lineWidth = r * 0.1;
  ctx.strokeStyle = '#8a4a00';
  star(ctx, x, y, r, 0.48);
  ctx.stroke();
}

function crownIcon(ctx, x, y, r) {
  const g = ctx.createLinearGradient(x, y - r, x, y + r);
  g.addColorStop(0, '#fff6c0');
  g.addColorStop(1, '#f0a818');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(x - r, y + r * 0.65);
  ctx.lineTo(x - r, y - r * 0.35);
  ctx.lineTo(x - r * 0.5, y + r * 0.1);
  ctx.lineTo(x, y - r * 0.75);
  ctx.lineTo(x + r * 0.5, y + r * 0.1);
  ctx.lineTo(x + r, y - r * 0.35);
  ctx.lineTo(x + r, y + r * 0.65);
  ctx.closePath();
  ctx.fill();
  ctx.lineWidth = r * 0.12;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = '#7a3a00';
  ctx.stroke();
  ctx.fillStyle = '#ff4a6a';
  for (const dx of [-0.5, 0, 0.5]) {
    ctx.beginPath();
    ctx.arc(x + dx * r, y + r * 0.35, r * 0.13, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawIcon(ctx, kind, x, y, r) {
  switch (kind) {
    case 'coins':
      coinIcon(ctx, x - r * 0.58, y + r * 0.3, r * 0.66);
      coinIcon(ctx, x + r * 0.58, y + r * 0.3, r * 0.66);
      coinIcon(ctx, x, y - r * 0.3, r * 0.72);
      break;
    case 'ballRed':
      ballIcon(ctx, x, y, r * 1.05, 'red');
      break;
    case 'ballBlue':
      ballIcon(ctx, x, y, r * 1.05, 'blue');
      break;
    case 'ballGold':
      ballIcon(ctx, x, y, r * 1.05, 'gold');
      break;
    case 'star':
      starIcon(ctx, x, y, r * 1.1);
      break;
    case 'crown':
      crownIcon(ctx, x, y, r);
      break;
    default:
      coinIcon(ctx, x, y, r);
  }
}

// 每格的底色：按奖励类型区分，普通格深浅交替。亮度压得比较低，免得盖过前面的钉子和硬币
function segmentTone(seg, i, mode) {
  const r = seg.reward || {};
  if (seg.jackpot) return ['#ffe27a', '#e08a10'];
  if (r.super) return ['#ffd84a', '#d07a08'];
  if (r.ball === 'red') return ['#8c1232', '#520a1e'];
  if (r.ball === 'blue') return ['#0c6c96', '#06405c'];
  if (r.ball === 'gold') return ['#a86a08', '#6a3a00'];
  if (mode === 'super') return i % 2 ? ['#8a1c1c', '#5a0e10'] : ['#7a3a08', '#4e2204'];
  return i % 2 ? ['#2b2585', '#1a1658'] : ['#16408a', '#0e2a5e'];
}

// 特殊格（金色 / 小球 / 大奖）的底色不跟皮肤换：颜色本身就是信息
function segmentSpecial(seg) {
  const r = seg.reward || {};
  return !!(seg.jackpot || r.super || r.ball);
}

// 转盘盘面：只画一次，转动靠旋转网格。segments 的顺序 = 从正上方开始顺时针。
// holes（可选）：实体转盘的俯视图用。{ ring, r } = 洞心所在的圈、洞的半径，都按贴图半径的比例；
// 给了就在每格画一个洞（洞口的色圈按奖励着色），文字挪到洞的外侧，不画图标
export function wheelTexture(segments, mode = 'normal', holes = null, skin = null) {
  const sk = skin ? SCREEN_SKINS[skin] : null;
  const S = 1024;
  const [c, x] = canvas(S, S);
  const R = S / 2;
  const n = segments.length;
  const seg = (Math.PI * 2) / n;
  const Rw = R - 34; // 扇区外沿
  const sup = mode === 'super';

  x.translate(R, R);

  // 外圈
  x.fillStyle = sk ? sk.outer[sup ? 'super' : 'normal'] : sup ? '#2a0a06' : '#0c0a24';
  x.beginPath();
  x.arc(0, 0, R - 2, 0, Math.PI * 2);
  x.fill();

  segments.forEach((s, i) => {
    x.save();
    x.rotate(i * seg); // 这一格的中线转到正上方来画
    const tone = sk && !segmentSpecial(s) ? sk.seg(i, mode) : segmentTone(s, i, mode);
    const g = x.createRadialGradient(0, 0, R * 0.15, 0, 0, Rw);
    g.addColorStop(0, tone[1]);
    g.addColorStop(1, tone[0]);
    x.fillStyle = g;
    x.beginPath();
    x.moveTo(0, 0);
    x.arc(0, 0, Rw, -Math.PI / 2 - seg / 2, -Math.PI / 2 + seg / 2);
    x.closePath();
    x.fill();

    const bright = s.jackpot || (s.reward && s.reward.super);
    if (bright) {
      // 特殊格：放射条纹
      x.save();
      x.clip();
      x.fillStyle = 'rgba(255,255,255,0.22)';
      for (let k = -3; k <= 3; k += 2) {
        x.beginPath();
        x.moveTo(0, 0);
        x.lineTo(Math.sin((k * seg) / 8) * Rw * 1.1, -Math.cos((k * seg) / 8) * Rw * 1.1);
        x.lineTo(Math.sin(((k + 1) * seg) / 8) * Rw * 1.1, -Math.cos(((k + 1) * seg) / 8) * Rw * 1.1);
        x.closePath();
        x.fill();
      }
      x.restore();
    }

    // 文字（靠外）+ 图标（靠里）
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    // 文字可以用 '\n' 分行（例如「5分\n5币」）：第一行靠外，往盘心方向一行一行排；行多了字号跟着缩
    const lines = String(s.text ?? '').split('\n');
    const nl = lines.length;
    const textR = holes ? Math.min(0.83, holes.ring + holes.r + 0.13) * R : Rw * (nl > 1 ? 0.8 : 0.76);
    let size = (holes ? 72 : 86) * (nl > 1 ? 0.72 : 1);
    x.font = `900 ${size}px ${FONT_CJK}`;
    const maxW = (holes ? textR : Rw * 0.82) * seg * 0.86;
    const tw = Math.max(...lines.map((l) => x.measureText(l).width));
    if (tw > maxW) {
      size = Math.floor((size * maxW) / tw);
      x.font = `900 ${size}px ${FONT_CJK}`;
    }
    x.lineJoin = 'round';
    x.lineWidth = 12 * (nl > 1 ? 0.75 : 1);
    lines.forEach((l, k) => {
      const ty = -textR + k * size * 1.02;
      x.strokeStyle = bright ? '#5a2a00' : 'rgba(0,0,0,0.6)';
      x.strokeText(l, 0, ty);
      x.fillStyle = bright ? '#fffbe0' : '#ffffff';
      x.fillText(l, 0, ty);
    });
    if (holes) {
      // 洞：深色的坑 + 按奖励着色的洞沿
      const hy = -holes.ring * R;
      const hr = holes.r * R;
      const rw = s.reward || {};
      const rim = s.jackpot || rw.super ? '#fff2a0' : rw.ball === 'red' ? '#ff5a6a' : rw.ball === 'blue' ? '#5ab4ff' : '#ffc94a';
      const pit = x.createRadialGradient(0, hy, hr * 0.1, 0, hy, hr);
      pit.addColorStop(0, '#000000');
      pit.addColorStop(1, rw.super ? '#3a2400' : '#0a0a18');
      x.fillStyle = pit;
      x.beginPath();
      x.arc(0, hy, hr, 0, Math.PI * 2);
      x.fill();
      x.lineWidth = bright ? 12 : 8;
      x.strokeStyle = rim;
      x.stroke();
      if (rw.super) {
        // 通洞：洞里画一个朝下的箭头（掉下去）
        x.fillStyle = '#ffd84a';
        x.beginPath();
        x.moveTo(-hr * 0.42, hy - hr * 0.3);
        x.lineTo(hr * 0.42, hy - hr * 0.3);
        x.lineTo(0, hy + hr * 0.45);
        x.closePath();
        x.fill();
      }
    } else {
      drawIcon(x, s.icon, 0, -Rw * (nl > 1 ? 0.4 : 0.47), nl > 1 ? 42 : 50);
    }
    x.restore();
  });

  // 格线 + 外沿的小钉（指针划过时「哒」一下的地方）
  for (let i = 0; i < n; i++) {
    x.save();
    x.rotate(i * seg + seg / 2);
    x.strokeStyle = sk ? sk.line[sup ? 'super' : 'normal'] : sup ? 'rgba(255, 220, 130, 0.85)' : 'rgba(150, 235, 255, 0.8)';
    x.lineWidth = 4;
    x.beginPath();
    x.moveTo(0, -R * 0.16);
    x.lineTo(0, -Rw);
    x.stroke();
    x.fillStyle = sk ? sk.pin[sup ? 'super' : 'normal'] : sup ? '#fff0b0' : '#e8fbff';
    x.beginPath();
    x.arc(0, -(Rw + 15), 9, 0, Math.PI * 2);
    x.fill();
    x.restore();
  }

  // 外沿描边
  const rim = sk ? sk.rim[sup ? 'super' : 'normal'] : [sup ? GOLDC : MAGENTA, sup ? '#ff7a3c' : CYAN];
  if (sk && sk.name === 'water') {
    // 救生圈一样的红白外沿
    for (let k = 0; k < 16; k++) {
      x.lineWidth = 14;
      x.strokeStyle = k % 2 ? '#ffffff' : rim[0];
      x.beginPath();
      x.arc(0, 0, R - 9, (k / 16) * Math.PI * 2, ((k + 1) / 16) * Math.PI * 2);
      x.stroke();
    }
  }
  x.lineWidth = 6;
  x.strokeStyle = rim[0];
  x.beginPath();
  x.arc(0, 0, R - 6, 0, Math.PI * 2);
  x.stroke();
  x.lineWidth = 3;
  x.strokeStyle = rim[1];
  x.beginPath();
  x.arc(0, 0, Rw, 0, Math.PI * 2);
  x.stroke();

  return tex(c);
}

// 俯视图上的钢珠：一个带高光的小圆球
export function ballDotTexture() {
  const S = 96;
  const [c, x] = canvas(S, S);
  const g = x.createRadialGradient(S * 0.38, S * 0.34, S * 0.04, S / 2, S / 2, S * 0.46);
  g.addColorStop(0, '#ffffff');
  g.addColorStop(0.35, '#dfe6f2');
  g.addColorStop(0.8, '#7f8aa0');
  g.addColorStop(1, '#3a4254');
  x.fillStyle = g;
  x.beginPath();
  x.arc(S / 2, S / 2, S * 0.44, 0, Math.PI * 2);
  x.fill();
  x.lineWidth = 4;
  x.strokeStyle = 'rgba(0,0,0,0.75)';
  x.stroke();
  return tex(c);
}

// 转盘中心的轴盖（不跟着转）
export function hubTexture(skin = null) {
  const sk = skin ? SCREEN_SKINS[skin] : null;
  const hc = sk ? sk.hub : ['#3a3a5a', '#0c0c1c', GOLDC];
  const S = 128;
  const [c, x] = canvas(S, S);
  const m = S / 2;
  const g = x.createRadialGradient(m - 14, m - 14, 4, m, m, m);
  g.addColorStop(0, hc[0]);
  g.addColorStop(1, hc[1]);
  x.fillStyle = g;
  x.fillRect(0, 0, S, S);
  x.lineWidth = 8;
  x.strokeStyle = hc[2];
  x.beginPath();
  x.arc(m, m, m - 8, 0, Math.PI * 2);
  x.stroke();
  x.fillStyle = hc[2];
  star(x, m, m + 2, 30);
  x.fill();
  return tex(c);
}

// 横幅的配色：[底色上, 底色下, 描边, 文字]
const BANNER_STYLES = {
  normal: ['rgba(26, 18, 80, 0.94)', 'rgba(10, 10, 44, 0.94)', CYAN, '#ffffff'],
  super: ['rgba(110, 30, 0, 0.94)', 'rgba(60, 6, 10, 0.94)', GOLDC, '#ffe9a0'],
  red: ['rgba(120, 8, 26, 0.94)', 'rgba(56, 4, 14, 0.94)', '#ff5a6a', '#ffe4e6'],
  blue: ['rgba(8, 44, 120, 0.94)', 'rgba(4, 18, 62, 0.94)', '#5ac8ff', '#e2f6ff'],
};

// 屏幕上的结果横幅：每出一次结果重画一次（不是每帧）。style: normal | super | red | blue
export function makeBanner(skin = null) {
  const sk = skin ? SCREEN_SKINS[skin] : null;
  const W = 768;
  const H = 176;
  const [c, x] = canvas(W, H);
  const texture = tex(c);
  const draw = (text, style = 'normal') => {
    const [top, bottom, stroke, fill] = (sk && sk.banner[style]) || BANNER_STYLES[style] || BANNER_STYLES.normal;
    x.clearRect(0, 0, W, H);
    const r = 40;
    x.beginPath();
    x.roundRect(10, 10, W - 20, H - 20, r);
    const g = x.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, top);
    g.addColorStop(1, bottom);
    x.fillStyle = g;
    x.fill();
    x.lineWidth = 8;
    x.strokeStyle = stroke;
    x.stroke();

    x.textAlign = 'center';
    x.textBaseline = 'middle';
    let size = 96;
    x.font = `900 ${size}px ${FONT_CJK}`;
    const tw = x.measureText(text).width;
    if (tw > W - 90) {
      size = Math.floor((size * (W - 90)) / tw);
      x.font = `900 ${size}px ${FONT_CJK}`;
    }
    x.lineJoin = 'round';
    x.lineWidth = 10;
    x.strokeStyle = 'rgba(0,0,0,0.7)';
    x.strokeText(text, W / 2, H / 2 + 4);
    x.fillStyle = fill;
    x.fillText(text, W / 2, H / 2 + 4);
    texture.needsUpdate = true;
  };
  return { texture, draw, aspect: W / H };
}

// 「出币中」的底牌：左边一枚硬币 + 「出币」两个字，右边留给数字（数字用 digitAtlasTexture 的贴片拼，不重画）。
// 和横幅同样的尺寸，摆在同一个位置。返回 { texture, aspect, digitsX }，digitsX 是数字区中心的相对位置（0~1）
export function payoutPlateTexture(skin = null) {
  const sk = skin ? SCREEN_SKINS[skin] : null;
  const pc = sk ? sk.plate : ['rgba(70, 40, 0, 0.94)', 'rgba(30, 14, 0, 0.94)', GOLDC];
  const W = 768;
  const H = 176;
  const [c, x] = canvas(W, H);
  x.beginPath();
  x.roundRect(10, 10, W - 20, H - 20, 40);
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, pc[0]);
  g.addColorStop(1, pc[1]);
  x.fillStyle = g;
  x.fill();
  x.lineWidth = 8;
  x.strokeStyle = pc[2];
  x.stroke();
  coinIcon(x, 92, H / 2, 50);
  x.textAlign = 'left';
  x.textBaseline = 'middle';
  x.font = `900 76px ${FONT_CJK}`;
  x.lineJoin = 'round';
  x.lineWidth = 10;
  x.strokeStyle = 'rgba(0,0,0,0.7)';
  x.strokeText('出币', 160, H / 2 + 4);
  x.fillStyle = '#ffe9a0';
  x.fillText('出币', 160, H / 2 + 4);
  return { texture: tex(c), aspect: W / H, digitsX: 0.7 };
}

// 数字贴图集：0~9、+、×、分、枚 各占一格，白字黑边（颜色靠材质的 color 上）。新字只能加在末尾（别的关卡按下标取字）
// 屏幕上会变的数字（剩余出币数、狂热累计）都用它的贴片拼，改数字只改贴片的 UV，不重画 canvas。
export const DIGIT_GLYPHS = '0123456789+×分枚';
export function digitAtlasTexture() {
  const CW = 96;
  const CH = 128;
  const n = DIGIT_GLYPHS.length;
  const [c, x] = canvas(CW * n, CH);
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.font = `900 118px ${FONT_EN}`;
  x.lineJoin = 'round';
  for (let i = 0; i < n; i++) {
    const ch = DIGIT_GLYPHS[i];
    const cx = CW * i + CW / 2;
    // 汉字（分 / 枚）比数字宽，缩小一点才放得进一格
    x.font = /[\u4e00-\u9fff]/.test(ch) ? `900 80px ${FONT_CJK}` : `900 118px ${FONT_EN}`;
    x.save();
    x.beginPath();
    x.rect(CW * i, 0, CW, CH);
    x.clip();
    x.lineWidth = 14;
    x.strokeStyle = 'rgba(0,0,0,0.85)';
    x.strokeText(ch, cx, CH / 2 + 6);
    x.fillStyle = '#ffffff';
    x.fillText(ch, cx, CH / 2 + 6);
    x.restore();
  }
  return { texture: tex(c), count: n, aspect: CW / CH };
}

// 上下两头淡出的横向光带（叠加用）：狂热的「篮筐通道」、老虎机的中线
export function bandTexture() {
  const [c, x] = canvas(8, 64);
  const g = x.createLinearGradient(0, 0, 0, 64);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.5, 'rgba(255,255,255,1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 8, 64);
  return tex(c);
}

// ---------- 特殊状态的屏幕 ----------
//
// geom 和 screenTexture 的一样，另外带 { x0, y1 }（屏幕左上角的世界坐标），用来把世界坐标换成贴图像素：
// 文字都摆在两排钉子之间（rows 是每排钉子的 y），免得被钉子挡住。

function screenCanvas(geom) {
  const W = 512;
  const H = Math.round((W * geom.h) / geom.w);
  const [c, x] = canvas(W, H);
  const k = W / geom.w; // 每个世界单位多少像素
  return { c, x, W, H, k, px: (wx) => (wx - geom.x0) * k, py: (wy) => (geom.y1 - wy) * k };
}

// 带辉光的粗体字，中心在 (px, py)；太宽就缩小
function glowText(x, text, px, py, size, fill, glow, font = FONT_CJK, maxW = Infinity) {
  x.save();
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.font = `900 ${size}px ${font}`;
  const tw = x.measureText(text).width;
  if (tw > maxW) x.font = `900 ${Math.floor((size * maxW) / tw)}px ${font}`;
  x.lineJoin = 'round';
  x.lineWidth = Math.max(4, size * 0.16);
  x.strokeStyle = 'rgba(0,0,0,0.75)';
  x.strokeText(text, px, py);
  x.shadowColor = glow;
  x.shadowBlur = size * 0.4;
  x.fillStyle = fill;
  x.fillText(text, px, py);
  x.restore();
}

function vignette(x, W, H) {
  const vg = x.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 0.75);
  vg.addColorStop(0, 'rgba(0,0,0,0)');
  vg.addColorStop(1, 'rgba(0,0,0,0.5)');
  x.fillStyle = vg;
  x.fillRect(0, 0, W, H);
}

// 红色狂热的背景：以篮筐滑轨为中心的靶心 + 横贯屏幕的「篮筐通道」。
// lay: { titleY, laneY, laneH, infoY, info2Y }（世界坐标），red: 配置里的 red 一节
export function feverScreenTexture(geom, lay, red, skin = null) {
  const sk = skin ? SCREEN_SKINS[skin] : null;
  const { c, x, W, H, k, px, py } = screenCanvas(geom);
  const cx = geom.cx * W;
  const cy = geom.cy * H;
  const rnd = seeded(41);

  if (sk) skinBackground(x, W, H, sk, 'red');
  else {
    const g = x.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#4a0612');
    g.addColorStop(0.5, '#2a040c');
    g.addColorStop(1, '#3c0a06');
    x.fillStyle = g;
    x.fillRect(0, 0, W, H);
  }

  // 放射光带
  x.save();
  x.translate(cx, cy);
  for (let i = 0; i < 20; i += 2) {
    const a0 = (i / 20) * Math.PI * 2;
    const a1 = ((i + 1) / 20) * Math.PI * 2;
    x.fillStyle = 'rgba(255, 70, 60, 0.09)';
    x.beginPath();
    x.moveTo(0, 0);
    x.lineTo(Math.cos(a0) * 1200, Math.sin(a0) * 1200);
    x.lineTo(Math.cos(a1) * 1200, Math.sin(a1) * 1200);
    x.closePath();
    x.fill();
  }
  x.restore();

  // 靶心的同心环
  [3.1, 2.2, 1.3].forEach((r, i) => {
    x.fillStyle = i % 2 ? 'rgba(255, 60, 60, 0.10)' : 'rgba(0, 0, 0, 0.28)';
    x.beginPath();
    x.arc(cx, cy, r * k, 0, Math.PI * 2);
    x.fill();
    neon(x, i % 2 ? '#ff9a3c' : '#ff3a4c', 4, (ctx) => ctx.arc(cx, cy, r * k, 0, Math.PI * 2), 3);
  });

  // 篮筐通道：一条横贯的亮带，上下两条警示边
  const ly = py(lay.laneY);
  const lh = lay.laneH * k;
  const lg = x.createLinearGradient(0, ly - lh / 2, 0, ly + lh / 2);
  lg.addColorStop(0, 'rgba(255, 60, 60, 0)');
  lg.addColorStop(0.5, 'rgba(255, 80, 60, 0.30)');
  lg.addColorStop(1, 'rgba(255, 60, 60, 0)');
  x.fillStyle = lg;
  x.fillRect(0, ly - lh / 2, W, lh);
  for (const sy of [ly - lh / 2, ly + lh / 2]) {
    x.save();
    x.beginPath();
    x.rect(0, sy - 5, W, 10);
    x.clip();
    x.fillStyle = '#ffb020';
    x.fillRect(0, sy - 5, W, 10);
    x.fillStyle = '#2a0408';
    for (let i = -20; i < W + 20; i += 28) {
      x.beginPath();
      x.moveTo(i, sy + 5);
      x.lineTo(i + 14, sy + 5);
      x.lineTo(i + 24, sy - 5);
      x.lineTo(i + 10, sy - 5);
      x.closePath();
      x.fill();
    }
    x.restore();
  }

  // 四角的霓虹折线（换皮的屏幕用主题边框，不画）
  const m = 26;
  if (!sk) {
    neon(x, '#ff3a4c', 5, polyline([[m, H * 0.3], [m, m + 40], [m + 40, m], [W * 0.3, m]]));
    neon(x, '#ff9a3c', 5, polyline([[W - m, H * 0.3], [W - m, m + 40], [W - m - 40, m], [W * 0.7, m]]));
    neon(x, '#ff9a3c', 5, polyline([[m, H * 0.74], [m, H - m - 40], [m + 40, H - m], [W * 0.36, H - m]]));
    neon(x, '#ff3a4c', 5, polyline([[W - m, H * 0.74], [W - m, H - m - 40], [W - m - 40, H - m], [W * 0.64, H - m]]));
  }

  // 火星
  for (let i = 0; i < 46; i++) {
    const sx = rnd() * W;
    const sy = rnd() * H;
    x.fillStyle = `rgba(255, ${120 + rnd() * 120}, ${60 + rnd() * 60}, ${0.3 + rnd() * 0.5})`;
    star(x, sx, sy, 2 + rnd() * 6, 0.3, 4);
    x.fill();
  }

  // 文字
  x.save();
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.font = `900 40px ${FONT_EN}`;
  x.shadowColor = '#ff5a1a';
  x.shadowBlur = 16;
  x.fillStyle = '#ffe0c0';
  x.fillText('FEVER', cx, m + 62);
  x.restore();
  glowText(x, red.name, cx, py(lay.titleY), 46, '#fff0e8', '#ff3a4c', FONT_CJK, W * 0.8);
  // payAs：进筐发的是积分还是硬币（rules.js 的 payAs，默认积分）
  glowText(x, `进筐每枚 +${red.perBasket}${(red.payAs || 'points') === 'points' ? ' 分' : ' 币'}`, cx, py(lay.infoY) + 4, 36, '#ffe9a0', '#ff7a1a', FONT_CJK, W * 0.8);
  glowText(x, '免费连射 · 护栏升起', cx, py(lay.info2Y), 32, '#ffd0d0', '#ff3a4c', FONT_CJK, W * 0.8);

  vignette(x, W, H);
  return tex(c);
}

// 狂热屏幕上慢慢转的一圈虚线（叠加层，靠旋转网格）
export function dashRingTexture() {
  const S = 256;
  const [c, x] = canvas(S, S);
  x.translate(S / 2, S / 2);
  x.strokeStyle = '#fff';
  x.lineWidth = 7;
  const n = 24;
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    x.beginPath();
    x.arc(0, 0, S / 2 - 8, a0, a0 + (Math.PI * 2) / n / 2);
    x.stroke();
  }
  return tex(c);
}

// 蓝色老虎机的背景。lay: { titleY, infoY, info2Y, win: { x0, x1, y0, y1 }（转轮窗口）, lineY（中线）}，blue: 配置里的 blue 一节
export function slotScreenTexture(geom, lay, blue, skin = null) {
  const sk = skin ? SCREEN_SKINS[skin] : null;
  const { c, x, W, H, px, py } = screenCanvas(geom);
  const cx = geom.cx * W;
  const rnd = seeded(57);

  if (sk) skinBackground(x, W, H, sk, 'blue');
  else {
    const g = x.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#06205a');
    g.addColorStop(0.5, '#04123c');
    g.addColorStop(1, '#042a4a');
    x.fillStyle = g;
    x.fillRect(0, 0, W, H);

    // 斜向的光带
    x.save();
    x.rotate(-0.5);
    for (let i = -6; i < 16; i += 2) {
      x.fillStyle = 'rgba(80, 170, 255, 0.06)';
      x.fillRect(-400, i * 70, 1600, 70);
    }
    x.restore();
  }

  // 转轮窗口的外框（窗口里面留黑，转轮的网格盖在上面）
  const w = lay.win;
  const fx = px(w.x0) - 12;
  const fy = py(w.y1) - 12;
  const fw = px(w.x1) - px(w.x0) + 24;
  const fh = py(w.y0) - py(w.y1) + 24;
  x.fillStyle = 'rgba(0, 4, 20, 0.85)';
  x.beginPath();
  x.roundRect(fx, fy, fw, fh, 18);
  x.fill();
  neon(x, '#5ac8ff', 6, (ctx) => ctx.roundRect(fx, fy, fw, fh, 18), 3);
  // 中线两头的箭头
  const ly = py(lay.lineY);
  x.fillStyle = '#ffe27a';
  for (const [ax, dir] of [[fx - 4, 1], [fx + fw + 4, -1]]) {
    x.beginPath();
    x.moveTo(ax, ly);
    x.lineTo(ax - dir * 20, ly - 15);
    x.lineTo(ax - dir * 20, ly + 15);
    x.closePath();
    x.fill();
  }

  // 四角的霓虹折线（换皮的屏幕用主题边框，不画）
  const m = 26;
  if (!sk) {
    neon(x, '#5ac8ff', 5, polyline([[m, H * 0.3], [m, m + 40], [m + 40, m], [W * 0.3, m]]));
    neon(x, '#7a8cff', 5, polyline([[W - m, H * 0.3], [W - m, m + 40], [W - m - 40, m], [W * 0.7, m]]));
    neon(x, '#7a8cff', 5, polyline([[m, H * 0.74], [m, H - m - 40], [m + 40, H - m], [W * 0.36, H - m]]));
    neon(x, '#5ac8ff', 5, polyline([[W - m, H * 0.74], [W - m, H - m - 40], [W - m - 40, H - m], [W * 0.64, H - m]]));
  }

  // 星星
  for (let i = 0; i < 50; i++) {
    const sx = rnd() * W;
    const sy = rnd() * H;
    if (sx > fx && sx < fx + fw && sy > fy && sy < fy + fh) continue;
    x.fillStyle = `rgba(${150 + rnd() * 100}, ${210 + rnd() * 45}, 255, ${0.25 + rnd() * 0.5})`;
    star(x, sx, sy, 2 + rnd() * 6, 0.3, 4);
    x.fill();
  }

  // 文字
  x.save();
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.font = `900 40px ${FONT_EN}`;
  x.shadowColor = '#3a9cff';
  x.shadowBlur = 16;
  x.fillStyle = '#d8f0ff';
  x.fillText('SLOT', cx, m + 62);
  x.restore();
  glowText(x, blue.name, cx, py(lay.titleY), 46, '#eaf8ff', '#3a9cff', FONT_CJK, W * 0.8);
  glowText(x, (blue.payAs || 'coins') === 'points' ? '三个数相加 = 积分' : '三个数相加 = 出币数', cx, py(lay.infoY) + 4, 34, '#ffe9a0', '#3a9cff', FONT_CJK, W * 0.84);
  glowText(x, `三个一样 再 ×${blue.tripleMult}`, cx, py(lay.info2Y), 34, '#cfeaff', '#5ac8ff', FONT_CJK, W * 0.8);

  vignette(x, W, H);
  return tex(c);
}

// 老虎机的转轮带：values 从上到下排，每格一个数字。只画一次，滚动靠改贴图的 offset。
// 贴图里第 k 格的中心在 v = (k + 0.5) / n（k 越大越靠上），所以 offset 增大 = 画面往下滚
export function reelTexture(values, skin = null) {
  const sk = skin ? SCREEN_SKINS[skin] : null;
  const CW = 160;
  const CH = 128;
  const n = values.length;
  const [c, x] = canvas(CW, CH * n);
  const max = Math.max(...values);
  values.forEach((v, k) => {
    const y0 = (n - 1 - k) * CH; // 第 k 格画在从下往上数第 k 个位置
    const top = v === max;
    const g = x.createLinearGradient(0, y0, 0, y0 + CH);
    if (top) {
      g.addColorStop(0, '#6a4a04');
      g.addColorStop(0.5, '#b88a10');
      g.addColorStop(1, '#6a4a04');
    } else if (sk) {
      const [a, b] = sk.reel[k % 2];
      g.addColorStop(0, a);
      g.addColorStop(0.5, b);
      g.addColorStop(1, a);
    } else {
      g.addColorStop(0, k % 2 ? '#0a2a66' : '#0c1c52');
      g.addColorStop(0.5, k % 2 ? '#1a4a9a' : '#1c3486');
      g.addColorStop(1, k % 2 ? '#0a2a66' : '#0c1c52');
    }
    x.fillStyle = g;
    x.fillRect(0, y0, CW, CH);
    x.fillStyle = 'rgba(0,0,0,0.55)';
    x.fillRect(0, y0, CW, 3);
    x.fillRect(0, y0 + CH - 3, CW, 3);
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.font = `900 104px ${FONT_EN}`;
    x.lineJoin = 'round';
    x.lineWidth = 12;
    const inked = sk && sk.reelInk && !top; // 浅色转轮带：深色字、白描边
    x.strokeStyle = inked ? 'rgba(255,255,255,0.9)' : 'rgba(0,0,0,0.8)';
    x.strokeText(String(v), CW / 2, y0 + CH / 2 + 6);
    x.fillStyle = top ? '#fff6c8' : inked ? sk.reelInk : '#ffffff';
    x.fillText(String(v), CW / 2, y0 + CH / 2 + 6);
  });
  const t = tex(c);
  t.wrapT = THREE.RepeatWrapping;
  return t;
}

// 盖在转轮窗口上的明暗：上下两头压暗（像圆筒），转轮之间的竖缝
export function reelShadeTexture(reels = 3) {
  const W = 256;
  const H = 128;
  const [c, x] = canvas(W, H);
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, 'rgba(0,4,20,0.92)');
  g.addColorStop(0.3, 'rgba(0,4,20,0)');
  g.addColorStop(0.7, 'rgba(0,4,20,0)');
  g.addColorStop(1, 'rgba(0,4,20,0.92)');
  x.fillStyle = g;
  x.fillRect(0, 0, W, H);
  x.fillStyle = 'rgba(0,4,20,1)';
  for (let i = 1; i < reels; i++) x.fillRect((W * i) / reels - 5, 0, 10, H);
  return tex(c);
}

// ---------- 机身装饰 ----------

// 顶部招牌：黑底霓虹字
export function marqueeTexture(title, sub) {
  const W = 1024;
  const H = 256;
  const [c, x] = canvas(W, H);
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#120a2c');
  g.addColorStop(1, '#070614');
  x.fillStyle = g;
  x.fillRect(0, 0, W, H);

  neon(x, MAGENTA, 6, (ctx) => ctx.roundRect(40, 26, W - 80, H - 52, 30));
  // 两边的小星星
  for (const sx of [110, W - 110]) {
    x.save();
    x.shadowColor = GOLDC;
    x.shadowBlur = 18;
    x.fillStyle = '#fff1b8';
    star(x, sx, H / 2, 30);
    x.fill();
    x.restore();
  }

  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.save();
  x.font = `900 104px ${FONT_EN}`;
  x.shadowColor = CYAN;
  x.shadowBlur = 26;
  x.lineWidth = 5;
  x.strokeStyle = CYAN;
  x.strokeText(title, W / 2, 102);
  x.shadowBlur = 10;
  x.fillStyle = '#eafcff';
  x.fillText(title, W / 2, 102);
  x.restore();

  x.save();
  x.font = `700 40px ${FONT_CJK}`;
  x.shadowColor = MAGENTA;
  x.shadowBlur = 14;
  x.fillStyle = '#ffd3ee';
  x.fillText(sub, W / 2, 196);
  x.restore();
  return tex(c);
}

// 出币槽前挡板
export function apronTexture() {
  const W = 1024;
  const H = 256;
  const [c, x] = canvas(W, H);
  x.fillStyle = '#0a0a16';
  x.fillRect(0, 0, W, H);
  neon(x, CYAN, 5, polyline([[30, 40], [W - 30, 40]]));
  neon(x, MAGENTA, 4, polyline([[30, H - 30], [W * 0.3, H - 30], [W * 0.34, H - 70], [W * 0.66, H - 70], [W * 0.7, H - 30], [W - 30, H - 30]]));
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.font = `900 78px ${FONT_EN}`;
  x.shadowColor = '#ff9a1a';
  x.shadowBlur = 22;
  x.fillStyle = '#ffe9a0';
  x.fillText('▼  PAYOUT  ▼', W / 2, 114);
  return tex(c);
}
