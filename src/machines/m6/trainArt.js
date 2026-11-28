// 第六关美术轮：矿山小火车的外观（车头 4-4-0 蒸汽机车、敞口矿斗、水罐车、金矿斗）。只有画面，尺寸按 train.js 的碰撞体：
// 看得见的东西都在碰撞体的包络里（锅炉 / 驾驶室 / 车架 / 排障器），小零件（汽包、钟、车灯）只比包络高出一点点。
// 车厢局部坐标：x 沿行进方向（+x 往右 = 车头朝向），y 向上（0 = 钢轨顶面），z 横向。
//
// buildTrainArt({ mats, tex }) → {
//   loco(): { geos: {材质名: 几何}, wheels: [{x, r, z, counter}], rods }   车头
//   hopper(H, gold): { geos, wheels }                                        敞口矿斗（普通 / 金）
//   tank(T): { geos, wheels }                                                 水罐车
//   wheelGeo(r, counter)                                                      辐条车轮（实例化用，见 view.js）
// }
// geos 里的材质名：paint（车身漆）、iron、black、brass、wood、woodDark、red、glass（驾驶室窗里的暗色）、lamp（车灯的灯罩发光面）
import * as THREE from 'three';
import { box, cyl, rod, ring, ball, lathe, merge } from '../m5/kit.js';
import { woodUV, rivets } from './artkit.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const XAX = V(1, 0, 0);

class Bag {
  constructor() {
    this.m = {};
  }
  add(k, ...g) {
    (this.m[k] || (this.m[k] = [])).push(...g);
    return this;
  }
  out() {
    const o = {};
    for (const [k, list] of Object.entries(this.m)) o[k] = merge(list);
    return o;
  }
}

