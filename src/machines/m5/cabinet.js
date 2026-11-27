// 第五关的机身（不动的部分）：一台三联的大机器。
//
//   中间   推币机本体（核心画的）+ 这里画的：背板、显示器两边的立柱和柱顶的灯球、显示器下面挂进币轨的横梁、
//          进币区的花背板、顶上的拱形招牌
//   左翼   接币板的外框：两根边柱、顶梁、弧形牌、底下的漏币口和落地的底座（板面上的东西在 view.js 里）
//   右翼   和左翼一样的外框，里面是大奖盘的灯牌（奖励表）；盘装在灯牌前面的立柱上，储球斗用支架挂在灯牌上
//   折页柱 两翼和中间之间各一根落地的彩环圆柱，把三块连成一体
//
// 两翼各有自己的局部坐标（x 沿板面横向，y 向上，z 朝外，原点 = 接币板的局部原点 / 它的镜像），
// 零件在局部坐标里摆，Parts.frame(矩阵) 负责转到世界坐标。所有零件按材质攒进 parts，由 view.js 合并成网格。
import * as THREE from 'three';
import { box, cyl, lathe, rod, ring, ball, quad, prism, shapePatch, archOutline, TAU } from './kit.js';
import { atlasUV } from './art.js';

const FLOOR_Y = -14.5; // 主机机身的底（核心 view.js 里机身往下拉伸 11）
const WAIST_Y = -3.5; // 主机下半截机身的顶面

// 把几何体的 uv（0 ~ 1）挪到贴图集的某一块里
function toAtlas(g, name) {
  const [u0, v0, u1, v1] = atlasUV(name);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
  return g;
}

// 两翼外框的尺寸（局部坐标）
export const WING = {
  post: 0.5, // 边柱的宽度（从板的内沿 halfW 往外）
  back: -1.0, // 外框背面的 z
  front: 0.42, // 边柱正面的 z
  panelZ: -0.32, // 背板 / 灯牌的 z
  bottom: -0.9, // 板面最低处（漏币口的底）
  slabY: -1.1, // 底座台面的高度
  head: 0.3, // 顶梁的厚度
  crest: 1.1, // 弧形牌的高度
  baseFront: 0.9, // 底座正面的 z
};

