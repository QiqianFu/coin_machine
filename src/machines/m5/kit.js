// 第五关画面用的小工具：造几何体、按材质攒零件再合并（控制 draw call）、透明管的材质。
// 做法和 src/towerView.js 一样：不动的零件先按材质攒起来，最后每种材质合并成一个网格。
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;
const UP = new THREE.Vector3(0, 1, 0);
const AXIS_Z = new THREE.Vector3(0, 0, 1);

// 透明的管子 / 玻璃：正对着看几乎全透，越斜越亮（圆管和圆筒的轮廓自然就出来了）。同 towerView 的做法
export function glassMaterial(color, a0, a1, power = 2.2) {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uA0: { value: a0 },
      uA1: { value: a1 },
      uPow: { value: power },
    },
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
    forceSinglePass: true, // 双面透明默认要画两遍，这里一遍就够
  });
}

// 合并前把属性对齐：都拆成非索引的，只留 position / normal / uv（没有 uv 的补 0）
function normalize(g) {
  let out = g.index ? g.toNonIndexed() : g;
  if (!out.attributes.normal) out.computeVertexNormals();
  if (!out.attributes.uv) out.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(out.attributes.position.count * 2), 2));
  for (const name of Object.keys(out.attributes)) {
    if (name !== 'position' && name !== 'normal' && name !== 'uv') out.deleteAttribute(name);
  }
  return out;
}

export function merge(list) {
  return mergeGeometries(list.map(normalize), false);
}

// ---------- 几何体 ----------

// 按范围给的盒子
export function box(x0, x1, y0, y1, z0, z1) {
  const g = new THREE.BoxGeometry(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0));
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  return g;
}

// 竖着的圆柱 / 圆台，底面在 y0、顶面在 y1
export function cyl(rTop, rBottom, y0, y1, segs = 20, open = false) {
  const g = new THREE.CylinderGeometry(rTop, rBottom, y1 - y0, segs, 1, open);
  g.translate(0, (y0 + y1) / 2, 0);
  return g;
}

// 剖面线 [[半径, 高度], ...] 绕竖直轴转一圈
export function lathe(profile, segs = 48) {
  return new THREE.LatheGeometry(
    profile.map(([r, y]) => new THREE.Vector2(r, y)),
    segs,
  );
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
export function ring(R, r, center, normal = UP, tubular = 40, radial = 8) {
  const g = new THREE.TorusGeometry(R, r, radial, tubular);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(AXIS_Z, normal.clone().normalize()));
  g.translate(center.x, center.y, center.z);
  return g;
}

export function ball(r, x, y, z, w = 14, h = 10) {
  const g = new THREE.SphereGeometry(r, w, h);
  g.translate(x, y, z);
  return g;
}

export function tube(points, r, radial = 10, tubular = points.length * 2) {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), tubular, r, radial, false);
}

// xy 平面里的轮廓 [[x, y], ...] 沿 z 拉伸成 z0 ~ z1 的柱体（正面朝 +z）
export function prism(outline, z0, z1) {
  const sh = new THREE.Shape();
  outline.forEach(([x, y], i) => (i ? sh.lineTo(x, y) : sh.moveTo(x, y)));
  sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: z1 - z0, bevelEnabled: false });
  g.translate(0, 0, z0);
  return g;
}

// 朝 +z 的一块矩形贴片，uv 取贴图集里的一块 [u0, v0, u1, v1]
export function quad(x0, x1, y0, y1, z, uv = [0, 0, 1, 1]) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([x0, y0, z, x1, y0, z, x1, y1, z, x0, y0, z, x1, y1, z, x0, y1, z], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  const [u0, v0, u1, v1] = uv;
  g.setAttribute('uv', new THREE.Float32BufferAttribute([u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1], 2));
  return g;
}

// 朝 +z 的任意轮廓贴片（拱形招牌之类）：轮廓 [[x, y], ...]，uv 按包围盒映射到贴图集的那一块
export function shapePatch(outline, z, uv = [0, 0, 1, 1]) {
  const sh = new THREE.Shape();
  outline.forEach(([x, y], i) => (i ? sh.lineTo(x, y) : sh.moveTo(x, y)));
  sh.closePath();
  const g = new THREE.ShapeGeometry(sh);
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const [x, y] of outline) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  const pos = g.attributes.position;
  const [u0, v0, u1, v1] = uv;
  const arr = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    arr[i * 2] = u0 + ((pos.getX(i) - x0) / (x1 - x0)) * (u1 - u0);
    arr[i * 2 + 1] = v0 + ((pos.getY(i) - y0) / (y1 - y0)) * (v1 - v0);
  }
  g.setAttribute('uv', new THREE.BufferAttribute(arr, 2));
  g.translate(0, 0, z);
  return g;
}

// 拱形轮廓：底边在 y0，两肩在 y1，顶上是半椭圆（最高到 y2）。返回 [[x, y], ...]（逆时针）
export function archOutline(halfW, y0, y1, y2, segs = 24) {
  const pts = [
    [-halfW, y0],
    [halfW, y0],
  ];
  for (let i = 0; i <= segs; i++) {
    const a = (i / segs) * Math.PI;
    pts.push([halfW * Math.cos(a), y1 + (y2 - y1) * Math.sin(a)]);
  }
  return pts;
}

// ---------- 按材质攒零件 ----------

// parts.add('chrome', geometry)：攒到 chrome 这一堆里；parts.frame(matrix) 之后加的零件先乘上这个矩阵
// （比如「接币板的局部坐标 → 世界坐标」），这样两翼的零件可以在各自的局部坐标里摆
export class Parts {
  constructor() {
    this.lists = new Map();
    this.matrix = null;
  }

  frame(matrix) {
    this.matrix = matrix || null;
    return this;
  }

  add(key, ...geos) {
    let list = this.lists.get(key);
    if (!list) this.lists.set(key, (list = []));
    for (const g of geos) {
      if (this.matrix) g.applyMatrix4(this.matrix);
      list.push(g);
    }
    return this;
  }

  // 把 key 这一堆合并成一个网格（没有零件返回 null）
  build(key, material, { cast = false, receive = false, order = 0 } = {}) {
    const list = this.lists.get(key);
    if (!list || !list.length) return null;
    const m = new THREE.Mesh(merge(list), material);
    m.castShadow = cast;
    m.receiveShadow = receive;
    m.renderOrder = order;
    this.lists.delete(key);
    return m;
  }
}
