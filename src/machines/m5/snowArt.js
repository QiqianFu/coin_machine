// 第五关（雪山）的程序贴图和噪声。全部 canvas 现画，不用外部图片 / 字体。
import * as THREE from 'three';

// ---------- 噪声（地形用，确定性） ----------
function hash(i, j) {
  let h = (i * 374761393 + j * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function vnoise(x, y) {
  const i = Math.floor(x);
  const j = Math.floor(y);
  const fx = x - i;
  const fy = y - j;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const a = hash(i, j);
  const b = hash(i + 1, j);
  const c = hash(i, j + 1);
  const d = hash(i + 1, j + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
// 分形噪声，返回约 -1 ~ 1
export function fbm(x, y, oct = 4) {
  let s = 0;
  let a = 0.5;
  let f = 1;
  for (let k = 0; k < oct; k++) {
    s += a * (vnoise(x * f, y * f) * 2 - 1);
    f *= 2.03;
    a *= 0.5;
  }
  return s;
}
// 山脊噪声：尖的脊、圆的谷
export function ridged(x, y, oct = 4) {
  let s = 0;
  let a = 0.5;
  let f = 1;
  for (let k = 0; k < oct; k++) {
    const n = 1 - Math.abs(vnoise(x * f, y * f) * 2 - 1);
    s += a * n * n;
    f *= 2.1;
    a *= 0.5;
  }
  return s;
}

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')];
}
function tex(c, repeat) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
  }
  return t;
}

// 冰沟的表面：顺着沟往下的冰纹 + 一排排往下指的霓虹箭头 + 闪点。u 横向（沟的 x），v 顺着沟（0 = 沟口）
export function iceSlopeTexture() {
  const [c, g] = canvas(512, 1024);
  const grd = g.createLinearGradient(0, 0, 512, 0);
  grd.addColorStop(0, '#7fd4ff');
  grd.addColorStop(0.3, '#c9f1ff');
  grd.addColorStop(0.5, '#e8fbff');
  grd.addColorStop(0.7, '#c9f1ff');
  grd.addColorStop(1, '#7fd4ff');
  g.fillStyle = grd;
  g.fillRect(0, 0, 512, 1024);
  // 冰纹：细的竖线（顺着沟）
  for (let i = 0; i < 140; i++) {
    const x = Math.random() * 512;
    g.strokeStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '90,170,230'},${0.12 + Math.random() * 0.25})`;
    g.lineWidth = 0.6 + Math.random() * 1.6;
    g.beginPath();
    g.moveTo(x, 0);
    let y = 0;
    let xx = x;
    while (y < 1024) {
      y += 30 + Math.random() * 60;
      xx += (Math.random() - 0.5) * 8;
      g.lineTo(xx, y);
    }
    g.stroke();
  }
  // 裂纹
  g.strokeStyle = 'rgba(60,140,210,0.35)';
  for (let i = 0; i < 16; i++) {
    let x = Math.random() * 512;
    let y = Math.random() * 1024;
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(x, y);
    for (let k = 0; k < 6; k++) {
      x += (Math.random() - 0.5) * 60;
      y += (Math.random() - 0.5) * 60;
      g.lineTo(x, y);
    }
    g.stroke();
  }
  // 往下指的箭头（v 小 = 沟口）：贴图在 v 方向重复，所以每一张画两个
  for (const vy of [256, 768]) {
    g.save();
    g.translate(256, vy);
    for (const [col, w] of [
      ['rgba(80,220,255,0.35)', 18],
      ['rgba(220,255,255,0.9)', 5],
    ]) {
      g.strokeStyle = col;
      g.lineWidth = w;
      g.lineCap = 'round';
      g.lineJoin = 'round';
      for (const dy of [-50, 10]) {
        g.beginPath();
        g.moveTo(-70, -dy - 30);
        g.lineTo(0, -dy + 20);
        g.lineTo(70, -dy - 30);
        g.stroke();
      }
    }
    g.restore();
  }
  // 闪点
  for (let i = 0; i < 260; i++) {
    g.fillStyle = `rgba(255,255,255,${0.4 + Math.random() * 0.6})`;
    const r = Math.random() * 1.6 + 0.3;
    g.beginPath();
    g.arc(Math.random() * 512, Math.random() * 1024, r, 0, Math.PI * 2);
    g.fill();
  }
  return tex(c, true);
}

// 冰瀑（左翼接币板的背板）：竖直的冰柱纹、蓝白渐变、裂纹和冻在里面的气泡
export function iceFallTexture() {
  const [c, g] = canvas(512, 1024);
  const grd = g.createLinearGradient(0, 0, 0, 1024);
  grd.addColorStop(0, '#081a3c');
  grd.addColorStop(0.35, '#12407a');
  grd.addColorStop(0.75, '#2a78b8');
  grd.addColorStop(1, '#7cc8ee');
  g.fillStyle = grd;
  g.fillRect(0, 0, 512, 1024);
  for (let i = 0; i < 90; i++) {
    const x = Math.random() * 512;
    const w = 4 + Math.random() * 22;
    const y0 = Math.random() * 200;
    const lg = g.createLinearGradient(x - w, 0, x + w, 0);
    lg.addColorStop(0, 'rgba(255,255,255,0)');
    lg.addColorStop(0.5, `rgba(220,245,255,${0.08 + Math.random() * 0.18})`);
    lg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = lg;
    g.fillRect(x - w, y0, w * 2, 1024);
  }
  g.strokeStyle = 'rgba(200,240,255,0.25)';
  for (let i = 0; i < 30; i++) {
    let x = Math.random() * 512;
    let y = Math.random() * 1024;
    g.lineWidth = 0.8 + Math.random();
    g.beginPath();
    g.moveTo(x, y);
    for (let k = 0; k < 5; k++) {
      x += (Math.random() - 0.5) * 40;
      y += Math.random() * 70;
      g.lineTo(x, y);
    }
    g.stroke();
  }
  for (let i = 0; i < 160; i++) {
    g.strokeStyle = `rgba(230,250,255,${0.2 + Math.random() * 0.4})`;
    g.lineWidth = 1;
    g.beginPath();
    g.arc(Math.random() * 512, Math.random() * 1024, 1 + Math.random() * 4, 0, Math.PI * 2);
    g.stroke();
  }
  return tex(c);
}

// 霓虹字招牌：透明底，字带外发光。返回 { texture, aspect }
export function neonSign(lines, { color = '#7fe8ff', glow = '#20a8ff', w = 1024, h = 256, font = 'bold 120px "SF Pro Rounded", system-ui, sans-serif' } = {}) {
  const [c, g] = canvas(w, h);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const n = lines.length;
  lines.forEach((t, i) => {
    const y = (h * (i + 0.5)) / n;
    g.font = i === 0 ? font : font.replace(/\d+px/, (m) => `${Math.round(parseInt(m) * 0.45)}px`);
    for (const [b, a] of [
      [40, 0.9],
      [16, 1],
    ]) {
      g.shadowColor = glow;
      g.shadowBlur = b;
      g.fillStyle = color;
      g.globalAlpha = a;
      g.fillText(t, w / 2, y);
    }
    g.shadowBlur = 0;
    g.globalAlpha = 1;
    g.fillStyle = '#ffffff';
    g.fillText(t, w / 2, y);
  });
  return { texture: tex(c), aspect: w / h };
}

// 一片雪花（粒子用）：白色六角星，透明底
export function flakeTexture() {
  const [c, g] = canvas(64, 64);
  g.translate(32, 32);
  const rg = g.createRadialGradient(0, 0, 0, 0, 0, 30);
  rg.addColorStop(0, 'rgba(255,255,255,1)');
  rg.addColorStop(0.35, 'rgba(230,248,255,0.7)');
  rg.addColorStop(1, 'rgba(200,235,255,0)');
  g.fillStyle = rg;
  g.beginPath();
  g.arc(0, 0, 30, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = 'rgba(255,255,255,0.95)';
  g.lineWidth = 3;
  for (let k = 0; k < 6; k++) {
    g.rotate(Math.PI / 3);
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(0, 24);
    g.moveTo(0, 14);
    g.lineTo(6, 20);
    g.moveTo(0, 14);
    g.lineTo(-6, 20);
    g.stroke();
  }
  return tex(c);
}

// 极光：横向的彩带，竖直方向渐隐（加法混合画在山后面）
export function auroraTexture() {
  const [c, g] = canvas(1024, 256);
  for (let i = 0; i < 1024; i += 2) {
    const t = i / 1024;
    const hue = 150 + 140 * t + 30 * Math.sin(t * 9);
    const h = 120 + 90 * Math.sin(t * 13 + 1) * Math.sin(t * 5);
    const lg = g.createLinearGradient(0, 256, 0, 256 - h);
    lg.addColorStop(0, `hsla(${hue},100%,60%,0)`);
    lg.addColorStop(0.15, `hsla(${hue},100%,62%,0.55)`);
    lg.addColorStop(1, `hsla(${hue + 40},100%,70%,0)`);
    g.fillStyle = lg;
    g.fillRect(i, 0, 2, 256);
  }
  const t = tex(c);
  t.wrapS = THREE.RepeatWrapping;
  return t;
}
