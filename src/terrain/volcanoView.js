// 第一关「火山 VOLCANO」的画面扩展（入口 levels/level1.entry.js 的 view）。物理在 terrainSim.js，几何在 level1.terrain.js。
//
// 场景：
//   · 熔岩沟（物理地表本身）：黑色玄武岩，中间一道发光的熔岩河，上面叠一层往下流动的熔岩光（加色混合的贴片）
//   · 圆石：玄武岩圆顶（碰撞球露出来的部分），缝里透红光
//   · 山体（只有画面）：左右不对称的火山锥，左肩又宽又高（嵌着显示器），右肩托着玻璃金库；
//     山脚往前包住推币机的两侧，第一层 / 第二层像是从山脚凿出来的平台
//   · 火山口：一池发光的熔岩；坩埚（出币口）挂在火山口前沿一根铁轨上左右走，硬币从坩埚里的熔岩中冒出来
//   · 断崖：一排玄武岩柱（柱状节理），中间一道熔岩瀑布从崖边泻下去接上下坡的熔岩河；崖面下半截凿了一道轨道槽，
//     熔岩桶的滑车在槽里的铁轨上走，两头的轨道锚进崖两端的大岩块；崖脚往外收成一圈碎石坡
//   · 金库坐在右肩的玄武岩基座上，屁股后面一根石砌烟道把漏掉的币送到柜顶的进料口；开闸后币从基座侧面的熔岩槽
//     滑到坡顶。飘台立在左肩一组玄武岩柱顶上
//   · 背景：暗红的夜空；火山口上方的红光
// 推币机下半截（台面、漏币槽、前挡板）沿用核心画的，机身外壳换成玄武岩的颜色。
import * as THREE from 'three';
import { surfaceGeometry, heightGeometry, rockGeometry, hoopGeometry, cliffGeometry, fieldTexture, canvasTexture, valueNoise, merge, bulbs, smooth } from './terrainView.js';
import { createRocks, scatterAlong } from '../scenery/index.js';
import { loadPerfMode } from '../perf.js';

const TAU = Math.PI * 2;
const hash = (a) => {
  a = Math.sin(a * 12.9898 + 4.1) * 43758.5453;
  return a - Math.floor(a);
};

