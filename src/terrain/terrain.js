// 主题地形（第一关火山、第二关水上乐园共用）：由关卡配置 cfg.terrain 生成地形的几何描述。
// 物理（terrainSim.js）和画面（terrainView.js）共用同一份数据，看到的就是算的。不依赖 three，Node 里能跑。
//
// 地形长这样（侧面看，+z 朝玩家）：
//
//        出币口（vent，火山口的熔岩泉 / 滑梯口）
//          ↓
//   crest ●━━━━┓ 上坡（upper）
//               ┗━━━┓ 断崖边（ledge，z = zE）
//                   ┃ 断崖（cliff）     ← 断崖前面挂着左右移动的「筐」（hoop：熔岩桶 / 泳圈），硬币从崖边掉下去穿过它 = 进筐
//                   ┗━━━━┓ 下坡（lower）
//                         ┗━━┓ 山脚的出口（foot，z = zF）→ 掉到第一层（推板顶面）上
//                            ┃ 凿出来的竖直面（layout 的 backWall）
//
// 横截面「中间低、两侧高」：中线（可以弯，meander）最低，往两边先是平缓的谷底（floor），再往外是陡起来的谷壁（wall），
// 硬币被谷壁收向中间；谷底上散布着半埋在地里的圆石（rocks，球形碰撞体），代替钉板的钉子把硬币弹开。
//
// 物理上的约定（为什么这样做见 NOTES 第 18 节）：
//   · 地形表面是一整张三角网格（FIX_INTERNAL_EDGES），断崖和山脚的竖直面也在同一张网格里。
//   · 地形上的硬币进入「坡道状态」（coin.feed）：摩擦近乎 0、线性阻尼很大（熔岩 / 水流拖着走，速度被限住），
//     不参与静止锁存；离开地形（掉到推板上）时恢复。
//   · 纵向坡度处处是负的（往前一直在下降，见 check()），所以表面上没有能停住硬币的坑。
//
// 对外：buildTerrain(t, coin) → {
//   H(x, z)            地表高度（解析函数；网格就是按它采样的）
//   surface            { vertices, indices }：物理和画面共用的三角网格
//   rocks              [{ x, y, z, r }]：圆石，球心在地表上（露出一半）
//   hoop               筐的几何（见 hoopShape）
//   vent               出币口
//   zone               坡道状态的范围
//   walls              看不见的围挡（盒子，和 layout.js 的盒子同一种描述）
//   bounds             { x0, x1, z0, z1, yMax }
//   check()            静态检查：坡度、圆石净空、筐的净空 → 字符串数组（有问题的行以 '!' 开头）
// }

// ---------- 小工具 ----------

// 单调三次插值（Fritsch–Carlson）：pts = [[x, y], ...]，x 递增。不会在控制点之间冲出去，坡度不会反号
export function monotone(pts) {
  const n = pts.length;
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  if (n === 1) return () => ys[0];
  const d = [];
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  const m = new Array(n);
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = m[i + 1] = 0;
      continue;
    }
    const a = m[i] / d[i];
    const b = m[i + 1] / d[i];
    const s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      m[i] = t * a * d[i];
      m[i + 1] = t * b * d[i];
    }
  }
  return (x) => {
    if (x <= xs[0]) return ys[0] + m[0] * (x - xs[0]);
    if (x >= xs[n - 1]) return ys[n - 1] + m[n - 1] * (x - xs[n - 1]);
    let i = 0;
    while (x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i];
    const t = (x - xs[i]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1]
    );
  };
}

