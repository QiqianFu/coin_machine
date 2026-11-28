// 第六关（淘金峡谷）的画面扩展：入口里的 view = (ctx) => createM6View(ctx)。只读 sim / sim.ext / rules 的状态。
//
// 分工：
//   landscape.js  峡谷沟（物理网格原样画）、两座平顶山、沟头崖壁、沟口崖面、沙漠、天空、远山
//   props.js      不动的零件（栈桥、隧道口、炮台平台和矿洞口、靶子的桩、风车塔、水塔、银行小楼、发射架、井架、广告牌框、木台）
//   这里          会动的东西：淘金炮（转台 + 炮管，跟着瞄准转）、瞄准虚线、靶牌（跟着物理的铰链角度转）、计分灯牌、
//                 小火车（车头 + 矿斗，烟、车灯、汽笛的白汽）、风向袋 / 风车叶 / 风滚草 / 旗子 / 沙尘（都跟着 sim.ext.wind）、
//                 火箭（点火、尾焰、拖尾）、气球轮（转、炸开、重新充气、超级阶段换成金色奖表）、灯泡（点精灵，分组追逐）、
//                 核心机身的换皮（砂岩 / 木头）、显示器的广告牌、终极大奖三件套的换皮（第一帧做）。
// 性能：不动的零件按材质合并（Parts），灯泡一组点精灵，火车每节车厢一个合并网格，气球一个 InstancedMesh（奖品标签画在气球的着色器里）。
import * as THREE from 'three';
import { Parts, merge, box, cyl, rod, ring, ball, quad, lathe, TAU, DEG } from '../m5/kit.js';
import { buildLandscape, triplanar } from './landscape.js';
import {
  chain,
  sagChain,
  buildBridge,
  buildCannonBase,
  buildTargetBases,
  buildWindmillBase,
  buildWaterTower,
  buildBank,
  buildVaultHopper,
  buildChuteAdit,
  buildLaunchRack,
  buildHeadframe,
  buildBillboard,
  buildStage,
} from './props.js';
import { HOPPER, GOLD_HOPPER, TANK } from './train.js';
import { TARGET_SHAPES } from './targets.js';
import { locoArt, hopperArt, tankArt } from './trainArt.js';
import { spokedWheel, woodUV } from './artkit.js';
import { woodTexture, rockGrainTexture, bullseyeTexture, panTexture, cactusTexture, balloonAtlas, balloonColor, signTexture, dotSprite, puffSprite, sockTexture, shopSign, galleryTexture, galleryLampU } from './art.js';
import { createRocks } from '../../scenery/rocks.js';
import { createCacti } from '../../scenery/cactus.js';
import { barrel, crate, mineCart, sluice, pickaxe, deadTree, fence, lanternPost, campfire, wagonWheel, tent } from './western.js';
import { loadPerfMode } from '../../perf.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);
const BULB_COLORS = [0xffd23a, 0xff5a3a, 0x35e6ff, 0x7dff6a, 0xff6af0, 0xffa020].map((c) => new THREE.Color(c));
const C_WARM = new THREE.Color(0xffc060);
const C_GOLD = new THREE.Color(0xffd040);