export function volcanoView(ctx) {
  const { scene, sim, cfg, view } = ctx;
  const T = sim.layout.terrain;
  const tc = T.cfg;
  const hw = tc.halfW;
  const g = cfg.geo;
  const fin = cfg.finale || {};
  const vn = valueNoise(17);
  const quality = loadPerfMode(); // 景物跟着画质档走
  const group = new THREE.Group();
  scene.add(group);

  // ---------- 材质 ----------
  // 熔岩沟的贴图：按世界 (x, z) 逐像素画。中线附近是熔岩河（亮），往外是结了壳的玄武岩（暗，带红色裂缝）
  const GX0 = -hw;
  const GX1 = hw;
  const GZ0 = T.zTop - 0.7;
  const GZ1 = T.zF + 0.05;
  const gullyUV = (x, z) => [(x - GX0) / (GX1 - GX0), (z - GZ0) / (GZ1 - GZ0)];
  const crackAt = (x, z) => {
    const n = vn(x * 1.7 + 3, z * 1.7, 4);
    return Math.max(0, 1 - Math.abs(n - 0.5) * 18); // 细的亮线（噪声的等值线）
  };
  const gullyLava = (x, z) => {
    const u = Math.abs(x - T.meander(z));
    const w = 0.75 + 0.35 * vn(z * 0.6, 7.3, 2);
    return 1 - smooth(w * 0.55, w, u);
  };
  const gullyMap = fieldTexture(512, 1024, (u, v) => {
    const x = GX0 + u * (GX1 - GX0);
    const z = GZ0 + v * (GZ1 - GZ0);
    const lava = gullyLava(x, z);
    const n = vn(x * 2.4, z * 2.4, 5);
    const crust = 0.08 + 0.12 * n;
    const crack = crackAt(x, z) * (1 - lava);
    const r = crust * 255 * (1 - lava) + lava * (200 + 55 * n);
    const gg = crust * 230 * (1 - lava) + lava * (70 + 110 * n * n);
    const b = crust * 220 * (1 - lava) + lava * 20;
    return [Math.min(255, r + crack * 120), Math.min(255, gg + crack * 30), b, 255];
  });
  const gullyGlow = fieldTexture(512, 1024, (u, v) => {
    const x = GX0 + u * (GX1 - GX0);
    const z = GZ0 + v * (GZ1 - GZ0);
    const lava = gullyLava(x, z);
    const n = vn(x * 2.4, z * 2.4, 5);
    const crack = crackAt(x, z) * (1 - lava) * 0.8;
    const k = Math.max(lava * (0.55 + 0.45 * n), crack);
    return [255 * k, 120 * k * (0.5 + n), 30 * k, 255];
  });
  const gullyMat = new THREE.MeshStandardMaterial({
    map: gullyMap,
    emissive: 0xffffff,
    emissiveMap: gullyGlow,
    emissiveIntensity: 1.1,
    roughness: 0.82,
    metalness: 0.05,
  });
  // 流动的熔岩光：一张沿 v 重复的条纹贴图。uv 的 v 沿「往下」递减（坡上 v = -0.35 z，崖上的瀑布 v = 0.35 y），
  // 每帧 offset.y 增大 → 条纹往 v 小的方向走 = 往下流
  const flowTex = fieldTexture(
    128,
    256,
    (u, v) => {
      const a = vn(u * 6, v * 10, 3);
      const k = Math.pow(Math.max(0, Math.sin((v * 6 + a * 1.3) * TAU) * 0.5 + 0.5), 6) * (0.5 + a);
      return [255 * k, 150 * k, 40 * k, 255];
    },
    { repeat: true },
  );
  const flowMat = new THREE.MeshBasicMaterial({
    map: flowTex,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
    opacity: 0.9,
    vertexColors: true,
  });

  const rockMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.15, emissive: 0x401000, emissiveIntensity: 0.5 });
  const mountainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0.02 });
  const iron = new THREE.MeshStandardMaterial({ color: 0x3a3534, roughness: 0.45, metalness: 0.85 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xd09a3a, roughness: 0.3, metalness: 1 });
  const glowMat = (c) => new THREE.MeshBasicMaterial({ color: c, toneMapped: false });
  // 玄武岩（基座、烟道、坩埚、石框共用一张贴图）
  const basaltTex = fieldTexture(
    256,
    256,
    (u, v) => {
      const n = vn(u * 9 + 50, v * 9, 4);
      const k = 30 + 40 * n;
      const crack = Math.max(0, 1 - Math.abs(vn(u * 5 + 3, v * 5, 3) - 0.5) * 22);
      return [k + crack * 150, k * 0.85 + crack * 40, k * 0.8, 255];
    },
    { repeat: true },
  );
  const basalt = new THREE.MeshStandardMaterial({ map: basaltTex, color: 0x9a8a84, roughness: 0.85, metalness: 0.1 });
  const lavaBright = glowMat(0xff8a2a);

  // ---------- 熔岩沟（物理地表；断崖那一面另画）----------
  {
    const geo = surfaceGeometry(T, { skipCliff: true });
    const p = geo.attributes.position;
    const uv = geo.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const [u, v] = gullyUV(p.getX(i), p.getZ(i));
      uv.setXY(i, u, 1 - v);
    }
    gullyMap.flipY = true;
    const m = new THREE.Mesh(geo, gullyMat);
    m.receiveShadow = true;
    group.add(m);

    // 流动层：只取熔岩河附近的三角形，沿法线抬高 0.012
    const n = geo.attributes.normal;
    const pos = [];
    const fuv = [];
    for (let i = 0; i < p.count; i += 3) {
      let keep = false;
      for (let k = 0; k < 3; k++) if (gullyLava(p.getX(i + k), p.getZ(i + k)) > 0.05 && n.getY(i + k) > 0.3) keep = true;
      if (!keep) continue;
      for (let k = 0; k < 3; k++) {
        const j = i + k;
        pos.push(p.getX(j) + n.getX(j) * 0.012, p.getY(j) + n.getY(j) * 0.012, p.getZ(j) + n.getZ(j) * 0.012);
        const x = p.getX(j);
        const z = p.getZ(j);
        fuv.push((x - T.meander(z)) / 2.2 + 0.5, -z * 0.35);
      }
    }
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    fg.setAttribute('uv', new THREE.Float32BufferAttribute(fuv, 2));
    const col = [];
    for (let i = 0; i < pos.length; i += 3) {
      const k = gullyLava(pos[i], pos[i + 2]);
      col.push(k, k, k);
    }
    fg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const flow = new THREE.Mesh(fg, flowMat);
    flow.renderOrder = 2;
    group.add(flow);
  }

  // ---------- 断崖：玄武岩柱 + 熔岩瀑布 + 轨道槽 ----------
  const hp = T.hoop;
  const hoopBot = hp.y - (hp.skirt ?? 0) - hp.tube; // 熔岩桶的桶底
  const railY = hoopBot - 0.4; // 轨道槽的中心高度（桶底下面，掉下来的硬币碰不到）
  const railHalf = hp.amp + hp.halfX + 0.6; // 轨道的半长（两头锚进崖两端的岩块）
  const fallX = T.meander(T.zE); // 熔岩河在崖边的位置 = 瀑布
  {
    const colW = 0.46;
    const colOf = (x) => Math.floor((x + hw) / colW);
    const recess = (x, y, t) => {
      const ax = Math.abs(x);
      const edge = smooth(hw, hw - 0.4, ax); // 左右两端回到崖面
      const top = smooth(0, 0.07, t); // 崖顶回到崖边那一行
      const bot = smooth(1, 0.84, t); // 崖脚往外收成碎石坡
      const kf = (x + hw) / colW;
      const k = Math.floor(kf);
      const f = kf - k;
      const ridge = Math.pow(Math.abs(2 * f - 1), 1.3); // 每根柱子正面是一道棱，往两边的柱缝收进去
      let r = 0.04 + 0.12 * hash(k) + 0.15 * ridge;
      // 熔岩桶那一截（桶的后沿埋在崖面里 0.1）：柱子收浅，桶不会悬空
      const band = smooth(hoopBot - 0.3, hoopBot - 0.05, y);
      r = r * (1 - band) + (0.02 + 0.05 * ridge) * band;
      // 轨道槽
      const slot = 1 - smooth(0.13, 0.17, Math.abs(y - railY));
      if (ax < railHalf + 0.2) r = Math.max(r, 0.17 * slot);
      // 熔岩瀑布的槽
      const gr = 1 - smooth(0.3, 0.5, Math.abs(x - fallX));
      r = Math.max(r, 0.26 * gr * smooth(0, 0.12, t));
      return r * top * bot * edge;
    };
    const geo = cliffGeometry(T, {
      recess,
      ny: 30,
      sub: 3,
      color: (x, y, z, ny, nz) => {
        const k = colOf(x);
        const base = 0.2 + 0.1 * hash(k * 3.7);
        // 柱子一节一节的横缝（每根柱子的节距、相位不一样）
        const pitch = 0.42 + 0.25 * hash(k * 1.3);
        const ph = ((y + hash(k * 5.1) * 3) / pitch) % 1;
        const joint = ph < 0.06 ? 0.45 : 1;
        const deep = T.zE - z; // 收进去越深越暗
        const shade = 1 - Math.min(0.5, deep * 1.6);
        const v = base * joint * shade;
        // 瀑布槽里、崖脚被熔岩照红
        const fall = 1 - smooth(0.25, 0.5, Math.abs(x - fallX));
        const yl = T.H(x, T.zE, 'lower');
        const heat = Math.max(fall * 0.9, smooth(yl + 0.8, yl, y) * 0.45);
        return [v + heat * 0.85, v * 0.88 + heat * 0.3, v * 0.82 + heat * 0.05];
      },
    });
    const m = new THREE.Mesh(geo, rockMat);
    m.receiveShadow = true;
    m.castShadow = true;
    group.add(m);
    view._cliffRecess = recess;

    // 熔岩瀑布：贴在槽里往下流（和坡上的熔岩光同一张贴图、同一个材质）
    const pos = [];
    const uvs = [];
    const col = [];
    const nyR = 26;
    const nxR = 6;
    const idx = [];
    for (let j = 0; j <= nyR; j++) {
      const t = j / nyR;
      for (let i = 0; i <= nxR; i++) {
        const x = fallX - 0.34 + (0.68 * i) / nxR;
        const yu = T.H(x, T.zE, 'upper');
        const yl = T.H(x, T.zE, 'lower');
        const y = yu + (yl - yu) * t + 0.02;
        const z = T.zE - Math.max(0, recess(x, y, t) - 0.07) + 0.015;
        pos.push(x, y, z);
        uvs.push((x - fallX) / 0.68 + 0.5, y * 0.35);
        const k = 1 - smooth(0.18, 0.34, Math.abs(x - fallX));
        col.push(k, k, k);
      }
    }
    for (let j = 0; j < nyR; j++) {
      for (let i = 0; i < nxR; i++) {
        const a = j * (nxR + 1) + i;
        const b = a + nxR + 1;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    fg.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    fg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    fg.setIndex(idx);
    // 底下垫一层不透明的亮熔岩（瀑布本身），上面叠流动的光
    const under = new THREE.Mesh(fg, new THREE.MeshBasicMaterial({ color: 0xff5a10, toneMapped: false, vertexColors: true }));
    group.add(under);
    const fall = new THREE.Mesh(fg, flowMat);
    fall.renderOrder = 2;
    fall.position.z = 0.004;
    group.add(fall);
    // 瀑布落到崖脚溅起的光
    const splash = new THREE.PointLight(0xff6a20, 16, 5, 1.6);
    splash.position.set(fallX, T.H(fallX, T.zE, 'lower') + 0.4, T.zE + 0.6);
    group.add(splash);
  }

  // ---------- 圆石 ----------
  {
    const geo = rockGeometry(T.rocks, {
      seed: 5,
      jag: 0.1,
      color: (x, y, z, ny, r) => {
        const k = 0.2 + 0.12 * vn(x * 5, z * 5, 2) + 0.12 * Math.max(0, ny);
        const hot = smooth(r.y + r.r * 0.35, r.y - r.r * 0.1, y); // 贴着地表那一圈烧红
        return [k + hot * 0.8, k * 0.85 + hot * 0.25, k * 0.8];
      },
    });
    if (geo) {
      const m = new THREE.Mesh(geo, rockMat);
      m.castShadow = true;
      m.receiveShadow = true;
      group.add(m);
    }
  }

  // ---------- 大石头（只有画面）：谷壁顶上一溜，断崖两端各一堆（轨道锚在里面），崖脚两边的碎石 ----------
  // 第四期换成景物工具的岩石（scenery/rocks.js）：玄武岩（竖切面 = 柱状节理）夹几块缝里透红光的熔岩石。
  // 这里只排位置（x / z / 原来球的半径 r / 球心 y），山体的高度函数 V 在后面才有，所以真正生成放在山体后面（见 decoRocks）。
  // 有碰撞体的圆石（上面那一节）不换。
  const deco = []; // { x, z, r, yc（球心，不写就贴地）, lava, stack }
  for (const s of [-1, 1]) {
    let z = T.zTop + 0.2;
    let k = 0;
    while (z < T.zF - 0.2) {
      const r = 0.45 + 0.4 * hash(k * 3.1 + s);
      // 断崖那一段让给崖端的岩块
      if (Math.abs(z - T.zE) > 0.6) deco.push({ x: s * (hw + r * 0.75 + 0.05), z, r, lava: k % 4 === 2 });
      z += 0.55 + 0.9 * hash(k * 7.7 + s * 2);
      k++;
    }
    // 崖端的岩块：从崖底一直摞到崖顶，内侧不超过 x = ±(hw - 0.4)（筐和轨道都在里面）
    const yl = T.H(s * hw, T.zE, 'lower');
    const yu = T.H(s * hw, T.zE, 'upper');
    const stack = [
      { dx: 0.55, dy: 0.25, dz: 0.25, r: 0.75 },
      { dx: 0.75, dy: 0.55 * (yu - yl), dz: 0.0, r: 0.7 },
      { dx: 0.65, dy: yu - yl - 0.1, dz: -0.15, r: 0.6 },
      { dx: 1.25, dy: 0.5, dz: 0.55, r: 0.55 },
    ];
    for (const b of stack) deco.push({ x: s * (hw + b.dx), yc: yl + b.dy, z: T.zE + b.dz, r: b.r, stack: true });
    // 崖脚的碎石（只在两边，中间是硬币落下来的地方）
    for (let i = 0; i < 4; i++) {
      const x = s * (hw - 0.55 - i * 0.22);
      const zz = T.zE + 0.12 + 0.12 * hash(i * 9 + s);
      deco.push({ x, z: zz, yc: T.H(x, zz, 'lower') - 0.05, r: 0.14 + 0.06 * hash(i * 4 + s), talus: true });
    }
  }

  // ---------- 山体（只有画面）----------
  const LAVA_Y = T.H(T.meander(T.zTop), T.zTop) - 0.12; // 火山口里熔岩的液面：和缺口齐平，正好往外溢
  const CR = { x: 0.25, z: T.zTop - 2.5, r: 2.5, top: LAVA_Y + 1.9 }; // 火山口（前沿正好到坡顶）
  const shoulder = (x, z, cx, cz, sx, sz, h) => h * Math.exp(-(((x - cx) / sx) ** 2) / 2 - (((z - cz) / sz) ** 2) / 2);
  const cone = (x, z) => {
    const dx = x - CR.x;
    const dz = z - CR.z;
    // 椭圆的距离：往左（宽肩）、往右、往后缓，往前（对着玩家、熔岩沟那一面）陡
    const r = Math.hypot(dx * (dx < 0 ? 0.42 : 0.52), dz * (dz > 0 ? 0.98 : 0.66));
    let y;
    if (r < CR.r) y = LAVA_Y - 0.8 + (CR.top - LAVA_Y + 0.8) * Math.pow(r / CR.r, 2.2);
    else y = CR.top - 1.3 * (r - CR.r) + 0.03 * (r - CR.r) ** 2;
    // 左肩（显示器在这里）、右边的矮山嘴（金库架在上面）
    y += shoulder(x, z, -7.6, -6.4, 2.3, 2.8, 3.4);
    y += shoulder(x, z, 7.8, -8.2, 1.6, 1.8, 2.2);
    // 岩脊起伏（离火山口越远越大）
    const ridge = 1 - Math.abs(vn(x * 0.32 + 9, z * 0.32, 3) - 0.5) * 2;
    y += (ridge * 1.1 - 0.4) * smooth(CR.r, CR.r + 3, r);
    y += (vn(x * 1.3, z * 1.3, 3) - 0.5) * 0.5;
    // 两边和后面收到地面
    const edge = 9 + 1.6 * vn(z * 0.25 + 40, x > 0 ? 3 : 9, 2);
    y -= 0.35 * Math.max(0, Math.abs(x) - edge) ** 2 + 0.4 * Math.max(0, -z - 15) ** 2;
    return y;
  };
  // 屏幕：嵌在左肩前面的一块黑曜石碑里
  const scr = cfg.look.screen;
  // 屏幕在世界里的范围（view.js 按钉板那块屏的排版建、再缩放 scale）
  const scrBox = scr && (() => {
    const k = scr.scale ?? 0.5;
    const top = (scr.top ?? g.topY) - g.basket.y;
    const bot = g.kicker.topY - 0.05 - g.basket.y;
    return { w: 8 * k, y0: scr.y + bot * k, y1: scr.y + top * k };
  })();
  // 熔岩沟里的一点算上坡还是下坡：断崖那一行（z = zE）算下坡，网格在 zE 前后各有一行（zRows），崖顶 / 崖底都对得上
  const partAt = (z) => (z < T.zE - 1e-4 ? 'upper' : 'lower');
  const V = (x, z) => {
    const ax = Math.abs(x);
    let y;
    if (z >= T.zTop && z <= T.zF && ax <= hw + 1e-6) {
      // 熔岩沟：物理地表画在上面，这里压低藏起来（只在边上那一列和地表重合）
      // 断崖后面 0.6 以内按下坡算：藏起来的这层台阶退到崖面凹进去最深的地方后面，不挡住崖面
      y = ax >= hw - 1e-6 ? T.H(x, z, partAt(z)) : T.H(x, z, z > T.zE - 0.6 ? 'lower' : 'upper') - 0.45;
    } else if (z >= T.zTop - 0.02 && z <= T.zF && ax > hw) {
      // 肩部：从谷壁顶接出去，不低于谷壁顶往外缓缓落下
      const d = ax - hw;
      // 谷壁顶的高度在断崖处是一个台阶；往外走越远，这个台阶在 z 上抹得越开（肩部是一道斜坡，不是一刀切的竖缝）
      const ex = Math.sign(x) * hw;
      const w = Math.min(1.4, d * 1.6);
      const he = Math.abs(z - T.zE) < w ? T.H(ex, T.zE - w, "upper") + (T.H(ex, T.zE + w, "lower") - T.H(ex, T.zE - w, "upper")) * smooth(T.zE - w, T.zE + w, z) : T.H(ex, z, partAt(z));
      y = Math.max(Math.min(cone(x, z), he + 2.4 * d), he - 0.8 * d * d);
    } else if (z < T.zTop && z > T.zTop - 0.9 && ax <= hw + 0.6) {
      // 坡顶后面紧挨着的一条：火山口的缺口（不能高过坡顶，否则挡住出币口）
      const crest = T.H(Math.max(-hw, Math.min(hw, x)), T.zTop) - 0.05;
      y = Math.min(cone(x, z), crest + 2.2 * Math.max(0, ax - hw));
    } else {
      y = cone(x, z);
    }
    if (z > T.zF + 1e-4) {
      // 推币机前面：机身（两侧墙到 ±(halfW + sideT)）那一块不画；两边的山脚往前包过来，越往前越低
      if (ax < g.halfW + g.sideT + 0.02) return null;
      y = Math.min(y, cone(x, T.zF) - 2.6 * (z - T.zF));
      if (ax < 7.3) y = Math.min(y, g.sideH + 0.4 + (ax - 5.6) * 1.2);
    }
    // 显示器前面挖出一块平台（不挡屏幕）：离屏幕越远越低
    if (scrBox) {
      const ex = Math.max(0, Math.abs(x - scr.x) - scrBox.w / 2 - 0.4);
      if (z > scr.z - 0.9 && z < scr.z + 4) y = Math.min(y, scrBox.y0 - 0.25 - Math.max(0, z - scr.z) * 0.5 + ex * 2.2);
    }
    if (y < -3.6) return -3.6;
    return y;
  };
  {
    const box = { x0: -14, x1: 13, z0: -18, z1: 2 };
    const nx = Math.round((box.x1 - box.x0) / 0.2);
    const nz = Math.round((box.z1 - box.z0) / 0.2);
    const geo = heightGeometry(V, box, {
      nx,
      nz,
      // 断崖前后、山脚出口这几处高度突变，必须正好有一行网格
      zRows: [T.zE - 0.6, T.zE - 0.002, T.zE, T.zF, T.zF + 0.002],
      color: (x, y, z, ny) => {
        const n = vn(x * 0.9, z * 0.9, 4);
        const k = 0.07 + 0.09 * n + 0.04 * ny;
        // 越靠近火山口越红（被熔岩照着）；陡的地方偏棕
        const heat = smooth(5.5, 0, Math.hypot(x - CR.x, z - CR.z) - CR.r) * 0.5;
        const steep = 1 - ny;
        return [k + heat * 0.35 + steep * 0.04, k * 0.86 + heat * 0.06, k * 0.8];
      },
    });
    // 发光的熔岩裂缝：按世界坐标画一张贴图当 emissiveMap
    const B = box;
    const glow = fieldTexture(1024, 768, (u, v) => {
      const x = B.x0 + u * (B.x1 - B.x0);
      const z = B.z0 + v * (B.z1 - B.z0);
      const n = vn(x * 0.55 + 31, z * 0.55, 4);
      const line = Math.max(0, 1 - Math.abs(n - 0.5) * 26);
      const near = smooth(9, 2, Math.hypot(x - CR.x, z - CR.z));
      const k = line * (0.35 + 0.65 * near);
      return [255 * k, 90 * k, 10 * k, 255];
    });
    const uv = geo.attributes.uv;
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) - B.x0) / (B.x1 - B.x0), 1 - (p.getZ(i) - B.z0) / (B.z1 - B.z0));
    mountainMat.emissive = new THREE.Color(0xffffff);
    mountainMat.emissiveMap = glow;
    mountainMat.emissiveIntensity = 1.0;
    const m = new THREE.Mesh(geo, mountainMat);
    m.receiveShadow = true;
    m.castShadow = true;
    group.add(m);
  }
  // 山脚出口两边：山体在 z = zF 处断开（前面是推币机的侧墙），断口用一面岩壁封上，从侧墙顶一直到山体表面；
  // 侧墙外面那一条（halfW + sideT 以外）一直封到地面。否则从斜上方能透过断口看到山体背面 / 后面的海
  {
    const parts = [];
    for (const s of [-1, 1]) {
      const pos = [];
      const xs = [];
      for (let x = hw; x <= g.halfW + g.sideT + 0.6; x += 0.1) xs.push(x);
      for (let i = 0; i < xs.length - 1; i++) {
        const quad = [xs[i], xs[i + 1]].map((ax) => {
          const top = V(s * ax, T.zF) ?? 0;
          const bot = ax < g.halfW + g.sideT ? g.sideH - 0.05 : -3.6;
          return [s * ax, top, bot];
        });
        const z = T.zF + 0.001;
        const [a, b] = quad;
        // 法线朝 +z
        if (s > 0) pos.push(a[0], a[1], z, a[0], a[2], z, b[0], b[1], z, b[0], b[1], z, a[0], a[2], z, b[0], b[2], z);
        else pos.push(b[0], b[1], z, b[0], b[2], z, a[0], a[1], z, a[0], a[1], z, b[0], b[2], z, a[0], a[2], z);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      geo.computeVertexNormals();
      parts.push(geo);
    }
    const cap = new THREE.Mesh(merge(parts), basalt);
    cap.receiveShadow = true;
    group.add(cap);
  }

  // ---------- 火山口的熔岩池 ----------
  const lavaPoolTex = fieldTexture(
    256,
    256,
    (u, v) => {
      const n = vn(u * 7, v * 7, 5);
      const c = Math.max(0, 1 - Math.abs(vn(u * 4 + 9, v * 4, 3) - 0.5) * 7);
      const k = 0.55 + 0.45 * n;
      return [255 * Math.min(1, k + 0.2), 120 * k * k + 60 * c, 25 * k + 30 * c, 255];
    },
    { repeat: true },
  );
  const poolMat = new THREE.MeshBasicMaterial({ map: lavaPoolTex, toneMapped: false, color: 0xffffff });
  {
    const disc = new THREE.Mesh(new THREE.CircleGeometry(1, 48), poolMat);
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(CR.x, LAVA_Y, CR.z - 0.2);
    disc.scale.set(1.5 / 0.47, 1.5 / 0.82, 1); // 盖住火山口里低于液面的那一圈（多出来的埋在火山口壁里）
    group.add(disc);
    const light = new THREE.PointLight(0xff6a20, 60, 14, 1.6);
    light.position.set(CR.x, LAVA_Y + 1.6, CR.z + 0.6);
    group.add(light);
    view._volcanoLight = light;
  }

  // ---------- 出币口：火山口前沿一根铁轨上挂着的熔岩坩埚 ----------
  // 坩埚口朝前上方倾斜（前沿压低，硬币从熔岩里冒出来、越过前沿落到坡顶）；里面看得见坩埚的内壁和一池熔岩，不是空的
  const vt = T.vent;
  const crucible = new THREE.Group();
  const cruRail = { y: vt.y + 0.95, z: vt.z - 0.72, half: vt.amp + 1.0 };
  {
    const tilt = 0.4; // 往前倾（弧度）
    const body = new THREE.Group();
    body.position.set(0, vt.y - 0.1, vt.z - 0.12);
    body.rotation.x = tilt;
    crucible.add(body);
    // 外壁 → 口沿 → 内壁（一条轮廓线旋转出来，双面）
    const prof = [
      [0.0, -0.62],
      [0.3, -0.62],
      [0.42, -0.52],
      [0.5, -0.3],
      [0.53, -0.05],
      [0.54, 0.02],
      [0.49, 0.04],
      [0.45, 0.0],
      [0.43, -0.2],
      [0.36, -0.4],
      [0.0, -0.45],
    ].map(([r, y]) => new THREE.Vector2(r, y));
    const shell = new THREE.Mesh(new THREE.LatheGeometry(prof, 28), new THREE.MeshStandardMaterial({ map: basaltTex, color: 0x6a5a54, roughness: 0.55, metalness: 0.5, side: THREE.DoubleSide, emissive: 0x3a0c00, emissiveIntensity: 0.6 }));
    shell.castShadow = true;
    body.add(shell);
    // 口沿一圈烧红的铁箍
    const lip = new THREE.Mesh(new THREE.TorusGeometry(0.515, 0.04, 8, 32), lavaBright);
    lip.rotation.x = Math.PI / 2;
    lip.position.y = 0.025;
    body.add(lip);
    // 坩埚里的熔岩（比口沿低 0.1，看得见一圈内壁）
    const melt = new THREE.Mesh(new THREE.CircleGeometry(0.44, 28), new THREE.MeshBasicMaterial({ map: lavaPoolTex, toneMapped: false, color: 0xffe0a0 }));
    melt.rotation.x = -Math.PI / 2;
    melt.position.y = -0.1;
    body.add(melt);
    // 两边的耳朵 + 吊架：挂到后面的铁轨上
    const yokeParts = [];
    for (const s of [-1, 1]) {
      const ear = new THREE.BoxGeometry(0.12, 0.16, 0.16);
      ear.translate(s * 0.56, -0.12, 0);
      yokeParts.push(ear);
    }
    body.add(new THREE.Mesh(merge(yokeParts), iron));
    // 吊架（世界里的方向，不跟着坩埚倾斜）：两根斜杆从坩埚两耳到轨道上的滑车
    const ear = (s) => new THREE.Vector3(s * 0.56, -0.12, 0).applyEuler(body.rotation).add(body.position);
    const ironParts = [];
    const m4 = new THREE.Matrix4();
    const qq = new THREE.Quaternion();
    for (const s of [-1, 1]) {
      const a = ear(s);
      const b = new THREE.Vector3(s * 0.32, cruRail.y - 0.06, cruRail.z);
      const len = a.distanceTo(b);
      qq.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
      ironParts.push(new THREE.BoxGeometry(0.07, len, 0.07).applyMatrix4(m4.compose(a.clone().add(b).multiplyScalar(0.5), qq, new THREE.Vector3(1, 1, 1))));
    }
    ironParts.push(new THREE.BoxGeometry(0.8, 0.14, 0.16).translate(0, cruRail.y - 0.04, cruRail.z));
    crucible.add(new THREE.Mesh(merge(ironParts), iron)); // 吊杆 + 滑车合成一个网格
    const wheels = [];
    for (const s of [-1, 1]) wheels.push(new THREE.CylinderGeometry(0.09, 0.09, 0.05, 14).rotateX(Math.PI / 2).translate(s * 0.28, cruRail.y + 0.08, cruRail.z + 0.1));
    crucible.add(new THREE.Mesh(merge(wheels), brass));
    const glow = new THREE.PointLight(0xff7a20, 6, 3, 1.6);
    glow.position.set(0, vt.y + 0.5, vt.z + 0.2);
    crucible.add(glow);
    group.add(crucible);
    crucible.userData = { lip, melt };
    // 铁轨：横跨火山口前沿，两头立着玄武岩柱
    const parts = [];
    const bar = new THREE.BoxGeometry(2 * cruRail.half, 0.09, 0.1);
    bar.translate(vt.x0, cruRail.y, cruRail.z);
    parts.push(bar);
    group.add(new THREE.Mesh(merge(parts), iron));
    const posts = [];
    for (const s of [-1, 1]) {
      const x = vt.x0 + s * cruRail.half;
      const y0 = Math.min(V(x, cruRail.z) ?? cruRail.y - 2, cruRail.y - 1) - 0.6;
      const h = cruRail.y + 0.25 - y0;
      const p = new THREE.CylinderGeometry(0.2, 0.26, h, 6);
      p.translate(x, y0 + h / 2, cruRail.z);
      posts.push(p);
    }
    const pm = new THREE.Mesh(merge(posts), basalt);
    pm.castShadow = true;
    group.add(pm);
  }

  // ---------- 熔岩桶：滑车在崖面轨道槽里的铁轨上走 ----------
  const bucket = new THREE.Group();
  const bucketHot = glowMat(0xff7a1a);
  {
    const railZ = T.zE - 0.09;
    const parts = [];
    const bar = new THREE.BoxGeometry(2 * railHalf, 0.08, 0.08);
    bar.translate(hp.x0, railY, railZ);
    parts.push(bar);
    // 托架：铆在槽底
    for (let k = -4; k <= 4; k++) {
      const b = new THREE.BoxGeometry(0.1, 0.2, 0.1);
      b.translate(hp.x0 + (k * railHalf) / 4.5, railY - 0.06, T.zE - 0.13);
      parts.push(b);
    }
    const rail = new THREE.Mesh(merge(parts), iron);
    rail.castShadow = true;
    group.add(rail);
    // 轨道两头的限位块（发光）
    group.add(new THREE.Mesh(merge([-1, 1].map((s) => new THREE.BoxGeometry(0.14, 0.2, 0.12).translate(hp.x0 + s * (railHalf - 0.25), railY, railZ + 0.02))), glowMat(0xffb040)));

    // 熔岩桶：圈口（和碰撞的圈管同一条中心线）+ 桶壁
    const [rim, skirt] = hoopGeometry(hp, { skirt: hp.skirt });
    const rimMesh = new THREE.Mesh(rim, bucketHot);
    const wall = new THREE.Mesh(skirt, new THREE.MeshStandardMaterial({ color: 0x2b2624, roughness: 0.5, metalness: 0.8, side: THREE.DoubleSide, emissive: 0x501000, emissiveIntensity: 0.5 }));
    wall.castShadow = true;
    bucket.add(rimMesh, wall);
    // 滑车：轨道上一个小车，两根托臂从桶的后沿底下伸下来接到车上
    const local = (y, z) => [y - hp.y, z - hp.z];
    const [ty, tz] = local(railY, railZ);
    const car = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.16, 0.12), iron);
    car.position.set(0, ty + 0.11, tz);
    bucket.add(car);
    for (const s of [-1, 1]) {
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.05, 12), brass);
      wheel.rotation.x = Math.PI / 2;
      wheel.position.set(s * 0.3, ty + 0.06, tz + 0.07);
      bucket.add(wheel);
      const armH = -hp.skirt - (ty + 0.11);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.07, armH, 0.07), iron);
      arm.position.set(s * (hp.halfX - 0.14), ty + 0.11 + armH / 2, -hp.halfZ + 0.05);
      bucket.add(arm);
    }
    // 桶身前面的小灯（进筐时闪）
    const lamps = [];
    for (let k = -2; k <= 2; k++) {
      const l = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 6), glowMat(0xffe080));
      l.position.set(k * 0.18, -hp.skirt * 0.5, hp.halfZ + hp.tube - 0.01);
      bucket.add(l);
      lamps.push(l);
    }
    bucket.userData = { rimMesh, lamps };
    bucket.position.set(T.hoop.xAt(sim.time), hp.y, hp.z);
    group.add(bucket);
  }

  // ---------- 追逐灯：崖边一串、山脚出口一串 ----------
  const bulbPts = [];
  for (let i = 0; i <= 26; i++) {
    const x = -hw + 0.3 + (i / 26) * (2 * hw - 0.6);
    bulbPts.push(new THREE.Vector3(x, T.H(x, T.zE, 'upper') + 0.06, T.zE + 0.04));
  }
  for (let i = 0; i <= 24; i++) {
    const x = -hw + 0.4 + (i / 24) * (2 * hw - 0.8);
    bulbPts.push(new THREE.Vector3(x, Math.min(T.H(x, T.zF, 'lower'), T.yF + 3) - T.lipH * 0.5, T.zF + 0.03));
  }
  const chase = bulbs(bulbPts, { r: 0.06 });
  group.add(chase.group);

  // ---------- 招牌：右肩岩壁上的霓虹字 ----------
  {
    const tex = canvasTexture(1024, 256, (c, w, h) => {
      c.clearRect(0, 0, w, h);
      c.font = '900 150px "Arial Black", "Helvetica Neue", sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.shadowColor = '#ff5a10';
      c.shadowBlur = 30;
      c.lineWidth = 10;
      c.strokeStyle = '#ff7a20';
      c.strokeText('VOLCANO', w / 2, h / 2 + 6);
      c.shadowBlur = 12;
      c.fillStyle = '#fff1c0';
      c.fillText('VOLCANO', w / 2, h / 2 + 6);
    });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 1.15), new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false, depthWrite: false }));
    const sp = cfg.look.sign;
    sign.position.set(sp.x, sp.y, sp.z);
    sign.rotation.set(sp.rx || 0, sp.ry || 0, sp.rz || 0, 'YXZ');
    group.add(sign);
  }

  // ---------- 显示器的石碑：玄武岩碑身 + 一圈凿出来的石框，框缝里透熔岩光 ----------
  if (scr) {
    const s = scr.scale ?? 0.5;
    const w = 8 * s + 0.5;
    const top = (scr.top ?? g.topY) - g.basket.y;
    const bot = g.kicker.topY - 0.05 - g.basket.y;
    const h = (top - bot) * s + 0.5;
    const cy = ((top + bot) / 2) * s;
    const slab = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(w + 0.2, h + 0.3, 0.7), basalt);
    body.position.set(0, cy + 0.05, -0.37);
    body.castShadow = true;
    slab.add(body);
    // 石框：四条粗石条（上面一条带个三角楣），比屏幕凸出一点
    const frame = [];
    const fw = 0.28;
    for (const [ex, ey, ew, eh] of [
      [0, cy + h / 2 - fw / 2 + 0.05, w + 0.2, fw],
      [0, cy - h / 2 + fw / 2 - 0.05, w + 0.2, fw],
      [-w / 2 + fw / 2 - 0.05, cy, fw, h],
      [w / 2 - fw / 2 + 0.05, cy, fw, h],
    ]) {
      const e = new THREE.BoxGeometry(ew, eh, 0.18);
      e.translate(ex, ey, 0.04);
      frame.push(e);
    }
    const ped = new THREE.CylinderGeometry(0.01, (w + 0.4) / 2, 0.6, 3, 1);
    ped.rotateZ(0);
    ped.scale(1, 1, 0.4);
    ped.rotateY(Math.PI / 6 + Math.PI / 2);
    ped.translate(0, cy + h / 2 + 0.33, -0.05);
    frame.push(ped);
    slab.add(new THREE.Mesh(merge(frame), basalt));
    // 框缝里一道细熔岩光
    const seam = [];
    for (const [ex, ey, ew, eh] of [
      [0, cy + h / 2 - fw - 0.0, w - 2 * fw + 0.1, 0.035],
      [0, cy - h / 2 + fw + 0.0, w - 2 * fw + 0.1, 0.035],
      [-w / 2 + fw, cy, 0.035, h - 2 * fw + 0.1],
      [w / 2 - fw, cy, 0.035, h - 2 * fw + 0.1],
    ]) {
      const e = new THREE.BoxGeometry(ew, eh, 0.05);
      e.translate(ex, ey, 0.02);
      seam.push(e);
    }
    slab.add(new THREE.Mesh(merge(seam), lavaBright));
    slab.position.copy(view.screen.group.position);
    slab.rotation.copy(view.screen.group.rotation);
    group.add(slab);
  }

  // ---------- 金库的玄武岩基座、进料烟道、出币的熔岩槽（金库本身由核心画，见 common/vaultView.js）----------
  const vgeo = sim.vault && sim.vault.geo;
  if (vgeo) {
    const t = vgeo.wallT;
    const baseW = vgeo.w + 2 * t + 0.16;
    const baseD = vgeo.d + 2 * t + 0.16;
    const by0 = vgeo.gateY - 0.45; // 金库底座的下沿
    const PW = baseW + 0.4;
    const PD = baseD + 0.4;
    let ground = Infinity;
    for (let i = 0; i <= 6; i++) for (let j = 0; j <= 4; j++) ground = Math.min(ground, V(vgeo.x - PW / 2 + (PW * i) / 6, vgeo.z - PD / 2 + (PD * j) / 4) ?? ground);
    const y0 = ground - 0.6;
    const plinth = new THREE.BoxGeometry(PW, by0 - y0, PD);
    plinth.translate(vgeo.x, (by0 + y0) / 2, vgeo.z);
    const pm = new THREE.Mesh(plinth, basalt);
    pm.castShadow = true;
    pm.receiveShadow = true;
    group.add(pm);
    // 基座顶上一圈熔岩缝
    const seam = new THREE.BoxGeometry(PW + 0.02, 0.05, PD + 0.02);
    seam.translate(vgeo.x, by0 - 0.12, vgeo.z);
    group.add(new THREE.Mesh(seam, lavaBright));
    // 基座脚下的乱石（和谷壁顶的大石头一起生成，见 decoRocks）
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * TAU + hash(k) * 0.4;
      const x = vgeo.x + Math.cos(a) * (PW / 2 + 0.1);
      const z = vgeo.z + Math.sin(a) * (PD / 2 + 0.1);
      deco.push({ x, z, r: 0.35 + 0.25 * hash(k * 3), lava: k === 4 });
    }

    // 进料烟道：漏掉的币（看不见地）从山里顺着金库背后这根石砌烟道上去，拐到柜顶，从烟道口掉进进料口。
    // 烟道沿提升管的路径（lift.riser）画，所以硬币出现的地方正好在烟道口
    if (fin.lift && fin.lift.hidden) {
      const R = sim.vault.riserPts.filter((p) => p.y > by0 - 0.5);
      const curve = new THREE.CatmullRomCurve3(R.map((p) => new THREE.Vector3(p.x, p.y, p.z)), false, 'centripetal');
      const fm = new THREE.Mesh(new THREE.TubeGeometry(curve, 48, 0.34, 6, false), new THREE.MeshStandardMaterial({ map: basaltTex, color: 0x9a8a84, roughness: 0.85, metalness: 0.1, side: THREE.DoubleSide }));
      fm.castShadow = true;
      group.add(fm);
      // 口里一圈红光（看进去是有东西的）+ 烧红的口沿
      const end = curve.getPointAt(1);
      const tg = curve.getTangentAt(1);
      const glowIn = new THREE.Mesh(new THREE.CircleGeometry(0.3, 6), new THREE.MeshBasicMaterial({ color: 0xff6a1a, toneMapped: false, side: THREE.DoubleSide }));
      glowIn.position.copy(end).addScaledVector(tg, -0.35);
      glowIn.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), tg);
      group.add(glowIn);
      const lipR = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.05, 6, 6), lavaBright);
      lipR.position.copy(end);
      lipR.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), tg);
      group.add(lipR);
      // 几道铁箍
      const bands = [];
      for (let u = 0.08; u < 0.8; u += 0.11) {
        const b = new THREE.TorusGeometry(0.37, 0.05, 6, 6);
        b.lookAt(curve.getTangentAt(u));
        const p = curve.getPointAt(u);
        b.translate(p.x, p.y, p.z);
        bands.push(b);
      }
      group.add(new THREE.Mesh(merge(bands), iron));
    }

    // 出币的熔岩槽：从基座侧面的口子出来，沿出币路径落到坡顶（硬币在槽里看得见，管子不画：pour.tube = false）
    if (fin.pour && fin.pour.tube === false && !fin.pour.hidden) {
      const P = sim.vault.pourPts.filter((p) => Math.abs(p.x - vgeo.x) > PW / 2 - 0.1 || Math.abs(p.z - vgeo.z) > PD / 2 - 0.1);
      const floor = [];
      const walls = [];
      const glows = [];
      const up = new THREE.Vector3(0, 1, 0);
      for (let i = 0; i < P.length - 1; i++) {
        const a = new THREE.Vector3(P[i].x, P[i].y, P[i].z);
        const b = new THREE.Vector3(P[i + 1].x, P[i + 1].y, P[i + 1].z);
        const d = b.clone().sub(a);
        const len = d.length() + 0.06;
        const mid = a.clone().add(b).multiplyScalar(0.5);
        const fwd = d.clone().normalize();
        const side = new THREE.Vector3().crossVectors(fwd, up).normalize();
        const n = new THREE.Vector3().crossVectors(side, fwd).normalize();
        const basis = new THREE.Matrix4().makeBasis(side, n, fwd);
        const put = (geo, ox, oy) => {
          geo.applyMatrix4(basis);
          geo.translate(mid.x + side.x * ox + n.x * oy, mid.y + side.y * ox + n.y * oy, mid.z + side.z * ox + n.z * oy);
          return geo;
        };
        floor.push(put(new THREE.BoxGeometry(0.78, 0.14, len), 0, -0.49));
        for (const s of [-1, 1]) walls.push(put(new THREE.BoxGeometry(0.12, 0.62, len), s * 0.33, -0.17));
        glows.push(put(new THREE.BoxGeometry(0.4, 0.02, len), 0, -0.41));
      }
      const tm = new THREE.Mesh(merge([...floor, ...walls]), basalt);
      tm.castShadow = true;
      group.add(tm);
      group.add(new THREE.Mesh(merge(glows), lavaBright));
      // 基座上出币的口子：一块发红光的方洞
      const q = P[0];
      const hole = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.7), new THREE.MeshBasicMaterial({ color: 0x3a0800, toneMapped: false }));
      hole.rotation.y = -Math.PI / 2;
      hole.position.set(vgeo.x - PW / 2 - 0.005, q.y - 0.12, q.z);
      group.add(hole);
      // 槽底下的一根石墩（悬空的东西要有支撑）
      const mid = P[Math.floor(P.length / 2)];
      const gy = V(mid.x, mid.z) ?? mid.y - 2;
      if (mid.y - 0.6 > gy) {
        const pier = new THREE.CylinderGeometry(0.22, 0.3, mid.y - 0.5 - gy + 0.4, 6);
        pier.translate(mid.x, (mid.y - 0.5 + gy - 0.4) / 2, mid.z);
        group.add(new THREE.Mesh(pier, basalt));
      }
    }
  }

  // ---------- 装饰石头生成（第四期，scenery/rocks.js）----------
  // 贴地的：根埋进地面 0.3 个块；崖端摞起来的那几块按原来的球心放（底在球心下面 0.55r，顶和原来的球顶差不多高，
  // 往里不超过原来的球：轨道两头照旧锚在里面）
  const decoRocks = [];
  {
    const toItem = (d) => {
      const size = d.r * (d.stack || d.talus ? 1.0 : 1.2); // 贴地的埋得深，个头放大一点，露出来的体量和原来的球差不多
      const it = { x: d.x, z: d.z, size, rot: hash(d.x * 7.1 + d.z * 3.3) * TAU };
      if (d.stack) it.y = d.yc - 0.55 * d.r;
      else if (d.talus) it.y = d.yc - 0.6 * d.r;
      else it.sink = 0.42; // 坡上：埋得深一点，低的那一侧也不悬空
      return it;
    };
    const ground = (x, z) => V(x, z) ?? T.H(Math.max(-hw, Math.min(hw, x)), z);
    // 谷壁顶外侧再撒一串小碎石（只在山上，离熔岩沟远一点）
    const pebbles = [];
    for (const s of [-1, 1]) {
      const line = [];
      for (let z = T.zTop + 0.4; z < T.zF - 0.4; z += 0.5) if (Math.abs(z - T.zE) > 0.9) line.push([s * (hw + 1.9), z]);
      if (line.length > 1) pebbles.push(...scatterAlong(line, { count: 12, spread: 0.5, size: [0.14, 0.4], seed: s > 0 ? 5 : 8 }).map((p) => ({ ...p, sink: 0.5 })));
    }
    const basalt = createRocks({ items: [...deco.filter((d) => !d.lava).map(toItem), ...pebbles], ground, kind: 'basalt', seed: 9, quality });
    const lava = createRocks({ items: deco.filter((d) => d.lava).map(toItem), ground, kind: 'lava', seed: 4, quality });
    for (const r of [basalt, lava]) {
      r.mesh.receiveShadow = true;
      group.add(r.mesh);
      decoRocks.push(r);
    }
  }

  // ---------- 飘台的玄武岩柱台（飘台本身由核心画，悬在柱顶的熔岩池上方）----------
  if (fin.deck) {
    const d = fin.deck;
    const topY = d.y - 0.45;
    const cols = [];
    const gy = V(d.x, d.z) ?? topY - 3;
    for (let k = 0; k < 7; k++) {
      const a = (k / 6) * TAU;
      const r = k === 6 ? 0 : 0.62;
      const x = d.x + Math.cos(a) * r;
      const z = d.z + Math.sin(a) * r;
      const h = topY - gy + 0.6 - (k === 6 ? 0 : 0.12 + 0.25 * hash(k * 2.3));
      const c = new THREE.CylinderGeometry(0.36, 0.38, h, 6);
      c.translate(x, gy - 0.6 + h / 2, z);
      cols.push(c);
    }
    const cm = new THREE.Mesh(merge(cols), basalt);
    cm.castShadow = true;
    cm.receiveShadow = true;
    group.add(cm);
    const pool = new THREE.Mesh(new THREE.CircleGeometry(0.42, 6), new THREE.MeshBasicMaterial({ map: lavaPoolTex, toneMapped: false }));
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(d.x, topY + 0.005, d.z);
    group.add(pool);
  }

  // ---------- 背景：暗红夜空 ----------
  {
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(160, 32, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        uniforms: {},
        vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader:
          'varying vec3 vP; void main(){ float h = vP.y; vec3 top = vec3(0.03,0.02,0.07); vec3 hor = vec3(0.38,0.08,0.05); vec3 c = mix(hor, top, smoothstep(-0.05, 0.45, h)); gl_FragColor = vec4(c,1.0); }',
      }),
    );
    sky.renderOrder = -100;
    scene.add(sky);
    // 地面：一大片暗色的熔岩原
    scene.fog = new THREE.Fog(0x1a0704, 70, 170);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(150, 48), new THREE.MeshStandardMaterial({ color: 0x0c0605, roughness: 1, metalness: 0 }));
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -3.62;
    // 第四期：远处的大地面不接收阴影（影子落不到这么远，省得整片地面每个像素都去采阴影图）
    ground.receiveShadow = false;
    scene.add(ground);
  }

  // ---------- 推币机下半截换皮：机身外壳换成玄武岩 ----------
  {
    const M = view.mats;
    for (const k of ['wall', 'shell', 'dark']) {
      M[k].color.set(k === 'dark' ? 0x5a4c48 : 0x8a7a74);
      M[k].map = basaltTex;
      M[k].roughness = 0.85;
      M[k].metalness = 0.1;
      M[k].needsUpdate = true;
    }
  }

  // 从左后上方斜照过来的一盏橙色侧光：让坡面、石头有明暗（正面的主光把山照得太平）
  {
    const side = new THREE.DirectionalLight(0xff8a50, 1.6);
    side.position.set(-14, 16, -6);
    side.target.position.set(0, 6, -6);
    scene.add(side, side.target);
    const side2 = new THREE.DirectionalLight(0x6a7cff, 0.7);
    side2.position.set(16, 10, -2);
    side2.target.position.set(0, 6, -6);
    scene.add(side2, side2.target);
  }

  // 阴影范围盖住整座山
  {
    const sc = view.keyLight.shadow.camera;
    sc.left = -15;
    sc.right = 15;
    sc.top = 16;
    sc.bottom = -12;
    sc.far = 70;
    sc.updateProjectionMatrix();
  }

  // ---------- 取景点 ----------
  const framePoints = [
    new THREE.Vector3(CR.x, CR.top + 0.4, CR.z),
    new THREE.Vector3(-9.8, 4, -5),
    new THREE.Vector3(9.8, 4, -5),
  ];
  if (scr) {
    const s = scr.scale ?? 0.5;
    framePoints.push(new THREE.Vector3(scr.x - 4 * s - 0.3, scr.y + 3.8 * s, scr.z), new THREE.Vector3(scr.x + 4 * s + 0.3, scr.y - 2.8 * s, scr.z));
  }

  // ---------- 每帧 ----------
  let flash = 0;
  const C1 = new THREE.Color(0xffd27a);
  const C2 = new THREE.Color(0xff4a20);
  const tmp = new THREE.Color();
  return {
    framePoints,
    spotFocus: () => [view.screen.group],
    onEvent(e) {
      if (e.type === 'drop') {
        const p = sim.ext.ventPos();
        view.burst(p.x, p.y + 0.1, p.z, e.who === 'player' ? 6 : 4, 0xff8a30, 2.6);
      } else if (e.type === 'basket') {
        flash = 1;
        view.burst(e.x, e.y + 0.3, e.z, 26, 0xff9a3c, 5);
      }
    },
    update(dt, rules) {
      const t = view.time;
      const sb = rules ? rules.superBlend : 0;
      // 熔岩往下流（offset 增大 = 条纹往「下」走，见 flowTex 的注释）、脉动
      flowTex.offset.y = (flowTex.offset.y + dt * 0.55) % 1;
      for (const r of decoRocks) r.update(t); // 熔岩石的缝会呼吸
      lavaPoolTex.offset.set(Math.sin(t * 0.13) * 0.2, (t * 0.03) % 1);
      gullyMat.emissiveIntensity = 1.0 + 0.18 * Math.sin(t * 1.7) + 0.5 * sb;
      mountainMat.emissiveIntensity = 0.8 + 0.3 * Math.sin(t * 0.9 + 1) + 0.6 * sb;
      if (view._volcanoLight) view._volcanoLight.intensity = 55 + 12 * Math.sin(t * 3.1) + 8 * Math.sin(t * 7.3);
      // 坩埚跟着出币口
      const vp = sim.ext.ventPos();
      crucible.position.x = vp.x;
      const cu = crucible.userData;
      cu.melt.position.y = -0.1 + 0.012 * Math.sin(t * 7);
      // 熔岩桶跟着物理的筐走
      bucket.position.x = sim.ext.hoop.x;
      flash = Math.max(0, flash - dt * 1.8);
      tmp.copy(C2).lerp(C1, flash);
      bucketHot.color.copy(tmp).multiplyScalar(1 + flash * 1.5);
      for (const l of bucket.userData.lamps) l.material.color.setRGB(1, 0.85, 0.5).multiplyScalar(0.6 + 1.6 * flash);
      // 追逐灯
      const ph = Math.floor(t * (3 + 5 * sb)) % 2;
      tmp.setRGB(1, 0.72, 0.35).lerp(new THREE.Color(0xffc23a), sb);
      chase.mats[0].color.copy(tmp).multiplyScalar(ph ? 1.2 : 0.2);
      chase.mats[1].color.copy(tmp).multiplyScalar(ph ? 0.2 : 1.2);
    },
  };
}
