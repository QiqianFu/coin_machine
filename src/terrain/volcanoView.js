// 第一关「火山 VOLCANO」的画面扩展（入口 levels/level1.entry.js 的 view）。物理在 terrainSim.js，几何在 level1.terrain.js。
//
// 场景：
//   · 熔岩沟（物理地表本身）：黑色玄武岩，中间一道发光的熔岩河，上面叠一层往下流动的熔岩光（加色混合的贴片）
//   · 圆石：玄武岩圆顶（碰撞球露出来的部分），缝里透红光
//   · 山体（只有画面）：左右不对称的火山锥，左肩又宽又高（嵌着显示器），右肩矮一点（玻璃金库架在上面）；
//     山脚往前包住推币机的两侧，第一层 / 第二层像是从山脚凿出来的平台
//   · 火山口：一池发光的熔岩，前面的缺口就是熔岩沟的源头；熔岩泉（出币口）沿着缺口左右走，硬币从泉里喷出来
//   · 断崖：崖面上一根铁轨，熔岩桶挂在轨道的滑车上左右走；崖边和山脚出口各一串追逐灯
//   · 背景：暗红的夜空、远处两座小火山的剪影；火山口上方的红光
// 推币机下半截（台面、漏币槽、前挡板）沿用核心画的，机身外壳换成玄武岩的颜色。
import * as THREE from 'three';
import { surfaceGeometry, heightGeometry, rockGeometry, hoopGeometry, fieldTexture, canvasTexture, valueNoise, merge, bulbs, smooth } from './terrainView.js';

const TAU = Math.PI * 2;