export function createM6View(ctx) {
  const { scene, sim, cfg, wheelCfg, mats: M, view } = ctx;
  const ext = sim.ext;
  const g = cfg.geo;
  const L = ext.canyon.L;
  const train = ext.train;
  const cannon = ext.cannon;
  const targets = ext.targets;
  const range = ext.range;
  const wind = ext.wind;
  const quality = loadPerfMode();
  const root = new THREE.Group();
  root.name = 'm6';
  scene.add(root);

  // ================= 默认取景（第二轮）=================
  // 这一关的场景又高又深（推币机在最前、气球轮在最后最高），核心按「整台机器 + 扩展给的外轮廓」取景，
  // 炮、栈桥、靶子只占画面上方一小块。改成长焦（视角 34° → cfg.camera.fov）+ 稍微平一点的俯角：
  // 远处的峡谷相对近处的推币机放大，画面里峡谷那一段更大。核心的 frame() 读 camera.fov，所以只要在这里改掉
  if (view.camera && cfg.camera && cfg.camera.fov) {
    view.camera.fov = cfg.camera.fov;
    view.camera.far = Math.max(view.camera.far, 600); // 长焦相机离得远，天空球不能被远裁剪面切掉
    view.camera.updateProjectionMatrix();
  }
  const std = (o) => new THREE.MeshStandardMaterial(o);
  const lit = (color, o = {}) => new THREE.MeshBasicMaterial({ color, toneMapped: false, ...o });

  // ================= 核心画的、这一关不要的东西：背后的机壳、顶罩、顶罩灯条、立柱灯带 =================
  {
    const L0 = sim.layout;
    const hide = [];
    for (const o of scene.children) {
      if (!o.isMesh || !o.geometry || o.geometry.type !== 'BoxGeometry') continue;
      const p = o.position;
      const prm = o.geometry.parameters;
      const near = (a, b) => Math.abs(a - b) < 0.02;
      if (near(p.z, g.backWallZ - 1.35) && prm.width > 2 * g.halfW) hide.push(o);
      else if (p.y > g.topY - 0.1 && p.y < g.topY + 1.0 && prm.width >= 2 * g.halfW - 0.01) hide.push(o);
      else if (near(Math.abs(p.x), g.halfW + g.sideT * 0.5) && near(p.z, L0.glassZ1 + 0.02)) hide.push(o);
    }
    for (const o of hide) o.visible = false;
  }

  // ================= 核心机身换皮：两层台面是在谷底的红砂岩上凿出来的，墙面是木板 =================
  const grain = rockGrainTexture();
  M.wall.color.set(0xa0563a);
  M.wall.map = grain;
  M.wall.roughness = 0.85;
  M.wall.metalness = 0.0;
  M.wall.needsUpdate = true;
  M.shell.color.set(0x6a3a22);
  M.shell.map = woodTexture('dark');
  M.shell.roughness = 0.8;
  M.shell.metalness = 0;
  M.shell.needsUpdate = true;
  M.dark.color.set(0x2a140a);
  M.bedSide.color.set(0xc08a5a);
  M.bedSide.metalness = 0.2;
  if (M.hazard) M.hazard.color.set(0xffa030);
  // 霓虹机柜的痕迹换掉：两侧青 / 品红的灯条换成油灯的暖黄和红，亚克力换成琥珀色的旧玻璃，
  // 出币槽前挡板的「PAYOUT」霓虹面板换成木头招牌
  if (M.ledL) M.ledL.color.set(0xffb040);
  if (M.ledR) M.ledR.color.set(0xff6a30);
  if (M.acrylic) M.acrylic.color.set(0xffc890);
  if (M.acrylicEdge) M.acrylicEdge.color.set(0xd8a050);
  if (M.glassEdge) M.glassEdge.color.set(0xffd8a0);
  {
    const sign = shopSign('PAYOUT  ★  GOLD', { w: 1024, h: 160 });
    for (const o of scene.children) {
      if (!o.isMesh || !Array.isArray(o.material) || o.material.length !== 6) continue;
      const f = o.material[4];
      if (f && f.emissiveMap && f.map === f.emissiveMap) {
        o.material = o.material.slice();
        o.material[4] = new THREE.MeshStandardMaterial({ map: sign, emissive: 0xffffff, emissiveMap: sign, emissiveIntensity: 0.45, roughness: 0.7 });
      }
    }
  }

  // 黄昏的光：主光偏橙、从右后方低低地照过来（影子拉长），天光偏紫
  if (view.keyLight) {
    const k = view.keyLight;
    k.color.set(0xffa868);
    k.intensity = 1.45;
    k.position.set(14, 26, 10);
    const sc = k.shadow.camera;
    sc.left = -24;
    sc.right = 24;
    sc.top = 26;
    sc.bottom = -16;
    sc.far = 90;
    sc.updateProjectionMatrix();
    // 范围大了，贴图加到 4096（同第四关），不然峡谷里的影子糊成一片
    if (k.shadow.mapSize.x < 4096) {
      k.shadow.mapSize.set(4096, 4096);
      if (k.shadow.map) {
        k.shadow.map.dispose();
        k.shadow.map = null;
      }
    }
  }
  scene.traverse((o) => {
    if (o.isHemisphereLight) {
      o.color.set(0xb8a0e0);
      o.groundColor.set(0x3a1a10);
      o.intensity = 0.42;
    }
  });

  // ================= 地形 =================
  const land = buildLandscape({ scene, sim, cfg, root });

  // ================= 材质 =================
  const mats = {
    wood: std({ map: woodTexture('mid'), roughness: 0.78, metalness: 0 }),
    woodDark: std({ map: woodTexture('dark'), roughness: 0.82, metalness: 0 }),
    woodLight: std({ map: woodTexture('light'), roughness: 0.75, metalness: 0 }),
    iron: std({ color: 0x3a3634, roughness: 0.55, metalness: 0.75 }),
    steel: std({ color: 0x9a9894, roughness: 0.35, metalness: 0.9 }),
    brass: std({ color: 0xd8a040, roughness: 0.3, metalness: 1.0 }),
    stone: triplanar(std({ color: 0x9a6248, map: grain, roughness: 0.9, metalness: 0 }), 0.45, 'm6tri-stone'),
    tunnel: new THREE.MeshBasicMaterial({ color: 0x050302, side: THREE.BackSide }),
    wire: std({ color: 0x1a1410, roughness: 0.9 }),
    red: std({ color: 0xb8282a, roughness: 0.45, metalness: 0.3 }),
    black: std({ color: 0x161412, roughness: 0.5, metalness: 0.6 }),
    lamp: lit(0xffc870),
    glassDark: std({ color: 0x1a1410, roughness: 0.15, metalness: 0.6, emissive: 0x3a2008, emissiveIntensity: 0.6 }),
    shutter: std({ map: woodTexture('light'), color: 0x5a8a6a, roughness: 0.75 }),
    deadwood: std({ color: 0x8a7866, roughness: 0.95, metalness: 0 }),
    ore: std({ color: 0x6a3a2a, roughness: 0.9, metalness: 0.1, flatShading: true }),
    stoneRock: std({ color: 0x8a7a70, roughness: 0.95, flatShading: true }),
    ember: lit(0xff7a20),
    canvas: std({ color: 0xe8dcc0, roughness: 0.9, side: THREE.DoubleSide }),
    shadowMat: new THREE.MeshBasicMaterial({ color: 0x140c06, side: THREE.DoubleSide }),
    gold: std({ color: 0xffc848, roughness: 0.25, metalness: 1.0, emissive: 0x6a4000, emissiveIntensity: 0.4 }),
    glowRed: lit(0xff5a2a),
  };

  const parts = new Parts();
  // 美术轮：木头零件的 UV 按世界尺寸重排（木纹顺着零件的长边、板宽固定），原来每个盒子每个面都是整张贴图、长梁上的木纹被拉成一条条
  {
    const WOOD = new Set(['wood', 'woodDark', 'woodLight', 'shutter']);
    const add0 = parts.add.bind(parts);
    parts.add = (key, ...geos) => add0(key, ...(WOOD.has(key) ? geos.map((g) => woodUV(g, 0.9)) : geos));
  }
  const bulbs = [];
  const P = { parts, bulbs, sim, cfg, land };

  // ================= 不动的零件 =================
  buildBridge(P);
  const base = buildCannonBase(P);
  buildTargetBases(P);
  const windmill = buildWindmillBase({ parts, bulbs, at: V(-13.5, land.H(-13.5, -14.5), -14.5) });
  buildWaterTower({ parts, at: V(-8.8, land.H(-8.8, -16.5), -16.5) });
  const vault = sim.vault;
  const bank = vault ? buildBank({ parts, bulbs, vault }) : null;
  if (vault) buildVaultHopper({ parts, vault, lift: cfg.finale.lift.riser });
  if (vault) {
    const r = cfg.finale.pour.route;
    const e = r[r.length - 1];
    const p0 = r[r.length - 2];
    const d = V(e.x - p0.x, e.y - p0.y, e.z - p0.z).normalize();
    buildChuteAdit({ parts, bulbs, exit: V(e.x, e.y, e.z), dir: d });
  }
  const rack = buildLaunchRack({ parts, bulbs, rockets: cfg.rockets, land });
  buildHeadframe({ parts, bulbs, ring: range.ring, groundY: land.H(range.ring.cx, range.ring.z) });
  // 飘台的木台（左山顶）、老虎机的木台（右边台地）
  const fin = cfg.finale || {};
  if (fin.deck) {
    let gmin = Infinity;
    for (let a = 0; a < TAU; a += 0.5) gmin = Math.min(gmin, land.H(fin.deck.x + Math.cos(a) * 1.55, fin.deck.z + Math.sin(a) * 1.55));
    buildStage({ parts, bulbs, x: fin.deck.x, z: fin.deck.z, y: fin.deck.y - 0.42, r: 1.55, h: Math.max(0.6, fin.deck.y - 0.42 - gmin + 0.3), group: 9 });
  }
  if (fin.slot && fin.slot.stage !== false) {
    const s = fin.slot;
    const yTop = s.y - 1.7 * (s.scale ?? 1) - 0.05;
    // 台子一直落到地面以下（台地前沿是斜的，取台子底下最低的地面）
    let gmin = Infinity;
    for (let a = 0; a < TAU; a += 0.5) gmin = Math.min(gmin, land.H(s.x + Math.cos(a) * 3.3, s.z + Math.sin(a) * 3.3));
    buildStage({ parts, bulbs, x: s.x, z: s.z, y: yTop, r: 3.3, h: Math.max(0.6, yTop - gmin + 0.3), sides: 10, group: 9 });
  }

  // ================= 显示器：右边台地上的木头广告牌（第三轮从左边挪过来） =================
  const scr = view.screen;
  if (scr && cfg.look && cfg.look.screen) {
    const ls = cfg.look.screen;
    const r = scr.rect;
    const k = ls.scale ?? 0.5;
    // 屏幕在世界里的中心 / 尺寸（核心按 rect 的局部坐标摆，转盘中心在局部原点）
    const cx = ((r.x0 + r.x1) / 2) * k;
    const cy = ((r.y0 + r.y1) / 2) * k;
    const c = Math.cos(ls.ry || 0);
    const s = Math.sin(ls.ry || 0);
    const center = V(ls.x + cx * c, ls.y + cy, ls.z - cx * s);
    buildBillboard({ parts, bulbs, rect: { cx: center.x, cy: center.y, cz: center.z, hw: ((r.x1 - r.x0) / 2) * k, hh: ((r.y1 - r.y0) / 2) * k }, ry: ls.ry || 0, groundY: land.H(center.x, center.z) });
  }

  // ================= 招牌：沟头崖壁上、矿洞口上方 =================
  let signTop = null;
  {
    const sg = signTexture(['GOLD RUSH CANYON', 'LEVEL 6'], { w: 1024, h: 300 });
    const w = 5.0; // 第三轮：6.4 → 5.0、往下挪（取景以它和银行招牌为顶，越低峡谷越大）
    const h = w / sg.aspect;
    const y = base.top + 1.25;
    signTop = V(0, y + h / 2 + 0.15, base.zw + 0.42);
    const z = base.zw + 0.42;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: sg.texture, toneMapped: false }));
    m.position.set(0, y, z);
    root.add(m);
    parts.add('woodDark', box(-w / 2 - 0.12, w / 2 + 0.12, y - h / 2 - 0.12, y + h / 2 + 0.12, z - 0.16, z - 0.02));
    for (const x of [-w * 0.35, w * 0.35]) parts.add('woodDark', box(x - 0.1, x + 0.1, base.top + 0.3, y - h / 2, z - 0.14, z - 0.04));
    chain(bulbs, [V(-w / 2 - 0.1, y - h / 2 - 0.1, z + 0.02), V(-w / 2 - 0.1, y + h / 2 + 0.1, z + 0.02), V(w / 2 + 0.1, y + h / 2 + 0.1, z + 0.02), V(w / 2 + 0.1, y - h / 2 - 0.1, z + 0.02), V(-w / 2 - 0.1, y - h / 2 - 0.1, z + 0.02)], 0.3, 10);
  }
  // 打靶的计分灯牌（炮台左边的崖壁上）：SHOOTING GALLERY + 一排灯（被打倒过的靶子亮）
  const gallery = { lamps: [] };
  {
    const w = 3.0;
    const h = w / 3.2;
    const x = -3.7;
    const y = base.top - 0.2;
    const z = base.zw + 0.5;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: galleryTexture(targets.list.length), toneMapped: false }));
    m.position.set(x, y, z);
    m.rotation.y = 0.18;
    root.add(m);
    const back = box(-w / 2 - 0.1, w / 2 + 0.1, -h / 2 - 0.1, h / 2 + 0.1, -0.12, -0.01);
    back.rotateY(0.18);
    back.translate(x, y, z);
    parts.add('woodDark', back);
    parts.add('woodDark', box(x - 0.08, x + 0.08, land.H(x, z) - 0.3, y - h / 2, z - 0.1, z + 0.05));
    const n = targets.list.length;
    for (let i = 0; i < n; i++) {
      const u = galleryLampU(i, n) / 512 - 0.5;
      const lx = u * w;
      const ly = (0.5 - 112 / 160) * h;
      gallery.lamps.push(V(x + lx * Math.cos(0.18), y + ly, z - lx * Math.sin(0.18) + 0.03));
    }
  }

  // ================= 景物（美术轮）：沿崖脚 / 崖顶撒红砂岩（盖住地形的接缝、打碎直线的轮廓）、几座石柱（hoodoo）、
  // 仙人掌、淘金营地（帐篷、篝火、矿车、淘金槽、木桶木箱、栅栏、提灯、枯树）。都没有碰撞体，都在硬币碰不到的地方 =================
  const fireSpots = [];
  const lanternSpots = [];
  {
    const H = (x, z) => land.H(x, z);
    const E = land.edges;
    const slope = (x, z) => Math.hypot(H(x + 0.3, z) - H(x - 0.3, z), H(x, z + 0.3) - H(x, z - 0.3)) / 0.6;
    let a = 11;
    const r = () => ((a = (a * 1664525 + 1013904223) >>> 0) / 4294967296);
    const rocks = [];
    const skip = (x, z) =>
      // 气球轮的井架脚、发射架、广告牌、银行门廊、栈桥两头、靶子轨道的崖顶锚点、矿槽口
      (x > -14.2 && x < -7.4 && z > -3.6 && z < 0.6) ||
      (x > -19.2 && x < -15.8 && z > -2.6 && z < -0.4) ||
      (x > 7.6 && x < 11.8 && z > -6.4 && z < -3.6) ||
      (x > 6 && x < 12.4 && z > -11.6 && z < -6.6) ||
      (Math.abs(x) < 9.5 && z > -14.2 && z < -8.2 && Math.abs(x) > E.XO);
    const put = (x, z, s, sink = 0.35, extra = {}) => {
      if (skip(x, z)) return;
      rocks.push({ x, z, size: s, sink, ...extra });
    };
    // 左右平顶山的崖脚（碎石坡上）和崖顶边
    for (const side of [-1, 1]) {
      for (let ax = E.XO + 2.2; ax < 28; ax += 0.9 + r() * 0.8) {
        const x = side * ax;
        const zc = E.mesa(side, x);
        put(x, zc + E.MESA_W * (0.75 + r() * 0.35), 0.45 + r() * 0.75);
        if (r() < 0.45) put(x + (r() - 0.5), zc + E.MESA_W * (0.95 + r() * 0.4), 0.3 + r() * 0.35);
        if (r() < 0.3) put(x, zc - 0.35 - r() * 0.5, 0.5 + r() * 0.5, 0.5);
      }
    }
    // 左边台地 → 低台的崖脚、低台前沿；右边台地前沿的坡上
    for (let ax = E.XO + 1.0; ax < 28; ax += 1.0 + r() * 0.9) {
      const x = -ax;
      put(x, E.bench(x) + E.TER_W * (0.8 + r() * 0.3), 0.4 + r() * 0.6);
      if (r() < 0.6) put(x + (r() - 0.5), E.front(-1, x) + 0.4 + r() * 1.2, 0.35 + r() * 0.55);
    }
    for (let x = E.XO + 1.2; x < 28; x += 1.1 + r() * 0.9) {
      put(x, E.front(1, x) + 1.0 + r() * 2.6, 0.35 + r() * 0.7);
      if (r() < 0.4) put(x, E.front(1, x) - 0.2, 0.4 + r() * 0.5, 0.45);
    }
    // 峡谷两边的崖顶（栈桥、靶子轨道、银行那一段除外）
    for (const side of [-1, 1]) {
      for (let z = -15.6; z < -3.8; z += 0.8 + r() * 0.7) {
        if (z > -14.2 && z < -7.0) continue;
        put(side * (E.XO + 2.6 + r() * 1.4), z, 0.4 + r() * 0.5, 0.45);
      }
    }
    // 靶子轨道拉杆在崖顶的锚墩：脚下一圈石头
    for (const tr of targets.tracks) for (const st of tr.stays) for (const [dx, dz, s] of [[0.55, 0.35, 0.5], [-0.5, -0.4, 0.45], [0.1, -0.6, 0.4]]) rocks.push({ x: st.b.x + dx, z: tr.z + dz, size: s, sink: 0.4 });
    // 矿洞口外面包的石块上面压几块大石头（从后面 / 上面看不是一个方盒子）
    for (const [x, z, s] of [[-2.1, -17.1, 1.25], [2.1, -17.2, 1.3], [0.2, -17.9, 1.5], [-3.1, -16.8, 0.9], [3.2, -16.9, 0.95], [-1.0, -18.6, 1.1], [1.4, -18.7, 1.0]]) rocks.push({ x, z, size: s, sink: 0.55 });
    // 石柱（hoodoo）：几块一层层摞起来，顶上一块扁的「帽子」
    const hoodoo = (x, z, h) => {
      let y = H(x, z) - 0.3;
      const n = Math.round(h / 0.9);
      for (let k = 0; k < n; k++) {
        const s = 0.75 - k * 0.06 + r() * 0.1;
        rocks.push({ x: x + (r() - 0.5) * 0.12, z: z + (r() - 0.5) * 0.12, y, size: s, squash: 1.25 });
        y += s * 1.05;
      }
      rocks.push({ x, z, y: y - 0.1, size: 0.95, squash: 0.45 });
    };
    hoodoo(-23.5, -1.0, 3.6);
    hoodoo(-21.8, 0.4, 2.4);
    hoodoo(-19.5, -6.2, 2.8);
    hoodoo(16.5, -5.2, 3.2);
    hoodoo(18.2, -4.6, 2.0);
    hoodoo(-17.5, -15.5, 2.6);
    hoodoo(19.5, -14.8, 3.0);
    const rk = createRocks({ items: rocks, ground: H, kind: 'redrock', quality, seed: 4 });
    root.add(rk.mesh);

    // 仙人掌（原来的位置里落在陡坡上的跳过）+ 营地边上补几棵
    const items = [];
    const spots = [
      [-13.2, -9.5, 3.2, 2], [-14.5, -1.5, 2.6, 1], [-17, -9, 3.6, 3], [-10.5, -19, 2.8, 2], [-20, -15, 3.2, 2],
      [11.5, -1.6, 2.8, 2], [14.5, -3.5, 3.4, 3], [17.5, -11, 3.0, 1], [13, -17, 2.6, 2], [21, -6, 3.0, 2],
      [-8.5, 1.5, 2.2, 1], [9, 2.0, 2.4, 2], [-24, 2, 3.5, 2], [25, 1, 3.2, 3], [-6.5, -24, 2.6, 1], [6, -24.5, 3.0, 2],
      [-20.5, 2.2, 2.8, 2], [15.5, 5.5, 2.6, 2], [-15.5, 6.5, 3.0, 3], [19, 1.5, 2.2, 1],
    ];
    for (const [x, z, h, arms] of spots) if (!skip(x, z) && slope(x, z) < 0.55) items.push({ x, z, height: h, arms });
    for (const [x, z] of [[-9.5, -2.0], [10.5, -0.5], [-12.5, 0.5], [12.6, -6.8], [-15.8, -12.5], [16, -15], [-19.6, 1.2], [14.2, 4.6], [-7.6, 3.8]]) if (!skip(x, z) && slope(x, z) < 0.6) items.push({ x, z, kind: 'barrel', height: 0.55 });
    const cacti = createCacti({ items, ground: H, quality, seed: 6 });
    root.add(cacti.mesh);

    // 淘金营地：右下（推币机右边的沙地上）
    tent(parts, H, 13.2, 3.6, { ry: -0.5 });
    fireSpots.push(campfire(parts, H, 10.6, 5.2));
    crate(parts, H, 11.4, 2.4, { ry: 0.3, stack: 2 });
    crate(parts, H, 12.1, 2.0, { ry: -0.2 });
    barrel(parts, H, 9.6, 3.4, { ry: 0.2 });
    barrel(parts, H, 9.0, 3.9, { ry: 1.0, tipped: true });
    mineCart(parts, H, 15.6, 7.2, { ry: -0.25, track: 5 });
    pickaxe(parts, H, 12.6, 5.8, 0.6);
    lanternSpots.push(lanternPost(parts, H, 8.6, 4.8, -0.4));
    wagonWheel(parts, H, 16.6, 3.0, 0.9);
    // 左下：淘金槽、栅栏、枯树、提灯
    sluice(parts, H, -10.6, 6.2, { ry: 0.12, len: 3.4 });
    fence(parts, H, [[-6.9, 8.4], [-8.4, 4.6], [-12.4, 3.6], [-17.0, 4.4]], { step: 1.3, seed: 5 });
    deadTree(parts, H, -14.4, 6.8, { h: 3.4, seed: 3 });
    deadTree(parts, H, 18.6, -2.2, { h: 3.0, seed: 8 });
    deadTree(parts, H, -21.6, -7.5, { h: 2.8, seed: 12 });
    barrel(parts, H, -8.0, 6.9, { ry: 0.4 });
    crate(parts, H, -13.0, 7.6, { ry: 0.5 });
    lanternSpots.push(lanternPost(parts, H, -8.2, 3.9, Math.PI));
    // 低台上（气球轮的左边）：发射架旁边的火药箱、木桶
    crate(parts, H, -20.2, -0.4, { ry: 0.2, s: 0.5, stack: 2 });
    lanternSpots.push(lanternPost(parts, H, -15.4, 0.6, Math.PI * 0.75));
    // 右边台地：广告牌旁边
    barrel(parts, H, 12.4, -4.2, { ry: 0.1 });
    crate(parts, H, 13.2, -4.8, { ry: -0.4, s: 0.5 });
    for (const p of lanternSpots) bulbs.push({ x: p.x, y: p.y, z: p.z, group: 12 });
  }

  // ================= 合并不动的零件 =================
  {
    const add = (key, material, opt) => {
      const m = parts.build(key, material, opt);
      if (m) root.add(m);
      return m;
    };
    add('wood', mats.wood, { cast: true, receive: true });
    add('woodDark', mats.woodDark, { cast: true, receive: true });
    add('woodLight', mats.woodLight, { cast: true, receive: true });
    add('iron', mats.iron, { cast: true, receive: true });
    add('steel', mats.steel, { cast: true });
    add('brass', mats.brass, { cast: true });
    add('stone', mats.stone, { cast: true, receive: true });
    add('tunnel', mats.tunnel);
    add('gold', mats.gold, { cast: true });
    add('deadwood', mats.deadwood, { cast: true, receive: true });
    add('glassDark', mats.glassDark);
    add('red', mats.red, { cast: true });
    add('shutter', mats.shutter, { cast: true, receive: true });
    add('ore', mats.ore, { cast: true });
    add('stoneRock', mats.stoneRock, { cast: true, receive: true });
    add('ember', mats.ember);
    add('canvas', mats.canvas, { cast: true, receive: true });
    add('shadow', mats.shadowMat);
    add('lamp', mats.lamp);
    add('wire', mats.wire);
  }

  // ================= 淘金炮（转台 + 炮管）+ 瞄准虚线 =================
  const gun = new THREE.Group();
  gun.position.set(cannon.pivot.x, cannon.pivot.y, cannon.pivot.z);
  root.add(gun);
  const yawG = new THREE.Group();
  gun.add(yawG);
  const pitchG = new THREE.Group();
  yawG.add(pitchG);
  let muzzleFlash;
  {
    // 美术轮：转盘（铁圈 + 黄铜圈 + 一圈螺栓，固定在平台上）→ 木炮架（随方向转：底板 + 两片阶梯形的侧板 + 铁箍 + 耳轴盖 + 四个小铁轮）
    // → 青铜色的炮管（随俯角转：车床轮廓的炮身——炮尾球、加强箍、渐细的炮身、炮口的喇叭口，里面是黑的炮膛）
    const deckY = cannon.deck.y1 - cannon.pivot.y;
    const tt = [cyl(0.7, 0.74, deckY, deckY + 0.1, 28), cyl(0.5, 0.5, deckY + 0.1, deckY + 0.14, 24)];
    gun.add(new THREE.Mesh(merge(tt), mats.iron));
    const bolts = [];
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU;
      bolts.push(new THREE.CylinderGeometry(0.025, 0.025, 0.03, 6).translate(Math.cos(a) * 0.62, deckY + 0.11, Math.sin(a) * 0.62));
    }
    gun.add(new THREE.Mesh(merge([new THREE.TorusGeometry(0.71, 0.03, 6, 32).rotateX(Math.PI / 2).translate(0, deckY + 0.1, 0), ...bolts]), mats.brass));
    // 炮架
    const y0 = deckY + 0.14;
    const carriageWood = [];
    carriageWood.push(woodUV(box(-0.5, 0.5, y0, y0 + 0.12, -0.72, 0.5), 1.6));
    // 侧板：从后往前阶梯形升高，耳轴在最高的那一级
    const cheek = [
      [-0.72, 0],
      [0.5, 0],
      [0.5, 0.82],
      [0.32, 1.02],
      [0.1, 1.02],
      [-0.08, 0.84],
      [-0.3, 0.84],
      [-0.3, 0.6],
      [-0.52, 0.6],
      [-0.52, 0.38],
      [-0.72, 0.38],
    ];
    for (const sx of [-1, 1]) {
      const sh = new THREE.Shape();
      cheek.forEach(([z, y], i) => (i ? sh.lineTo(z, y + y0 + 0.12 - 0.02) : sh.moveTo(z, y + y0 + 0.12 - 0.02)));
      sh.closePath();
      const g = new THREE.ExtrudeGeometry(sh, { depth: 0.1, bevelEnabled: false }).rotateY(-Math.PI / 2).translate(sx > 0 ? 0.43 : -0.33, 0, 0);
      carriageWood.push(woodUV(g, 1.6));
    }
    const carriage = new THREE.Mesh(merge(carriageWood), mats.woodDark);
    carriage.castShadow = true;
    carriage.receiveShadow = true;
    yawG.add(carriage);
    const cIron = [];
    for (const sx of [-1, 1]) {
      const x = sx * 0.38;
      // 侧板外面两道铁箍、耳轴盖（半圆的铁带 + 两颗螺栓）
      for (const z of [-0.45, 0.28]) cIron.push(box(x - 0.065, x + 0.065, y0 + 0.1, y0 + 0.12 + (z > 0 ? 0.95 : 0.6), z - 0.03, z + 0.03));
      cIron.push(new THREE.TorusGeometry(0.1, 0.03, 6, 12, Math.PI).rotateY(Math.PI / 2).translate(x, 0, 0));
      // 小铁轮（炮架四角）
      for (const z of [-0.6, 0.38]) cIron.push(new THREE.CylinderGeometry(0.1, 0.1, 0.06, 14).rotateZ(Math.PI / 2).translate(sx * 0.56, y0 + 0.08, z));
    }
    const carIron = new THREE.Mesh(merge(cIron), mats.iron);
    carIron.castShadow = true;
    yawG.add(carIron);
    // 炮管（沿局部 +z）
    const len = cannon.barrel;
    const prof = [
      [0.0, -0.66],
      [0.06, -0.64],
      [0.075, -0.59],
      [0.04, -0.55],
      [0.05, -0.53],
      [0.2, -0.5],
      [0.27, -0.44],
      [0.29, -0.36],
      [0.32, -0.34],
      [0.32, -0.26],
      [0.29, -0.24],
      [0.28, 0.12],
      [0.3, 0.14],
      [0.3, 0.2],
      [0.26, 0.22],
      [0.22, len - 0.24],
      [0.235, len - 0.22],
      [0.235, len - 0.17],
      [0.22, len - 0.15],
      [0.25, len - 0.07],
      [0.27, len - 0.02],
      [0.27, len],
      [0.16, len],
      [0.15, len - 0.5],
      [0.0, len - 0.5],
    ];
    const barrelGeo = lathe(prof, 28).rotateX(Math.PI / 2);
    const bronze = std({ color: 0x8a6a3a, roughness: 0.32, metalness: 0.9 });
    const barrel = new THREE.Mesh(barrelGeo, bronze);
    barrel.castShadow = true;
    pitchG.add(barrel);
    // 炮膛里面（黑）
    const bore = new THREE.Mesh(new THREE.CircleGeometry(0.155, 18).translate(0, 0, len - 0.45), new THREE.MeshBasicMaterial({ color: 0x050302 }));
    barrel.add(bore);
    // 加强箍上的金边、炮身上一道「GOLD」字样的铭牌（一小块发光的金）
    const bands = new THREE.Mesh(merge([new THREE.TorusGeometry(0.322, 0.018, 6, 28).translate(0, 0, -0.3), new THREE.TorusGeometry(0.302, 0.016, 6, 28).translate(0, 0, 0.17), new THREE.TorusGeometry(0.272, 0.02, 6, 28).translate(0, 0, len - 0.01)]), mats.brass);
    barrel.add(bands);
    // 耳轴（横穿炮身的短轴，搁在侧板顶上）
    const axle = new THREE.Mesh(rod(V(-0.48, 0, 0), V(0.48, 0, 0), 0.075, 12), mats.iron);
    pitchG.add(axle);
    // 炮口里面一圈发光（打出一枚亮一下）
    muzzleFlash = new THREE.Mesh(new THREE.CircleGeometry(0.155, 18).translate(0, 0, len - 0.03), lit(0xffb040, { transparent: true, opacity: 0.0, depthWrite: false }));
    pitchG.add(muzzleFlash);
  }
  // 瞄准虚线：不计风的弹道（一串金点，往前「流」），玩家看着它扫过靶子 / 矿斗的那一下开炮，自己按风向袋修正。
  // 第二轮：炮自己动，玩家全靠这条线判断时机，所以做得更醒目：点更大更密、加法混合发光、一直往前流，落点一个光圈
  const AIM_N = 64;
  const aimGeo = new THREE.BufferGeometry();
  aimGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(AIM_N * 3), 3));
  aimGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(AIM_N * 3), 3));
  const aimMat = new THREE.PointsMaterial({ size: 0.3, map: dotSprite(), vertexColors: true, transparent: true, opacity: 1, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, toneMapped: false });
  const aimPts = new THREE.Points(aimGeo, aimMat);
  aimPts.frustumCulled = false;
  aimPts.renderOrder = 5;
  root.add(aimPts);
  // 落点光圈（贴着坡面，朝上）
  const aimRing = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.46, 32).rotateX(-Math.PI / 2), lit(0xffd060, { transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  aimRing.renderOrder = 5;
  root.add(aimRing);
  const aimBuf = [];

  // ================= 移动靶（跟着物理的滑车位置和翻转角度走） =================
  // 每个靶：grp 在铰链上（滑车下面，朝向 = 物理的 _q：侧转 turn × 往镜头这边翻 angle），plate 在吊杆头上，竖直、正对镜头。
  // 牌外一圈发光的靶圈 + 吊点一盏灯：立着时亮、呼吸；倒下（侧过去）就灭。在棚子里（hidden）不画
  const targetMeshes = [];
  {
    const bullMat = new THREE.MeshStandardMaterial({ map: bullseyeTexture(), roughness: 0.5, metalness: 0.25, emissive: 0xffffff, emissiveMap: bullseyeTexture(), emissiveIntensity: 0.18 });
    const panMat = new THREE.MeshStandardMaterial({ map: panTexture(), roughness: 0.35, metalness: 0.6, emissive: 0xffffff, emissiveMap: panTexture(), emissiveIntensity: 0.15 });
    const cactusMat = new THREE.MeshStandardMaterial({ map: cactusTexture(), roughness: 0.6, metalness: 0.1, emissive: 0x3a8a30, emissiveIntensity: 0.25 });
    // 圆牌：圆柱（轴沿局部 z），正面 / 背面的 UV 分别取贴图左 / 右半
    const discGeo = (r, ht) => {
      const geo = new THREE.CylinderGeometry(r, r, ht * 2, 40, 1);
      geo.rotateX(Math.PI / 2);
      const uv = geo.attributes.uv;
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const z = pos.getZ(i);
        if (Math.abs(Math.abs(z) - ht) < 1e-4 && Math.abs(geo.attributes.normal.getZ(i)) > 0.9) {
          const u = (pos.getX(i) / r) * 0.5 + 0.5;
          const v = (pos.getY(i) / r) * 0.5 + 0.5;
          // 背面从后面看是镜像的：u 反过来，图案不反
          uv.setXY(i, z > 0 ? u * 0.5 : 0.5 + (1 - u) * 0.5, v);
        } else uv.setXY(i, 0.02, 0.5);
      }
      return geo;
    };
    for (const t of targets.list) {
      const grp = new THREE.Group();
      grp.position.set(t.hinge.x, t.hinge.y, t.hinge.z);
      root.add(grp);
      const plate = new THREE.Group();
      plate.position.set(0, -t.drop, 0);
      grp.add(plate);
      const sh = t.shape;
      let mesh;
      if (t.kind === 'disc' || t.kind === 'pan') {
        const p = sh.parts[0];
        const geo = discGeo(p.r, p.ht);
        geo.translate(0, p.c[1], 0);
        mesh = new THREE.Mesh(geo, t.kind === 'pan' ? panMat : bullMat);
        if (t.kind === 'pan') {
          // 盘沿：一圈黄铜（两面都凸出一点）
          const rim = new THREE.Mesh(new THREE.TorusGeometry(p.r - 0.02, 0.05, 8, 40).translate(0, p.c[1], 0), mats.brass);
          plate.add(rim);
        }
      } else {
        const geos = sh.parts.map((p) => box(p.c[0] - p.h[0], p.c[0] + p.h[0], p.c[1] - p.h[1], p.c[1] + p.h[1], p.c[2] - p.h[2], p.c[2] + p.h[2]));
        mesh = new THREE.Mesh(merge(geos), cactusMat);
      }
      mesh.castShadow = true;
      plate.add(mesh);
      // 靶圈：牌外一圈发光的圈（两面都看得见），立着时亮
      const glowMat = lit(0xffd060);
      const cy = -sh.h / 2;
      const glow = new THREE.Mesh(new THREE.TorusGeometry(sh.r + 0.12, 0.07, 8, 48).translate(0, cy, 0), glowMat);
      plate.add(glow);
      // 吊点上一盏灯
      const bulb = new THREE.Mesh(ball(0.14, 0, 0.16, 0, 10, 8), glowMat);
      plate.add(bulb);
      // 打中时闪一下的光圈（加法混合）
      const halo = new THREE.Mesh(new THREE.RingGeometry(sh.r, sh.r + 0.35, 32), lit(0xffe080, { transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
      halo.position.set(0, cy, 0.08);
      plate.add(halo);
      // 吊杆 + 滑车（两个轮子骑在工字钢上）
      if (t.drop > 0) grp.add(new THREE.Mesh(rod(V(0, 0.02, 0), V(0, -t.drop, 0), 0.035, 6), mats.iron));
      const wheel = new THREE.Mesh(
        merge([
          ...[-0.13, 0.13].map((x) => new THREE.CylinderGeometry(0.08, 0.08, 0.05, 12).rotateX(Math.PI / 2).translate(x, 0.16, 0.09)),
          ...[-0.13, 0.13].map((x) => new THREE.CylinderGeometry(0.08, 0.08, 0.05, 12).rotateX(Math.PI / 2).translate(x, 0.16, -0.09)),
          box(-0.2, 0.2, -0.02, 0.1, -0.12, 0.12),
        ]),
        mats.brass,
      );
      grp.add(wheel);
      targetMeshes.push({ t, grp, plate, halo, glowMat });
    }
  }

  // ================= 小火车（美术轮：trainArt.js 精修的车头 / 矿斗 / 水罐车，辐条车轮全车一个 InstancedMesh、会转） =================
  const trainCars = [];
  let headLight;
  const wheelInst = []; // { tc, x, r, z, red }
  let wheelMesh = null;
  const rodMeshes = []; // 车头两侧的连杆（跟着动轮的曲柄转）
  let locoCrank = null;
  {
    const locoPaint = std({ color: 0x23503a, roughness: 0.38, metalness: 0.45 });
    const tankPaint = std({ color: 0x24483a, roughness: 0.4, metalness: 0.55 });
    const redPaint = std({ color: 0xa82a22, roughness: 0.45, metalness: 0.3 });
    const cabWood = std({ map: woodTexture('mid'), color: 0xb04a30, roughness: 0.7 });
    const glassDark = new THREE.MeshBasicMaterial({ color: 0x0c0806 });
    const lampMat = lit(0xfff0b0);
    const goldTrim = std({ color: 0xffc040, roughness: 0.25, metalness: 1.0, emissive: 0x7a4a00, emissiveIntensity: 0.5 });
    const hopperRed = std({ map: woodTexture('mid'), color: 0xd07050, roughness: 0.8 });
    const loco = locoArt();
    const hopA = hopperArt(HOPPER, false);
    const goldA = hopperArt(GOLD_HOPPER, true);
    const tankA = tankArt(TANK);
    const matOf = { paint: locoPaint, iron: mats.iron, black: mats.black, brass: mats.brass, wood: cabWood, woodDark: mats.woodDark, red: redPaint, glass: glassDark, lamp: lampMat, gold: goldTrim };
    // 上沿一圈（普通矿斗是铁，金矿斗是金）：进过币之后这一圈发光
    const rimGeo = (H) =>
      merge([
        box(-H.len / 2 - 0.015, H.len / 2 + 0.015, H.floorY + H.wallH - 0.035, H.floorY + H.wallH + 0.025, -H.wid / 2 - 0.025, -H.wid / 2 + 0.03),
        box(-H.len / 2 - 0.015, H.len / 2 + 0.015, H.floorY + H.wallH - 0.035, H.floorY + H.wallH + 0.025, H.wid / 2 - 0.03, H.wid / 2 + 0.025),
        box(-H.len / 2 - 0.025, -H.len / 2 + 0.03, H.floorY + H.wallH - 0.035, H.floorY + H.wallH + 0.025, -H.wid / 2, H.wid / 2),
        box(H.len / 2 - 0.03, H.len / 2 + 0.025, H.floorY + H.wallH - 0.035, H.floorY + H.wallH + 0.025, -H.wid / 2, H.wid / 2),
      ]);
    const hopRim = rimGeo(HOPPER);
    const goldRim = rimGeo(GOLD_HOPPER);
    const goldPile = merge([box(-GOLD_HOPPER.len / 2 + 0.1, GOLD_HOPPER.len / 2 - 0.1, GOLD_HOPPER.floorY, GOLD_HOPPER.floorY + 0.08, -GOLD_HOPPER.wid / 2 + 0.1, GOLD_HOPPER.wid / 2 - 0.1)]);
    const waterSign = shopSign('WATER', { w: 256, h: 80, ink: '#f4ead0', bg: '#1e3a2c' });
    const tankSignGeo = new THREE.PlaneGeometry(0.62, 0.2);
    const addGeos = (grp, geos, body) => {
      for (const [k, geo] of Object.entries(geos)) {
        const m = new THREE.Mesh(geo, k === 'body' ? body : matOf[k]);
        m.castShadow = k !== 'glass' && k !== 'lamp';
        m.receiveShadow = k === 'body' || k === 'paint' || k === 'wood';
        grp.add(m);
      }
    };
    let nh = 0;
    for (const car of train.pool) {
      const grp = new THREE.Group();
      grp.visible = false;
      root.add(grp);
      let rimMat = null;
      let woodMat = null;
      const tc = { car, grp, rimMat: null, woodMat: null, flash: 0 };
      let art;
      if (car.kind === 'hopper' || car.kind === 'gold') {
        const gold = car.kind === 'gold';
        art = gold ? goldA : hopA;
        // 每节自己一份木头材质：进过币之后整节车厢发暖光（自发光）
        woodMat = (gold ? mats.woodDark : nh++ % 2 ? hopperRed : mats.wood).clone();
        woodMat.emissive = new THREE.Color(0);
        addGeos(grp, art.geos, woodMat);
        // 金矿斗的木头在 geos 里叫 woodDark：换成这节自己的材质（才能单独发光）
        if (gold) for (const m of grp.children) if (m.material === mats.woodDark) m.material = woodMat;
        rimMat = gold ? lit(0xffc030) : std({ color: 0x3a3634, roughness: 0.5, metalness: 0.7, emissive: 0x000000 });
        grp.add(new THREE.Mesh(gold ? goldRim : hopRim, rimMat));
        if (gold) {
          const H = GOLD_HOPPER;
          // 两侧中间各一块发光的金牌（镜头从侧面看车厢，一眼认得出）
          grp.add(new THREE.Mesh(merge([-1, 1].map((sz) => box(-H.len * 0.22, H.len * 0.22, H.floorY + 0.14, H.floorY + H.wallH - 0.16, sz * (H.wid / 2 + 0.016), sz * (H.wid / 2 + 0.036)))), lit(0xffc838)));
          grp.add(new THREE.Mesh(goldPile, lit(0xffd040)));
          for (const sx of [-1, 1]) for (const sz of [-1, 1]) grp.add(new THREE.Mesh(ball(0.07, sx * (H.len / 2), H.floorY + H.wallH + 0.08, sz * (H.wid / 2), 8, 6), lit(0xfff0a0)));
        }
      } else if (car.kind === 'tank') {
        art = tankA;
        addGeos(grp, art.geos, null);
        for (const m of grp.children) if (m.material === locoPaint) m.material = tankPaint;
        const signMat = new THREE.MeshBasicMaterial({ map: waterSign, toneMapped: false });
        for (const sz of [-1, 1]) {
          const sg = new THREE.Mesh(tankSignGeo, signMat);
          sg.position.set(0.48, TANK.cy - 0.05, sz * (TANK.r + 0.03));
          if (sz < 0) sg.rotation.y = Math.PI;
          grp.add(sg);
        }
      } else {
        art = loco;
        addGeos(grp, art.geos, null);
        locoCrank = { tc, ...art.crank };
        // 连杆（两侧各一根，连着两个动轮的曲柄销）
        for (const s of [-1, 1]) {
          const len = art.crank.xs[1] - art.crank.xs[0];
          const m = new THREE.Mesh(merge([box(-0.04, len + 0.04, -0.025, 0.025, -0.015, 0.015), ball(0.035, 0, 0, 0, 8, 6), ball(0.035, len, 0, 0, 8, 6)]), mats.steel);
          m.castShadow = true;
          grp.add(m);
          rodMeshes.push({ m, s });
        }
        // 车灯的点光源不挂在车厢上：车厢出了隧道就藏起来，灯跟着藏的话场景里的灯数会变，着色器就得重新编译（卡一下）。
        // 灯一直在场景里，每帧挪到车头前面，火车在山里时亮度 0
        headLight = new THREE.PointLight(0xffd890, 0, 7, 1.6);
        root.add(headLight);
      }
      for (const w of art.wheels) wheelInst.push({ tc, ...w });
      tc.rimMat = rimMat;
      tc.woodMat = woodMat;
      trainCars.push(tc);
    }
    // 全车的辐条车轮：一个 InstancedMesh（半径用缩放；统一一种带配重的几何）
    const wg = spokedWheel(1, { w: 0.24, spokes: 10, counter: true });
    wheelMesh = new THREE.InstancedMesh(wg, std({ vertexColors: true, roughness: 0.5, metalness: 0.6 }), wheelInst.length);
    wheelMesh.castShadow = true;
    wheelMesh.frustumCulled = false;
    const cRed = new THREE.Color(0xb83020);
    const cIron = new THREE.Color(0x4a4440);
    wheelInst.forEach((w, i) => wheelMesh.setColorAt(i, w.red ? cRed : cIron));
    wheelMesh.instanceColor.needsUpdate = true;
    root.add(wheelMesh);
  }
  // 烟（车头烟囱）、汽笛的白汽、沙尘、火箭拖尾：一组粒子（Points，大小 / 透明度按寿命变）
  const PUFF_N = 160;
  const puffs = [];
  const puffGeo = new THREE.BufferGeometry();
  puffGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(PUFF_N * 3), 3));
  puffGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(PUFF_N * 3), 3));
  // 烟团：每颗自己的透明度（寿命越短越淡），所以不用 PointsMaterial（它只能整组一个透明度）
  puffGeo.setAttribute('alpha', new THREE.BufferAttribute(new Float32Array(PUFF_N), 1));
  puffGeo.setAttribute('psize', new THREE.BufferAttribute(new Float32Array(PUFF_N), 1));
  const puffMat = new THREE.ShaderMaterial({
    uniforms: { map: { value: puffSprite() }, uScale: { value: 400 } },
    vertexShader: `attribute float alpha; attribute float psize; attribute vec3 color; varying float vA; varying vec3 vC;
      uniform float uScale;
      void main() { vA = alpha; vC = color; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = psize * uScale / -mv.z; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform sampler2D map; varying float vA; varying vec3 vC;
      void main() { vec4 t = texture2D(map, gl_PointCoord); gl_FragColor = vec4(vC, t.a * vA); if (gl_FragColor.a < 0.01) discard; }`,
    transparent: true,
    depthWrite: false,
  });
  const puffPts = new THREE.Points(puffGeo, puffMat);
  puffPts.frustumCulled = false;
  root.add(puffPts);
  for (let i = 0; i < PUFF_N; i++) puffs.push({ life: 0, max: 1, x: 0, y: -99, z: 0, vx: 0, vy: 0, vz: 0, c: new THREE.Color() });
  let puffHead = 0;
  const puff = (x, y, z, vx, vy, vz, life, color) => {
    const p = puffs[puffHead];
    puffHead = (puffHead + 1) % PUFF_N;
    Object.assign(p, { x, y, z, vx, vy, vz, life, max: life });
    p.c.set(color);
  };
  // 火花（火箭尾焰、拖尾）：小一点、加法混合
  const SPARK_N = 220;
  const sparks = [];
  const sparkGeo = new THREE.BufferGeometry();
  sparkGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPARK_N * 3), 3));
  sparkGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(SPARK_N * 3), 3));
  const sparkPts = new THREE.Points(sparkGeo, new THREE.PointsMaterial({ size: 0.22, map: dotSprite(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  sparkPts.frustumCulled = false;
  root.add(sparkPts);
  for (let i = 0; i < SPARK_N; i++) sparks.push({ life: 0, max: 1, x: 0, y: -99, z: 0, vx: 0, vy: 0, vz: 0, c: new THREE.Color() });
  let sparkHead = 0;
  const spark = (x, y, z, vx, vy, vz, life, color) => {
    const p = sparks[sparkHead];
    sparkHead = (sparkHead + 1) % SPARK_N;
    Object.assign(p, { x, y, z, vx, vy, vz, life, max: life });
    p.c.set(color);
  };

  // ================= 风：风向袋、风车叶、风滚草、旗子 =================
  const socks = [];
  {
    const sockMat = new THREE.MeshStandardMaterial({ map: sockTexture(), roughness: 0.7, side: THREE.DoubleSide });
    const mk = (x, z, h) => {
      const y = land.H(x, z);
      parts.add('iron', rod(V(x, y - 0.2, z), V(x, y + h, z), 0.05, 8));
      const pivot = new THREE.Group();
      pivot.position.set(x, y + h, z);
      root.add(pivot);
      // 一截往外渐细的锥筒（局部 +x 方向），根部一个铁圈
      const geo = new THREE.CylinderGeometry(0.12, 0.26, 1.5, 14, 6, true);
      geo.rotateZ(Math.PI / 2);
      geo.translate(0.78, 0, 0);
      const sock = new THREE.Mesh(geo, sockMat);
      sock.castShadow = true;
      const base0 = geo.attributes.position.array.slice();
      pivot.add(sock, new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.025, 6, 16).rotateY(Math.PI / 2), mats.iron));
      bulbs.push({ x, y: y + h + 0.3, z, group: 11 });
      socks.push({ pivot, sock, base0, droop: 0, flap: Math.random() * 6 });
    };
    // 右山前沿（最显眼，正对镜头）、栈桥右头的桥台上、左边台地上
    mk(7.0, -6.6, 2.1);
    mk(-7.4, -10.2, 1.7);
    mk(3.0, -18.0, 1.8);
  }
  // 风车叶（左山的铁塔顶）
  const fan = new THREE.Group();
  {
    fan.position.copy(windmill.hub);
    root.add(fan);
    const blades = [];
    for (let i = 0; i < 12; i++) {
      const b = box(0.25, 1.35, -0.12, 0.12, -0.01, 0.01);
      b.rotateX(0.35);
      b.rotateZ((i / 12) * TAU);
      blades.push(b);
    }
    const bladeMesh = new THREE.Mesh(merge(blades), std({ color: 0xd8d0c0, roughness: 0.5, metalness: 0.3, side: THREE.DoubleSide }));
    bladeMesh.castShadow = true;
    fan.add(bladeMesh, new THREE.Mesh(ring(1.35, 0.03, V(0, 0, 0), V(0, 0, 1), 32, 4), mats.iron), new THREE.Mesh(ball(0.16, 0, 0, 0.05, 10, 8), mats.red));
    // 尾翼（跟着风向转，在 update 里摆）
  }
  const fanTail = new THREE.Mesh(merge([box(-1.4, -0.1, -0.03, 0.03, -0.02, 0.02), box(-1.6, -1.2, -0.35, 0.35, -0.01, 0.01)]), mats.red);
  fanTail.position.copy(windmill.hub);
  root.add(fanTail);
  let fanAngle = 0;
  // 风滚草：几团乱枝球，在沙地 / 台地上被风吹着滚
  const weeds = [];
  {
    const twig = [];
    let a = 3;
    const r = () => ((a = (a * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < 26; i++) {
      const th = r() * TAU;
      const ph = Math.acos(2 * r() - 1);
      const d = V(Math.sin(ph) * Math.cos(th), Math.cos(ph), Math.sin(ph) * Math.sin(th));
      const e = V(r() - 0.5, r() - 0.5, r() - 0.5).normalize();
      twig.push(rod(d.clone().multiplyScalar(0.42), e.multiplyScalar(0.38), 0.018, 3));
    }
    twig.push(new THREE.IcosahedronGeometry(0.3, 1));
    const geo = merge(twig);
    const mat = std({ color: 0x9a7a4a, roughness: 0.95, wireframe: false });
    const lanes = [
      { z: 3.2, x0: -26, x1: 26, ground: (x, z) => land.H(x, z) },
      { z: -21.5, x0: -24, x1: 24, ground: (x, z) => land.H(x, z) },
      { z: -4.2, x0: 8.6, x1: 26, ground: (x, z) => land.H(x, z) },
    ];
    for (let i = 0; i < lanes.length; i++) {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = true;
      m.scale.setScalar(0.8 + 0.4 * (i % 2));
      root.add(m);
      const ln = lanes[i];
      weeds.push({ m, lane: ln, x: ln.x0 + (ln.x1 - ln.x0) * ((i * 0.37) % 1), bounce: i * 1.3, spin: 0 });
    }
  }
  // 旗子：银行屋顶、栈桥两头（一面三角旗，顶点在着色器外每帧摆）
  const flags = [];
  {
    const flagMat = std({ color: 0xd8302a, roughness: 0.6, side: THREE.DoubleSide });
    const mk = (x, y, z, h) => {
      parts.add('iron', rod(V(x, y, z), V(x, y + h, z), 0.035, 6));
      const geo = new THREE.PlaneGeometry(1.0, 0.6, 8, 2);
      geo.translate(0.5, 0, 0);
      const m = new THREE.Mesh(geo, flagMat);
      m.position.set(x, y + h - 0.32, z);
      root.add(m);
      flags.push({ m, base0: geo.attributes.position.array.slice() });
    };
    if (bank) mk(bank.x1 - 0.1, bank.y1 + 0.85, bank.zf + 0.15, 0.9);
    if (bank) mk(bank.x0 + 0.1, bank.y1 + 0.85, bank.zf + 0.15, 0.9);
    mk(-train.portalX - 0.5, train.deckY + 3.4, train.z - 1.3, 1.4);
    mk(train.portalX + 0.5, train.deckY + 3.4, train.z - 1.3, 1.4);
  }
  // 再合并一次（风向袋、旗子的杆是后加进 parts 的）
  {
    const m = parts.build('iron', mats.iron, { cast: true });
    if (m) root.add(m);
  }
  // 沙尘：峡谷里飘着的细沙（点精灵，跟着风漂）
  const DUST_N = 160;
  const dustGeo = new THREE.BufferGeometry();
  const dustPos = new Float32Array(DUST_N * 3);
  const dustSeed = [];
  for (let i = 0; i < DUST_N; i++) {
    dustSeed.push({ x: (Math.random() - 0.5) * 30, y: Math.random(), z: -2 - Math.random() * 22, s: Math.random() });
  }
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({ color: 0xf0c890, size: 0.09, map: dotSprite(), transparent: true, opacity: 0.55, depthWrite: false }));
  dust.frustumCulled = false;
  root.add(dust);

  // ================= 银行招牌 =================
  if (bank) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(bank.sign.w * 0.6, bank.sign.w * 0.6 * 0.25), new THREE.MeshBasicMaterial({ map: shopSign('BANK'), toneMapped: false }));
    m.position.set(bank.sign.x, bank.sign.y, bank.sign.z + 0.01);
    root.add(m);
  }

  // ================= 火箭 =================
  const ROCKET_N = 8;
  const rocketMeshes = [];
  let goldRocket = null;
  {
    const c = cfg.rockets;
    const body = merge([cyl(c.radius, c.radius, -c.len / 2, c.len / 2 - 0.08, 10), new THREE.ConeGeometry(c.radius * 1.1, 0.2, 10).translate(0, c.len / 2 + 0.02, 0)]);
    const fins = merge([0, 1, 2, 3].map((k) => box(-0.01, 0.01, -c.len / 2, -c.len / 2 + 0.18, c.radius, c.radius + 0.12).rotateY((k * Math.PI) / 2)));
    const stick = rod(V(0, -c.len / 2, 0), V(0, -c.len / 2 - 0.7, 0), 0.015, 4);
    const paint = [0xff3a4a, 0x3a8aff, 0xff8a2a, 0x6cff5a].map((col) => std({ color: col, roughness: 0.4, metalness: 0.2 }));
    goldRocket = std({ color: 0xffc830, roughness: 0.2, metalness: 1.0, emissive: 0xff9a10, emissiveIntensity: 0.6 }); // 金火箭（金矿斗进筐）
    // 一个藏着的金火箭：让核心的着色器预热把金色材质也编译掉（第一次出金火箭时不卡）
    const warm = new THREE.Mesh(body, goldRocket);
    warm.visible = false;
    root.add(warm);
    for (let i = 0; i < ROCKET_N; i++) {
      const grp = new THREE.Group();
      grp.visible = false;
      grp.add(new THREE.Mesh(body, paint[i % paint.length]), new THREE.Mesh(fins, mats.brass), new THREE.Mesh(stick, mats.woodDark));
      const flame = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.45, 8).rotateX(Math.PI).translate(0, -c.len / 2 - 0.22, 0), lit(0xffb040, { transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }));
      grp.add(flame);
      root.add(grp);
      rocketMeshes.push({ grp, flame, id: -1, paint: paint[i % paint.length] });
    }
  }

  // ================= 气球轮（马车轮 + 一圈气球） =================
  const rg = range.ring;
  const wheelG = new THREE.Group();
  wheelG.position.set(rg.cx, rg.cy, rg.z);
  root.add(wheelG);
  const spin = new THREE.Group();
  wheelG.add(spin);
  const balloonState = { atlas: null, mesh: null, n: rg.n };
  let ringSuper = 0;
  {
    // 木头轮：轮辋（内圈，在气球后面一点）、12 根辐条、轮毂、铁箍
    const Rr = rg.R - rg.r * 0.78;
    const wheelWood = merge([new THREE.TorusGeometry(Rr, 0.16, 8, 60), new THREE.TorusGeometry(0.65, 0.2, 8, 24), ...Array.from({ length: rg.n }, (_, i) => rod(V(0, 0, 0), V(Math.cos((i / rg.n) * TAU) * Rr, Math.sin((i / rg.n) * TAU) * Rr, 0), 0.09, 6))]);
    const ww = new THREE.Mesh(wheelWood, mats.woodDark);
    ww.castShadow = true;
    spin.add(ww);
    spin.add(new THREE.Mesh(merge([new THREE.TorusGeometry(Rr + 0.16, 0.04, 6, 60), ball(0.35, 0, 0, 0.25, 14, 10)]), mats.brass));
    // 气球（一个 InstancedMesh）：拉长一点的球，正面画奖品标签（着色器里按局部坐标取标签图集）
    const at = balloonAtlas(wheelCfg.normal || [], wheelCfg.super || []);
    balloonState.atlas = at;
    const bg = new THREE.SphereGeometry(rg.r * 0.96, 24, 18);
    bg.scale(1, 1.08, 0.9);
    const cell = new Float32Array(rg.n);
    for (let i = 0; i < rg.n; i++) cell[i] = i;
    bg.setAttribute('aCell', new THREE.InstancedBufferAttribute(cell, 1));
    const bm = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.25, metalness: 0.05, emissive: 0x000000 });
    const uSuper = { value: 0 };
    bm.onBeforeCompile = (sh) => {
      sh.uniforms.uAtlas = { value: at.texture };
      sh.uniforms.uN = { value: at.n };
      sh.uniforms.uSuper = uSuper;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aCell;\nvarying vec3 vLoc;\nvarying float vCell;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLoc = position / ' + (rg.r * 0.96).toFixed(4) + ';\nvCell = aCell;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform sampler2D uAtlas;\nuniform float uN;\nuniform float uSuper;\nvarying vec3 vLoc;\nvarying float vCell;')
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
          // label on the front of the balloon (local +z), atlas row 0 = normal, row 1 = super
          {
            vec2 q = vLoc.xy * 0.56 + 0.5;
            float front = smoothstep(0.15, 0.35, vLoc.z);
            if (q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0 && front > 0.0) {
              float row = uSuper > 0.5 ? 0.0 : 0.5;
              vec4 lab = texture2D(uAtlas, vec2((vCell + q.x) / uN, row + q.y * 0.5));
              diffuseColor.rgb = mix(diffuseColor.rgb, lab.rgb, lab.a * front);
            }
            // highlight band
            diffuseColor.rgb *= 0.9 + 0.25 * smoothstep(0.4, 0.95, vLoc.y);
          }`,
        );
    };
    bm.customProgramCacheKey = () => 'm6balloon';
    const mesh = new THREE.InstancedMesh(bg, bm, rg.n);
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    spin.add(mesh);
    balloonState.mesh = mesh;
    balloonState.uSuper = uSuper;
    for (let i = 0; i < rg.n; i++) mesh.setColorAt(i, new THREE.Color(balloonColor(i, wheelCfg.normal[i], false)));
    mesh.instanceColor.needsUpdate = true;
    // 气球的绳子（从轮辋到气球底）
    const ropes = [];
    for (let i = 0; i < rg.n; i++) {
      const a = (i / rg.n) * TAU;
      ropes.push(rod(V(Math.cos(a) * Rr, Math.sin(a) * Rr, 0), V(Math.cos(a) * (rg.R - rg.r * 0.9), Math.sin(a) * (rg.R - rg.r * 0.9), 0), 0.02, 4));
    }
    spin.add(new THREE.Mesh(merge(ropes), mats.wire));
  }
  // 超级阶段：轮子外面一圈金光（加法混合的环）
  const superHalo = new THREE.Mesh(new THREE.RingGeometry(rg.R + rg.r * 0.9, rg.R + rg.r * 1.35, 72), lit(0xffd040, { transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  wheelG.add(superHalo);
  const balloonPop = new Float32Array(rg.n); // 炸开后的进度（0 = 好好的）
  const tmpM = new THREE.Matrix4();
  const tmpQ = new THREE.Quaternion();
  const tmpP = new THREE.Vector3();
  const tmpS = new THREE.Vector3();
  const tmpC = new THREE.Color();

  // ================= 灯泡（一组点精灵，按 group 分组追逐） =================
  const bulbPos = new Float32Array(bulbs.length * 3);
  const bulbCol = new Float32Array(bulbs.length * 3);
  bulbs.forEach((b, i) => bulbPos.set([b.x, b.y, b.z], i * 3));
  const bulbGeo = new THREE.BufferGeometry();
  bulbGeo.setAttribute('position', new THREE.BufferAttribute(bulbPos, 3));
  bulbGeo.setAttribute('color', new THREE.BufferAttribute(bulbCol, 3));
  const BULB_D = 0.2;
  const bulbMat = new THREE.PointsMaterial({ map: dotSprite(), vertexColors: true, size: BULB_D, sizeAttenuation: true, alphaTest: 0.4, toneMapped: false });
  const bulbMesh = new THREE.Points(bulbGeo, bulbMat);
  bulbMesh.frustumCulled = false;
  root.add(bulbMesh);
  // 计分灯牌的灯（另一组，单独上色）
  const galGeo = new THREE.BufferGeometry();
  galGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(gallery.lamps.flatMap((p) => [p.x, p.y, p.z])), 3));
  galGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(gallery.lamps.length * 3), 3));
  const galMesh = new THREE.Points(galGeo, new THREE.PointsMaterial({ map: dotSprite(), vertexColors: true, size: 0.36, sizeAttenuation: true, alphaTest: 0.3, toneMapped: false }));
  galMesh.frustumCulled = false;
  root.add(galMesh);

  // ================= 点光源（不投影）：矿洞口的油灯、银行、栈桥 =================
  const mineLamp = new THREE.PointLight(0xffa850, 14, 12, 1.6);
  mineLamp.position.set(0, base.top - 0.4, base.zw + 1.5);
  const bankLamp = new THREE.PointLight(0xffc880, 10, 9, 1.6);
  if (bank) bankLamp.position.set((bank.x0 + bank.x1) / 2, bank.floorY + 2.6, bank.zf + 1.4);
  const bridgeLamp = new THREE.PointLight(0xffb060, 9, 11, 1.6);
  bridgeLamp.position.set(0, train.deckY + 2.2, train.z + 2.0);
  const wheelLamp = new THREE.PointLight(0xffe0b0, 16, 16, 1.4);
  wheelLamp.position.set(rg.cx, rg.cy - 1, rg.z + 5);
  root.add(mineLamp, bankLamp, bridgeLamp, wheelLamp);
  // 营地的篝火（美术轮）：一盏不投影的暖光 + 两片交叉的火苗（加法混合，每帧闪），火星和烟走粒子
  const fireLight = new THREE.PointLight(0xff8a30, 7, 6.5, 1.6);
  const flames = [];
  {
    const fg = merge([new THREE.ConeGeometry(0.22, 0.7, 8, 1, true).translate(0, 0.35, 0), new THREE.ConeGeometry(0.13, 0.5, 8, 1, true).translate(0.06, 0.25, 0.04)]);
    const fm = lit(0xffa040, { transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    for (const f of fireSpots) {
      const m = new THREE.Mesh(fg, fm);
      m.position.set(f.x, f.y - 0.3, f.z);
      root.add(m);
      flames.push(m);
    }
    if (fireSpots[0]) fireLight.position.set(fireSpots[0].x, fireSpots[0].y + 0.4, fireSpots[0].z);
    root.add(fireLight);
  }
  for (const p of base.lamps) {
    const m = new THREE.Mesh(ball(0.12, p.x, p.y, p.z, 10, 8), mats.lamp);
    root.add(m);
  }

  // ================= 终极大奖三件套的换皮（核心在画面扩展之后才建 view.finale，第一帧做） =================
  function skinFinale(fv) {
    // 金库：底座外面套一层石砌的基座（下沿埋进银行的地坪）
    if (fv.vault && vault && bank) {
      const G = vault.geo;
      const geo = box(G.x - G.w / 2 - 0.35, G.x + G.w / 2 + 0.35, bank.floorY - 0.05, G.gateY - 0.35, G.z - G.d / 2 - 0.35, G.z + G.d / 2 + 0.3);
      const m = new THREE.Mesh(geo, mats.stone);
      m.receiveShadow = true;
      fv.vault.group.add(m);
    }
  }

  // ================= 每帧 =================
  let time = 0;
  let skinned = false;
  let lastShots = cannon.shots;
  let lastTrainPhase = train.phase;
  let whistleT = 0;
  const knockFlash = new Float32Array(targets.list.length);
  const tq = new THREE.Quaternion();
  const tq2 = new THREE.Quaternion();
  const ax = V(1, 0, 0);
  // 点精灵的大小按像素算：视角变了要重算（同第五关）
  const pointMats = [];
  const sized = (m) => {
    m.userData.base = m.size;
    pointMats.push(m);
    return m;
  };
  let lastFov = 0;
  let lastCamD = 0;
  const ay = V(0, 1, 0);

  for (const m of [bulbMat, galMesh.material, aimMat, sparkPts.material, dust.material]) sized(m);

  function popBalloon(i, sup, x, y, z) {
    if (i < 0 || i >= rg.n) return;
    balloonPop[i] = 1e-3;
    const seg = (sup ? wheelCfg.super : wheelCfg.normal)[i];
    const col = balloonColor(i, seg, sup);
    view.burst(x, y, z + 0.4, sup ? 90 : 60, col, 7);
    view.burst(x, y, z + 0.4, 30, 0xfff0c0, 4);
    for (let k = 0; k < 40; k++) {
      const a = Math.random() * TAU;
      const b = Math.random() * Math.PI - Math.PI / 2;
      const s = 3 + Math.random() * 5;
      spark(x, y, z + 0.5, Math.cos(a) * Math.cos(b) * s, Math.sin(b) * s + 1, Math.sin(a) * Math.cos(b) * s * 0.4, 0.9 + Math.random() * 0.6, BULB_COLORS[k % BULB_COLORS.length].getHex());
    }
  }

  return {
    land,
    sockPos: socks[0].pivot.position, // 教程高亮用：最显眼的那个风向袋
    framePoints: [
      ...land.framePoints,
      V(rg.cx - rg.R - rg.r, rg.cy, rg.z),
      V(rg.cx + rg.R + rg.r, rg.cy, rg.z),
      V(rg.cx, rg.cy + rg.R + rg.r, rg.z),
      // 发射架不进取景点：它在气球轮左下、贴着地，算进去的话左边界被它撑开，画面左上的 HUD 竖栏就压不下，会换成顶栏（少一截高度）
      // 第三轮：取景的顶由矿洞口招牌、银行招牌决定（气球轮挪到台地上之后它们是最高的）
      signTop,
      ...(bank ? [V(bank.x0, bank.top, bank.zf + 0.3), V(bank.x1, bank.top, bank.zf + 0.3)] : []),
    ],
    // 熄灯时（核心 view.setSpotlight）超级阶段聚光的东西：气球轮、发射架上的火箭
    get spotFocus() {
      return [wheelG, ...rocketMeshes.map((r) => r.grp)];
    },

    onEvent(e) {
      if (e.type === 'result' && e.index >= 0 && e.x !== undefined) {
        // 气球炸开：按奖品的颜色喷彩纸 + 烟花
        popBalloon(e.index, e.mode === 'super', e.x, e.y, (e.z ?? rg.z + 0.5) - 0.5);
      } else if (e.type === 'extScore') {
        if (e.x !== undefined) view.burst(e.x, e.y, e.z, 26, 0xffd060, 4);
      } else if (e.type === 'basket') {
        view.burst(e.x, e.y + 0.3, e.z, 18, 0xffd060, 3);
      }
    },

    update(dt, rules) {
      time += dt;
      // 长焦相机离得远（手机竖屏是宽度先满，更远）：雾的起止、天空球的大小、远裁剪面都按相机到取景中心的距离跟着变，
      // 不然整个画面泛紫（全在雾里）、或者相机跑到天空球外面去
      if (view.camera && view.controls) {
        const cam = view.camera;
        const d = cam.position.distanceTo(view.controls.target);
        if (Math.abs(d - lastCamD) > 0.5) {
          lastCamD = d;
          if (scene.fog) {
            scene.fog.near = d + 12;
            scene.fog.far = d + 140;
          }
          const r = cam.position.length() + 60;
          if (land.sky) land.sky.scale.setScalar(Math.max(1, r / 230));
          const far = Math.max(600, r * 2.2);
          if (cam.far !== far) {
            cam.far = far;
            cam.updateProjectionMatrix();
          }
        }
      }
      const sb = (rules && rules.superBlend) || 0;
      // 核心两侧的染色点光源（青 / 品红）换成油灯的暖色（核心每帧先设一遍，这里在它之后改）
      if (view.neonLights) {
        const tk = view.themeBlend || 0;
        const tc = view.themeColor || C_GOLD;
        view.neonLights[0].color.set(0xffa040).lerp(C_GOLD, sb).lerp(tc, tk);
        view.neonLights[1].color.set(0xff6030).lerp(C_GOLD, sb).lerp(tc, tk);
        M.ledL.color.set(0xffa040).lerp(C_GOLD, sb).lerp(tc, tk);
        M.ledR.color.set(0xff6030).lerp(C_GOLD, sb).lerp(tc, tk);
      }
      if (!skinned && view.finale) {
        skinned = true;
        skinFinale(view.finale);
      }

      // ---- 淘金炮 ----
      yawG.rotation.y = cannon.yaw * DEG;
      pitchG.rotation.x = cannon.pitch * DEG;
      const kick = cannon.kick;
      pitchG.position.set(0, 0, 0);
      pitchG.children[0].position.z = -0.12 * kick;
      muzzleFlash.material.opacity = kick;
      if (cannon.shots !== lastShots) {
        lastShots = cannon.shots;
        const e = cannon.exitPos();
        const d = cannon.dir;
        for (let k = 0; k < 6; k++) puff(e.x, e.y, e.z, d.x * 2 + (Math.random() - 0.5), d.y * 2 + 0.6, d.z * 2 + (Math.random() - 0.5), 0.9, 0xd8d0c8);
        mineLamp.intensity = 22;
      }
      mineLamp.intensity += (14 - mineLamp.intensity) * Math.min(1, dt * 6);
      {
        // 瞄准线每帧重算（炮一直在转）：点沿弹道均匀取，一串亮点往前流；离炮口越远越淡一点
        cannon.predict(aimBuf, 0.012);
        const n = aimBuf.length;
        const arr = aimGeo.attributes.position.array;
        const col = aimGeo.attributes.color.array;
        const flow = (time * 3) % 1;
        for (let i = 0; i < AIM_N; i++) {
          const u = (i + flow) / AIM_N; // 0 ~ 1 沿弹道
          const f = u * (n - 1);
          const k = Math.min(n - 2, Math.floor(f));
          const a0 = aimBuf[Math.max(0, k)];
          const a1 = aimBuf[Math.max(0, k + 1)];
          if (!a0 || !a1) {
            arr[i * 3 + 1] = -99;
            continue;
          }
          const w = f - k;
          arr[i * 3] = a0.x + (a1.x - a0.x) * w;
          arr[i * 3 + 1] = a0.y + (a1.y - a0.y) * w;
          arr[i * 3 + 2] = a0.z + (a1.z - a0.z) * w;
          const b = (i % 4 === 0 ? 1 : 0.55) * (1 - 0.35 * u);
          col[i * 3] = b;
          col[i * 3 + 1] = 0.8 * b;
          col[i * 3 + 2] = 0.3 * b;
        }
        aimGeo.attributes.position.needsUpdate = true;
        aimGeo.attributes.color.needsUpdate = true;
        const e = aimBuf[n - 1];
        if (e) {
          aimRing.position.set(e.x, Math.max(e.y, L.heightAt(e.x, Math.min(e.z, L.wallZ - 0.05))) + 0.06, e.z);
          aimRing.scale.setScalar(1 + 0.15 * Math.sin(time * 8));
        }
      }

      // ---- 移动靶 ----
      for (let i = 0; i < targetMeshes.length; i++) {
        const { t, grp, halo, glowMat } = targetMeshes[i];
        grp.visible = !t.hidden;
        grp.position.set(t.hinge.x, t.hinge.y, t.hinge.z);
        // 和 targets.js 的 _q 同一个式子：侧转 turn × 往镜头这边翻 angle
        tq.setFromAxisAngle(ay, t.turn);
        tq2.setFromAxisAngle(ax, t.angle);
        grp.quaternion.copy(tq).multiply(tq2);
        knockFlash[i] = Math.max(0, knockFlash[i] - dt * 2);
        if (t.flash > 0.95 && knockFlash[i] < 0.5) knockFlash[i] = 1;
        halo.material.opacity = knockFlash[i] * 0.9;
        halo.scale.setScalar(1 + (1 - knockFlash[i]) * 1.2);
        const on = t.state === 'up' || t.state === 'rise' ? 1 : t.state === 'fall' ? Math.max(0, 1 - t.t / 0.3) : 0;
        const k = on * (0.75 + 0.25 * Math.sin(time * 5 + i * 1.3));
        glowMat.color.setRGB(0.16 + 0.84 * k, 0.09 + 0.73 * k, 0.04 + 0.26 * k);
      }
      // 计分灯牌：打倒了的靶子亮；全中之后、立起来之前全部闪
      {
        const col = galGeo.attributes.color;
        const all = targets.resetT > 0;
        for (let i = 0; i < targets.list.length; i++) {
          const t = targets.list[i];
          const on = all ? Math.sin(time * 14) > 0 : t.state === 'fall' || t.state === 'down';
          const f = 0.5 + 0.5 * Math.sin(time * 8 + i);
          if (on) col.setXYZ(i, 1, 0.75 + 0.2 * f, 0.2);
          else col.setXYZ(i, 0.18, 0.1, 0.05);
        }
        col.needsUpdate = true;
      }

      // ---- 小火车 ----
      for (const tc of trainCars) {
        const { car, grp, rimMat } = tc;
        grp.position.set(car.x, train.deckY, train.z);
        grp.visible = car.used && Math.abs(car.x) < train.portalX + 6.4;
        if (!rimMat || !grp.visible) continue;
        // 这节这一趟进过币了：上沿亮起来（刚进的那一下闪），玩家一看就知道「这节中了，换下一节」
        if (car.scored && tc.flash === 0) tc.flash = 1;
        if (!car.scored) tc.flash = 0;
        else tc.flash = Math.max(0.001, tc.flash - dt * 1.5);
        const k = car.scored ? 0.75 + 0.25 * Math.sin(time * 9) + tc.flash * 0.8 : 0;
        if (tc.woodMat && tc.woodMat.emissive) tc.woodMat.emissive.setRGB(0.45 * k, 0.3 * k, 0.05 * k);
        // 进过币的那节冒金光（火星往上飘）
        if (car.scored && Math.abs(car.x) < train.portalX && Math.random() < dt * 14) {
          const H = car.dim;
          spark(car.x + (Math.random() - 0.5) * H.len, train.deckY + H.floorY + H.wallH + 0.1, train.z + (Math.random() - 0.5) * H.wid, (Math.random() - 0.5) * 0.6, 1.5 + Math.random(), 0, 0.7, car.kind === 'gold' ? 0xffe060 : 0xffc040);
        }
        if (car.kind === 'gold') rimMat.color.setRGB(1, 0.75, 0.19).multiplyScalar(car.scored ? 1 + k * 0.6 : 0.55 + 0.45 * Math.sin(time * 4) ** 2);
        else {
          rimMat.color.set(car.scored ? 0xffc040 : 0x3a3634);
          rimMat.emissive.setRGB(k, k * 0.72, k * 0.15);
        }
      }
      // 车轮：按车厢的位置转（滚过的距离 / 半径），藏着的车厢的轮子缩成 0
      for (let i = 0; i < wheelInst.length; i++) {
        const w = wheelInst[i];
        const { car, grp } = w.tc;
        if (!grp.visible) {
          tmpS.setScalar(1e-4);
          tmpM.compose(tmpP.set(0, -50, 0), tmpQ.identity(), tmpS);
        } else {
          tmpQ.setFromAxisAngle(V(0, 0, 1), -car.x / w.r);
          tmpS.set(w.r, w.r, 0.3);
          tmpM.compose(tmpP.set(car.x + w.x, train.deckY + w.r, train.z + w.z), tmpQ, tmpS);
        }
        wheelMesh.setMatrixAt(i, tmpM);
      }
      wheelMesh.instanceMatrix.needsUpdate = true;
      const loco = train.loco;
      if (locoCrank) {
        // 连杆：两个动轮同相位，曲柄销在半径 r 的圆上；两侧差 90°
        const a = -loco.x / 0.3;
        for (const { m, s } of rodMeshes) {
          const aa = a + (s > 0 ? Math.PI / 2 : 0);
          m.position.set(locoCrank.xs[0] + Math.cos(aa) * locoCrank.r, locoCrank.y + Math.sin(aa) * locoCrank.r, s * locoCrank.z);
        }
      }
      if (train.phase !== lastTrainPhase) {
        if (train.phase === 'run') whistleT = 1.2; // 出隧道鸣一声笛
        lastTrainPhase = train.phase;
      }
      headLight.intensity = train.visible ? 16 : 0;
      headLight.position.set(loco.x + 1.6, train.deckY + 1.22, train.z);
      const stackX = loco.x + 0.86;
      if (train.visible && Math.abs(stackX) < train.portalX && Math.random() < dt * (train.v > 0.1 ? 14 : 5)) puff(stackX, train.deckY + 1.75, train.z, -train.v * 0.4 + wind.w * 0.2, 1.4, 0, 1.6, 0x8a807a);
      if (whistleT > 0) {
        whistleT -= dt;
        if (Math.random() < dt * 30) puff(loco.x - 0.05, train.deckY + 1.4, train.z, wind.w * 0.15, 2.2, 0, 0.8, 0xf4f0ea);
      }

      // ---- 篝火 ----
      for (let i = 0; i < flames.length; i++) {
        const f = fireSpots[i];
        const k = 0.85 + 0.25 * Math.sin(time * 17 + i) * Math.sin(time * 7.3);
        flames[i].scale.set(1, k, 1);
        flames[i].rotation.y = time * 2;
        if (Math.random() < dt * 22) spark(f.x + (Math.random() - 0.5) * 0.25, f.y - 0.1, f.z + (Math.random() - 0.5) * 0.25, (Math.random() - 0.5) * 0.4 + wind.w * 0.1, 1.6 + Math.random() * 1.2, (Math.random() - 0.5) * 0.4, 0.5 + Math.random() * 0.4, 0xff9a30);
        if (Math.random() < dt * 3) puff(f.x, f.y + 0.5, f.z, wind.w * 0.25, 0.7, 0, 2.4, 0x5a524c);
      }
      fireLight.intensity = 7 * (0.85 + 0.2 * Math.sin(time * 13) * Math.sin(time * 5.1));
      // ---- 风：风向袋、风车、风滚草、旗子、沙尘 ----
      const w = wind.w;
      const wk = wind.strength;
      for (const s of socks) {
        // 风向袋朝下风向（+x 吹就指向 +x），风越大越平，风小就耷拉下来
        const dir = w >= 0 ? 0 : Math.PI;
        s.pivot.rotation.y += (dir - s.pivot.rotation.y) * Math.min(1, dt * 2.5);
        const droop = (1 - Math.min(1, wk * 1.3)) * 1.25;
        s.droop += (droop - s.droop) * Math.min(1, dt * 3);
        s.flap += dt * (3 + wk * 9);
        s.pivot.rotation.z = -s.droop + 0.06 * Math.sin(s.flap) * wk;
        // 袋子本身：风小时往下塌（顶点往局部 -y 弯）
        const arr = s.sock.geometry.attributes.position.array;
        for (let i = 0; i < arr.length; i += 3) {
          const x = s.base0[i];
          const u = Math.max(0, x / 1.55);
          arr[i] = s.base0[i] * (0.82 + 0.18 * wk);
          arr[i + 1] = s.base0[i + 1] * (0.6 + 0.4 * wk) - u * u * (1 - wk) * 0.35 + 0.04 * Math.sin(s.flap * 1.7 - u * 6) * wk * u;
          arr[i + 2] = s.base0[i + 2] * (0.6 + 0.4 * wk);
        }
        s.sock.geometry.attributes.position.needsUpdate = true;
      }
      fanAngle += dt * (0.4 + Math.abs(w) * 1.3);
      fan.rotation.set(0, w >= 0 ? -Math.PI / 2 : Math.PI / 2, 0);
      fan.rotateZ(fanAngle);
      fanTail.rotation.y = w >= 0 ? -Math.PI / 2 : Math.PI / 2;
      for (const wd of weeds) {
        const ln = wd.lane;
        const sp = w * 0.55 + Math.sign(w || 1) * 0.15;
        wd.x += sp * dt;
        if (wd.x > ln.x1) wd.x = ln.x0;
        if (wd.x < ln.x0) wd.x = ln.x1;
        wd.bounce += dt * (2 + Math.abs(sp) * 2);
        const y = ln.ground(wd.x, ln.z) + 0.35 + Math.abs(Math.sin(wd.bounce)) * 0.25 * Math.min(1, Math.abs(sp));
        wd.spin += (sp * dt) / 0.4;
        wd.m.position.set(wd.x, y, ln.z + Math.sin(wd.bounce * 0.3) * 0.4);
        wd.m.rotation.set(wd.bounce * 0.2, 0, -wd.spin);
      }
      for (const f of flags) {
        const arr = f.m.geometry.attributes.position.array;
        f.m.rotation.y = w >= 0 ? 0 : Math.PI;
        for (let i = 0; i < arr.length; i += 3) {
          const u = f.base0[i];
          arr[i] = u * (0.75 + 0.25 * wk);
          arr[i + 1] = f.base0[i + 1] * (1 - u * 0.45) - (1 - wk) * u * 0.35;
          arr[i + 2] = Math.sin(time * (4 + 6 * wk) - u * 5) * 0.12 * u;
        }
        f.m.geometry.attributes.position.needsUpdate = true;
      }
      {
        const arr = dustPos;
        for (let i = 0; i < DUST_N; i++) {
          const d = dustSeed[i];
          d.x += (w * 0.9 + 0.2 * Math.sin(time + i)) * dt;
          if (d.x > 15) d.x -= 30;
          if (d.x < -15) d.x += 30;
          const s = L.wallZ - d.z;
          const yb = s > 0 && s < L.len ? L.heightAt(Math.max(-5.8, Math.min(5.8, d.x)), d.z) : land.H(d.x, d.z);
          arr[i * 3] = d.x;
          arr[i * 3 + 1] = yb + 0.3 + d.y * 2.2 + 0.2 * Math.sin(time * 0.7 + d.s * 9);
          arr[i * 3 + 2] = d.z;
        }
        dustGeo.attributes.position.needsUpdate = true;
        dust.material.opacity = 0.2 + 0.5 * wk;
      }

      // ---- 火箭 ----
      const used = new Set();
      for (const rk of range.rockets) {
        let slot = rocketMeshes.find((r) => r.id === rk.id);
        if (!slot) slot = rocketMeshes.find((r) => r.id < 0 || !range.rockets.some((q) => q.id === r.id));
        if (!slot) continue;
        slot.id = rk.id;
        used.add(slot);
        slot.grp.visible = true;
        slot.grp.children[0].material = rk.gold ? goldRocket : slot.paint;
        const pad = cfg.rockets.pads[rk.tube % cfg.rockets.pads.length];
        if (rk.state === 'fuse') {
          slot.grp.position.set(pad.x, pad.y, rg.z);
          slot.grp.rotation.set(0, 0, rk.tilt);
          slot.flame.visible = false;
          // 引信的火星
          if (Math.random() < dt * 30) spark(pad.x, pad.y - 0.4, rg.z + 0.12, (Math.random() - 0.5) * 2, Math.random() * 2, 0.5, 0.35, 0xffc040);
        } else {
          slot.grp.position.set(rk.x, rk.y, rg.z);
          slot.grp.rotation.set(0, 0, rk.angle);
          slot.flame.visible = rk.state === 'burn';
          slot.flame.scale.set(1, 0.8 + Math.random() * 0.5, 1);
          // 拖尾：燃烧时一串火星，滑翔时稀一点
          const n = rk.state === 'burn' ? 3 : 1;
          const a = rk.angle - Math.PI / 2;
          for (let k = 0; k < n * (rk.gold ? 2 : 1); k++) spark(rk.x + Math.cos(a) * 0.4, rk.y + Math.sin(a) * 0.4, rg.z, Math.cos(a) * 2 + (Math.random() - 0.5), Math.sin(a) * 2 + (Math.random() - 0.5), 0, 0.5 + Math.random() * 0.3, rk.gold ? 0xffe040 : rk.state === 'burn' ? 0xffa030 : 0xffe0a0);
          if (rk.state === 'burn' && Math.random() < dt * 20) puff(rk.x, rk.y, rg.z, 0, 0.5, 0, 1.0, 0x8a8078);
        }
      }
      for (const r of rocketMeshes) {
        if (!used.has(r)) {
          r.grp.visible = false;
          r.id = -1;
        }
      }

      // ---- 气球轮 ----
      spin.rotation.z = rg.phase;
      const sup = range.superMode;
      ringSuper += ((sup ? 1 : 0) - ringSuper) * Math.min(1, dt * 3);
      balloonState.uSuper.value = ringSuper;
      superHalo.material.opacity = ringSuper * (0.35 + 0.2 * Math.sin(time * 6));
      superHalo.rotation.z = -rg.phase * 0.3;
      {
        const mesh = balloonState.mesh;
        for (let i = 0; i < rg.n; i++) {
          // 物理里的「炸开」（rocket.js 的 popped）+ 画面自己的进度：先缩没，再慢慢充起来
          const pp = rg.popped[i];
          let k = 1;
          if (pp > 0) {
            const u = pp / cfg.rockets.reinflate;
            k = u < 0.15 ? 0 : Math.min(1, (u - 0.15) / 0.85) ** 0.6;
          }
          const a = (i / rg.n) * TAU;
          const bob = 1 + 0.03 * Math.sin(time * 2.3 + i * 1.7);
          tmpP.set(Math.cos(a) * rg.R, Math.sin(a) * rg.R, 0);
          // 美术轮：气球一直是正的（抵消轮子的转角），奖品字不会转到倒着
          tmpQ.setFromAxisAngle(V(0, 0, 1), -rg.phase);
          tmpS.setScalar(Math.max(1e-3, k * bob));
          tmpM.compose(tmpP, tmpQ, tmpS);
          mesh.setMatrixAt(i, tmpM);
          const seg = (ringSuper > 0.5 ? wheelCfg.super : wheelCfg.normal)[i];
          tmpC.set(balloonColor(i, seg, ringSuper > 0.5));
          mesh.setColorAt(i, tmpC);
        }
        mesh.instanceMatrix.needsUpdate = true;
        mesh.instanceColor.needsUpdate = true;
      }

      // ---- 粒子 ----
      {
        const pa = puffGeo.attributes.position.array;
        const ca = puffGeo.attributes.color.array;
        for (let i = 0; i < PUFF_N; i++) {
          const p = puffs[i];
          if (p.life <= 0) {
            pa[i * 3 + 1] = -99;
            continue;
          }
          p.life -= dt;
          p.vx += w * 0.5 * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.z += p.vz * dt;
          p.vy *= 1 - dt * 0.8;
          const u = Math.max(0, p.life / p.max);
          pa[i * 3] = p.x;
          pa[i * 3 + 1] = p.y;
          pa[i * 3 + 2] = p.z;
          ca[i * 3] = p.c.r;
          ca[i * 3 + 1] = p.c.g;
          ca[i * 3 + 2] = p.c.b;
          puffGeo.attributes.alpha.array[i] = 0.55 * u * Math.min(1, (1 - u) * 6);
          puffGeo.attributes.psize.array[i] = 0.5 + (1 - u) * 1.4;
        }
        puffGeo.attributes.position.needsUpdate = true;
        puffGeo.attributes.color.needsUpdate = true;
        puffGeo.attributes.alpha.needsUpdate = true;
        puffGeo.attributes.psize.needsUpdate = true;
        const sa = sparkGeo.attributes.position.array;
        const sc = sparkGeo.attributes.color.array;
        for (let i = 0; i < SPARK_N; i++) {
          const p = sparks[i];
          if (p.life <= 0) {
            sa[i * 3 + 1] = -99;
            continue;
          }
          p.life -= dt;
          p.vy -= 6 * dt;
          p.x += p.vx * dt;
          p.y += p.vy * dt;
          p.z += p.vz * dt;
          const u = Math.max(0, p.life / p.max);
          sa[i * 3] = p.x;
          sa[i * 3 + 1] = p.y;
          sa[i * 3 + 2] = p.z;
          sc[i * 3] = p.c.r * u;
          sc[i * 3 + 1] = p.c.g * u;
          sc[i * 3 + 2] = p.c.b * u;
        }
        sparkGeo.attributes.position.needsUpdate = true;
        sparkGeo.attributes.color.needsUpdate = true;
      }

      // ---- 灯泡：分组追逐，超级阶段变金 ----
      {
        const col = bulbGeo.attributes.color;
        const step = Math.floor(time * 6);
        for (let i = 0; i < bulbs.length; i++) {
          const b = bulbs[i];
          const on = (i + step + b.group) % 4 !== 0;
          const base = BULB_COLORS[(i + b.group) % BULB_COLORS.length];
          tmpC.copy(base).lerp(C_WARM, 0.35).lerp(C_GOLD, sb);
          const k = on ? 1 : 0.25;
          col.setXYZ(i, tmpC.r * k, tmpC.g * k, tmpC.b * k);
        }
        col.needsUpdate = true;
        const fov = view.camera ? view.camera.fov : 40;
        if (fov !== lastFov) {
          lastFov = fov;
          for (const m of pointMats) m.size = m.userData.base / Math.tan((fov * DEG) / 2);
          puffMat.uniforms.uScale.value = (view.renderer ? view.renderer.domElement.height : 800) / 2 / Math.tan((fov * DEG) / 2);
        }
      }
    },
  };
}
