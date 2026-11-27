// 出币槽里实体小篮子的画面（第三、四关共用，物理在 hoopBasket.js）。
// 款式是第四关原来那只篮子：金色圆管篮圈 + 往下收的交叉细杆网兜 + 底下一个小圈，这里再加上看得见的底板（物理上有）
// 和两块把篮圈固定在台面前端面上的金色挂板。所有尺寸都读 geo（basketGeometry 的结果），篮圈 / 网兜 / 底板和碰撞体重合。
//
// buildHoopBasket(geo) → { group, hoopMat, glow, mounts }
//   group    篮圈 + 网兜 + 底板 + 进筐时亮一下的光片，已经摆在篮子的位置上，直接 scene.add
//   hoopMat  篮圈的材质（画面每帧改 emissive 让它呼吸 / 进筐时闪）
//   glow     篮口里的光片（进筐时改 opacity）
//   mounts   世界坐标的挂板几何体（金色），交给关卡自己按材质合并
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const UP = new THREE.Vector3(0, 1, 0);

function rod(a, b, r, segs) {
  const d = new THREE.Vector3().subVectors(b, a);
  const g = new THREE.CylinderGeometry(r, r, d.length(), segs, 1, false);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()));
  g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return g;
}

function plain(g) {
  const out = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(out.attributes)) if (k !== 'position' && k !== 'normal') out.deleteAttribute(k);
  return out;
}

export function buildHoopBasket(geo, { color = 0xffc94a, netColor = 0xfff2c0 } = {}) {
  const loop = geo.loop.map((p) => new THREE.Vector3(p.x, 0, p.z));
  // 后角只有一点点圆角，点很密：用 centripetal 参数化，曲线贴着折线走、不会在角上鼓出去
  const curve = new THREE.CatmullRomCurve3(loop, true, 'centripetal');
  const hoopMat = new THREE.MeshStandardMaterial({ color, roughness: 0.22, metalness: 1, emissive: 0x000000 });
  const group = new THREE.Group();
  group.position.set(geo.x, geo.y, geo.z);

  const hoop = new THREE.Mesh(new THREE.TubeGeometry(curve, 120, geo.tube, 10, true), hoopMat);
  hoop.castShadow = true;
  group.add(hoop);

  // 网兜：从篮圈管心往下收的交叉细杆 + 底下一个小圈（细杆的两头都在物理网面的上下沿上）
  const k = geo.taper;
  const yb = -geo.depth;
  const lowAt = (u) => {
    const q = curve.getPointAt(((u % 1) + 1) % 1);
    return new THREE.Vector3(q.x * k, yb, q.z * k);
  };
  const net = [];
  const N = 14;
  for (let i = 0; i < N; i++) {
    const p = curve.getPointAt(i / N);
    net.push(rod(p, lowAt((i + 1.5) / N), 0.014, 4));
    net.push(rod(p, lowAt((i - 1.5) / N), 0.014, 4));
  }
  const low = new THREE.CatmullRomCurve3(loop.map((p) => new THREE.Vector3(p.x * k, yb, p.z * k)), true, 'centripetal');
  net.push(new THREE.TubeGeometry(low, 60, 0.02, 5, true));
  const netMat = new THREE.MeshBasicMaterial({ color: netColor, toneMapped: false });
  group.add(new THREE.Mesh(mergeGeometries(net.map(plain), false), netMat));

  // 底板（物理上是一块厚 0.04 的薄板，顶面在网兜下沿）
  {
    const sh = new THREE.Shape(loop.map((p) => new THREE.Vector2(p.x * k, -p.z * k)));
    const g = new THREE.ExtrudeGeometry(sh, { depth: 0.04, bevelEnabled: false, curveSegments: 4 });
    g.rotateX(-Math.PI / 2); // 形状的 y → 世界 −z（上面取了负号，换回来是 +z），拉伸方向 → +y
    g.translate(0, yb - 0.04, 0);
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x6a3a10, roughness: 0.5, metalness: 0.6 }));
    m.receiveShadow = true;
    group.add(m);
  }

  // 进筐时篮口里亮一下
  const glow = new THREE.Mesh(
    new THREE.ShapeGeometry(new THREE.Shape(loop.map((p) => new THREE.Vector2(p.x, -p.z)))),
    new THREE.MeshBasicMaterial({ color: 0xffd060, transparent: true, opacity: 0, toneMapped: false, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }),
  );
  glow.rotation.x = -Math.PI / 2;
  glow.renderOrder = 8;
  group.add(glow);

  // 挂板：篮圈后边埋进台面前端面的地方，面上贴两块金色小板（只比面凸出 0.012，硬币贴着面滑下来察觉不到）
  const mounts = [];
  const zf = geo.bedFrontZ;
  for (const s of [-1, 1]) {
    const cx = geo.x + s * geo.A * 0.62;
    const g = new THREE.BoxGeometry(0.26, 0.26, 0.03);
    g.translate(cx, geo.y - 0.02, zf - 0.018);
    mounts.push(g);
  }
  return { group, hoopMat, glow, mounts };
}
