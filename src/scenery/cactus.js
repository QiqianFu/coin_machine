// 仙人掌（第六关淘金峡谷）：巨柱仙人掌（saguaro：一根带棱的主干 + 0 ~ 3 条先横出去再往上弯的胳膊）和
// 圆滚滚的金琥（barrel：一个带棱的扁球）。全部合并成一个网格（一次绘制 + 阴影一次），顶点色里烘了「棱上亮、沟里暗」。
//
// 用法：
//   import { createCacti } from '../../scenery/cactus.js';
//   const cacti = createCacti({
//     items: [{ x, z, height: 3, arms: 2, kind: 'saguaro' | 'barrel', rot }, ...],
//     ground: (x, z) => y,   // 根部贴地（再埋 0.1）
//     seed: 3, quality: 'high',
//   });
//   scene.add(cacti.mesh);
// 每棵约：high 1800 三角形（saguaro）/ 500（barrel），mid 一半，low 四分之一。几何在世界坐标里，网格不要再移动。
import * as THREE from 'three';
import { rng, tier, lin, merge, TAU } from './util.js';

const Q = {
  high: { radial: 24, seg: 14 },
  mid: { radial: 16, seg: 9 },
  low: { radial: 10, seg: 6 },
};

const GREEN = lin(0x3f7a3a);
const GROOVE = lin(0x1e3f22);
const RIDGE = lin(0x86b872);

// 沿一条路径扫出带棱的圆管（半径 r(t)），棱数 ribs。返回带顶点色的几何
function ribbedTube(path, rFn, ribs, radial, seg, capTop) {
  const pos = [];
  const col = [];
  const idx = [];
  const P = [];
  const T = [];
  const n = seg;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    P.push(path(t));
    const a = path(Math.max(0, t - 0.01));
    const b = path(Math.min(1, t + 0.01));
    T.push(new THREE.Vector3().subVectors(b, a).normalize());
  }
  // 平行移动的标架（避免扭）
  let N = new THREE.Vector3(1, 0, 0);
  if (Math.abs(T[0].dot(N)) > 0.9) N.set(0, 0, 1);
  N = new THREE.Vector3().crossVectors(T[0], N).cross(T[0]).normalize();
  for (let i = 0; i <= n; i++) {
    if (i > 0) {
      const ax = new THREE.Vector3().crossVectors(T[i - 1], T[i]);
      const l = ax.length();
      if (l > 1e-6) N.applyAxisAngle(ax.normalize(), Math.asin(Math.min(1, l)));
    }
    const B = new THREE.Vector3().crossVectors(T[i], N).normalize();
    const r0 = rFn(i / n);
    for (let j = 0; j <= radial; j++) {
      const th = (j / radial) * TAU;
      const rib = Math.cos(th * ribs);
      const r = r0 * (1 + 0.07 * rib);
      const d = new THREE.Vector3().addScaledVector(N, Math.cos(th)).addScaledVector(B, Math.sin(th));
      pos.push(P[i].x + d.x * r, P[i].y + d.y * r, P[i].z + d.z * r);
      const k = (rib + 1) / 2;
      const c = k > 0.5 ? GREEN.map((v, q) => v + (RIDGE[q] - v) * (k - 0.5) * 1.2) : GREEN.map((v, q) => v + (GROOVE[q] - v) * (0.5 - k) * 1.6);
      col.push(...c);
    }
  }
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * (radial + 1) + j;
      const b = a + radial + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  if (capTop) {
    // 顶上一个圆顶
    const top = P[n];
    const tt = T[n];
    const base = pos.length / 3;
    const r0 = rFn(1);
    const rings = 4;
    for (let k = 1; k <= rings; k++) {
      const ph = (k / rings) * (Math.PI / 2);
      const B = new THREE.Vector3().crossVectors(tt, N).normalize();
      for (let j = 0; j <= radial; j++) {
        const th = (j / radial) * TAU;
        const rib = Math.cos(th * ribs);
        const r = r0 * Math.cos(ph) * (1 + 0.07 * rib);
        const d = new THREE.Vector3().addScaledVector(N, Math.cos(th)).addScaledVector(B, Math.sin(th));
        pos.push(top.x + d.x * r + tt.x * r0 * Math.sin(ph) * 0.8, top.y + d.y * r + tt.y * r0 * Math.sin(ph) * 0.8, top.z + d.z * r + tt.z * r0 * Math.sin(ph) * 0.8);
        col.push(...(k === rings ? RIDGE : GREEN));
      }
    }
    const ring0 = n * (radial + 1);
    for (let k = 0; k < rings; k++) {
      const r0i = k === 0 ? ring0 : base + (k - 1) * (radial + 1);
      const r1i = base + k * (radial + 1);
      for (let j = 0; j < radial; j++) idx.push(r0i + j, r1i + j, r0i + j + 1, r0i + j + 1, r1i + j, r1i + j + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g.toNonIndexed();
}

export function createCacti(opts = {}) {
  const q = Q[tier(opts.quality)];
  const r = rng(opts.seed ?? 3);
  const ground = opts.ground || (() => 0);
  const parts = [];
  for (const it of opts.items || []) {
    const y0 = (it.y ?? ground(it.x, it.z)) - 0.1;
    const rot = it.rot ?? r() * TAU;
    const V = (x, y, z) => new THREE.Vector3(it.x + x * Math.cos(rot) - z * Math.sin(rot), y0 + y, it.z + x * Math.sin(rot) + z * Math.cos(rot));
    if (it.kind === 'barrel') {
      const s = it.height ?? 0.6;
      const g = ribbedTube((t) => V(0, s * (0.05 + t * 0.85), 0), (t) => s * 0.55 * Math.sin(Math.PI * (0.15 + t * 0.7)), 12, q.radial, Math.max(5, q.seg >> 1), true);
      parts.push(g);
      continue;
    }
    const H = it.height ?? 3;
    const R0 = H * 0.085;
    const lean = (r() - 0.5) * 0.06;
    parts.push(ribbedTube((t) => V(lean * t * H, t * H, 0), (t) => R0 * (1 - 0.12 * t), 10, q.radial, q.seg, true));
    const arms = it.arms ?? 2;
    for (let a = 0; a < arms; a++) {
      const side = a % 2 ? -1 : 1;
      const h0 = H * (0.38 + r() * 0.22);
      const out = H * (0.16 + r() * 0.06);
      const up = H * (0.18 + r() * 0.2);
      const ang = side * (Math.PI / 2) + (r() - 0.5) * 0.6 + (a >= 2 ? Math.PI / 2 : 0);
      const dx = Math.cos(ang);
      const dz = Math.sin(ang);
      const path = (t) => {
        // 先水平伸出去（带一点上翘），再圆弧拐上去
        const k = Math.min(1, t * 2);
        const u = Math.max(0, t * 2 - 1);
        const ox = out * (Math.sin((k * Math.PI) / 2) * 0.9 + 0.1 * k);
        const oy = out * (1 - Math.cos((k * Math.PI) / 2)) * 0.8 + up * u;
        return V(dx * (R0 * 0.6 + ox), h0 + oy, dz * (R0 * 0.6 + ox));
      };
      parts.push(ribbedTube(path, () => R0 * 0.62, 8, Math.max(8, q.radial - 6), q.seg, true));
    }
  }
  const geo = merge(parts);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.0 });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = 'cacti';
  return { mesh, triangles: geo.attributes.position.count / 3, dispose: () => (geo.dispose(), mat.dispose()) };
}
