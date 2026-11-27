// 第三关画面用的几何小工具：全部直接生成「世界坐标」里的几何体，方便把不动的零件按材质合并成一个网格。
// 约定：要合并的几何体都带 position / normal / uv（没有就补上），用顶点色上色的那几类再带一个 color。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const UP = new THREE.Vector3(0, 1, 0);
const AXIS_Z = new THREE.Vector3(0, 0, 1);

// 整个几何体涂成一种颜色（顶点色）
export function tint(g, hex) {
  const c = new THREE.Color(hex);
  const n = g.attributes.position.count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    a[i * 3] = c.r;
    a[i * 3 + 1] = c.g;
    a[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

// 合并前把属性对齐：拆掉索引，只留 position / normal / uv（和 color）
function prep(g, withColor) {
  let out = g.index ? g.toNonIndexed() : g;
  if (!out.attributes.normal) out.computeVertexNormals();
  const n = out.attributes.position.count;
  if (!out.attributes.uv) out.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  if (withColor && !out.attributes.color) tint(out, 0xffffff);
  for (const name of Object.keys(out.attributes)) {
    if (name === 'position' || name === 'normal' || name === 'uv' || (withColor && name === 'color')) continue;
    out.deleteAttribute(name);
  }
  out.clearGroups();
  out.morphAttributes = {};
  return out;
}

export function merge(list, withColor = true) {
  return mergeGeometries(
    list.map((g) => prep(g, withColor)),
    false,
  );
}

// 把面翻过来（朝里的圆筒内壁之类）
export function flip(g) {
  const out = g.index ? g.toNonIndexed() : g;
  for (const name of Object.keys(out.attributes)) {
    const at = out.attributes[name];
    const a = at.array;
    const k = at.itemSize;
    for (let i = 0; i < at.count; i += 3) {
      for (let j = 0; j < k; j++) {
        const t = a[(i + 1) * k + j];
        a[(i + 1) * k + j] = a[(i + 2) * k + j];
        a[(i + 2) * k + j] = t;
      }
    }
    if (name === 'normal') for (let i = 0; i < a.length; i++) a[i] = -a[i];
  }
  return out;
}

export function box(x0, x1, y0, y1, z0, z1) {
  return new THREE.BoxGeometry(Math.abs(x1 - x0), y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
}

// 竖直的圆柱 / 圆台：轴在 (x, z)，从 y0 到 y1，顶半径 rTop、底半径 rBottom
export function cylY(rTop, rBottom, y0, y1, x, z, segs = 20, open = false) {
  return new THREE.CylinderGeometry(rTop, rBottom, y1 - y0, segs, 1, open).translate(x, (y0 + y1) / 2, z);
}

// 两点之间的一根圆杆
export function rod(a, b, r, segs = 8) {
  const d = new THREE.Vector3().subVectors(b, a);
  const g = new THREE.CylinderGeometry(r, r, d.length(), segs, 1, false);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
}

// 圆环：圆心 center，环面的法线 normal
export function torus(R, r, center, normal = AXIS_Z, tubular = 40, radial = 8) {
  const g = new THREE.TorusGeometry(R, r, radial, tubular);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(AXIS_Z, normal.clone().normalize()));
  g.translate(center.x, center.y, center.z);
  return g;
}

export function sphere(r, x, y, z, w = 14, h = 10) {
  return new THREE.SphereGeometry(r, w, h).translate(x, y, z);
}

export function tube(points, r, radial = 10, tubular = points.length * 2) {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), tubular, r, radial, false);
}

// 剖面线 [[半径, 高度], ...] 绕竖直轴转一圈，轴在 (x, z)。实心件的剖面按「外侧朝上走」的顺序给
export function latheY(profile, x, z, segs = 32) {
  return new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    segs,
  ).translate(x, 0, z);
}

// 剖面线 [[半径, 沿轴的位置], ...] 绕一根朝 +z 的轴转一圈，轴过 (cx, cy)，沿轴的位置 0 对应 z = cz
export function latheZ(profile, cx, cy, cz, segs = 96) {
  const g = new THREE.LatheGeometry(
    profile.map(([r, t]) => new THREE.Vector2(r, t)),
    segs,
  );
  g.rotateX(Math.PI / 2); // 原来的 y（沿轴）→ z
  return g.translate(cx, cy, cz);
}

// (x, y) 平面上的轮廓，沿 z 从 z0 拉到 z1
export function extrudeXY(pts, z0, z1, opt = {}) {
  const sh = new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
  return new THREE.ExtrudeGeometry(sh, { depth: z1 - z0, bevelEnabled: false, ...opt }).translate(0, 0, z0);
}

// (z, y) 平面上的轮廓，沿 x 从 x0 拉到 x1
export function extrudeZY(pts, x0, x1) {
  const sh = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
  const g = new THREE.ExtrudeGeometry(sh, { depth: x1 - x0, bevelEnabled: false });
  g.rotateY(-Math.PI / 2); // 轮廓的 x → 世界 z；拉伸方向 → 世界 -x
  return g.translate(x1, 0, 0);
}

// 一块贴图集里的面板：宽 w 高 h 的平面（朝 +z），UV 取图集里 region = [x0, y0, x1, y1]（像素，y 朝下）那一块
export function panel(w, h, region, atlasSize, inset = 3) {
  const g = new THREE.PlaneGeometry(w, h);
  const u0 = (region[0] + inset) / atlasSize;
  const u1 = (region[2] - inset) / atlasSize;
  const v0 = 1 - (region[3] - inset) / atlasSize;
  const v1 = 1 - (region[1] + inset) / atlasSize;
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
  return g;
}

// 透明的管子 / 玻璃：正对着看几乎全透，越斜越亮（同 towerView.js）
export function glassMaterial(color, a0, a1, power = 2.5) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uA0: { value: a0 }, uA1: { value: a1 }, uPow: { value: power } },
    vertexShader: /* glsl */ `
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalMatrix * normal;
        vV = -mv.xyz;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uA0;
      uniform float uA1;
      uniform float uPow;
      varying vec3 vN;
      varying vec3 vV;
      void main() {
        float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), uPow);
        gl_FragColor = vec4(uColor * (1.0 + 0.6 * f), mix(uA0, uA1, f));
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
  });
}
