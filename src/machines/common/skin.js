// 共用零件的「换皮」：金库 / 飘台 / 老虎机按关卡主题换配色和表面花纹（第三期，用户嫌霓虹机柜硬贴在主题场景里）。
// 关卡在 levelN.js 的 finale 段写 skin: { ... }（纯数据，Node 里的物理也会读这份配置，所以不能放 three 的对象）：
//   body     机身 / 底座 / 台身的颜色（0xRRGGBB）
//   pattern  机身表面花纹：'stone'（岩石 + 发光裂缝）| 'tile'（瓷砖）| 'wood'（木板，第六关）；不写 = 原来的纯色金属
//   glow     花纹里发光的颜色（stone 的裂缝），默认 neon
//   neon     灯带 / 霓虹 / 飘台边圈的颜色
//   panel    数字屏 / 招牌 / 跑马字的底色 [上, 下]（CSS 颜色）；hot 是开闸时的底色
//   ink      数字屏上的字色；accent：描边 / 小灯泡色
// 不写 skin 的关卡（第三到五关）一切照旧。
import * as THREE from 'three';

export function finaleSkin(fin) {
  const s = (fin && fin.skin) || null;
  if (!s) return null;
  return {
    body: s.body ?? 0x2a1238,
    pattern: s.pattern || null,
    glow: s.glow ?? s.neon ?? 0xffc23a,
    neon: s.neon ?? 0xffc23a,
    panel: s.panel || ['#1b0f2e', '#07040f'],
    hot: s.hot || ['#4a2600', '#1e0a00'],
    ink: s.ink || '#ffe9a8',
    accent: s.accent || '#ffcf4a',
  };
}

// 机身材质：按 skin 生成（同一关的金库 / 飘台 / 老虎机共用一张花纹贴图）
const cache = new Map();
function patternTexture(kind, glow) {
  const key = `${kind}/${glow}`;
  if (cache.has(key)) return cache.get(key);
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const g = c.getContext('2d');
  const em = document.createElement('canvas');
  em.width = S;
  em.height = S;
  const e = em.getContext('2d');
  e.fillStyle = '#000';
  e.fillRect(0, 0, S, S);
  let a = 9;
  const rnd = () => {
    a = (a * 1664525 + 1013904223) >>> 0;
    return a / 4294967296;
  };
  if (kind === 'tile') {
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, S, S);
    const n = 8;
    const w = S / n;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const k = 0.86 + rnd() * 0.14;
        g.fillStyle = `rgb(${255 * k},${255 * k},${255 * k})`;
        g.fillRect(i * w + 2, j * w + 2, w - 4, w - 4);
      }
    }
    g.fillStyle = 'rgba(40,60,70,0.55)';
    for (let i = 0; i <= n; i++) {
      g.fillRect(i * w - 1, 0, 2, S);
      g.fillRect(0, i * w - 1, S, 2);
    }
  } else if (kind === 'wood') {
    // 木板（第六关）：竖着的板条，每条明暗不一，木纹 + 板缝 + 铜钉；不发光（emissiveMap 留空）
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, S, S);
    const n = 6;
    const w = S / n;
    for (let i = 0; i < n; i++) {
      const k = 0.78 + rnd() * 0.22;
      g.fillStyle = `rgb(${255 * k},${236 * k},${210 * k})`;
      g.fillRect(i * w, 0, w, S);
      for (let j = 0; j < 9; j++) {
        g.strokeStyle = `rgba(90,60,30,${0.15 + rnd() * 0.2})`;
        g.lineWidth = 1 + rnd();
        const x0 = i * w + 3 + rnd() * (w - 6);
        g.beginPath();
        g.moveTo(x0, 0);
        for (let y = 0; y <= S; y += 16) g.lineTo(x0 + Math.sin(y * 0.05 + j) * 1.6, y);
        g.stroke();
      }
      g.fillStyle = 'rgba(40,20,6,0.7)';
      g.fillRect(i * w, 0, 2, S);
      g.fillStyle = 'rgba(200,150,70,0.9)';
      for (const y of [S * 0.12, S * 0.88]) {
        g.beginPath();
        g.arc(i * w + w / 2, y, 2.2, 0, 7);
        g.fill();
      }
    }
  } else {
    // 岩石：明暗斑块 + 几道发光的裂缝（裂缝同时画进自发光贴图）
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 900; i++) {
      const k = 0.55 + rnd() * 0.45;
      g.fillStyle = `rgba(${255 * k},${245 * k},${235 * k},0.35)`;
      const r = 3 + rnd() * 14;
      g.beginPath();
      g.arc(rnd() * S, rnd() * S, r, 0, 7);
      g.fill();
    }
    const col = '#' + new THREE.Color(glow).getHexString();
    for (const ctx of [g, e]) {
      ctx.strokeStyle = ctx === g ? 'rgba(20,10,8,0.9)' : col;
      ctx.lineWidth = ctx === g ? 3 : 2.2;
    }
    for (let k = 0; k < 7; k++) {
      let x = rnd() * S;
      let y = rnd() * S;
      const pts = [[x, y]];
      for (let s = 0; s < 6; s++) {
        x += (rnd() - 0.5) * 70;
        y += (rnd() - 0.5) * 70;
        pts.push([x, y]);
      }
      for (const ctx of [g, e]) {
        ctx.beginPath();
        pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)));
        ctx.stroke();
      }
    }
  }
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  const emissiveMap = kind === 'tile' || kind === 'wood' ? null : new THREE.CanvasTexture(em);
  if (emissiveMap) {
    emissiveMap.colorSpace = THREE.SRGBColorSpace;
    emissiveMap.wrapS = emissiveMap.wrapT = THREE.RepeatWrapping;
  }
  const out = { map, emissiveMap };
  cache.set(key, out);
  return out;
}

// 机身材质。skin 为空时返回 fallback（原来的颜色）
export function skinBodyMaterial(skin, fallback) {
  if (!skin) return new THREE.MeshStandardMaterial(fallback);
  const o = { color: skin.body, roughness: 0.6, metalness: 0.15 };
  if (skin.pattern) {
    const t = patternTexture(skin.pattern, skin.glow);
    o.map = t.map;
    if (t.emissiveMap) {
      o.emissive = new THREE.Color(skin.glow);
      o.emissiveMap = t.emissiveMap;
      o.emissiveIntensity = 1.2;
    }
    if (skin.pattern === 'tile') {
      o.roughness = 0.25;
      o.metalness = 0.05;
    } else if (skin.pattern === 'wood') {
      o.roughness = 0.75;
      o.metalness = 0.0;
    }
  }
  return new THREE.MeshStandardMaterial(o);
}