// 车头：锅炉 r 0.34（碰撞是半径 0.36 的胶囊，中心 x 0.25、半长 0.55）、驾驶室 x −1.06 ~ −0.30、y 0.45 ~ 1.5、车架、排障器
export function locoArt() {
  const b = new Bag();
  const by = 0.78; // 锅炉中心高
  // 车架 + 两侧的走板 + 前面红色的缓冲梁
  b.add('iron', box(-1.05, 1.0, 0.16, 0.42, -0.4, 0.4));
  b.add('woodDark', woodUV(box(-0.3, 1.0, 0.42, 0.47, -0.58, -0.4), 1.4), woodUV(box(-0.3, 1.0, 0.42, 0.47, 0.4, 0.58), 1.4));
  b.add('red', box(1.0, 1.08, 0.14, 0.42, -0.56, 0.56));
  // 排障器（cowcatcher）：一排斜木条从缓冲梁下沿伸到前面的尖上
  for (let i = -3; i <= 3; i++) {
    const z = (i / 3) * 0.5;
    b.add('red', rod(V(1.06, 0.36, z), V(1.34, 0.06, z * 0.12), 0.022, 5));
  }
  b.add('iron', rod(V(1.06, 0.08, -0.52), V(1.36, 0.06, 0), 0.025, 5), rod(V(1.06, 0.08, 0.52), V(1.36, 0.06, 0), 0.025, 5));
  // 汽缸（动轮前面两侧）+ 活塞杆
  for (const s of [-1, 1]) {
    b.add('black', cyl(0.12, 0.12, -0.2, 0.2, 14).rotateZ(Math.PI / 2).translate(0.5, 0.42, s * 0.5));
    b.add('brass', ring(0.12, 0.015, V(0.3, 0.42, s * 0.5), XAX, 14, 4), ring(0.12, 0.015, V(0.7, 0.42, s * 0.5), XAX, 14, 4));
  }
  // 锅炉（漆）+ 三道黄铜箍
  b.add('paint', cyl(0.34, 0.34, -0.3, 0.78, 22).rotateZ(-Math.PI / 2).translate(0, by, 0));
  for (const x of [-0.18, 0.18, 0.52]) b.add('brass', ring(0.345, 0.018, V(x, by, 0), XAX, 24, 4));
  // 烟箱（黑）+ 前门（微凸）+ 门上的把手和铰链
  b.add('black', cyl(0.36, 0.36, 0.78, 1.06, 22).rotateZ(-Math.PI / 2).translate(0, by, 0));
  {
    const door = new THREE.SphereGeometry(0.33, 22, 8, 0, Math.PI * 2, 0, 0.5).rotateZ(-Math.PI / 2).scale(0.35, 1, 1).translate(1.0, by, 0);
    b.add('black', door);
    b.add('brass', ball(0.035, 1.13, by, 0, 8, 6), box(1.07, 1.09, by - 0.02, by + 0.02, -0.2, 0.2));
    b.add('brass', ring(0.32, 0.015, V(1.065, by, 0), XAX, 24, 4));
  }
  // 气球形烟囱（西部窄轨机车的样子）：细颈 → 往上鼓成倒锥 → 顶上一圈
  {
    const prof = [
      [0.1, 0],
      [0.1, 0.22],
      [0.13, 0.3],
      [0.23, 0.46],
      [0.25, 0.53],
      [0.23, 0.56],
      [0.2, 0.56],
    ];
    b.add('black', lathe(prof, 16).translate(0.86, by + 0.3, 0));
    b.add('brass', ring(0.245, 0.02, V(0.86, by + 0.84, 0), V(0, 1, 0), 18, 4));
    // 烟囱里面（黑，往下看不穿）
    b.add('glass', new THREE.CircleGeometry(0.2, 14).rotateX(-Math.PI / 2).translate(0.86, by + 0.8, 0));
  }
  // 汽包（黄铜）、沙箱（漆）、钟、汽笛
  b.add('brass', lathe([[0.15, 0], [0.15, 0.08], [0.12, 0.15], [0.06, 0.2], [0, 0.21]], 18).translate(0.22, by + 0.3, 0));
  b.add('paint', lathe([[0.13, 0], [0.13, 0.06], [0.1, 0.12], [0, 0.14]], 16).translate(-0.12, by + 0.31, 0));
  b.add('brass', lathe([[0.0, 0.13], [0.04, 0.12], [0.07, 0.05], [0.08, 0]], 12).translate(0.56, by + 0.36, 0), box(0.55, 0.57, by + 0.3, by + 0.37, -0.01, 0.01));
  b.add('brass', cyl(0.025, 0.025, by + 0.3, by + 0.5, 8).translate(-0.27, 0, 0), cyl(0.04, 0.03, by + 0.5, by + 0.6, 8).translate(-0.27, 0, 0));
  // 车灯：烟箱顶上一个方灯箱（黑 + 黄铜顶），前面一块发光的灯面
  b.add('black', box(0.88, 1.08, by + 0.32, by + 0.56, -0.12, 0.12));
  b.add('brass', box(0.86, 1.1, by + 0.56, by + 0.6, -0.14, 0.14), cyl(0.02, 0.05, by + 0.6, by + 0.68, 8).translate(0.98, 0, 0));
  b.add('lamp', new THREE.CircleGeometry(0.09, 16).rotateY(Math.PI / 2).translate(1.085, by + 0.44, 0));
  // 驾驶室：下半截实的木板墙（漆成红褐），四根角柱、前墙（两个圆窗），弧形顶；里面一个暗色的盒子（从窗口看进去是暗的）
  const cx0 = -1.06;
  const cx1 = -0.3;
  const cz = 0.52;
  b.add('wood', woodUV(box(cx0, cx1, 0.45, 0.98, cz - 0.05, cz), 1.6), woodUV(box(cx0, cx1, 0.45, 0.98, -cz, -cz + 0.05), 1.6));
  b.add('wood', woodUV(box(cx0, cx0 + 0.05, 0.45, 0.98, -cz, cz), 1.6));
  for (const x of [cx0 + 0.04, cx1 - 0.04]) for (const z of [-cz + 0.04, cz - 0.04]) b.add('woodDark', box(x - 0.04, x + 0.04, 0.98, 1.46, z - 0.04, z + 0.04));
  // 侧窗中间的窗棂
  for (const z of [-cz + 0.03, cz - 0.03]) b.add('woodDark', box(-0.7, -0.66, 0.98, 1.46, z - 0.02, z + 0.02), box(cx0, cx1, 0.96, 1.0, z - 0.035, z + 0.035));
  // 前墙（锅炉后面）：上半截两个圆窗
  {
    const sh = new THREE.Shape();
    sh.moveTo(-cz, 0.45);
    sh.lineTo(cz, 0.45);
    sh.lineTo(cz, 1.46);
    sh.lineTo(-cz, 1.46);
    sh.lineTo(-cz, 0.45);
    for (const z of [-0.3, 0.3]) {
      const h = new THREE.Path();
      h.absarc(z, 1.22, 0.11, 0, Math.PI * 2, true);
      sh.holes.push(h);
    }
    const fw = new THREE.ExtrudeGeometry(sh, { depth: 0.05, bevelEnabled: false, curveSegments: 12 });
    fw.rotateY(-Math.PI / 2).translate(cx1, 0, 0);
    b.add('wood', woodUV(fw, 1.6));
    for (const z of [-0.3, 0.3]) b.add('brass', ring(0.115, 0.015, V(cx1 + 0.01, 1.22, z), XAX, 16, 4));
  }
  b.add('glass', box(cx0 + 0.06, cx1 - 0.06, 0.5, 1.44, -cz + 0.06, cz - 0.06));
  // 弧形车顶（圆柱面的一片，沿 x）
  {
    // 7 块弯成弧的木板（半径 1.4，弧顶在 y 1.56）
    const R = 1.4;
    for (let i = 0; i < 7; i++) {
      const a = ((i - 3) / 3) * 0.44;
      const g = box(cx0 - 0.12, cx1 + 0.12, -0.025, 0.025, -0.1, 0.1);
      g.rotateX(a).translate(0, 0.16 + Math.cos(a) * R, Math.sin(a) * R);
      b.add('woodDark', woodUV(g, 1.4));
    }
    b.add('iron', box(cx0 - 0.1, cx1 + 0.1, 1.44, 1.47, -0.6, -0.56), box(cx0 - 0.1, cx1 + 0.1, 1.44, 1.47, 0.56, 0.6));
  }
  // 铆钉：烟箱和锅炉接缝一圈、车架侧面一排
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    b.add('brass', new THREE.SphereGeometry(0.016, 5, 3).translate(0.79, by + Math.sin(a) * 0.365, Math.cos(a) * 0.365));
  }
  for (const s of [-1, 1]) b.add('brass', ...rivets(V(-0.95, 0.36, s * 0.405), V(0.95, 0.36, s * 0.405), 0.16, 0.018));
  // 轮子：动轮两对（大，带配重）+ 前转向架两对（小）
  const wheels = [];
  for (const z of [-0.48, 0.48]) {
    wheels.push({ x: -0.72, r: 0.3, z, counter: true, red: true });
    wheels.push({ x: -0.06, r: 0.3, z, counter: true, red: true });
    wheels.push({ x: 0.52, r: 0.17, z, red: false });
    wheels.push({ x: 0.84, r: 0.17, z, red: false });
  }
  // 动轮的轴箱 + 弹簧（车架外侧）
  for (const s of [-1, 1]) for (const x of [-0.72, -0.06]) b.add('iron', box(x - 0.08, x + 0.08, 0.24, 0.4, s * 0.4, s * 0.44));
  return { geos: b.out(), wheels, crank: { r: 0.15, xs: [-0.72, -0.06], y: 0.3, z: 0.55 } };
}

