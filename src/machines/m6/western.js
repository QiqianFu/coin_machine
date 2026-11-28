// 第六关美术轮：淘金营地的景物（只有画面、不加碰撞体，都摆在硬币碰不到的台地 / 沙地上）：
// 木桶、木箱、矿车（带一小段轨道和矿石）、淘金槽（木头溜槽，架在木腿上，下坡那头放一个淘金盘）、枯树、木栅栏、
// 提灯柱（灯是灯泡点精灵 + 不受光的灯罩）、篝火（石圈 + 柴 + 火苗，火苗由 view.js 每帧闪）、靠着的车轮、镐和铲。
// 全部按材质攒进 parts（和其它不动的零件一起合并，绘制次数不随件数增加）。
// 每个函数收 (parts, H, 位置...)，H(x, z) 是地面高度；朝向 ry（绕竖直轴）。
import * as THREE from 'three';
import { box, cyl, rod, ring, ball, lathe } from '../m5/kit.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

// 局部坐标 → 世界：先绕 y 转 ry，再平移到 (x, y, z)
function place(g, x, y, z, ry = 0) {
  g.rotateY(ry);
  g.translate(x, y, z);
  return g;
}

export function barrel(parts, H, x, z, { ry = 0, s = 1, tipped = false } = {}) {
  const y = H(x, z) - 0.03;
  const prof = [[0.0, 0], [0.24, 0], [0.28, 0.12], [0.3, 0.3], [0.28, 0.48], [0.24, 0.6], [0.0, 0.6]].map(([r, h]) => [r * s, h * s]);
  const b = lathe(prof, 16);
  const hoops = [0.07, 0.2, 0.4, 0.53].map((h) => {
    const r = (h < 0.3 ? 0.24 + (0.06 * h) / 0.3 : 0.3 - (0.06 * (h - 0.3)) / 0.3) + 0.012;
    return ring(r * s, 0.012 * s, V(0, h * s, 0), V(0, 1, 0), 18, 3);
  });
  if (tipped) {
    for (const g of [b, ...hoops]) g.rotateZ(Math.PI / 2).translate(0.3 * s, 0.28 * s, 0);
  }
  parts.add('wood', place(b, x, y, z, ry));
  parts.add('iron', ...hoops.map((g) => place(g, x, y, z, ry)));
}

export function crate(parts, H, x, z, { ry = 0, s = 0.55, stack = 1 } = {}) {
  let y = H(x, z) - 0.02;
  for (let k = 0; k < stack; k++) {
    const r = ry + k * 0.35;
    parts.add('woodLight', place(box(-s / 2, s / 2, 0, s, -s / 2, s / 2), x, y, z, r));
    // 四周的边框条（深色）
    const t = 0.05 * s;
    const fr = [];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) fr.push(box(sx * s / 2 - t, sx * s / 2 + t, 0, s, sz * s / 2 - t, sz * s / 2 + t));
    for (const yy of [0, s]) {
      fr.push(box(-s / 2, s / 2, yy - t, yy + t, -s / 2 - 0.01, -s / 2 + t), box(-s / 2, s / 2, yy - t, yy + t, s / 2 - t, s / 2 + 0.01));
      fr.push(box(-s / 2 - 0.01, -s / 2 + t, yy - t, yy + t, -s / 2, s / 2), box(s / 2 - t, s / 2 + 0.01, yy - t, yy + t, -s / 2, s / 2));
    }
    parts.add('woodDark', ...fr.map((g) => place(g, x, y, z, r)));
    y += s;
    s *= 0.85;
  }
}