export function mulberry32(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 几个正弦叠起来的平滑起伏（波长都在 1.5 以上，网格分辨率 0.2 画得出来，也不会做出硬币大小的坑）
function waves(seed, list) {
  const rnd = mulberry32(seed);
  const ws = list.map(([amp, len]) => {
    const a = rnd() * Math.PI * 2;
    return { amp, kx: (Math.cos(a) * Math.PI * 2) / len, kz: (Math.sin(a) * Math.PI * 2) / len, ph: rnd() * Math.PI * 2 };
  });
  return (x, z) => {
    let s = 0;
    for (const w of ws) s += w.amp * Math.sin(w.kx * x + w.kz * z + w.ph);
    return s;
  };
}

// 筐（hoop）的形状：水平放着的圆角矩形圈（halfX / halfZ / corner；corner = 两个半边长时就是圆 / 椭圆的近似）。
// 返回圈的中心线（局部坐标 [x, z]，闭合，逆时针），以及「点在不在开口里」的判断
export function hoopShape(h) {
  const hx = h.halfX;
  const hz = h.halfZ;
  const rc = Math.min(h.corner ?? 0.3, hx, hz);
  const pts = [];
  const seg = h.segs ?? 6; // 每个圆角几段
  const corners = [
    [hx - rc, hz - rc, 0],
    [-(hx - rc), hz - rc, Math.PI / 2],
    [-(hx - rc), -(hz - rc), Math.PI],
    [hx - rc, -(hz - rc), (3 * Math.PI) / 2],
  ];
  for (const [cx, cz, a0] of corners) {
    for (let k = 0; k <= seg; k++) {
      const a = a0 + (k / seg) * (Math.PI / 2);
      pts.push([cx + rc * Math.cos(a), cz + rc * Math.sin(a)]);
    }
  }
  // 去掉重合的点（直边长度为 0 时相邻两个圆角的端点重合）
  const out = [];
  for (const p of pts) {
    const q = out[out.length - 1];
    if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-4) out.push(p);
  }
  const f = out[0];
  const l = out[out.length - 1];
  if (Math.hypot(f[0] - l[0], f[1] - l[1]) < 1e-4) out.pop();
  // 开口：中心线往里收一个管半径
  const tube = h.tube;
  const inside = (x, z, margin = 0) => {
    const ix = hx - tube - margin;
    const iz = hz - tube - margin;
    const r = Math.max(0, rc - tube - margin);
    const ax = Math.abs(x);
    const az = Math.abs(z);
    if (ax > ix || az > iz) return false;
    const dx = ax - (ix - r);
    const dz = az - (iz - r);
    if (dx > 0 && dz > 0) return dx * dx + dz * dz <= r * r;
    return true;
  };
  return { loop: out, inside, innerX: hx - tube, innerZ: hz - tube };
}

// ---------- 主体 ----------