// 敞口矿斗：四壁是横着的木板（木纹沿车长），四角包角铁，上下两道铁箍，铆钉；车架、轴箱、车钩
export function hopperArt(H, gold = false) {
  const b = new Bag();
  const hl = H.len / 2;
  const hw = H.wid / 2;
  const y0 = H.floorY;
  const y1 = H.floorY + H.wallH;
  const wk = gold ? 'woodDark' : 'body';
  b.add(wk, woodUV(box(-hl, hl, y0 - H.floorT, y0, -hw, hw), 2.2));
  b.add(wk, woodUV(box(hl - H.wallT, hl, y0, y1, -hw, hw), 2.2), woodUV(box(-hl, -hl + H.wallT, y0, y1, -hw, hw), 2.2));
  b.add(wk, woodUV(box(-hl + H.wallT, hl - H.wallT, y0, y1, hw - H.wallT, hw), 2.2), woodUV(box(-hl + H.wallT, hl - H.wallT, y0, y1, -hw, -hw + H.wallT), 2.2));
  const band = gold ? 'gold' : 'iron';
  // 包角铁（L 形：两片薄板）
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.add(band, box(sx * hl - (sx > 0 ? 0.1 : -0.1) * 0 - 0.012 * sx, sx * hl + 0.012 * sx, y0 - 0.06, y1, sz * hw - sz * 0.12, sz * hw).translate(0, 0, 0));
      b.add(band, box(sx * hl - sx * 0.12, sx * hl, y0 - 0.06, y1, sz * hw, sz * hw + 0.012 * sz));
    }
  }
  // 两道箍（贴在外面，凸出 0.012）
  for (const y of [y0 + 0.12, y1 - 0.1]) {
    for (const sz of [-1, 1]) b.add(band, box(-hl, hl, y - 0.03, y + 0.03, sz * hw, sz * (hw + 0.014)));
    for (const sx of [-1, 1]) b.add(band, box(sx * hl, sx * (hl + 0.014), y - 0.03, y + 0.03, -hw, hw));
    for (const sz of [-1, 1]) b.add('brass', ...rivets(V(-hl + 0.15, y, sz * (hw + 0.016)), V(hl - 0.15, y, sz * (hw + 0.016)), 0.26, 0.017));
  }
  // 车架（碰撞体：x ±(hl − 0.12)、y 0.06 ~ 地板下面、z ±(hw − 0.18)）+ 轴箱 + 车钩
  b.add('iron', box(-hl + 0.12, hl - 0.12, 0.12, y0 - H.floorT, -hw + 0.18, hw - 0.18));
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.add('brass', box(sx * H.len * 0.31 - 0.07, sx * H.len * 0.31 + 0.07, 0.14, 0.3, sz * 0.4 - 0.03, sz * 0.4 + 0.03));
  b.add('iron', box(hl, hl + 0.15, 0.18, 0.26, -0.05, 0.05), box(-hl - 0.08, -hl, 0.18, 0.26, -0.06, 0.06));
  b.add('iron', ring(0.05, 0.015, V(hl + 0.17, 0.22, 0), V(0, 1, 0), 10, 4));
  const wheels = [];
  for (const x of [-H.len * 0.31, H.len * 0.31]) for (const z of [-0.47, 0.47]) wheels.push({ x, r: 0.2, z });
  return { geos: b.out(), wheels };
}

