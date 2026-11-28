// 由关卡配置生成机器的几何描述。物理和渲染共用同一份数据，保证看到的和算的一致。
import { buildTerrain } from './terrain/terrain.js';
//
// box:  { id, c:[x,y,z], h:[hx,hy,hz], rx, ry, rz, mat, visible, solid, group, friction }
//       rx / ry / rz 是绕对应轴的转角（弧度），同一个盒子最多只有一个不为 0。
//       ry 的约定和 three.js 的 rotation.y 一致：盒子的局部 +z 转到 (sin ry, 0, cos ry)。
// hull: { id, points:[x,y,z, x,y,z, ...], mat, visible, solid } 凸包（梯形棱柱之类不是盒子的实心块）

function boxFromRange(id, x0, x1, y0, y1, z0, z1, extra = {}) {
  return {
    id,
    c: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2],
    h: [(x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2],
    rx: 0,
    ry: 0,
    rz: 0,
    mat: 'wall',
    visible: true,
    solid: true,
    ...extra,
  };
}

// 沿 xz 平面上的线段 p0→p1 立一块板：线段是板的一个侧面，板厚 t 朝 (nx, nz) 那一侧长出去
function boxAlong(id, p0, p1, t, nx, nz, y0, y1, extra = {}) {
  const dx = p1[0] - p0[0];
  const dz = p1[1] - p0[1];
  return {
    id,
    c: [(p0[0] + p1[0]) / 2 + (nx * t) / 2, (y0 + y1) / 2, (p0[1] + p1[1]) / 2 + (nz * t) / 2],
    h: [t / 2, (y1 - y0) / 2, Math.hypot(dx, dz) / 2],
    rx: 0,
    ry: Math.atan2(dx, dz),
    rz: 0,
    mat: 'wall',
    visible: true,
    solid: true,
    ...extra,
  };
}

// 俯视轮廓（[x, z] 列表）在 y0..y1 之间拉伸成棱柱的顶点；yTop 可以是函数（用于斜顶）
function prismPoints(outline, y0, yTop) {
  const pts = [];
  for (const [x, z] of outline) {
    pts.push(x, y0, z);
    pts.push(x, typeof yTop === 'function' ? yTop(x, z) : yTop, z);
  }
  return pts;
}

