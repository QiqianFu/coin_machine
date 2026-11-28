// 第二关「水上乐园 WATER PARK」的画面扩展（入口 levels/level2.entry.js 的 view）。物理在 terrainSim.js，几何在 level2.terrain.js。
//
// 场景：
//   · 滑道（物理地表本身）：亮黄的玻璃钢 U 形滑道，两边白色的滑道沿，上面叠一层往下流的水（半透明、加色的水纹）
//   · 弹跳垫：圆石换成半埋的彩色沙滩球（碰撞球露出来的部分）
//   · 跳水台（断崖）：蓝白瓷砖的崖面 + 一根不锈钢轨道，泳圈挂在滑车上左右漂；崖边一排水花
//   · 假山（只有画面）：一座左右不对称的「人造冲浪山」，一层一层的台地，每层台地上是一汪发光的浅池；
//     右边高台托着玻璃金库和显示器的看台，左边矮下去让出转盘塔（两层漩涡池 + 滑梯管，见 towerView.js 的 water 主题）
//   · 坡顶：一个大水箱架在支柱上，一根弯管伸出来，管口（出币口）沿坡顶左右扫，硬币顺着水冲出来
//   · 几棵棕榈树、追逐灯、拱门上的霓虹字招牌；背景是夜空和一大片造浪池
// 推币机下半截沿用核心画的，机身外壳换成白蓝瓷砖。
import * as THREE from 'three';
import { surfaceGeometry, heightGeometry, rockGeometry, hoopGeometry, fieldTexture, canvasTexture, valueNoise, merge, bulbs, smooth } from './terrainView.js';

const TAU = Math.PI * 2;

