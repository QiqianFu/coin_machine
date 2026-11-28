// 第五关两翼的「框架」（不动的部分），雪山版：
//
//   左翼   冰瀑：接币板（物理不变，板面上的东西在 view.js 里）的两边是参差的冰岩柱，顶上一道积雪的雪檐，
//          雪檐下面是一条黑洞洞的冰缝（雪崩口）—— 硬币雨就是从这条冰缝里滚出来的；板底是雪堆和黑色的漏币口
//   右翼   冰湖：大奖盘的碗嵌在一片圆形的冰湖中间，冰湖下面是一座冰岩台；台子后面是山的右翼冰岩（储球斗用支架挂在上面）
//
// 两翼各有自己的局部坐标（x 沿板面横向，y 向上，z 朝外，原点 = 接币板的局部原点 / 它的镜像），
// 零件在局部坐标里摆，Parts.frame(矩阵) 负责转到世界坐标。所有零件按材质攒进 parts，由 view.js 合并成网格。
import * as THREE from 'three';
import { box, cyl, lathe, ring, prism, TAU } from './kit.js';
import { fbm } from './snowArt.js';

const FLOOR_Y = -14.5;

// 两翼外框的尺寸（局部坐标）
export const WING = {
  post: 0.5,
  back: -1.0,
  front: 0.42,
  panelZ: -0.32, // 背板（冰瀑）的 z
  bottom: -0.9, // 板面最低处（漏币口的底）
  slabY: -1.1,
  head: 0.3,
  crest: 1.1,
  baseFront: 0.9,
};