export function buildTerrain(t, coin) {
  const R = coin.radius;
  const D = R * 2;
  const halfW = t.halfW; // 物理网格的半宽（谷壁顶）
  const zF = t.footZ;
  const yF = t.footY;
  const zE = t.ledgeZ;
  // 中线高度：上坡、下坡各一条单调曲线（z 递增 = 往前 = 往下）
  const upper = monotone(t.upper); // [[z, y], ...]，第一个点是坡顶（crest），最后一个点在崖边 zE
  const lower = monotone(t.lower); // 第一个点在崖底 zE，最后一个点是山脚 zF
  const zTop = t.upper[0][0];
  const meander = t.meander ? monotone(t.meander) : () => 0; // 谷底中线的 x（往两边弯一点）
  const cr = t.cross; // { w0, a, wall }：谷底半宽、谷底边缘比中线高多少、谷壁的陡度
  const noise = waves(t.seed ?? 1, t.noise || [[0.06, 2.6], [0.04, 1.7]]);
  const wallNoise = waves((t.seed ?? 1) + 7, t.wallNoise || [[0.18, 2.2], [0.1, 1.6]]);

  // 横截面：u = |x - 中线|，返回比中线高多少。谷底是抛物线，谷壁接着往上（一阶导连续）
  const side = (u, z) => {
    const w0 = typeof cr.w0 === 'function' ? cr.w0(z) : cr.w0;
    const a = cr.a;
    if (u <= w0) return (a * u * u) / (w0 * w0);
    const e = u - w0;
    return a + ((2 * a) / w0) * e + cr.wall * e * e;
  };
  // 谷壁上的起伏比谷底大（谷底只给一点点，不能做出坑）
  const wallMix = (u, z) => {
    const w0 = typeof cr.w0 === 'function' ? cr.w0(z) : cr.w0;
    const k = Math.max(0, Math.min(1, (u - w0 + 0.3) / 0.9));
    return k * k;
  };
  const center = (z) => (z <= zE ? upper(z) : lower(z));
  const H = (x, z, part = z <= zE ? 'upper' : 'lower') => {
    const c = part === 'upper' ? upper(z) : lower(z);
    const u = Math.abs(x - meander(z));
    const wm = wallMix(u, z);
    return c + side(u, z) + noise(x, z) * (1 - wm) + wallNoise(x, z) * wm;
  };

  // ---------- 网格 ----------
  const dx = t.cell ?? 0.2;
  const nx = Math.round((2 * halfW) / dx);
  const xs = [];
  for (let i = 0; i <= nx; i++) xs.push(-halfW + (i * 2 * halfW) / nx);
  const zRows = (z0, z1) => {
    const n = Math.max(2, Math.round((z1 - z0) / (t.cell ?? 0.2)));
    const out = [];
    for (let i = 0; i <= n; i++) out.push(z0 + ((z1 - z0) * i) / n);
    return out;
  };
  const vertices = [];
  const indices = [];
  const rows = []; // 每一行的顶点下标起点
  const addRow = (z, part, yOverride) => {
    const start = vertices.length / 3;
    for (const x of xs) vertices.push(x, yOverride ? yOverride(x) : H(x, z, part), z);
    rows.push(start);
    return start;
  };
  // 两行之间连成三角形（法线朝上 / 朝前）。a 行在后（z 小），b 行在前
  const stitch = (a, b) => {
    for (let i = 0; i < nx; i++) {
      const a0 = a + i;
      const a1 = a + i + 1;
      const b0 = b + i;
      const b1 = b + i + 1;
      // 后 → 前、左 → 右：(a0, b0, a1) 和 (a1, b0, b1) 的法线朝 +y（右手系，从上往下看是逆时针）
      indices.push(a0, b0, a1, a1, b0, b1);
    }
  };
  const upZ = zRows(zTop, zE);
  const loZ = zRows(zE, zF);
  // 坡顶后沿往下折一小段（坡顶后面就是火山口 / 水池，看不见；防止硬币从坡顶后沿钻到网格下面）
  const crestDrop = t.crestDrop ?? 0.6;
  let prev = addRow(zTop - 0.02, 'upper', (x) => H(x, zTop, 'upper') - crestDrop);
  for (const z of upZ) {
    const r = addRow(z, 'upper');
    stitch(prev, r);
    prev = r;
  }
  const ledgeRow = prev;
  // 断崖：崖边那一行直接连到崖底那一行（同一个 z，竖直的面）
  const baseRow = addRow(zE, 'lower');
  stitch(ledgeRow, baseRow);
  prev = baseRow;
  for (let k = 1; k < loZ.length; k++) {
    const r = addRow(loZ[k], 'lower');
    stitch(prev, r);
    prev = r;
  }
  const footRow = prev;
  // 山脚出口往下折到 footY - lipH（出口下沿），下面是 layout 的 backWall
  const lipH = t.lipH ?? 0.3;
  const lipRow = addRow(zF + 0.001, 'lower', (x) => Math.min(H(x, zF, 'lower'), yF) - lipH);
  stitch(footRow, lipRow);

  // ---------- 圆石 ----------
  const rocks = [];
  const rk = t.rocks || {};
  const rnd = mulberry32((t.seed ?? 1) * 31 + 5);
  const minGap = rk.minGap ?? D + 0.12; // 任意两块圆石之间的净空（> 直径：单枚硬币不会被两块石头托住）
  const radii = rk.radii || [0.3];
  const sink = rk.sink ?? 0; // 球心埋到地表以下 sink × 半径（露出来的是一个矮一点的圆顶）
  const placeRows = (part, z0, z1, step, offset) => {
    let z = z0;
    let row = 0;
    while (z < z1) {
      const c = part === 'upper' ? upper : lower;
      const slope = Math.abs((c(z + 0.05) - c(z - 0.05)) / 0.1);
      const pitch = rk.pitch ?? 1.55;
      const off = (row + offset) % 2 ? pitch / 2 : 0;
      const xm = meander(z);
      const lim = (typeof cr.w0 === 'function' ? cr.w0(z) : cr.w0) - (rk.edge ?? 0.35);
      for (let x = xm - Math.floor((lim + off) / pitch) * pitch + off; x <= xm + lim; x += pitch) {
        if (Math.abs(x - xm) > lim) continue;
        if (rk.skip && rnd() < rk.skip) continue;
        const r = radii[Math.floor(rnd() * radii.length)];
        const jx = (rnd() - 0.5) * 2 * (rk.jitter ?? 0.15);
        const jz = (rnd() - 0.5) * 2 * (rk.jitter ?? 0.15) * 0.6;
        const px = x + jx;
        const pz = Math.min(z1, Math.max(z0, z + jz));
        let ok = true;
        for (const o of rocks) {
          const d = Math.hypot(o.x - px, o.y - H(px, pz, part), o.z - pz);
          if (d - o.r - r < minGap) {
            ok = false;
            break;
          }
        }
        if (ok) rocks.push({ x: px, y: H(px, pz, part) - sink * r, z: pz, r, part });
      }
      z += step / Math.sqrt(1 + slope * slope); // 沿坡面的行距 ≈ step
      row++;
    }
  };
  for (const band of rk.bands || []) placeRows(band.part, band.z0, band.z1, band.step ?? 1.0, band.offset ?? 0);
  for (const extra of rk.extra || []) rocks.push({ ...extra, y: H(extra.x, extra.z), part: extra.z <= zE ? 'upper' : 'lower' });

  // ---------- 筐 ----------
  const hp = t.hoop;
  const shape = hoopShape(hp);
  const hoop = {
    ...hp,
    ...shape,
    // 圈的中心此刻在哪：沿 x 正弦往返（两头慢、中间快），y / z 固定
    xAt: (time) => hp.x0 + hp.amp * Math.sin((time * Math.PI * 2) / hp.period + (hp.phase ?? 0)),
  };

  // ---------- 出币口 ----------
  const vt = t.vent;
  const vent = {
    ...vt,
    xAt: (time) => vt.x0 + vt.amp * Math.sin((time * Math.PI * 2) / vt.period + (vt.phase ?? 0)),
  };

  // ---------- 坡道状态的范围 ----------
  // 中心在山脚出口后面（z < zF + 0.15）且高过出口下沿：算在地形上
  const zone = { z1: zF + (t.zoneFront ?? 0.15), y0: yF - (t.zoneBelow ?? 0.55) };

  // ---------- 看不见的围挡 ----------
  // 两侧（谷壁顶往外）、坡顶后面、顶上。y 范围盖住地形 + 硬币能蹦到的高度
  let yMax = -Infinity;
  for (let i = 1; i < vertices.length; i += 3) yMax = Math.max(yMax, vertices[i]);
  const ceilY = t.ceilY ?? yMax + 2.5;
  const box = (id, x0, x1, y0, y1, z0, z1) => ({
    id,
    c: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2],
    h: [(x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2],
    rx: 0,
    ry: 0,
    rz: 0,
    mat: 'wall',
    visible: false,
    solid: true,
    friction: 0.02,
  });
  const walls = [];
  const zBack = zTop - 1.2;
  for (const s of [-1, 1]) {
    walls.push(box('terrWall' + (s < 0 ? 'L' : 'R'), s < 0 ? -halfW - 0.4 : halfW, s < 0 ? -halfW : halfW + 0.4, yF - 0.5, ceilY, zBack, zF + 0.05));
  }
  walls.push(box('terrBack', -halfW - 0.4, halfW + 0.4, center(zTop) - 3, ceilY, zBack - 0.4, zBack));
  walls.push(box('terrCeil', -halfW - 0.4, halfW + 0.4, ceilY, ceilY + 0.4, zBack - 0.4, zF + 0.05));
  // 坡顶后面（出币口下面）的一块隐藏的「池底」：从出币口冒出来的硬币万一往后掉，落在这里滑回坡上
  const pool = t.pool;
  if (pool) walls.push({ ...box('terrPool', -halfW, halfW, pool.y - 0.3, pool.y, zBack, zTop + 0.02), rx: -(pool.tilt ?? 0.35) });
  // 山脚出口下面的实心块：出口往外伸出 backWall（z = backZ）的那一截的底
  const backZ = t.backZ;
  walls.push({ ...box('terrLip', -halfW, halfW, yF - lipH - 0.3, yF - lipH, backZ - 0.01, zF), friction: undefined, mat: 'wall' });

  const bounds = { x0: -halfW, x1: halfW, z0: zTop, z1: zF, yMax, ceilY };

  // ---------- 静态检查 ----------
  function check() {
    const out = [];
    // 1. 谷底范围内往前一直在下降（每个点的 ∂H/∂z 都要明显为负），并且没有坑（梯度不会接近 0）
    let worstDz = -Infinity;
    let worstAt = null;
    let minGrad = Infinity;
    for (const [part, z0, z1] of [['upper', zTop, zE], ['lower', zE, zF]]) {
      for (let z = z0 + 0.05; z < z1 - 0.05; z += 0.05) {
        const lim = (typeof cr.w0 === 'function' ? cr.w0(z) : cr.w0) + 0.2;
        for (let x = -halfW + 0.1; x < halfW - 0.1; x += 0.05) {
          if (Math.abs(x - meander(z)) > lim) continue;
          const gz = (H(x, z + 0.02, part) - H(x, z - 0.02, part)) / 0.04;
          const gx = (H(x + 0.02, z, part) - H(x - 0.02, z, part)) / 0.04;
          if (gz > worstDz) {
            worstDz = gz;
            worstAt = [x, z];
          }
          minGrad = Math.min(minGrad, Math.hypot(gx, gz));
        }
      }
    }
    out.push(`${worstDz > -(t.minSlope ?? 0.45) ? '!' : ' '}纵坡最缓处 ∂H/∂z = ${worstDz.toFixed(3)}（${worstAt.map((v) => v.toFixed(2)).join(', ')}），梯度最小 ${minGrad.toFixed(3)}`);
    // 2. 圆石两两净空
    let minRock = Infinity;
    for (let i = 0; i < rocks.length; i++) {
      for (let j = i + 1; j < rocks.length; j++) {
        const a = rocks[i];
        const b = rocks[j];
        minRock = Math.min(minRock, Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) - a.r - b.r);
      }
    }
    out.push(`${minRock < D + 0.05 ? '!' : ' '}圆石 ${rocks.length} 块，两两最小净空 ${minRock.toFixed(3)}（硬币直径 ${D}）`);
    // 3. 断崖高度、筐和地表 / 崖面 / 圆石的净空
    let minCliff = Infinity;
    for (const x of xs) minCliff = Math.min(minCliff, H(x, zE, 'upper') - H(x, zE, 'lower'));
    out.push(`${minCliff < 1.0 ? '!' : ' '}断崖最矮处 ${minCliff.toFixed(3)}`);
    let minUnder = Infinity;
    let minHoopRock = Infinity;
    const bottom = hp.y - (hp.skirt ?? 0) - hp.tube;
    for (let k = 0; k <= 60; k++) {
      const cx = hp.x0 + hp.amp * Math.cos((k / 60) * Math.PI);
      for (const [lx, lz] of shape.loop) {
        const x = cx + lx;
        const z = hp.z + lz;
        if (z > zE) minUnder = Math.min(minUnder, bottom - H(x, z, 'lower'));
        for (const r of rocks) minHoopRock = Math.min(minHoopRock, Math.hypot(r.x - x, r.y - bottom, r.z - z) - r.r - hp.tube);
      }
    }
    const backGap = hp.z - hp.halfZ - hp.tube - zE; // 筐后沿到崖面（负数 = 埋进崖里）
    out.push(
      `${minUnder < D + 0.1 ? '!' : ' '}筐底到下坡地表最小 ${minUnder.toFixed(3)}，筐到圆石最小 ${minHoopRock.toFixed(3)}，筐后沿到崖面 ${backGap.toFixed(3)}${backGap > 0 && backGap < D + 0.1 ? '  ← 夹缝！' : ''}`,
    );
    const open = 2 * Math.min(shape.innerX, shape.innerZ);
    // 开口要比硬币直径宽出一截，否则平躺的硬币会架在圈上下不去
    out.push(`${open < D + 0.08 ? '!' : ' '} 开口 ${(2 * shape.innerX).toFixed(2)} × ${(2 * shape.innerZ).toFixed(2)}，左右行程 ${(hp.x0 - hp.amp).toFixed(2)} ~ ${(hp.x0 + hp.amp).toFixed(2)}`);
    return out;
  }

  return {
    cfg: t,
    H,
    center,
    meander,
    side,
    upper,
    lower,
    zTop,
    zE,
    zF,
    yF,
    lipH,
    xs,
    surface: { vertices, indices },
    rows: { ledge: ledgeRow, base: baseRow, foot: footRow, lip: lipRow, nx },
    rocks,
    hoop,
    vent,
    zone,
    walls,
    bounds,
    ceilY,
    check,
  };
}