export function volcanoView(ctx) {
  const { scene, sim, cfg, view } = ctx;
  const T = sim.layout.terrain;
  const tc = T.cfg;
  const hw = tc.halfW;
  const g = cfg.geo;
  const vn = valueNoise(17);
  const group = new THREE.Group();
  scene.add(group);

  // ---------- 材质 ----------
  const lavaHot = new THREE.Color(0xffb23a);
  const lavaDeep = new THREE.Color(0xff4a10);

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
  // 流动的熔岩光：一张沿 z 重复的条纹贴图，叠在熔岩河上往下滚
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
  });

  const rockMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.15, emissive: 0x401000, emissiveIntensity: 0.5 });
  const mountainMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0.02 });
  const iron = new THREE.MeshStandardMaterial({ color: 0x3a3534, roughness: 0.45, metalness: 0.85 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xd09a3a, roughness: 0.3, metalness: 1 });
  const glowMat = (c) => new THREE.MeshBasicMaterial({ color: c, toneMapped: false });

  // ---------- 熔岩沟（物理地表）----------
  {
    const geo = surfaceGeometry(T);
    // uv 换成贴图的范围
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
    // 两边淡出：用顶点色乘
    const col = [];
    for (let i = 0; i < pos.length; i += 3) {
      const k = gullyLava(pos[i], pos[i + 2]);
      col.push(k, k, k);
    }
    fg.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    flowMat.vertexColors = true;
    const flow = new THREE.Mesh(fg, flowMat);
    flow.renderOrder = 2;
    group.add(flow);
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

  // ---------- 谷壁顶上的大石头（只有画面，球心在谷壁外侧，打破熔岩沟两边笔直的边）----------
  {
    const list = [];
    const rr = (a) => {
      a = Math.sin(a * 12.9898) * 43758.5453;
      return a - Math.floor(a);
    };
    for (const s of [-1, 1]) {
      let z = T.zTop + 0.2;
      let k = 0;
      while (z < T.zF - 0.2) {
        const r = 0.45 + 0.4 * rr(k * 3.1 + s);
        const x = s * (hw + r * 0.75 + 0.05);
        list.push({ x, y: T.H(s * hw, z) - r * 0.15, z, r });
        z += 0.55 + 0.9 * rr(k * 7.7 + s * 2);
        k++;
      }
    }
    const geo = rockGeometry(list, {
      seed: 9,
      jag: 0.22,
      color: (x, y, z) => {
        const k = 0.1 + 0.08 * vn(x * 3, z * 3, 2);
        return [k * 1.1, k * 0.9, k * 0.85];
      },
    });
    const m = new THREE.Mesh(geo, rockMat);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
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
  const V = (x, z) => {
    const ax = Math.abs(x);
    let y;
    if (z >= T.zTop && z <= T.zF && ax <= hw + 1e-6) {
      // 熔岩沟：物理地表画在上面，这里压低藏起来（只在边上那一列和地表重合）
      y = ax >= hw - 1e-6 ? T.H(x, z) : T.H(x, z) - 0.45;
    } else if (z >= T.zTop - 0.02 && z <= T.zF && ax > hw) {
      // 肩部：从谷壁顶接出去，不低于谷壁顶往外缓缓落下
      const he = T.H(Math.sign(x) * hw, z);
      const d = ax - hw;
      y = Math.max(Math.min(cone(x, z), he + 2.4 * d), he - 0.8 * d * d);
    } else if (z < T.zTop && z > T.zTop - 0.9 && ax <= hw + 0.6) {
      // 坡顶后面紧挨着的一条：火山口的缺口（不能高过坡顶，否则挡住出币口）
      const crest = T.H(Math.max(-hw, Math.min(hw, x)), T.zTop) - 0.05;
      y = Math.min(cone(x, z), crest + 2.2 * Math.max(0, ax - hw));
    } else {
      y = cone(x, z);
    }
    if (z > T.zF) {
      // 推币机前面：机身那一块不画；两边的山脚往前包过来，越往前越低
      if (ax < g.halfW + g.sideT + 0.42 && z > T.zF + 0.02) return null;
      y = Math.min(y, cone(x, T.zF) - 2.6 * (z - T.zF));
      if (ax < 7.3) y = Math.min(y, g.sideH + 0.4 + (ax - 5.6) * 1.2);
    }
    // 显示器前面挖平（不挡屏幕）
    if (scrBox) {
      // 屏幕前面挖出一块平台（不挡屏幕）：离屏幕越远越低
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

  // ---------- 火山口的熔岩池 + 熔岩泉（出币口）----------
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
  // 熔岩泉：一团会冒泡的熔岩，跟着出币口走
  const fountain = new THREE.Group();
  {
    const blobMat = new THREE.MeshBasicMaterial({ map: lavaPoolTex, toneMapped: false, color: 0xffd090 });
    const blob = new THREE.Mesh(new THREE.SphereGeometry(0.62, 20, 14), blobMat);
    blob.scale.set(1.15, 0.75, 1);
    fountain.add(blob);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.09, 8, 28), glowMat(0xff8a20));
    ring.rotation.x = Math.PI / 2;
    ring.position.y = -0.3;
    fountain.add(ring);
    const halo = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: canvasTexture(64, 64, (c, w, h) => {
          const gr = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
          gr.addColorStop(0, 'rgba(255,200,90,1)');
          gr.addColorStop(0.35, 'rgba(255,110,20,0.55)');
          gr.addColorStop(1, 'rgba(255,60,0,0)');
          c.fillStyle = gr;
          c.fillRect(0, 0, w, h);
        }),
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
      }),
    );
    halo.scale.set(3.2, 2.4, 1);
    halo.position.y = 0.2;
    fountain.add(halo);
    fountain.userData = { blob, ring, halo };
    group.add(fountain);
  }

  // ---------- 断崖上的铁轨 + 熔岩桶 ----------
  const hp = T.hoop;
  const bucket = new THREE.Group();
  const bucketHot = glowMat(0xff7a1a);
  {
    // 铁轨：崖面上一根横梁，几个铆在崖上的托架
    const railY = hp.y + hp.tube + 0.32;
    const railZ = T.zE + 0.07;
    const railLen = 2 * (hp.amp + hp.halfX + 0.5);
    const parts = [];
    const bar = new THREE.BoxGeometry(railLen, 0.09, 0.1);
    bar.translate(hp.x0, railY, railZ);
    parts.push(bar);
    for (let k = -3; k <= 3; k++) {
      const b = new THREE.BoxGeometry(0.12, 0.32, 0.12);
      b.translate(hp.x0 + (k * railLen) / 7, railY - 0.08, T.zE + 0.02);
      parts.push(b);
    }
    const rail = new THREE.Mesh(merge(parts), iron);
    rail.castShadow = true;
    group.add(rail);
    // 轨道两头的限位块（发光）
    for (const s of [-1, 1]) {
      const stop = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.26, 0.16), glowMat(0xffb040));
      stop.position.set(hp.x0 + (s * railLen) / 2, railY, railZ + 0.02);
      group.add(stop);
    }

    // 熔岩桶：圈口（和碰撞的圈管同一条中心线）+ 桶壁 + 外面的铁箍；桶里一层发光的熔岩（在桶口下面 0.3，硬币从上面穿过去）
    const [rim, skirt] = hoopGeometry(hp, { skirt: hp.skirt });
    const rimMesh = new THREE.Mesh(rim, bucketHot);
    const wall = new THREE.Mesh(skirt, new THREE.MeshStandardMaterial({ color: 0x2b2624, roughness: 0.5, metalness: 0.8, side: THREE.DoubleSide, emissive: 0x501000, emissiveIntensity: 0.5 }));
    wall.castShadow = true;
    bucket.add(rimMesh, wall);
    // 滑车：桶后沿伸上去两根吊臂挂在轨道上，顶上两个轮子
    for (const s of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.08, railY - hp.y, 0.08), iron);
      arm.position.set(s * (hp.halfX - 0.15), (railY - hp.y) / 2, -hp.halfZ + 0.02 + 0.06);
      const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.06, 14), brass);
      wheel.rotation.x = Math.PI / 2;
      wheel.position.set(s * (hp.halfX - 0.15), railY - hp.y + 0.1, -hp.halfZ + 0.1);
      bucket.add(arm, wheel);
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

  // ---------- 显示器的黑曜石碑 ----------
  if (scr) {
    const s = scr.scale ?? 0.5;
    const w = 8 * s + 0.5;
    const top = (scr.top ?? g.topY) - g.basket.y;
    const bot = g.kicker.topY - 0.05 - g.basket.y;
    const h = (top - bot) * s + 0.5;
    const cy = ((top + bot) / 2) * s;
    const slab = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.6), new THREE.MeshStandardMaterial({ color: 0x0c0a0e, roughness: 0.18, metalness: 0.4 }));
    body.position.set(0, cy, -0.32);
    body.castShadow = true;
    slab.add(body);
    // 发光的边框
    const edge = glowMat(0xff6a1a);
    for (const [ex, ey, ew, eh] of [
      [0, cy + h / 2 - 0.05, w, 0.1],
      [0, cy - h / 2 + 0.05, w, 0.1],
      [-w / 2 + 0.05, cy, 0.1, h],
      [w / 2 - 0.05, cy, 0.1, h],
    ]) {
      const e = new THREE.Mesh(new THREE.BoxGeometry(ew, eh, 0.06), edge);
      e.position.set(ex, ey, 0.0);
      slab.add(e);
    }
    slab.position.copy(view.screen.group.position);
    slab.rotation.copy(view.screen.group.rotation);
    group.add(slab);
    view.screen.group.position.z += 0.0;
  }

  // ---------- 背景：暗红夜空 + 远处的火山剪影 ----------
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
    ground.receiveShadow = true;
    scene.add(ground);
  }

  // ---------- 推币机下半截换皮：机身外壳换成玄武岩 ----------
  {
    const M = view.mats;
    const basalt = fieldTexture(256, 256, (u, v) => {
      const n = vn(u * 9 + 50, v * 9, 4);
      const k = 30 + 40 * n;
      const crack = Math.max(0, 1 - Math.abs(vn(u * 5 + 3, v * 5, 3) - 0.5) * 22);
      return [k + crack * 150, k * 0.85 + crack * 40, k * 0.8, 255];
    }, { repeat: true });
    for (const k of ['wall', 'shell', 'dark']) {
      M[k].color.set(k === 'dark' ? 0x5a4c48 : 0x8a7a74);
      M[k].map = basalt;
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
        view.burst(p.x, p.y + 0.2, p.z, e.who === 'player' ? 6 : 4, 0xff8a30, 2.6);
      } else if (e.type === 'basket') {
        flash = 1;
        view.burst(e.x, e.y + 0.3, e.z, 26, 0xff9a3c, 5);
      }
    },
    update(dt, rules) {
      const t = view.time;
      const sb = rules ? rules.superBlend : 0;
      // 熔岩流动、脉动
      flowTex.offset.y = (flowTex.offset.y - dt * 0.55) % 1;
      lavaPoolTex.offset.set(Math.sin(t * 0.13) * 0.2, (t * 0.03) % 1);
      gullyMat.emissiveIntensity = 1.0 + 0.18 * Math.sin(t * 1.7) + 0.5 * sb;
      mountainMat.emissiveIntensity = 0.8 + 0.3 * Math.sin(t * 0.9 + 1) + 0.6 * sb;
      if (view._volcanoLight) view._volcanoLight.intensity = 55 + 12 * Math.sin(t * 3.1) + 8 * Math.sin(t * 7.3);
      // 熔岩泉跟着出币口
      const vp = sim.ext.ventPos();
      fountain.position.set(vp.x, vp.y - 0.35, vp.z);
      const u = fountain.userData;
      const bob = 1 + 0.12 * Math.sin(t * 9) + 0.08 * Math.sin(t * 13.7);
      u.blob.scale.set(1.15 * bob, 0.75 / bob, 1 * bob);
      u.halo.material.opacity = 0.75 + 0.25 * Math.sin(t * 6);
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