export function waterparkView(ctx) {
  const { scene, sim, cfg, view } = ctx;
  const T = sim.layout.terrain;
  const hw = T.cfg.halfW;
  const g = cfg.geo;
  const vn = valueNoise(41);
  const group = new THREE.Group();
  scene.add(group);
  const glowMat = (c) => new THREE.MeshBasicMaterial({ color: c, toneMapped: false });

  // ---------- 滑道 ----------
  const GX0 = -hw;
  const GX1 = hw;
  const GZ0 = T.zTop - 0.7;
  const GZ1 = T.zF + 0.05;
  const chan = (x, z) => 1 - smooth(1.9, 2.9, Math.abs(x - T.meander(z))); // 滑道槽里（1）→ 滑道沿（0）
  const slideMap = fieldTexture(256, 1024, (u, v) => {
    const x = GX0 + u * (GX1 - GX0);
    const z = GZ0 + v * (GZ1 - GZ0);
    const k = chan(x, z);
    const d = Math.abs(x - T.meander(z));
    // 槽里：亮黄带橙色的条纹；槽沿：白色带一条红线
    const stripe = Math.abs(d - 2.35) < 0.08 ? 1 : 0;
    const band = 0.5 + 0.5 * Math.sin(z * 2.2);
    const r = k * (250) + (1 - k) * (215 - stripe * 10);
    const gg = k * (150 + 40 * band) + (1 - k) * (225 - stripe * 190);
    const b = k * (20 + 15 * band) + (1 - k) * (240 - stripe * 190);
    return [r, gg, b, 255];
  });
  const slideMat = new THREE.MeshStandardMaterial({ map: slideMap, roughness: 0.2, metalness: 0.1 });
  // 流水：沿 z 重复的水纹，加色
  const waterTex = fieldTexture(
    128,
    256,
    (u, v) => {
      const a = vn(u * 5, v * 8, 3);
      const k = Math.pow(Math.max(0, Math.sin((v * 7 + a * 1.4 + u * 0.6) * TAU) * 0.5 + 0.5), 5) * (0.4 + a);
      return [120 * k + 20, 220 * k + 40, 255 * k + 60, 255];
    },
    { repeat: true },
  );
  const waterMat = new THREE.MeshBasicMaterial({ map: waterTex, transparent: true, opacity: 0.38, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, vertexColors: true });
  {
    const geo = surfaceGeometry(T);
    const p = geo.attributes.position;
    const uv = geo.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) - GX0) / (GX1 - GX0), 1 - (p.getZ(i) - GZ0) / (GZ1 - GZ0));
    const m = new THREE.Mesh(geo, slideMat);
    m.receiveShadow = true;
    group.add(m);
    // 水层：只在槽里，沿法线抬高 0.012
    const n = geo.attributes.normal;
    const pos = [];
    const fuv = [];
    const col = [];
    for (let i = 0; i < p.count; i += 3) {
      let keep = false;
      for (let k = 0; k < 3; k++) if (chan(p.getX(i + k), p.getZ(i + k)) > 0.05 && n.getY(i + k) > 0.3) keep = true;
      if (!keep) continue;
      for (let k = 0; k < 3; k++) {
        const j = i + k;
        pos.push(p.getX(j) + n.getX(j) * 0.012, p.getY(j) + n.getY(j) * 0.012, p.getZ(j) + n.getZ(j) * 0.012);
        const x = p.getX(j);
        const z = p.getZ(j);
        fuv.push((x - T.meander(z)) / 3 + 0.5, -z * 0.4);
        const c = chan(x, z);
        col.push(c, c, c);
      }
    }
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    fg.setAttribute('uv', new THREE.Float32BufferAttribute(fuv, 2));
    fg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const w = new THREE.Mesh(fg, waterMat);
    w.renderOrder = 2;
    group.add(w);
  }

  // ---------- 沙滩球（弹跳垫）----------
  {
    const pal = [
      [1, 0.2, 0.25],
      [1, 1, 1],
      [0.15, 0.5, 1],
      [1, 0.85, 0.1],
      [1, 1, 1],
      [0.2, 0.85, 0.4],
    ];
    const geo = rockGeometry(T.rocks, {
      seed: 2,
      jag: 0,
      detail: 3,
      color: (x, y, z, ny, r) => {
        const a = Math.atan2(z - r.z, x - r.x);
        const seg = Math.floor(((a + Math.PI) / TAU) * 6) % 6;
        const top = y - r.y > r.r * 0.9 ? [1, 1, 1] : pal[seg];
        return top;
      },
    });
    const m = new THREE.Mesh(geo, new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.1 }));
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  }

  // ---------- 假山（只有画面）----------
  // 一层一层的台地：高度按 STEP 量化，台阶的竖直面做成斜的（smooth），每层台地上是浅池
  const STEP = 2.1;
  const terrace = (y) => {
    const k = Math.floor(y / STEP);
    const f = y / STEP - k;
    return (k + smooth(0.55, 0.95, f)) * STEP;
  };
  const scr = cfg.look.screen;
  const scrBox = scr && (() => {
    const k = scr.scale ?? 0.5;
    const top = (scr.top ?? g.topY) - g.basket.y;
    const bot = g.kicker.topY - 0.05 - g.basket.y;
    return { w: 8 * k, y0: scr.y + bot * k, y1: scr.y + top * k };
  })();
  const tc = cfg.roulette.center;
  const hill = (x, z) => {
    // 主体：坡顶在滑道顶后面；右边一块高台（金库 / 看台），左边让出转盘塔
    const top = T.H(0, T.zTop) + 0.9;
    const dx = x - 0.3;
    const dz = z - (T.zTop - 0.6);
    let y = top - Math.hypot(dx * (dx < 0 ? 0.62 : 0.4), dz * (dz > 0 ? 1.15 : 0.55)) * 1.35;
    y = Math.max(y, 13.2 - Math.hypot((x - 8.3) * 0.7, (z + 8.6) * 0.8) * 1.2); // 右边的高台
    y += (vn(x * 0.4, z * 0.4, 3) - 0.5) * 0.9;
    // 转盘塔那一块压低
    const dt = Math.hypot(x - tc.x, z - tc.z);
    y = Math.min(y, -3.5 + Math.max(0, dt - 3.0) * 2.5);
    y -= 0.3 * Math.max(0, Math.abs(x) - 10.5) ** 2 + 0.4 * Math.max(0, -z - 15.5) ** 2;
    return terrace(y);
  };
  const V = (x, z) => {
    const ax = Math.abs(x);
    let y;
    if (z >= T.zTop && z <= T.zF && ax <= hw + 1e-6) {
      y = ax >= hw - 1e-6 ? T.H(x, z) : T.H(x, z) - 0.45;
    } else if (z >= T.zTop - 0.02 && z <= T.zF && ax > hw) {
      const he = T.H(Math.sign(x) * hw, z);
      const d = ax - hw;
      // 滑道外侧：先是一道窄窄的滑道沿（贴着谷壁顶往外 0.5 平着），再接到假山
      y = d < 0.5 ? he + 0.05 * d : Math.max(Math.min(hill(x, z), he + 3 * (d - 0.5)), he - 1.2 * (d - 0.5) ** 2);
    } else if (z < T.zTop && z > T.zTop - 0.9 && ax <= hw + 0.6) {
      const crest = T.H(Math.max(-hw, Math.min(hw, x)), T.zTop) - 0.05;
      y = Math.min(hill(x, z), crest);
    } else {
      y = hill(x, z);
    }
    if (z > T.zF) {
      if (ax < g.halfW + g.sideT + 0.42 && z > T.zF + 0.02) return null;
      y = Math.min(y, hill(x, T.zF) - 2.6 * (z - T.zF));
      if (ax < 7.3) y = Math.min(y, g.sideH + 0.4 + (ax - 5.6) * 1.2);
    }
    if (scrBox) {
      const ex = Math.max(0, Math.abs(x - scr.x) - scrBox.w / 2 - 0.4);
      if (z > scr.z - 0.9 && z < scr.z + 4) y = Math.min(y, scrBox.y0 - 0.25 - Math.max(0, z - scr.z) * 0.5 + ex * 2.2);
    }
    return Math.max(y, -3.6);
  };
  {
    const box = { x0: -14, x1: 13, z0: -18, z1: 2 };
    const geo = heightGeometry(V, box, {
      nx: Math.round((box.x1 - box.x0) / 0.2),
      nz: Math.round((box.z1 - box.z0) / 0.2),
      color: (x, y, z, ny) => {
        // 台地上的浅池（平的地方）是碧蓝的水；竖直面是砂岩色的人造石，带一点青色的苔
        if (ny > 0.985 && y > -3.4) return [0.25, 0.78, 0.92];
        const n = vn(x * 1.1, z * 1.1, 3);
        return [0.78 + 0.12 * n, 0.62 + 0.1 * n, 0.48 + 0.12 * n];
      },
    });
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.05 }));
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  }

  // ---------- 大水箱 + 滑梯口（出币口）----------
  const spout = new THREE.Group();
  {
    const vt = T.vent;
    const tankY = vt.y + 1.9;
    const tankZ = vt.z - 1.6;
    const tank = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.5, 2.2, 32), new THREE.MeshStandardMaterial({ color: 0x2aa8e8, roughness: 0.3, metalness: 0.4 }));
    tank.position.set(vt.x0, tankY + 0.6, tankZ);
    tank.castShadow = true;
    group.add(tank);
    // 水箱上的白色波浪带、顶上的圆顶
    const band = new THREE.Mesh(new THREE.CylinderGeometry(1.52, 1.52, 0.32, 32, 1, true), glowMat(0xffffff));
    band.position.set(vt.x0, tankY + 0.6, tankZ);
    group.add(band);
    const dome = new THREE.Mesh(new THREE.SphereGeometry(1.5, 32, 12, 0, TAU, 0, Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0xff5a7a, roughness: 0.3 }));
    dome.position.set(vt.x0, tankY + 1.7, tankZ);
    group.add(dome);
    // 支腿
    const legs = [];
    for (const [lx, lz] of [[-1.1, -1.1], [1.1, -1.1], [-1.1, 1.1], [1.1, 1.1]]) {
      const l = new THREE.CylinderGeometry(0.09, 0.09, tankY - 0.5 - (vt.y - 4), 8);
      l.translate(vt.x0 + lx, (tankY - 0.5 + vt.y - 4) / 2, tankZ + lz);
      legs.push(l);
    }
    const legMesh = new THREE.Mesh(merge(legs), new THREE.MeshStandardMaterial({ color: 0xe8ecf2, roughness: 0.3, metalness: 0.8 }));
    group.add(legMesh);
    // 滑梯口：从水箱底下伸出来的一截弯管，管口朝前下方；整根管子绕水箱的竖轴左右摆，管口正好在出币口
    const pipeMat = new THREE.MeshStandardMaterial({ color: 0xffb020, roughness: 0.25, metalness: 0.2, emissive: 0x442200 });
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, tankY - 0.4, tankZ),
      new THREE.Vector3(0, tankY - 1.3, tankZ + 0.3),
      new THREE.Vector3(0, vt.y + 0.3, vt.z - 0.55),
      new THREE.Vector3(0, vt.y, vt.z + 0.2),
    ]);
    const pipe = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.55, 18, false), pipeMat);
    pipe.castShadow = true;
    spout.add(pipe);
    const lip = new THREE.Mesh(new THREE.TorusGeometry(0.56, 0.08, 10, 24), glowMat(0x7ff6ff));
    lip.position.set(0, vt.y, vt.z + 0.2);
    lip.lookAt(0, vt.y - 0.5, vt.z + 1.2);
    spout.add(lip);
    group.add(spout);
    spout.userData = { lip, tankX: vt.x0 };
  }

  // ---------- 跳水台：崖面瓷砖 + 轨道 + 泳圈 ----------
  const hp = T.hoop;
  const ring = new THREE.Group();
  {
    const railY = hp.y + hp.tube + 0.35;
    const railZ = T.zE + 0.07;
    const railLen = 2 * (hp.amp + hp.halfX + 0.5);
    const steel = new THREE.MeshStandardMaterial({ color: 0xdfe6ee, roughness: 0.2, metalness: 0.95 });
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, railLen, 10), steel);
    bar.rotation.z = Math.PI / 2;
    bar.position.set(hp.x0, railY, railZ);
    group.add(bar);
    for (const s of [-1, 1]) {
      const stop = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 8), glowMat(0x7ff6ff));
      stop.position.set(hp.x0 + (s * railLen) / 2, railY, railZ);
      group.add(stop);
    }
    // 泳圈：和碰撞的圈管同一条中心线，红白相间
    const [torus] = hoopGeometry(hp, { radial: 14 });
    const p = torus.attributes.position;
    const col = [];
    for (let i = 0; i < p.count; i++) {
      const a = Math.atan2(p.getZ(i), p.getX(i));
      const k = Math.floor(((a + Math.PI) / TAU) * 8) % 2;
      col.push(...(k ? [1, 1, 1] : [1, 0.12, 0.2]));
    }
    torus.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const ringMat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.3, clearcoat: 1, emissive: 0x000000 });
    const tm = new THREE.Mesh(torus, ringMat);
    tm.castShadow = true;
    ring.add(tm);
    // 吊绳 + 滑车
    for (const s of [-1, 1]) {
      const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, railY - hp.y, 6), steel);
      rope.position.set(s * 0.35, (railY - hp.y) / 2, -hp.halfZ + 0.05);
      ring.add(rope);
    }
    const trolley = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.16, 0.16), glowMat(0xffd040));
    trolley.position.set(0, railY - hp.y + 0.05, -hp.halfZ + 0.07);
    ring.add(trolley);
    ring.userData = { ringMat };
    ring.position.set(hp.xAt(sim.time), hp.y, hp.z);
    group.add(ring);
  }

  // ---------- 棕榈树 ----------
  {
    const trunks = [];
    const leaves = [];
    const palm = (x, z, h, lean) => {
      const y0 = V(x, z) ?? -3.6;
      const pts = [];
      for (let k = 0; k <= 6; k++) {
        const f = k / 6;
        pts.push(new THREE.Vector3(x + lean * f * f * h * 0.25, y0 + f * h, z));
      }
      const c = new THREE.CatmullRomCurve3(pts);
      trunks.push(new THREE.TubeGeometry(c, 10, 0.14, 7, false));
      const top = pts[pts.length - 1];
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * TAU;
        const leaf = new THREE.PlaneGeometry(2.2, 0.5, 6, 1);
        const lp = leaf.attributes.position;
        for (let j = 0; j < lp.count; j++) {
          const lx = lp.getX(j) + 1.1;
          lp.setXYZ(j, lx, -0.12 * lx * lx + 0.2, lp.getY(j) * (1 - lx / 2.4));
        }
        leaf.rotateY(a);
        leaf.translate(top.x, top.y, top.z);
        leaves.push(leaf);
      }
    };
    palm(-6.2, -6.8, 5.5, 1);
    palm(-11.8, -4.5, 6.5, -1);
    palm(11.6, -4.2, 6.0, -1);
    palm(5.4, -12.5, 5.0, 1);
    palm(-5.2, -12.8, 4.5, -1);
    group.add(new THREE.Mesh(merge(trunks), new THREE.MeshStandardMaterial({ color: 0x7a5232, roughness: 0.9 })));
    const lm = new THREE.Mesh(merge(leaves), new THREE.MeshStandardMaterial({ color: 0x2fae4a, roughness: 0.7, side: THREE.DoubleSide, emissive: 0x0a3010 }));
    lm.castShadow = true;
    group.add(lm);
  }

  // ---------- 追逐灯：滑道两边的沿、山脚出口 ----------
  const pts = [];
  for (const s of [-1, 1]) {
    for (let z = T.zTop + 0.3; z < T.zF - 0.2; z += 0.42) pts.push(new THREE.Vector3(s * (hw + 0.25), T.H(s * hw, z) + 0.07, z));
  }
  for (let i = 0; i <= 24; i++) {
    const x = -hw + 0.4 + (i / 24) * (2 * hw - 0.8);
    pts.push(new THREE.Vector3(x, Math.min(T.H(x, T.zF, 'lower'), T.yF + 3) - T.lipH * 0.5, T.zF + 0.03));
  }
  const chase = bulbs(pts, { r: 0.06 });
  group.add(chase.group);

  // ---------- 拱门 + 招牌 ----------
  {
    const sp = cfg.look.sign;
    const tex = canvasTexture(1024, 256, (c, w, h) => {
      c.clearRect(0, 0, w, h);
      c.font = '900 140px "Arial Black", "Helvetica Neue", sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.shadowColor = '#22e0ff';
      c.shadowBlur = 30;
      c.lineWidth = 10;
      c.strokeStyle = '#2af0ff';
      c.strokeText('WATER PARK', w / 2, h / 2 + 6);
      c.shadowBlur = 10;
      c.fillStyle = '#fffbe0';
      c.fillText('WATER PARK', w / 2, h / 2 + 6);
    });
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 1.6), new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false, depthWrite: false }));
    sign.position.set(sp.x, sp.y, sp.z);
    sign.rotation.set(sp.rx || 0, sp.ry || 0, 0, 'YXZ');
    group.add(sign);
    // 拱门：两根柱子 + 一道弧
    const arch = new THREE.CatmullRomCurve3([
      new THREE.Vector3(sp.x - 4.2, sp.y - 6, sp.z - 0.2),
      new THREE.Vector3(sp.x - 3.8, sp.y - 0.4, sp.z - 0.2),
      new THREE.Vector3(sp.x, sp.y + 1.1, sp.z - 0.2),
      new THREE.Vector3(sp.x + 3.8, sp.y - 0.4, sp.z - 0.2),
      new THREE.Vector3(sp.x + 4.2, sp.y - 6, sp.z - 0.2),
    ]);
    const am = new THREE.Mesh(new THREE.TubeGeometry(arch, 60, 0.16, 10, false), new THREE.MeshStandardMaterial({ color: 0xff4fa0, roughness: 0.3, metalness: 0.3, emissive: 0x501030 }));
    group.add(am);
    const ab = [];
    for (let i = 1; i < 30; i++) ab.push(arch.getPoint(i / 30).add(new THREE.Vector3(0, 0, 0.18)));
    const archBulbs = bulbs(ab, { r: 0.08 });
    group.add(archBulbs.group);
    chase.extra = archBulbs;
  }

  // ---------- 显示器的看台：白色框 + 发光的边 ----------
  if (scr) {
    const s = scr.scale ?? 0.5;
    const w = 8 * s + 0.5;
    const top = (scr.top ?? g.topY) - g.basket.y;
    const bot = g.kicker.topY - 0.05 - g.basket.y;
    const h = (top - bot) * s + 0.5;
    const cy = ((top + bot) / 2) * s;
    const slab = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.5), new THREE.MeshStandardMaterial({ color: 0xf4f7fb, roughness: 0.3, metalness: 0.2 }));
    body.position.set(0, cy, -0.28);
    body.castShadow = true;
    slab.add(body);
    const edge = glowMat(0x2af0ff);
    for (const [ex, ey, ew, eh] of [
      [0, cy + h / 2 - 0.05, w, 0.1],
      [0, cy - h / 2 + 0.05, w, 0.1],
      [-w / 2 + 0.05, cy, 0.1, h],
      [w / 2 - 0.05, cy, 0.1, h],
    ]) {
      const e = new THREE.Mesh(new THREE.BoxGeometry(ew, eh, 0.06), edge);
      e.position.set(ex, ey, 0);
      slab.add(e);
    }
    // 两根支腿落到地上
    for (const sx of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 6, 8), new THREE.MeshStandardMaterial({ color: 0xdfe6ee, metalness: 0.9, roughness: 0.25 }));
      leg.position.set(sx * (w / 2 - 0.4), cy - h / 2 - 3, -0.3);
      slab.add(leg);
    }
    slab.position.copy(view.screen.group.position);
    slab.rotation.copy(view.screen.group.rotation);
    group.add(slab);
  }

  // ---------- 背景：夜空 + 造浪池 ----------
  {
    const sky = new THREE.Mesh(
      new THREE.SphereGeometry(160, 32, 16),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader:
          'varying vec3 vP; float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); } void main(){ float h = vP.y; vec3 top = vec3(0.02,0.03,0.12); vec3 hor = vec3(0.05,0.28,0.42); vec3 c = mix(hor, top, smoothstep(-0.05, 0.5, h)); vec2 q = floor(vP.xz * 400.0 / (0.3 + h)); float s = step(0.997, h21(q)) * smoothstep(0.05, 0.3, h); gl_FragColor = vec4(c + s, 1.0); }',
      }),
    );
    sky.renderOrder = -100;
    scene.add(sky);
    scene.fog = new THREE.Fog(0x06202e, 70, 170);
    const poolTex = fieldTexture(
      256,
      256,
      (u, v) => {
        const n = vn(u * 8 + 3, v * 8, 4);
        const c = Math.max(0, 1 - Math.abs(vn(u * 6, v * 6 + 5, 3) - 0.5) * 12);
        return [20 + 60 * c, 90 + 80 * n + 80 * c, 140 + 60 * n + 60 * c, 255];
      },
      { repeat: true },
    );
    poolTex.repeat.set(30, 30);
    const pool = new THREE.Mesh(new THREE.CircleGeometry(150, 48), new THREE.MeshStandardMaterial({ map: poolTex, roughness: 0.1, metalness: 0.2, emissive: 0x0a3a50, emissiveIntensity: 0.6 }));
    pool.rotation.x = -Math.PI / 2;
    pool.position.y = -3.62;
    pool.receiveShadow = true;
    scene.add(pool);
    view._poolTex = poolTex;
  }

  // ---------- 灯光：池子的青光、滑道上方的暖光 ----------
  {
    const side = new THREE.DirectionalLight(0x9adfff, 1.2);
    side.position.set(-14, 16, -4);
    side.target.position.set(0, 6, -6);
    scene.add(side, side.target);
    const top = new THREE.PointLight(0xffe0a0, 40, 16, 1.5);
    top.position.set(0, 13, -6);
    scene.add(top);
  }

  // ---------- 推币机下半截换皮：白蓝瓷砖 ----------
  {
    const M = view.mats;
    const tile = fieldTexture(256, 256, (u, v) => {
      const gx = (u * 8) % 1;
      const gy = (v * 8) % 1;
      const grout = gx < 0.06 || gy < 0.06;
      const n = vn(u * 20, v * 20, 2);
      return grout ? [190, 205, 215, 255] : [40 + 40 * n, 150 + 40 * n, 210 + 30 * n, 255];
    }, { repeat: true });
    for (const k of ['wall', 'shell', 'dark']) {
      M[k].color.set(k === 'dark' ? 0x6a8aa0 : 0xc8dde8);
      M[k].map = tile;
      M[k].roughness = 0.3;
      M[k].metalness = 0.1;
      M[k].needsUpdate = true;
    }
  }

  {
    const sc = view.keyLight.shadow.camera;
    sc.left = -15;
    sc.right = 15;
    sc.top = 16;
    sc.bottom = -12;
    sc.far = 70;
    sc.updateProjectionMatrix();
  }

  const framePoints = [new THREE.Vector3(0, T.vent.y + 4.2, T.vent.z - 1.6), new THREE.Vector3(9.8, 4, -5)];
  if (scrBox) framePoints.push(new THREE.Vector3(scr.x + scrBox.w / 2 + 0.3, scrBox.y1, scr.z), new THREE.Vector3(scr.x - scrBox.w / 2 - 0.3, scrBox.y0, scr.z));

  let flash = 0;
  const tmp = new THREE.Color();
  return {
    framePoints,
    onEvent(e) {
      if (e.type === 'drop') {
        const p = sim.ext.ventPos();
        view.burst(p.x, p.y, p.z + 0.2, e.who === 'player' ? 6 : 4, 0x7ff6ff, 2.4);
      } else if (e.type === 'basket') {
        flash = 1;
        view.burst(e.x, e.y + 0.3, e.z, 26, 0x7ff6ff, 5);
      }
    },
    update(dt, rules) {
      const t = view.time;
      const sb = rules ? rules.superBlend : 0;
      waterTex.offset.y = (waterTex.offset.y - dt * 0.9) % 1;
      if (view._poolTex) view._poolTex.offset.set(Math.sin(t * 0.1) * 0.3, (t * 0.02) % 1);
      // 滑梯口跟着出币口：整根管子绕水箱竖轴转，管口落在出币口上
      const vp = sim.ext.ventPos();
      const vt = T.vent;
      const tankZ = vt.z - 1.6;
      const ang = Math.atan2(vp.x - vt.x0, vt.z + 0.2 - tankZ);
      spout.position.set(vt.x0, 0, tankZ);
      spout.rotation.y = ang;
      spout.children.forEach((c) => {
        if (!c.userData.shifted) {
          c.position.z -= tankZ;
          c.userData.shifted = true;
        }
      });
      const reach = Math.hypot(vp.x - vt.x0, vt.z + 0.2 - tankZ) / (vt.z + 0.2 - tankZ);
      spout.scale.set(1, 1, reach);
      // 泳圈跟着物理
      ring.position.x = sim.ext.hoop.x;
      ring.position.y = hp.y + 0.02 * Math.sin(t * 2.3);
      flash = Math.max(0, flash - dt * 1.8);
      ring.userData.ringMat.emissive.setRGB(flash * 0.6, flash * 0.5, flash * 0.2);
      // 追逐灯
      const ph = Math.floor(t * (3 + 5 * sb)) % 2;
      tmp.setRGB(0.5, 0.95, 1).lerp(new THREE.Color(0xffc23a), sb);
      chase.mats[0].color.copy(tmp).multiplyScalar(ph ? 1.2 : 0.2);
      chase.mats[1].color.copy(tmp).multiplyScalar(ph ? 0.2 : 1.2);
      const ex = chase.extra;
      if (ex) {
        ex.mats[0].color.setHSL((t * 0.15) % 1, 1, ph ? 0.6 : 0.15);
        ex.mats[1].color.setHSL((t * 0.15 + 0.5) % 1, 1, ph ? 0.15 : 0.6);
      }
    },
  };
}