// 矿车：一小段轨道（枕木 + 两条轨）上停一辆铁皮矿车，车里堆着矿石（暗红的块 + 几块发光的金块）
export function mineCart(parts, H, x, z, { ry = 0, track = 4 } = {}) {
  const y = H(x, z);
  const T = [];
  const W = [];
  for (let k = -track / 2; k <= track / 2 + 1e-6; k += 0.45) T.push(box(k - 0.07, k + 0.07, -0.05, 0.04, -0.42, 0.42));
  for (const sz of [-0.28, 0.28]) W.push(box(-track / 2, track / 2, 0.04, 0.1, sz - 0.025, sz + 0.025));
  parts.add('woodDark', ...T.map((g) => place(g, x, y, z, ry)));
  parts.add('steel', ...W.map((g) => place(g, x, y, z, ry)));
  // 车身：上大下小的斗
  // 车身：上大下小的斗（四块往外斜的铁板 + 底板 + 上沿一圈）
  const sides = [];
  for (const s of [-1, 1]) {
    sides.push(box(-0.04, 0.04, 0, 0.5, -0.3, 0.3).rotateZ(-s * 0.2).translate(s * 0.4, 0.28, 0));
    sides.push(box(-0.46, 0.46, 0, 0.5, -0.03, 0.03).rotateX(s * 0.2).translate(0, 0.28, s * 0.28));
  }
  sides.push(box(-0.38, 0.38, 0.26, 0.3, -0.26, 0.26));
  parts.add('iron', ...sides.map((g) => place(g, x, y, z, ry)));
  const rim = [box(-0.52, 0.52, 0.76, 0.8, -0.4, -0.36), box(-0.52, 0.52, 0.76, 0.8, 0.36, 0.4), box(-0.52, -0.48, 0.76, 0.8, -0.4, 0.4), box(0.48, 0.52, 0.76, 0.8, -0.4, 0.4)];
  parts.add('brass', ...rim.map((g) => place(g, x, y, z, ry)));
  // 轮子
  for (const sx of [-0.3, 0.3]) for (const sz of [-0.3, 0.3]) parts.add('iron', place(new THREE.CylinderGeometry(0.13, 0.13, 0.05, 12).rotateX(Math.PI / 2).translate(sx, 0.16, sz), x, y, z, ry));
  // 矿石
  const ore = [];
  const gold = [];
  let a = 7 + Math.floor(Math.abs(x * 13 + z * 7));
  const r = () => ((a = (a * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < 14; i++) {
    const g = new THREE.DodecahedronGeometry(0.09 + r() * 0.08, 0).translate((r() - 0.5) * 0.7, 0.68 + r() * 0.16, (r() - 0.5) * 0.45);
    (i % 5 === 0 ? gold : ore).push(g);
  }
  parts.add('ore', ...ore.map((g) => place(g, x, y, z, ry)));
  parts.add('gold', ...gold.map((g) => place(g, x, y, z, ry)));
}

// 淘金槽（sluice box）：一条往下坡斜的长木槽（底上一道道横的格条）架在 A 字木腿上，低的那头底下放一只淘金盘。
// 槽里没有水（不画流动的东西，免得方向不对）；dir：槽往哪边低（绕 y 的角度）
export function sluice(parts, H, x, z, { ry = 0, len = 3.2 } = {}) {
  const y0 = H(x, z);
  const fall = 0.32; // 槽的总落差
  const hi = 0.95;
  const geo = [];
  const legs = [];
  const n = 3;
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1);
    const lx = -len / 2 + 0.2 + u * (len - 0.4);
    const top = hi - fall * u;
    for (const sz of [-1, 1]) legs.push(rod(V(lx - 0.18, -0.05, sz * 0.32), V(lx, top - 0.05, sz * 0.22), 0.04, 5));
    legs.push(box(lx - 0.04, lx + 0.04, top - 0.12, top - 0.05, -0.3, 0.3));
  }
  const tilt = Math.atan2(fall, len);
  const trough = [box(-len / 2, len / 2, -0.03, 0, -0.22, 0.22), box(-len / 2, len / 2, 0, 0.2, -0.24, -0.2), box(-len / 2, len / 2, 0, 0.2, 0.2, 0.24)];
  for (let k = -len / 2 + 0.3; k < len / 2 - 0.1; k += 0.3) trough.push(box(k - 0.015, k + 0.015, 0, 0.04, -0.2, 0.2));
  for (const g of trough) {
    g.rotateZ(-tilt);
    g.translate(0, hi - fall / 2 - 0.02, 0);
    geo.push(g);
  }
  parts.add('wood', ...geo.map((g) => place(g, x, y0, z, ry)));
  parts.add('woodDark', ...legs.map((g) => place(g, x, y0, z, ry)));
  // 低头底下的淘金盘 + 一把铲
  const pan = lathe([[0, 0], [0.18, 0.01], [0.26, 0.07], [0.27, 0.08]], 18).translate(len / 2 + 0.35, 0.01, 0.1);
  parts.add('iron', place(pan, x, y0, z, ry));
  parts.add('gold', place(cyl(0.07, 0.07, 0.02, 0.035, 10).translate(len / 2 + 0.35, 0, 0.1), x, y0, z, ry));
  shovel(parts, x, y0, z, ry, len / 2 + 0.1, -0.5);
}

function shovel(parts, x, y, z, ry, lx, lz) {
  const h = rod(V(lx, 0.02, lz), V(lx + 0.9, 0.9, lz + 0.05), 0.022, 5);
  const blade = box(-0.1, 0.1, -0.14, 0.14, -0.012, 0.012).rotateZ(-0.8).translate(lx + 0.03, 0.06, lz);
  parts.add('woodDark', place(h, x, y, z, ry));
  parts.add('iron', place(blade, x, y, z, ry));
}