// 参差的轮廓：沿一条折线 pts（[[x, y], ...]）每段加噪声起伏，返回新的点列
function jag(pts, amp, seed, step = 0.35) {
  const out = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const [x0, y0] = pts[i];
    const [x1, y1] = pts[i + 1];
    const len = Math.hypot(x1 - x0, y1 - y0);
    const n = Math.max(1, Math.round(len / step));
    const nx = -(y1 - y0) / len;
    const ny = (x1 - x0) / len;
    for (let k = 0; k < n; k++) {
      const t = k / n;
      const e = k === 0 ? 0 : amp * fbm(seed + (i * 10 + k) * 0.37, seed * 0.3, 2) * 2;
      out.push([x0 + (x1 - x0) * t + nx * e, y0 + (y1 - y0) * t + ny * e]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}

export function buildCabinet({ cfg, sim, disc, parts, bulbs }) {
  const bc = cfg.board;
  const W = bc.halfW;
  const Hh = bc.height;
  const P = parts;
  const ML = new THREE.Matrix4().makeRotationY(bc.yaw).setPosition(bc.origin.x, bc.origin.y, bc.origin.z);
  const MR = new THREE.Matrix4().makeRotationY(-bc.yaw).setPosition(-bc.origin.x, bc.origin.y, bc.origin.z);
  const tmp = new THREE.Vector3();
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  let chainId = 0;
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
  };

  // ================= 左翼：冰瀑 =================
  P.frame(ML);
  const X1 = W + 0.9;
  // 背后的冰岩（整块，挡住后面）
  P.add('ice', box(-X1, X1, WING.slabY, Hh + 0.6, WING.back - 0.6, WING.panelZ - 0.02));
  // 背面：从板背往后一层层矮下去的冰川台阶，每层顶上一道积雪（转到背后看不是一整面平墙）
  for (const [dz, hk, seed] of [
    [0.0, 0.8, 1.3],
    [1.0, 0.58, 2.9],
    [2.0, 0.34, 4.1],
  ]) {
    const z1 = WING.back - 0.6 - dz;
    const top = jag(
      [
        [-X1 - 0.3, Hh * hk + 0.6],
        [-1.2, Hh * hk + 1.5],
        [1.6, Hh * hk + 0.4],
        [X1 + 0.3, Hh * hk + 1.0],
      ],
      0.45,
      seed,
    );
    const floor = FLOOR_Y - bc.origin.y;
    P.add('ice', prism([[-X1 - 0.3, floor], [X1 + 0.3, floor], ...[...top].reverse()], z1 - 1.05, z1));
    const cap = top.map(([x, y]) => [x, y + 0.28]);
    P.add('snow', prism([...top, ...[...cap].reverse()], z1 - 1.12, z1 + 0.04));
  }
  // 两边参差的冰岩柱：外沿是锯齿，内沿贴着板的边（碰撞体是直的墙，这里不能往里伸）
  for (const s of [-1, 1]) {
    const outer = jag(
      [
        [s * (W + 1.0), WING.slabY],
        [s * (W + 0.75), Hh * 0.35],
        [s * (W + 1.1), Hh * 0.7],
        [s * (W + 0.7), Hh + 1.2],
      ],
      0.22,
      s * 3.7,
    );
    const outline = [[s * W, WING.slabY], ...outer, [s * W, Hh + 1.2]];
    if (s > 0) outline.reverse();
    P.add('ice', prism(outline, WING.panelZ - 0.05, WING.front));
    // 柱子正面嵌一条霓虹
    P.add(s < 0 ? 'neonC' : 'neonM', box(s * W - 0.04, s * W + 0.04, 0, Hh, WING.front - 0.02, WING.front + 0.04));
    chain([V(s * (W + 0.45), WING.bottom + 0.3, WING.front + 0.08), V(s * (W + 0.45), Hh + 0.6, WING.front + 0.08)], 0.62, ML);
  }
  // 雪檐：板顶上一道厚厚的积雪，往前挑出来；下沿是一排冰柱
  {
    const top = jag(
      [
        [-X1 - 0.3, Hh + 2.4],
        [0, Hh + 2.9],
        [X1 + 0.3, Hh + 2.2],
      ],
      0.25,
      9.1,
    );
    const outline = [[-X1 - 0.3, Hh - 0.05], [X1 + 0.3, Hh - 0.05], ...top.reverse()];
    P.add('snow', prism(outline, WING.back - 0.5, WING.front + 0.55));
    // 雪檐前沿和顶上的一团团积雪（压扁的球），轮廓不是一块平板
    for (let i = 0; i < 13; i++) {
      const x = -X1 + (2 * X1 * (i + 0.5)) / 13 + 0.2 * Math.sin(i * 3.7);
      const r = 0.55 + 0.25 * Math.abs(Math.sin(i * 2.3));
      const lump = new THREE.SphereGeometry(r, 12, 8);
      lump.scale(1.3, 0.62, 0.9);
      lump.translate(x, Hh + 0.25 + 0.3 * Math.abs(Math.sin(i * 1.3)), WING.front + 0.35);
      P.add('snow', lump);
      const top = new THREE.SphereGeometry(r * 1.1, 12, 8);
      top.scale(1.4, 0.5, 1.2);
      top.translate(x + 0.3, Hh + 2.2 + 0.5 * Math.sin(i * 1.9), (WING.back + WING.front) / 2);
      P.add('snow', top);
    }
    // 雪崩口：雪檐下面、板顶那一截是一条黑洞洞的冰缝（硬币就是从这里面滚出来的），边上一圈蓝光
    P.add('dark', box(-W, W, bc.spawnY - 0.9, Hh, WING.panelZ + 0.005, WING.panelZ + 0.02));
    P.add('neonC', box(-W, W, bc.spawnY - 0.95, bc.spawnY - 0.88, WING.panelZ + 0.02, WING.panelZ + 0.07));
    for (let x = -W + 0.2; x < W; x += 0.32) {
      const len = 0.25 + 0.5 * Math.abs(fbm(x * 1.7, 4.2, 2)) * 2;
      const cone = new THREE.ConeGeometry(0.07, len, 6);
      cone.rotateX(Math.PI);
      cone.translate(x, Hh - 0.05 - len / 2, WING.front + 0.4);
      P.add('crystal', cone);
    }
    const arc = [];
    for (let i = 0; i <= 20; i++) {
      const x = -X1 + (2 * X1 * i) / 20;
      arc.push(V(x, Hh + 0.05, WING.front + 0.6));
    }
    chain(arc, 0.45, ML);
  }
  // 板底：雪堆 + 黑色的漏币口 + 前面一道冰沿
  P.add('dark', box(-W, W, WING.slabY, WING.bottom, WING.panelZ, WING.front - 0.1));
  P.add('ice', box(-W, W, WING.slabY, -0.42, WING.front - 0.1, WING.front));
  P.add('neonC', box(-W, W, -0.42, -0.36, WING.front - 0.12, WING.front + 0.02));
  {
    const drift = jag(
      [
        [-X1 - 0.4, -0.5],
        [0, -0.8],
        [X1 + 0.4, -0.45],
      ],
      0.18,
      2.3,
    );
    const outline = [[-X1 - 0.6, -2.4], [X1 + 0.6, -2.0], ...drift.reverse()];
    P.add('snow', prism(outline, WING.front, WING.baseFront + 0.4));
    const foot = jag(
      [
        [-X1 - 0.6, -2.4],
        [X1 + 0.6, -2.0],
      ],
      0.3,
      6.1,
    );
    P.add('rock', prism([[-X1 - 1.6, FLOOR_Y - bc.origin.y], [X1 + 1.2, FLOOR_Y - bc.origin.y], ...foot.reverse()], WING.back, WING.baseFront + 0.2));
    P.add('rock', box(-X1 - 0.5, X1 + 0.5, FLOOR_Y - bc.origin.y, WING.slabY, WING.back - 0.6, WING.front));
  }
  P.frame(null);

  // ================= 右翼：冰湖 + 后面的冰岩 =================
  const DL = disc.layout;
  const T0 = DL.tiers[0];
  const MRi = MR.clone().invert();
  const dLocal = V(DL.center.x, 0, DL.center.z).applyMatrix4(MRi);
  const Rc = T0.rimR + 0.14;
  const lakeR = Rc + 1.5;
  const lakeY = T0.rimY - 0.3;
  {
    // 后面的冰岩（原来灯牌的位置）：一面参差的冰崖，储球斗的支架挂在它正面（z = panelZ）
    P.frame(MR);
    const top = jag(
      [
        [-W - 0.9, 8.2],
        [-1.5, 10.4],
        [1.2, 9.4],
        [W + 0.9, 11.2],
      ],
      0.35,
      5.5,
    );
    const outline = [[-W - 0.9, FLOOR_Y - bc.origin.y], [W + 0.9, FLOOR_Y - bc.origin.y], ...top.reverse()];
    P.add('ice', prism(outline, WING.back - 0.6, WING.panelZ));
    P.frame(null);

    // 冰湖：一圈平的冰面（碗沿外面），湖岸是一圈雪；湖下面是一座冰岩台一直落到地上
    P.frame(new THREE.Matrix4().makeTranslation(DL.center.x, 0, DL.center.z));
    P.add('ice', lathe([[Rc - 0.02, lakeY], [lakeR, lakeY], [lakeR + 0.02, lakeY - 0.02], [lakeR + 0.02, lakeY - 0.3]], 64));
    // 湖岸的雪（一圈起伏的雪堆）
    const bank = [];
    const SEG = 72;
    for (let i = 0; i <= SEG; i++) {
      const a = (i / SEG) * TAU;
      const h = 0.35 + 0.25 * fbm(Math.cos(a) * 2 + 3, Math.sin(a) * 2, 2);
      bank.push([a, h]);
    }
    {
      const pos = [];
      const idx = [];
      for (let i = 0; i <= SEG; i++) {
        const [a, h] = bank[i];
        const c = Math.cos(a);
        const s = Math.sin(a);
        for (const [r, y] of [
          [lakeR - 0.05, lakeY - 0.02],
          [lakeR + 0.35, lakeY + h],
          [lakeR + 0.9, lakeY + h * 0.4],
          [lakeR + 1.2, lakeY - 1.2],
        ])
          pos.push(r * c, y, r * s);
      }
      for (let i = 0; i < SEG; i++) {
        for (let k = 0; k < 3; k++) {
          const a = i * 4 + k;
          const b = (i + 1) * 4 + k;
          idx.push(a, b, a + 1, a + 1, b, b + 1);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      P.add('snow', geo);
    }
    // 湖下面的冰岩台：上窄下宽的一座矮山（每一圈半径都带噪声），湖面以下先是一圈冰，再往下是岩石
    {
      const SEG2 = 28;
      const rows = [
        [lakeR + 1.15, lakeY - 1.1],
        [lakeR + 1.5, lakeY - 2.6],
        [lakeR + 2.2, lakeY - 4.6],
        [lakeR + 3.2, lakeY - 7.5],
        [lakeR + 4.0, FLOOR_Y],
      ];
      const pos = [];
      const idx = [];
      for (let r = 0; r < rows.length; r++) {
        for (let i = 0; i <= SEG2; i++) {
          const a = (i / SEG2) * TAU;
          const rr = rows[r][0] + (r ? 0.6 * fbm(Math.cos(a) * 1.7 + r, Math.sin(a) * 1.7, 2) * r : 0);
          pos.push(rr * Math.cos(a), rows[r][1] + (r && r < rows.length - 1 ? 0.4 * fbm(a * 2, r, 2) : 0), rr * Math.sin(a));
        }
      }
      for (let r = 0; r + 1 < rows.length; r++) {
        for (let i = 0; i < SEG2; i++) {
          const a0 = r * (SEG2 + 1) + i;
          const b0 = a0 + SEG2 + 1;
          idx.push(a0, a0 + 1, b0, a0 + 1, b0 + 1, b0);
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.setIndex(idx);
      geo.computeVertexNormals();
      P.add('rock', geo);
    }
    // 湖面上一圈灯泡
    const lakeRing = [];
    for (let i = 0; i <= 64; i++) {
      const a = (i / 64) * TAU;
      lakeRing.push(V(DL.center.x + (lakeR + 0.25) * Math.cos(a), lakeY + 0.42, DL.center.z + (lakeR + 0.25) * Math.sin(a)));
    }
    chain(lakeRing, 0.5, null);
    // 盘底的冰柱（落球管插在里面）：从湖下面伸上来
    const fb = T0.funnelBottomY;
    P.add('ice', cyl(0.42, 0.55, lakeY - 1.3, fb - 0.6, 12));
    P.add('gold', lathe([[0.42, fb - 0.75], [0.5, fb - 0.6], [0.64, fb - 0.42], [0.64, fb + 0.3], [0.58, fb + 0.36], [0.5, fb + 0.36], [0.5, fb - 0.38]], 32));
    for (let k = 0; k < 3; k++) {
      const a = (k / 3) * TAU + Math.PI / 2;
      P.add('crystal', new THREE.CylinderGeometry(0.06, 0.12, 1, 6).applyMatrix4(rodMatrix(V(0.35 * Math.cos(a), fb - 1.6, 0.35 * Math.sin(a)), V((T0.bowlR0 + 0.2) * Math.cos(a), T0.y - 0.16, (T0.bowlR0 + 0.2) * Math.sin(a)))));
    }
    P.add('neonM', ring(Rc + 0.02, 0.035, V(0, lakeY + 0.04, 0), V(0, 1, 0), 64, 6));
    P.frame(null);
  }

  // ================= 取景用的外轮廓 =================
  const framePoints = [];
  const fp = (M, x, y, z) => framePoints.push(V(x, y, z).applyMatrix4(M));
  fp(ML, -X1 - 0.3, Hh + 2.9, 0.4);
  fp(ML, X1 + 0.3, Hh + 2.6, 0.4);
  fp(ML, -X1 - 0.3, -0.5, WING.baseFront + 0.1);
  fp(ML, X1 + 0.3, -0.5, WING.baseFront + 0.1);
  framePoints.push(V(DL.center.x + lakeR + 1.2, lakeY, DL.center.z), V(DL.center.x, lakeY - 1.0, DL.center.z + lakeR + 1.0), V(DL.center.x, T0.wallTopY + 0.6, DL.center.z));

  return { ML, MR, MRi, Rc, dLocal, framePoints, V, lakeY, lakeR };
}

function rodMatrix(a, b) {
  const d = new THREE.Vector3().subVectors(b, a);
  const len = d.length();
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  m.compose(new THREE.Vector3((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2), q, new THREE.Vector3(1, len, 1));
  return m;
}
