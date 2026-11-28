// 第六关美术轮的小工具：按世界尺寸重排木头 / 石头的 UV（木纹顺着零件的长边走、不被拉伸）、带顶点色的合并、
// 辐条车轮、铆钉排、木板墙。几何都在调用者给的坐标系里（不移动、不缩放）。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const _v = new THREE.Vector3();
const _n = new THREE.Vector3();

// 木纹 UV：每个三角面按它的法线挑一个投影平面；v 取零件最长的那条轴（木纹方向），u 取面内的另一条轴。
// tile = 每世界单位多少个贴图周期（木头贴图 256px 里 4 块板，tile 0.9 ≈ 一块板宽 0.28）
export function woodUV(geo, tile = 0.9, seed = 0) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (!g.attributes.normal) g.computeVertexNormals();
  g.computeBoundingBox();
  const bb = g.boundingBox;
  const ext = [bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z];
  const long = ext.indexOf(Math.max(...ext));
  const pos = g.attributes.position;
  const nor = g.attributes.normal;
  const uv = new Float32Array(pos.count * 2);
  // 每个零件一个随机偏移，相邻的板子木纹不对齐
  const off = ((Math.sin(bb.min.x * 12.9898 + bb.min.y * 78.233 + bb.min.z * 37.719 + seed) * 43758.5453) % 1) * 7;
  for (let t = 0; t < pos.count; t += 3) {
    // 面法线（三个顶点的平均）
    _n.set(0, 0, 0);
    for (let k = 0; k < 3; k++) _n.x += nor.getX(t + k), _n.y += nor.getY(t + k), _n.z += nor.getZ(t + k);
    const a = [Math.abs(_n.x), Math.abs(_n.y), Math.abs(_n.z)];
    const nAxis = a.indexOf(Math.max(...a));
    // 面内的两条轴：木纹轴（long，若它正好是法线轴就换成面内较长的那条）+ 另一条
    let vAxis = long;
    if (vAxis === nAxis) {
      const rest = [0, 1, 2].filter((q) => q !== nAxis);
      vAxis = ext[rest[0]] >= ext[rest[1]] ? rest[0] : rest[1];
    }
    const uAxis = 3 - nAxis - vAxis;
    for (let k = 0; k < 3; k++) {
      _v.fromBufferAttribute(pos, t + k);
      const c = [_v.x, _v.y, _v.z];
      uv[(t + k) * 2] = c[uAxis] * tile + off;
      uv[(t + k) * 2 + 1] = c[vAxis] * tile * 0.35 + off * 0.37;
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

// 合并，保留 position / normal / uv / color（缺的补上：uv 补 0，color 补 col）
export function mergeKeep(list, col = [1, 1, 1]) {
  const norm = list.map((g0) => {
    const g = g0.index ? g0.toNonIndexed() : g0;
    if (!g.attributes.normal) g.computeVertexNormals();
    const n = g.attributes.position.count;
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    if (!g.attributes.color) {
      const c = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) c.set(col, i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    }
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(name)) g.deleteAttribute(name);
    return g;
  });
  return mergeGeometries(norm, false);
}

// 给几何体刷一个顶点色（合并前用）
export function tint(geo, r, g, b) {
  const n = geo.attributes.position.count;
  const c = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.set([r, g, b], i * 3);
  geo.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return geo;
}

// 辐条车轮（轴沿 z，圆心在原点）：轮箍（暗）+ 轮缘 + 辐条 + 轮毂 + 配重块（车头的动轮）。
// 顶点色：轮箍 / 轮缘 0.32（铁），辐条 / 轮毂 1.0（乘实例颜色 = 漆色）
export function spokedWheel(r, { w = 0.07, spokes = 10, counter = false, seg = 24 } = {}) {
  const parts = [];
  const tire = new THREE.CylinderGeometry(r, r, w, seg, 1, true).rotateX(Math.PI / 2);
  parts.push(tint(tire, 0.32, 0.32, 0.32));
  // 轮缘（靠里一侧凸出来的一圈）
  parts.push(tint(new THREE.TorusGeometry(r * 0.99, 0.022, 4, seg).translate(0, 0, -w * 0.45), 0.3, 0.3, 0.3));
  // 轮辋的两个侧面（圆环片）
  for (const s of [-1, 1]) {
    const rg = new THREE.RingGeometry(r * 0.8, r, seg, 1);
    if (s < 0) rg.rotateY(Math.PI);
    rg.translate(0, 0, (s * w) / 2);
    parts.push(tint(rg, 0.95, 0.95, 0.95));
  }
  // 辐条
  for (let i = 0; i < spokes; i++) {
    const a = (i / spokes) * Math.PI * 2;
    const sp = new THREE.BoxGeometry(r * 0.72, r * 0.09, w * 0.5).translate(r * 0.45, 0, 0).rotateZ(a);
    parts.push(tint(sp, 1, 1, 1));
  }
  // 轮毂 + 轴头
  parts.push(tint(new THREE.CylinderGeometry(r * 0.2, r * 0.22, w * 1.3, 12).rotateX(Math.PI / 2), 1, 1, 1));
  parts.push(tint(new THREE.CylinderGeometry(r * 0.09, r * 0.09, w * 2.2, 8).rotateX(Math.PI / 2), 0.55, 0.5, 0.35));
  if (counter) {
    // 配重：轮辋里面一块月牙（扇形板）
    const sh = new THREE.Shape();
    const a0 = Math.PI * 0.72;
    const a1 = Math.PI * 1.28;
    sh.absarc(0, 0, r * 0.8, a0, a1, false);
    sh.absarc(0, 0, r * 0.42, a1, a0, true);
    const cg = new THREE.ExtrudeGeometry(sh, { depth: w * 0.6, bevelEnabled: false }).translate(0, 0, -w * 0.3);
    parts.push(tint(cg, 1, 1, 1));
  }
  return mergeKeep(parts);
}

// 一排铆钉（a → b，每 step 一颗，半径 r），返回几何列表
export function rivets(a, b, step, r = 0.022, seg = 5) {
  const out = [];
  const n = Math.max(1, Math.round(a.distanceTo(b) / step));
  for (let k = 0; k <= n; k++) {
    const p = a.clone().lerp(b, k / n);
    out.push(new THREE.SphereGeometry(r, seg, 3).translate(p.x, p.y, p.z));
  }
  return out;
}