// 镐：斜靠着放
export function pickaxe(parts, H, x, z, ry = 0) {
  const y = H(x, z);
  const h = rod(V(0, 0, 0), V(0.25, 0.9, 0), 0.025, 5);
  const head = rod(V(0.05, 0.92, 0), V(0.45, 0.78, 0), 0.025, 5);
  const head2 = rod(V(0.05, 0.92, 0), V(-0.3, 0.86, 0), 0.025, 5);
  parts.add('woodDark', place(h, x, y, z, ry));
  parts.add('iron', place(head, x, y, z, ry), place(head2, x, y, z, ry));
}

// 枯树：主干 + 两三级分叉的枯枝（灰褐），seed 定形状
export function deadTree(parts, H, x, z, { h = 3.2, seed = 1 } = {}) {
  let a = seed * 7919 + 17;
  const r = () => ((a = (a * 1664525 + 1013904223) >>> 0) / 4294967296);
  const y = H(x, z) - 0.2;
  const out = [];
  const grow = (p, d, len, rad, depth) => {
    const q = p.clone().addScaledVector(d, len);
    out.push(new THREE.CylinderGeometry(rad * 0.65, rad, len, 6, 1).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), d)).translate((p.x + q.x) / 2, (p.y + q.y) / 2, (p.z + q.z) / 2));
    if (depth === 0) return;
    const nb = depth > 1 ? 2 + Math.floor(r() * 2) : 2;
    for (let i = 0; i < nb; i++) {
      const th = r() * Math.PI * 2;
      const nd = d.clone().multiplyScalar(0.6).add(V(Math.cos(th), 0.15 + r() * 0.5, Math.sin(th)).multiplyScalar(0.7)).normalize();
      grow(q, nd, len * (0.55 + r() * 0.2), rad * 0.62, depth - 1);
    }
  };
  grow(V(x, y, z), V((r() - 0.5) * 0.25, 1, (r() - 0.5) * 0.25).normalize(), h * 0.45, h * 0.06, 3);
  parts.add('deadwood', ...out);
}

// 木栅栏：沿折线每 step 一根桩，两道横杆（有的歪了、断了一根）
export function fence(parts, H, pts, { step = 1.3, seed = 3 } = {}) {
  let a = seed;
  const r = () => ((a = (a * 1664525 + 1013904223) >>> 0) / 4294967296);
  const posts = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [x0, z0] = pts[i];
    const [x1, z1] = pts[i + 1];
    const n = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / step));
    for (let k = i === 0 ? 0 : 1; k <= n; k++) posts.push([x0 + ((x1 - x0) * k) / n, z0 + ((z1 - z0) * k) / n]);
  }
  const P = posts.map(([x, z]) => {
    const lean = (r() - 0.5) * 0.12;
    return { x, z, y: H(x, z), lean };
  });
  for (const p of P) parts.add('woodDark', rod(V(p.x, p.y - 0.25, p.z), V(p.x + p.lean, p.y + 1.0, p.z), 0.06, 5));
  for (let i = 0; i + 1 < P.length; i++) {
    const p = P[i];
    const q = P[i + 1];
    for (const hh of [0.45, 0.85]) {
      if (r() < 0.12) continue; // 断了一根
      parts.add('wood', rod(V(p.x + p.lean * hh, p.y + hh, p.z), V(q.x + q.lean * hh, q.y + hh + (r() - 0.5) * 0.08, q.z), 0.035, 4));
    }
  }
}

// 提灯柱：一根木柱 + 横担，挂一盏马灯（灯罩发光，位置返回给灯泡精灵）
export function lanternPost(parts, H, x, z, ry = 0) {
  const y = H(x, z);
  parts.add('woodDark', rod(V(x, y - 0.2, z), V(x, y + 2.0, z), 0.06, 6));
  const arm = rod(V(0, 1.9, 0), V(0.55, 1.9, 0), 0.035, 5);
  parts.add('woodDark', place(arm, x, y, z, ry));
  // 马灯：底盘 + 四根细框 + 尖顶（铁），中间的玻璃罩发光
  const lamp = [cyl(0.1, 0.1, 1.5, 1.53, 8), new THREE.ConeGeometry(0.12, 0.14, 8).translate(0, 1.8, 0), cyl(0.02, 0.02, 1.86, 1.9, 6)];
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.4;
    lamp.push(cyl(0.01, 0.01, 1.53, 1.73, 4).translate(Math.cos(a) * 0.085, 0, Math.sin(a) * 0.085));
  }
  parts.add('iron', ...lamp.map((g) => place(g.translate(0.5, 0, 0), x, y, z, ry)));
  parts.add('lamp', place(lathe([[0.0, 1.53], [0.07, 1.54], [0.08, 1.63], [0.06, 1.73], [0.0, 1.74]], 10).translate(0.5, 0, 0), x, y, z, ry));
  const c = Math.cos(ry);
  const s = Math.sin(ry);
  return V(x + 0.5 * c, y + 1.62, z - 0.5 * s);
}