export function buildCabinet({ cfg, sim, disc, parts, bulbs }) {
  const g = cfg.geo;
  const bc = cfg.board;
  const W = bc.halfW;
  const H = bc.height;
  const BACK = g.halfW + g.sideT + 0.3; // 主机后半段外壳的半宽（核心 view.js 里的 BACK）
  const zWall = g.backWallZ;
  const P = parts;

  // 两翼的局部坐标 → 世界坐标
  const ML = new THREE.Matrix4().makeRotationY(bc.yaw).setPosition(bc.origin.x, bc.origin.y, bc.origin.z);
  const MR = new THREE.Matrix4().makeRotationY(-bc.yaw).setPosition(-bc.origin.x, bc.origin.y, bc.origin.z);
  const tmp = new THREE.Vector3();
  let chainId = 0;
  // 沿一串点（局部坐标）等距摆灯泡
  const chain = (pts, spacing, matrix) => {
    const id = chainId++;
    let k = 0;
    let carry = 0;
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const len = a.distanceTo(b);
      let s = carry;
      while (s <= len + 1e-6) {
        tmp.copy(a).lerp(b, len ? s / len : 0);
        if (matrix) tmp.applyMatrix4(matrix);
        bulbs.push({ x: tmp.x, y: tmp.y, z: tmp.z, chain: id, k: k++ });
        s += spacing;
      }
      carry = s - len;
    }
    return id;
  };
  const V = (x, y, z) => new THREE.Vector3(x, y, z);

  // ================= 中间 =================
  P.frame(null);
  const topY = g.topY;
  const capY = topY + 0.5; // 核心画的顶罩的顶面
  const scrY0 = g.kicker.topY - 0.05; // 显示器的下沿
  // 背板的实体（显示器和花背板都贴在它前面）
  P.add('shell', box(-BACK, BACK, g.shelfTopY, topY, zWall - 1.2, zWall - 0.012));
  // 进币区的花背板：推板顶面 ~ 显示器下沿
  P.add('paintGlow', quad(-g.halfW, g.halfW, g.shelfTopY, scrY0 - 0.1, zWall - 0.004, atlasUV('railBack')));
  // 横梁：进币轨的小车挂在它上面（两头埋进立柱）。上面压一条金色的显示器下框
  const beamY = scrY0 - 0.24;
  P.add('chrome', box(-g.halfW - 0.1, g.halfW + 0.1, beamY - 0.13, beamY + 0.13, zWall - 0.01, zWall + 0.3));
  P.add('gold', box(-g.halfW, g.halfW, scrY0 - 0.1, scrY0 + 0.02, zWall - 0.01, zWall + 0.16));
  for (const s of [-1, 1]) {
    P.add('gold', box(s * (g.halfW - 0.5), s * g.halfW, beamY - 0.3, beamY + 0.02, zWall - 0.01, zWall + 0.34)); // 横梁两头的托座
  }

  // 立柱：显示器两边，从侧墙顶一直到顶罩
  const pylonZ = sim.layout.glassZ1; // 立柱正面（核心在这个面上贴了一条竖灯带）
  for (const s of [-1, 1]) {
    const x0 = s * g.halfW;
    const x1 = s * BACK;
    P.add('wall', box(x0, x1, g.sideH, topY, zWall - 1.2, pylonZ));
    P.add('paintGlow', toAtlas(quad(Math.min(x0, x1) + 0.06, Math.max(x0, x1) - 0.06, g.sideH + 0.12, topY - 0.1, pylonZ + 0.006), 'pylon'));
    // 柱脚和柱头的金箍
    P.add('gold', box(Math.min(x0, x1) - 0.02, Math.max(x0, x1) + 0.02, g.sideH, g.sideH + 0.14, zWall - 1.2, pylonZ + 0.05));
    // 柱顶（顶罩上面）：底座 + 发光的灯球 + 尖顶
    const fx = s * (g.halfW + 0.75);
    const fz = zWall - 0.45;
    P.frame(new THREE.Matrix4().makeTranslation(fx, 0, fz));
    P.add('gold', lathe([[0.62, capY], [0.62, capY + 0.1], [0.4, capY + 0.22], [0.3, capY + 0.36], [0.0, capY + 0.36]], 28));
    P.add(s < 0 ? 'ledL' : 'ledR', ball(0.42, 0, capY + 0.7, 0, 20, 14));
    P.add('gold', lathe([[0.2, capY + 1.06], [0.07, capY + 1.3], [0.0, capY + 1.42]], 16));
    P.frame(null);
    // 立柱正面两边各一串灯泡
    chain([V(s * (g.halfW + 0.2), g.sideH + 0.5, pylonZ + 0.07), V(s * (g.halfW + 0.2), topY - 0.3, pylonZ + 0.07)], 0.62, null);
    chain([V(s * (BACK - 0.2), g.sideH + 0.5, pylonZ + 0.07), V(s * (BACK - 0.2), topY - 0.3, pylonZ + 0.07)], 0.62, null);
  }

  // 拱形招牌：立在顶罩上，两个柱顶之间
  const crown = { halfW: g.halfW + 0.1, y0: capY, y1: capY + 0.42, y2: capY + 1.6, z0: zWall - 0.75, z1: zWall + 0.1 };
  {
    const outline = archOutline(crown.halfW, crown.y0, crown.y1, crown.y2, 28);
    P.add('wall', prism(outline, crown.z0, crown.z1));
    const inner = archOutline(crown.halfW - 0.22, crown.y0 + 0.08, crown.y1, crown.y2 - 0.22, 28);
    P.add('paintGlow', shapePatch(inner, crown.z1 + 0.008, atlasUV('crown')));
    // 沿拱的外沿一串灯泡
    const arc = [];
    for (let i = 0; i <= 28; i++) {
      const a = (i / 28) * Math.PI;
      arc.push(V((crown.halfW - 0.11) * Math.cos(a), crown.y1 + (crown.y2 - crown.y1 - 0.11) * Math.sin(a), crown.z1 + 0.05));
    }
    chain([V(crown.halfW - 0.11, crown.y0 + 0.15, crown.z1 + 0.05), ...arc, V(-crown.halfW + 0.11, crown.y0 + 0.15, crown.z1 + 0.05)], 0.5, null);
    // 拱顶的一颗大星
    const starShape = [];
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5 + Math.PI / 2;
      const r = i % 2 ? 0.19 : 0.44;
      starShape.push([r * Math.cos(a), crown.y2 + 0.3 + r * Math.sin(a)]);
    }
    P.add('neonGold', prism(starShape, crown.z0 + 0.3, crown.z1 - 0.1));
    P.add('gold', cyl(0.06, 0.06, crown.y2 - 0.1, crown.y2 + 0.1, 8).translate(0, 0, (crown.z0 + crown.z1) / 2));
  }

  // ================= 折页柱 =================
  // 板的右边框外沿在 (origin + (W + post)·U)；柱子立在它和主机立柱之间
  const hinge = { r: 0.44, top: bc.origin.y + H + WING.head + 0.25 };
  tmp.set(W + WING.post, 0, -0.2).applyMatrix4(ML); // 左翼内沿（世界坐标）
  const hingeX = (tmp.x - BACK) / 2; // 左边那根的 x：主机外壳和翼的内沿的正中
  const hingeZ = tmp.z + 0.1;
  for (const s of [-1, 1]) {
    P.frame(new THREE.Matrix4().makeTranslation(s < 0 ? hingeX : -hingeX, 0, hingeZ));
    // 彩环柱身：分四段贴，每段是贴图里完整的一串彩环
    const n = 4;
    for (let i = 0; i < n; i++) {
      const y0 = WAIST_Y + ((hinge.top - WAIST_Y) * i) / n;
      const y1 = WAIST_Y + ((hinge.top - WAIST_Y) * (i + 1)) / n;
      P.add('paintGlow', toAtlas(cyl(hinge.r, hinge.r, y0, y1, 24, true), 'hinge'));
    }
    P.add('dark', cyl(hinge.r + 0.12, hinge.r + 0.12, FLOOR_Y, WAIST_Y, 20));
    P.add('gold', cyl(hinge.r + 0.14, hinge.r + 0.14, WAIST_Y - 0.1, WAIST_Y + 0.16, 24));
    P.add('gold', lathe([[hinge.r + 0.1, hinge.top], [hinge.r + 0.1, hinge.top + 0.1], [0.2, hinge.top + 0.3], [0.0, hinge.top + 0.3]], 24));
    P.add(s < 0 ? 'ledL' : 'ledR', ball(0.3, 0, hinge.top + 0.52, 0, 18, 12));
    P.frame(null);
    // 柱子后面的连接墙：把主机的背板和翼的背壳接起来，一直落到地上
    const xa = s * BACK;
    const xb = s * (Math.abs(tmp.x) + 0.1);
    P.add('shell', box(Math.min(xa, xb), Math.max(xa, xb), FLOOR_Y, hinge.top - 0.4, zWall - 1.5, hingeZ - 0.05));
  }

  // ================= 两翼的外框 =================
  const X1 = W + WING.post;
  const wingTop = H + WING.head; // 顶梁的顶面
  const crestOutline = archOutline(W + 0.05, wingTop, wingTop + 0.25, wingTop + WING.crest, 24);
  for (const side of [-1, 1]) {
    const M = side < 0 ? ML : MR;
    const led = side < 0 ? 'ledL' : 'ledR';
    P.frame(M);
    // 背壳、两根边柱、顶梁
    P.add('shell', box(-X1, X1, WING.slabY, wingTop, WING.back, WING.panelZ - 0.02));
    for (const s of [-1, 1]) {
      P.add('wall', box(s * W, s * X1, WING.slabY, wingTop, WING.panelZ - 0.02, WING.front));
      // 边柱正面的斜条纹（分三段贴，花纹不会被拉得太长）
      const n = 3;
      for (let i = 0; i < n; i++) {
        const y0 = WING.bottom + ((wingTop - WING.bottom) * i) / n;
        const y1 = WING.bottom + ((wingTop - WING.bottom) * (i + 1)) / n;
        P.add('paintGlow', toAtlas(quad(Math.min(s * W, s * X1) + 0.05, Math.max(s * W, s * X1) - 0.05, y0, y1, WING.front + 0.006), 'post'));
      }
      // 边柱内侧棱上一根霓虹管
      P.add(led, box(s * W - 0.03, s * W + 0.03, 0, H, WING.front - 0.02, WING.front + 0.04));
    }
    P.add('wall', box(-X1, X1, H, wingTop, WING.panelZ - 0.02, WING.front));
    P.add('gold', box(-X1 - 0.04, X1 + 0.04, wingTop - 0.08, wingTop + 0.04, WING.back, WING.front + 0.05));
    // 弧形牌
    P.add('wall', prism(crestOutline, WING.back + 0.25, WING.front - 0.2));
    const crestInner = archOutline(W - 0.12, wingTop + 0.1, wingTop + 0.25, wingTop + WING.crest - 0.16, 24);
    P.add('paintGlow', shapePatch(crestInner, WING.front - 0.19, atlasUV(side < 0 ? 'crestL' : 'crestR')));
    // 弧形牌顶上的小灯球
    P.add(led, ball(0.22, 0, wingTop + WING.crest + 0.14, (WING.back + WING.front) / 2, 16, 10));

    // 板底的漏币口：没接住的硬币从这里掉进底座。底是黑的，前面一道矮沿
    P.add('dark', box(-W, W, WING.slabY, WING.bottom, WING.panelZ, WING.front - 0.1));
    P.add('wall', box(-W, W, WING.slabY, -0.42, WING.front - 0.1, WING.front));
    P.add('gold', box(-W, W, -0.42, -0.36, WING.front - 0.12, WING.front + 0.02));

    // 底座：台面略微外挑，正面一块铭牌，下面是大花纹
    P.add('wall', box(-X1 - 0.12, X1 + 0.12, WING.slabY - 0.22, WING.slabY, WING.back - 0.05, WING.baseFront + 0.1));
    P.add('dark', box(-X1, X1, FLOOR_Y - bc.origin.y, WING.slabY - 0.22, WING.back, WING.baseFront));
    // 左翼的铭牌写操作说明；右翼这个位置被大奖盘的圆台挡住了，它的铭牌贴在圆台正面（见下面）
    const plateY = side < 0 ? WING.slabY - 2.3 : WING.slabY - 0.42;
    if (side < 0) P.add('paintGlow', quad(-X1 + 0.2, X1 - 0.2, plateY, WING.slabY - 0.42, WING.baseFront + 0.006, atlasUV('baseL')));
    P.add('paintGlow', quad(-X1 + 0.2, X1 - 0.2, plateY - 4.9, plateY - 0.16, WING.baseFront + 0.006, atlasUV('plinth')));
    P.add('paintGlow', quad(-X1 - 0.12, X1 + 0.12, WING.slabY - 0.2, WING.slabY - 0.02, WING.baseFront + 0.106, atlasUV('trim')));
    P.add(led, box(-X1 - 0.12, X1 + 0.12, WING.slabY - 0.3, WING.slabY - 0.24, WING.baseFront + 0.02, WING.baseFront + 0.1));

    // 灯泡：两根边柱、弧形牌的外沿、底座台沿
    for (const s of [-1, 1]) {
      chain([V(s * (W + WING.post / 2), WING.bottom + 0.3, WING.front + 0.07), V(s * (W + WING.post / 2), wingTop - 0.25, WING.front + 0.07)], 0.62, M);
    }
    const arc = [];
    for (let i = 0; i <= 24; i++) {
      const a = (i / 24) * Math.PI;
      arc.push(V((W - 0.02) * Math.cos(a), wingTop + 0.25 + (WING.crest - 0.33) * Math.sin(a), WING.front - 0.14));
    }
    chain(arc, 0.48, M);
  }
  P.frame(null);

  // ================= 右翼：大奖盘的支撑 =================
  const DL = disc.layout;
  const T0 = DL.tiers[0];
  const MRi = MR.clone().invert();
  const dLocal = V(DL.center.x, 0, DL.center.z).applyMatrix4(MRi); // 盘心在右翼局部坐标里的位置（x ≈ 0，z = 盘到灯牌的距离）
  const slabW = bc.origin.y + WING.slabY; // 底座台面的世界高度
  const Rc = T0.rimR + 0.14; // 盘的座圈外半径
  {
    // 底座往前伸出一块圆台，托着盘的立柱
    P.frame(MR);
    P.add('dark', box(dLocal.x - 2.5, dLocal.x + 2.5, FLOOR_Y - bc.origin.y, WING.slabY - 0.22, WING.baseFront - 0.1, dLocal.z));
    P.add('wall', box(dLocal.x - 2.62, dLocal.x + 2.62, WING.slabY - 0.22, WING.slabY, WING.baseFront, dLocal.z));
    // 从灯牌伸出来、托住座圈后半边的两根横臂
    const armY = T0.rimY - 0.14 - bc.origin.y;
    for (const s of [-1, 1]) {
      const ax = dLocal.x + s * 2.0;
      const az = dLocal.z - Math.sqrt(Rc * Rc - 4) + 0.1;
      P.add('wall', box(ax - 0.09, ax + 0.09, armY - 0.08, armY + 0.08, WING.panelZ, az));
      P.add('gold', box(ax - 0.16, ax + 0.16, armY - 0.2, armY + 0.2, WING.panelZ, WING.panelZ + 0.1));
      P.add('chrome', rod(V(ax, armY - 1.4, WING.panelZ + 0.02), V(ax, armY - 0.06, az - 0.5), 0.05)); // 斜撑
    }
    P.frame(new THREE.Matrix4().makeTranslation(DL.center.x, 0, DL.center.z));
    P.add('dark', cyl(2.5, 2.5, FLOOR_Y, slabW - 0.22, 40));
    P.add('wall', cyl(2.62, 2.62, slabW - 0.22, slabW, 40));
    P.add('ledR', ring(2.64, 0.035, V(0, slabW - 0.27, 0), V(0, 1, 0), 56, 6));
    // 圆台正面弯着贴一块铭牌（朝玩家的那 110°）
    {
      const arc = (110 * Math.PI) / 180;
      const plate = new THREE.CylinderGeometry(2.515, 2.515, 1.12, 32, 1, true, -arc / 2, arc);
      plate.translate(0, slabW - 0.95, 0);
      P.add('paintGlow', toAtlas(plate, 'baseR'));
    }
    // 立柱：彩环柱身 + 金色的柱脚和柱头，柱头是个杯口，盘底漏斗的落球管插在里面（球掉进去就回收了）
    const fb = T0.funnelBottomY;
    P.add('gold', lathe([[1.05, slabW], [1.05, slabW + 0.14], [0.7, slabW + 0.32], [0.46, slabW + 0.62], [0.0, slabW + 0.62]], 32));
    const colGeo = cyl(0.36, 0.36, slabW + 0.62, fb - 0.75, 20, true);
    P.add('paintGlow', toAtlas(colGeo, 'hinge'));
    P.add('gold', lathe([[0.36, fb - 0.75], [0.5, fb - 0.6], [0.64, fb - 0.42], [0.64, fb + 0.3], [0.58, fb + 0.36], [0.5, fb + 0.36], [0.5, fb - 0.38]], 32));
    // 三根斜撑：从柱身撑到座圈底下
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * TAU + Math.PI / 2;
      P.add('chrome', rod(V(0.3 * Math.cos(a), fb - 1.7, 0.3 * Math.sin(a)), V((T0.bowlR0 + 0.2) * Math.cos(a), T0.y - 0.16, (T0.bowlR0 + 0.2) * Math.sin(a)), 0.055));
    }
    P.frame(null);
  }

  // ================= 取景用的外轮廓 =================
  const framePoints = [];
  const fp = (M, x, y, z) => framePoints.push(V(x, y, z).applyMatrix4(M));
  for (const M of [ML, MR]) {
    fp(M, -X1 - 0.15, wingTop + 0.3, 0.4);
    fp(M, X1 + 0.15, wingTop + 0.3, 0.4);
    fp(M, 0, wingTop + WING.crest + 0.4, 0);
    fp(M, -X1 - 0.15, -0.5, WING.baseFront + 0.1);
    fp(M, X1 + 0.15, -0.5, WING.baseFront + 0.1);
  }
  framePoints.push(V(0, crown.y2 + 0.8, crown.z1), V(-BACK, capY + 1.5, zWall - 0.45), V(BACK, capY + 1.5, zWall - 0.45));
  // 大奖盘朝玩家的那一侧
  framePoints.push(V(DL.center.x + Rc + 0.2, T0.wallTopY, DL.center.z + 1.5), V(DL.center.x, T0.y - 1.2, DL.center.z + Rc + 0.2));

  return { ML, MR, MRi, crown, beamY, scrY0, slabW, Rc, dLocal, wingTop, framePoints, V };
}