// 水罐车：车架 + 罐座 + 横躺的罐（深绿铁皮 + 铆钉箍 + 端盖）+ 加水口 + 走板栏杆 + 两头的梯子
export function tankArt(T) {
  const b = new Bag();
  b.add('iron', box(-T.len / 2 + 0.05, T.len / 2 - 0.05, 0.18, 0.42, -0.5, 0.5));
  b.add('woodDark', woodUV(box(-T.len / 2 + 0.05, T.len / 2 - 0.05, 0.42, 0.46, -0.6, 0.6), 1.6));
  b.add('iron', box(-T.len / 2 + 0.3, T.len / 2 - 0.3, 0.46, T.cy - 0.2, -0.28, 0.28));
  // 罐座两道鞍
  for (const x of [-T.len * 0.25, T.len * 0.25]) b.add('woodDark', box(x - 0.09, x + 0.09, 0.46, T.cy - 0.3, -0.42, 0.42));
  b.add('paint', new THREE.CapsuleGeometry(T.r, T.len - 2 * T.r - 0.04, 8, 24).rotateZ(Math.PI / 2).translate(0, T.cy, 0));
  for (const x of [-T.len * 0.22, 0, T.len * 0.22]) {
    b.add('brass', ring(T.r + 0.01, 0.022, V(x, T.cy, 0), XAX, 28, 4));
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      b.add('brass', new THREE.SphereGeometry(0.014, 5, 3).translate(x + 0.04, T.cy + Math.sin(a) * (T.r + 0.012), Math.cos(a) * (T.r + 0.012)));
    }
  }
  b.add('brass', cyl(0.16, 0.16, T.cy + T.r - 0.06, T.cy + T.r + 0.1, 14), cyl(0.18, 0.18, T.cy + T.r + 0.1, T.cy + T.r + 0.14, 14));
  // 走板上的栏杆柱和扶手（低，在罐的两边）
  for (const s of [-1, 1]) {
    for (const x of [-0.7, 0, 0.7]) b.add('iron', box(x - 0.012, x + 0.012, 0.46, 0.66, s * 0.57 - 0.012, s * 0.57 + 0.012));
    b.add('iron', rod(V(-0.75, 0.66, s * 0.57), V(0.75, 0.66, s * 0.57), 0.012, 4));
  }
  // 梯子（两头，靠在罐端）
  for (const sx of [-1, 1]) {
    const x = sx * (T.len / 2 - 0.08);
    for (const z of [-0.12, 0.12]) b.add('iron', box(x - 0.01, x + 0.01, 0.46, T.cy + 0.2, z - 0.01, z + 0.01));
    for (let y = 0.6; y < T.cy + 0.2; y += 0.14) b.add('iron', box(x - 0.01, x + 0.01, y - 0.008, y + 0.008, -0.12, 0.12));
  }
  b.add('iron', box(T.len / 2, T.len / 2 + 0.15, 0.18, 0.26, -0.05, 0.05), box(-T.len / 2 - 0.08, -T.len / 2, 0.18, 0.26, -0.06, 0.06));
  const wheels = [];
  for (const x of [-T.len * 0.3, T.len * 0.3]) for (const z of [-0.47, 0.47]) wheels.push({ x, r: 0.2, z });
  return { geos: b.out(), wheels };
}