// 篝火：一圈石头 + 交叉的柴，火苗的位置返回（view.js 放闪动的火光精灵和一盏不投影的暖光）
export function campfire(parts, H, x, z) {
  const y = H(x, z);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    parts.add('stoneRock', new THREE.DodecahedronGeometry(0.13, 0).scale(1, 0.7, 1).translate(x + Math.cos(a) * 0.42, y + 0.05, z + Math.sin(a) * 0.42));
  }
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI + 0.3;
    parts.add('woodDark', rod(V(x - Math.cos(a) * 0.35, y + 0.04, z - Math.sin(a) * 0.35), V(x + Math.cos(a) * 0.12, y + 0.3, z + Math.sin(a) * 0.12), 0.045, 5));
  }
  parts.add('ember', new THREE.CircleGeometry(0.28, 12).rotateX(-Math.PI / 2).translate(x, y + 0.03, z));
  // 火边两根 Y 形支架 + 横杆上挂一只锅
  for (const s of [-1, 1]) parts.add('woodDark', rod(V(x + s * 0.55, y - 0.1, z), V(x + s * 0.55, y + 0.85, z), 0.03, 4));
  parts.add('iron', rod(V(x - 0.6, y + 0.82, z), V(x + 0.6, y + 0.82, z), 0.02, 4));
  parts.add('iron', lathe([[0, 0], [0.12, 0.02], [0.15, 0.12], [0.15, 0.2]], 12).translate(x, y + 0.48, z), rod(V(x, y + 0.68, z), V(x, y + 0.82, z), 0.008, 3));
  return V(x, y + 0.35, z);
}

// 一只靠着的旧车轮（木头辐条）
export function wagonWheel(parts, H, x, z, ry = 0) {
  const y = H(x, z);
  const R = 0.62;
  const g = [new THREE.TorusGeometry(R, 0.05, 5, 20)];
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    g.push(rod(V(0, 0, 0), V(Math.cos(a) * R, Math.sin(a) * R, 0), 0.025, 4));
  }
  g.push(new THREE.CylinderGeometry(0.1, 0.1, 0.14, 10).rotateX(Math.PI / 2));
  const m = new THREE.Matrix4().makeRotationX(-0.35);
  for (const q of g) {
    q.applyMatrix4(m);
    q.translate(0, R * 0.95, 0);
    place(q, x, y, z, ry);
  }
  parts.add('woodDark', ...g);
}

// 帐篷（A 字形，帆布）：两根杆 + 两片布 + 后面封一块三角
export function tent(parts, H, x, z, { ry = 0, w = 2.0, d = 2.4, h = 1.6 } = {}) {
  const y = H(x, z) - 0.05;
  const cloth = new THREE.BufferGeometry();
  const p = [];
  const hw = w / 2;
  const hd = d / 2;
  // 两片斜布（双面：两组三角形）
  const quadP = (a, b, c, e) => p.push(...a, ...b, ...c, ...a, ...c, ...e);
  for (const s of [-1, 1]) {
    const A = [s * hw, 0, -hd];
    const B = [s * hw, 0, hd];
    const C = [0, h, hd];
    const D = [0, h, -hd];
    if (s > 0) quadP(A, D, C, B);
    else quadP(A, B, C, D);
  }
  // 后墙三角
  p.push(-hw, 0, -hd, 0, h, -hd, hw, 0, -hd);
  cloth.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  cloth.computeVertexNormals();
  parts.add('canvas', place(cloth, x, y, z, ry));
  // 前门的暗影（一块深色三角，往里一点）
  const door = new THREE.BufferGeometry();
  door.setAttribute('position', new THREE.Float32BufferAttribute([-hw * 0.7, 0.02, hd - 0.3, hw * 0.7, 0.02, hd - 0.3, 0, h * 0.75, hd - 0.3], 3));
  door.computeVertexNormals();
  parts.add('shadow', place(door, x, y, z, ry));
  for (const zz of [-hd, hd]) parts.add('woodDark', place(rod(V(0, -0.1, zz), V(0, h + 0.15, zz), 0.035, 5), x, y, z, ry));
  parts.add('woodDark', place(rod(V(0, h + 0.02, -hd - 0.1), V(0, h + 0.02, hd + 0.1), 0.03, 4), x, y, z, ry));
}