export function buildLayout(cfg) {
  const g = cfg.geo;
  // geo.board === false：这台机器没有钉板。不建钉子、前玻璃、板底斜面、篮筐滑轨、雨刷和出币口暗槽；
  // 背板和两侧的高墙还在（背板上是显示器）。硬币从哪里进场由关卡自己的扩展决定（见 sim.js 的 ext）
  // cfg.terrain（第一、二关的主题地形，写在关卡配置顶层，不在 geo 里：第三到五关展开的是 level1.geo）：没有钉板，硬币从地形顶上的出币口出来，顺着山坡滑到第一层。
  // 后挡板只到山脚出口下沿那么高（「凿」出来的竖直面），推板后面的高墙不建，地形自己的围挡见 terrain.js
  const terrain = cfg.terrain ? buildTerrain({ backZ: g.backWallZ, ...cfg.terrain }, cfg.coin) : null;
  const hasBoard = g.board !== false && !terrain;
  const W = g.halfW;
  const T = g.sideT;
  const boxes = [];
  const hulls = [];
  const add = (...a) => boxes.push(boxFromRange(...a));

  const channelZ = g.backWallZ + g.channelGap / 2;
  const glassZ0 = g.backWallZ + g.channelGap;
  const glassZ1 = glassZ0 + 0.2;
  const lipZ0 = g.bedFrontZ - g.lipLen;
  // 出币槽前挡板的背面。槽深默认 1.5；第三、四关槽里挂了实体的小篮子，槽要深一点（geo.trayDepth），
  // 篮子前沿和前挡板之间才留得出比硬币直径宽的缝，硬币不会架在篮圈和挡板之间
  const trayZ = g.bedFrontZ + (g.trayDepth ?? 1.5);

  // ---- 第二层台面：后段矩形 + 前段梯形 ----
  const W1 = g.bedFrontHalfW;
  const flareLen = g.bedFrontZ - g.flareZ0;
  const flareAngle = Math.atan2(W1 - W, flareLen); // 腰相对 z 轴外扩的角度
  const tanA = (W1 - W) / flareLen;
  const sinA = Math.sin(flareAngle);
  const cosA = Math.cos(flareAngle);
  const bedHalfWAt = (z) => (z <= g.flareZ0 ? W : W + (Math.min(z, g.bedFrontZ) - g.flareZ0) * tanA);
  const WL = bedHalfWAt(lipZ0); // 抬起坡起点处的半宽
  const BED_BOTTOM = -1.5;
  const SHELL_BOTTOM = -3.5;
  const SHELL_T = 0.3;
  const outerHalfW = W1 + T + 0.35; // 机器前端最宽处（含外壳）

  // 硬币实际滑动的表面：一整张三角网格（平面 + 出币口前的抬起坡）。
  // 台面不是凸的（直墙段接梯形），如果用几个凸块拼，平躺的硬币滑过共面拼缝时会被「幽灵棱」绊住
  // （实测约 10% 的概率出现单步速度骤降）；三角网格配合 FIX_INTERNAL_EDGES 没有这个问题。
  // 顶点顺序保证三角形法线朝 +y。
  const bedSurface = {
    vertices: [
      -W, 0, g.bedBackZ, //        0 后左
      W, 0, g.bedBackZ, //         1 后右
      W, 0, g.flareZ0, //          2 开始外扩（右）
      -W, 0, g.flareZ0, //         3 开始外扩（左）
      WL, 0, lipZ0, //             4 坡脚（右）
      -WL, 0, lipZ0, //            5 坡脚（左）
      W1, g.lipRise, g.bedFrontZ, // 6 出币口（右）
      -W1, g.lipRise, g.bedFrontZ, // 7 出币口（左）
    ],
    indices: [0, 3, 1, 1, 3, 2, 3, 5, 2, 2, 5, 4, 5, 7, 4, 4, 7, 6],
  };
  // 网格只有一层皮，下面垫上实心块（顶面比网格低一点点，正常情况下碰不到）：
  // 提供台面的侧面 / 前端面，也防止高速硬币穿过网格
  const SINK = 0.02;
  add('bedBack', -W, W, BED_BOTTOM, -SINK, g.bedBackZ, g.flareZ0, { mat: 'bed', visible: false });
  hulls.push({
    id: 'bedFlare',
    points: prismPoints(
      [
        [-W, g.flareZ0],
        [W, g.flareZ0],
        [W1, g.bedFrontZ],
        [-W1, g.bedFrontZ],
      ],
      BED_BOTTOM,
      -SINK,
    ),
    mat: 'bed',
    visible: false,
    solid: true,
  });
  hulls.push({
    id: 'lip',
    points: prismPoints(
      [
        [-WL, lipZ0],
        [WL, lipZ0],
        [W1, g.bedFrontZ],
        [-W1, g.bedFrontZ],
      ],
      BED_BOTTOM,
      (x, z) => ((z - lipZ0) / g.lipLen) * g.lipRise - SINK,
    ),
    mat: 'lip',
    visible: false,
    solid: true,
  });

  // ---- 后挡板 / 弹珠板背板 ----
  add('backWall', -W - T, W + T, g.shelfTopY, terrain ? terrain.yF - terrain.lipH : g.topY, g.backWallZ - 1.2, g.backWallZ, {
    mat: 'board',
    friction: 0.05,
  });

  // ---- 两侧 ----
  for (const s of [-1, 1]) {
    const tag = s > 0 ? 'R' : 'L';
    const range = (a, b) => (s > 0 ? [a, b] : [-b, -a]); // 按左右镜像的 x 区间

    // 推板两侧的直墙：到 flareZ0 为止，再往前就是没有墙的腰
    add('side' + tag, ...range(W, W + T), BED_BOTTOM, g.sideH, g.bedBackZ, g.flareZ0);
    add('shell' + tag, ...range(W + T, W + T + SHELL_T), SHELL_BOTTOM, g.sideH, g.bedBackZ, g.flareZ0, {
      mat: 'shell',
    });
    // 弹珠板两侧的高墙（有地形的关卡没有：山坡往后延伸，两侧由地形自己的围挡管）
    if (!terrain) add('channelSide' + tag, ...range(W, W + T), g.sideH, g.topY, g.backWallZ - 1.2, glassZ1, {
      friction: 0.05,
    });

    // 腰：从 A（直墙前端内角）到 B（出币口的角）。u 是沿腰向前的方向，n 是朝外的法线
    const A = [s * W, g.flareZ0];
    const B = [s * W1, g.bedFrontZ];
    const u = [s * sinA, cosA];
    const n = [s * cosA, -sinA];

    // 漏币槽外壁：和腰平行，在 x 方向上隔开一个侧墙厚度（槽宽 T，垂直于腰量是 T*cosA）。
    // 两头各多伸一点，埋进直墙和前角的实心块里，不留缝
    const ext = 0.3;
    const P0 = [s * (W + T) - u[0] * ext, g.flareZ0 - u[1] * ext];
    const P1 = [s * (W1 + T) + u[0] * ext, g.bedFrontZ + u[1] * ext];
    boxes.push(boxAlong('gutterWall' + tag, P0, P1, SHELL_T, n[0], n[1], SHELL_BOTTOM, g.sideH, { mat: 'shell' }));

    // 前角的实心块：把腰外侧的漏币槽和正前方的出币槽隔开。
    // 它占满了「z > 出币口 且 |x| > 出币口半宽」的整块区域，所以结算时只看 z 就不会串
    add('cheek' + tag, ...range(W1, outerHalfW), SHELL_BOTTOM, g.sideH, g.bedFrontZ, trayZ + 0.3);

    // 腰上的限高挡板：底边离台面 slotH，下面那条缝就是漏币口，只有贴着台面的一两层硬币过得去
    boxes.push(boxAlong('fence' + tag, A, B, g.guardT, n[0], n[1], g.slotH, g.fenceH, { mat: 'fence' }));

    // 「护栏」奖励：从台面下升起来，正好把挡板下面那条缝堵上（平时不参与碰撞）
    boxes.push(
      boxAlong('guard' + tag, A, B, g.guardT, n[0], n[1], 0, g.guardH, { mat: 'guard', group: 'guard' }),
    );

    // 看不见的围挡（墙顶以上），防止硬币飞出机器
    add('invisSide' + tag, ...range(W, W + T + SHELL_T), g.sideH, g.topY, glassZ1, g.flareZ0, { visible: false });
    boxes.push(boxAlong('invisGutter' + tag, P0, P1, SHELL_T, n[0], n[1], g.sideH, g.topY, { visible: false }));
    add('invisCheek' + tag, ...range(W1, outerHalfW), g.sideH, g.topY, g.bedFrontZ, trayZ + 0.3, {
      visible: false,
    });
  }
  add('invisFront', -outerHalfW, outerHalfW, SHELL_BOTTOM, g.topY, trayZ, trayZ + 0.3, { visible: false });
  // 顶：整台机器在 topY 封顶，只在两根雨刷的轴心之间留一条往上的暗槽（出币口，藏在顶罩里）。
  // 槽里的硬币是锁在板面内运动的，所以槽不需要前后壁，只要左右两块和槽顶
  const wp = hasBoard ? g.wipers : null;
  const ceilY = g.topY + ((wp && wp.inletRise) || 0);
  const lid = { visible: false, friction: 0.05 };
  if (wp) {
    const slotX0 = wp.pivots[0].x - wp.thick / 2; // 槽的两壁正好接着两根摆臂的外侧面
    const slotX1 = wp.pivots[wp.pivots.length - 1].x + wp.thick / 2;
    add('invisTopL', -outerHalfW, slotX0, g.topY, ceilY + 0.3, g.backWallZ - 1.2, trayZ + 0.3, lid);
    add('invisTopR', slotX1, outerHalfW, g.topY, ceilY + 0.3, g.backWallZ - 1.2, trayZ + 0.3, lid);
    add('invisTopFront', slotX0, slotX1, g.topY, ceilY + 0.3, glassZ1, trayZ + 0.3, lid);
    add('invisTop', slotX0, slotX1, ceilY, ceilY + 0.3, g.backWallZ - 1.2, glassZ1, lid);
  } else {
    add('invisTop', -outerHalfW, outerHalfW, g.topY, g.topY + 0.3, g.backWallZ - 1.2, trayZ + 0.3, lid);
  }

  // ---- 地形的看不见的围挡（两侧、坡顶后面、顶上）和山脚出口下面的实心块 ----
  if (terrain) boxes.push(...terrain.walls);

  // ---- 弹珠板前玻璃 ----
  if (hasBoard) add('glass', -W, W, g.glassBottomY, g.topY, glassZ0, glassZ1, { mat: 'glass', friction: 0.05 });

  // ---- 板底导出斜面 ----
  if (hasBoard) {
    const k = g.kicker;
    const a = Math.atan2(k.dy, k.dz);
    const len = Math.hypot(k.dy, k.dz);
    const th = 0.12;
    const mz = g.backWallZ + k.dz / 2;
    const my = k.topY - k.dy / 2;
    boxes.push({
      id: 'kicker',
      c: [0, my - Math.cos(a) * th, mz - Math.sin(a) * th],
      h: [W, th, len / 2],
      rx: a,
      ry: 0,
      rz: 0,
      mat: 'chrome',
      visible: true,
      solid: true,
      friction: 0.1,
    });
  }

  // ---- 钉子 ----
  const pegs = [];
  for (const row of hasBoard ? g.pegRows : []) {
    for (const x of row.xs) pegs.push({ x, y: row.y, z: channelZ, r: g.pegR });
  }

  return {
    boxes,
    hulls,
    pegs,
    hasBoard, // 有没有钉板（没有的话 pegs 是空的，也没有玻璃 / 篮筐 / 雨刷）
    terrain, // 主题地形（见 terrain/terrain.js），没有就是 null
    channelZ,
    ceilY: terrain ? Math.max(ceilY, terrain.ceilY) : ceilY, // 硬币能到的最高处（钉板：出币口暗槽的顶；地形：地形的顶盖）
    glassZ0,
    glassZ1,
    lipZ0,
    trayZ,
    // 第二层台面的轮廓（顶面 y = 0，底面 y = bottomY）
    bed: {
      backZ: g.bedBackZ,
      flareZ0: g.flareZ0, // 开始外扩的 z
      frontZ: g.bedFrontZ,
      halfW0: W, // 窄端半宽（= 推板两侧直墙的间距的一半）
      halfW1: W1, // 出币口边缘的半宽
      flareAngle, // 腰相对 z 轴的外扩角（弧度）；右腰挡板的 ry = +flareAngle，左腰 = -flareAngle
      waistLen: Math.hypot(W1 - W, flareLen),
      lipZ0, // 抬起坡的起点
      lipHalfW: WL, // 坡脚处的半宽
      lipRise: g.lipRise,
      bottomY: BED_BOTTOM,
      // 俯视轮廓 [x, z]，顺序：后左 → 后右 → 右侧开始外扩 → 前右 → 前左 → 左侧开始外扩
      outline: [
        [-W, g.bedBackZ],
        [W, g.bedBackZ],
        [W, g.flareZ0],
        [W1, g.bedFrontZ],
        [-W1, g.bedFrontZ],
        [-W, g.flareZ0],
      ],
    },
    bedSurface, // 台面顶面的三角网格（含抬起坡），可以直接拿去渲染
    bedHalfWAt, // z 处台面的半宽
    // 腰外侧的漏币槽：内沿是腰，外壁内侧面在 x 方向上比腰靠外 width
    gutter: {
      width: T,
      wallT: SHELL_T,
      outerHalfW0: W + T, // 外壁内侧面在 flareZ0 处的 |x|
      outerHalfW1: W1 + T, // 外壁内侧面在 frontZ 处的 |x|
      bottomY: SHELL_BOTTOM,
    },
    outerHalfW, // 机器最宽处的半宽（前角实心块的外侧面）
    // 篮筐的水平滑轨（纯视觉件，没有碰撞体）
    basketRail: hasBoard
      ? {
          y: g.basket.y,
          z: channelZ,
          halfLen: g.basket.amp + g.basket.halfOpen + g.basket.rimR,
        }
      : null,
    pusher: {
      h: [W + 0.3, 0.75, 3.5],
      y: g.shelfTopY - 0.75,
    },
  };
}
