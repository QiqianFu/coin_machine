// 第五关的进币口：照第三关的款式做（m3/view.js 的 _buildRails），只有左边一条。
//   进币盒  坐在左侧墙顶上、背靠左立柱的斜顶盒子（亮面蓝色烤漆），轨道的上端藏在里面；
//           正面一块「投币」牌子，牌子上下各一排追逐的小灯；斜顶和外侧面贴斜条纹板；几条棱压金边；
//           盒顶靠外的那一角一个金色灯座 + 大信号灯（每放进一枚硬币闪一下）；朝里那一面上一道深色的出币缝
//   轨道    三关共用的 CoinRailView（镀铬的金属片 + 金色包边），静态零件按材质合并成两个网格
//   斜撑    两根并排的镀铬圆杆，从左侧墙的内侧面顶住轨道靠出口的那一段，墙上一块金色的安装座
// 全部按 rail.from / to / dir / axis 摆（由 level5.js 的 rail 段 exit / length / pitch / yaw 换算来），改了参数画面跟着变。
// 第三关的盒子尺寸是写死的，这里按轨道算：盒子朝里那一面贴着墙的内沿（第五关的左立柱正面在这一带有一串灯，
// 盒子往里让的话那串灯会露出来、蹭到轨道），盒顶的坡度至少要盖住刚出现的那枚硬币。
//
// 用法（m5/view.js）：const inlet = buildInlet({ scene, view, sim, cfg, M, parts, root }); 每帧 inlet.update(dt, time, rules)
import * as THREE from 'three';
import { CoinRailView } from '../common/coinRailView.js';
import { box, cyl, rod, prism, quad } from './kit.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const BLUE = 0x2a6cf0; // 同第三关左边的进币盒
const GOLD = 0xffc94a;
const FONT_CJK = '"PingFang SC", "Microsoft YaHei", "Noto Sans SC", "Helvetica Neue", sans-serif';
const TAU = Math.PI * 2;

const C_WARM = new THREE.Color(1, 0.8, 0.35);
const C_FLASH = new THREE.Color(1.3, 1.3, 1.1);
const C_SIGNAL = new THREE.Color(0.3, 1.0, 0.45);
const C_SUPER = new THREE.Color(1.0, 0.76, 0.23);

export function buildInlet({ scene, view, sim, cfg, M, parts, root }) {
  const g = cfg.geo;
  const rail = sim.ext.rail;
  const R = cfg.coin.radius;
  const d = rail.dir;
  const F = rail.from;
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const xWall = -g.halfW; // 左侧墙的内侧面
  const yTop = g.sideH; // 左侧墙的墙顶
  const pylonZ = sim.layout.glassZ1; // 左立柱的正面
  const BACK = g.halfW + g.sideT + 0.3; // 机身外壳的半宽（和 cabinet.js 一致）

  // ---- 轨道：共用零件，金属片 / 包边的材质同第三关 ----
  const plateMat = new THREE.MeshStandardMaterial({ color: 0xdfe5ee, roughness: 0.22, metalness: 1.0, envMapIntensity: 1.3 });
  const railView = new CoinRailView({ scene, view, mats: M, rail, box: false, plateMat, accent: GOLD });
  compactRail(railView);

  // 沿轨道量 s 处的硬币中心
  const at = (s) => V(F.x + d.x * s, F.y + d.y * s, F.z + d.z * s);
  const xi = xWall; // 盒子朝里的那一面
  const sIn = (xi - F.x) / d.x;
  const pIn = at(sIn); // 硬币中心线穿过这一面的地方
  if (pIn.y - R - 0.06 < yTop) console.warn(`[第五关] 进币轨经过墙内沿时太低（硬币中心 y = ${pIn.y.toFixed(2)}，要高于 ${(yTop + R + 0.06).toFixed(2)}）：轨底会扎进墙顶`);
  if (F.x + R * Math.abs(d.x) > xi) console.warn('[第五关] 进币轨的上端伸出了进币盒（轨道太短或太陡）：硬币出现的那一瞬间会被看见');

  // ---- 进币盒的尺寸 ----
  // 朝里那一面的高度：盖过轨道上的硬币，而且牌子上面那排灯放得下（第三关是墙顶以上 1.35）
  const yi = Math.max(pIn.y + R + 0.24, yTop + 1.34);
  // 盒顶的坡度（里低外高）：默认同第三关（0.58），刚出现的那枚硬币的整个圆面都要盖住
  const up = new THREE.Vector3().crossVectors(V(d.x, d.y, d.z), V(rail.axis.x, 0, rail.axis.z)).normalize();
  if (up.y < 0) up.negate();
  let k = 0.58;
  let xMin = F.x;
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * TAU;
    const x = F.x + R * (Math.cos(a) * d.x + Math.sin(a) * up.x);
    const y = F.y + R * (Math.cos(a) * d.y + Math.sin(a) * up.y);
    xMin = Math.min(xMin, x);
    if (x < xi - 0.05) k = Math.max(k, (y + 0.1 - yi) / (xi - x));
  }
  const xo = Math.min(-BACK, xMin - 0.08); // 朝外的那一面：和机身外侧齐平
  const yo = yi + k * (xi - xo);
  const topAt = (x) => yi + k * (xi - x); // 盒顶在 x 处的高度
  // 前后：背面埋进左立柱一点，正面在轨道前面 0.5
  const zLo = Math.min(F.z, pIn.z);
  const zHi = Math.max(F.z, pIn.z);
  const z0 = Math.min(pylonZ - 0.02, zLo - 0.5);
  const z1 = zHi + 0.5;
  const zv = Math.max(z0, pylonZ); // 露在立柱外面的那一截的后沿
  const zc = (zv + z1) / 2;
  const w = xi - xo;

  // ---- 盒身：亮面的蓝色烤漆（同第三关的 paint 材质） ----
  const paintMat = new THREE.MeshPhysicalMaterial({ color: BLUE, metalness: 0.1, roughness: 0.45, clearcoat: 0.8, clearcoatRoughness: 0.18 });
  const shell = new THREE.Mesh(
    prism(
      [
        [xo, yTop],
        [xi, yTop],
        [xi, yi],
        [xo, yo],
      ],
      z0,
      z1,
    ),
    paintMat,
  );
  shell.castShadow = true;
  shell.receiveShadow = true;
  root.add(shell);
  // 朝里那一面上的出币缝（深色的口子，轨道从这里伸出来）
  parts.add('dark', box(xi, xi + 0.012, pIn.y - R - 0.12, pIn.y + R + 0.02, pIn.z - 0.16, pIn.z + 0.16));

  // ---- 贴片：正面的「投币」牌子、斜顶和外侧面的条纹板（一张小贴图，一个材质） ----
  const tex = inletTexture();
  const decoMat = new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.55, roughness: 0.45, metalness: 0.15 });
  const UV_LABEL = [0.5 / 512, 0.5 / 256, 255.5 / 512, 255.5 / 256];
  const UV_STRIPE = [256.5 / 512, 0.5 / 256, 511.5 / 512, 255.5 / 256];
  const deco = [];
  {
    const s = Math.min(0.96, w - 0.24);
    const cx = (xi + xo) / 2;
    const cy = yTop + 0.62;
    deco.push(quad(cx - s / 2, cx + s / 2, cy - s / 2, cy + s / 2, z1 + 0.012, UV_LABEL));
  }
  {
    const len = Math.hypot(w, yo - yi);
    const dz = z1 - zv;
    const strip = quad(-len / 2 + 0.05, len / 2 - 0.05, -dz / 2 + 0.05, dz / 2 - 0.05, 0, UV_STRIPE);
    strip.rotateX(-Math.PI / 2); // 平放，朝上
    strip.rotateZ(-Math.atan2(yo - yi, w)); // 跟着斜顶（往外升高）
    strip.translate((xi + xo) / 2, (yi + yo) / 2 + 0.012, zc);
    deco.push(strip);
  }
  {
    const dz = z1 - zv;
    const side = quad(-dz / 2 + 0.06, dz / 2 - 0.06, yTop + 0.15, yTop + 1.65, 0, UV_STRIPE);
    side.rotateY(-Math.PI / 2).translate(xo - 0.008, 0, zc); // 朝外（-x）
    deco.push(side);
  }
  const decoMesh = new THREE.Mesh(mergeGeometries(deco, false), decoMat);
  decoMesh.receiveShadow = true;
  root.add(decoMesh);

  // ---- 金边：正面的斜棱、朝里那一面的顶棱和竖棱 ----
  parts.add('gold', rod(V(xi, yi, z1), V(xo, yo, z1), 0.045));
  parts.add('gold', rod(V(xi, yi, zv), V(xi, yi, z1), 0.045));
  parts.add('gold', rod(V(xi, yTop, z1), V(xi, yi, z1), 0.045));

  // ---- 斜撑：从墙的内侧面（墙顶往下 0.5）顶住轨道靠出口的那一段 ----
  {
    const sB = Math.max(sIn + 0.3, rail.len - 0.4);
    const pB = at(sB);
    const by = pB.y - R - 0.06; // 轨条底下
    const ax = rail.axis; // 硬币的轴（水平、垂直于轨道）
    const anchorY = Math.min(yTop - 0.5, by - 0.5 * Math.max(0.3, pB.x - xWall));
    for (const o of [-0.07, 0.07]) parts.add('chrome', rod(V(xWall + 0.02, anchorY, pB.z + ax.z * o), V(pB.x + ax.x * o, by, pB.z + ax.z * o), 0.035));
    parts.add('gold', box(xWall, xWall + 0.05, anchorY - 0.12, anchorY + 0.12, pB.z - 0.14, pB.z + 0.14)); // 墙上的安装座
  }

  // ---- 灯：牌子上下各一排（追逐），盒顶靠外的那一角一颗大信号灯 ----
  const bulbs = [];
  for (let i = 0; i < 5; i++) {
    const x = xi - 0.14 - (i / 4) * (w - 0.28);
    bulbs.push({ p: V(x, yTop + 0.08, z1 + 0.05), i, size: 0.7 });
    bulbs.push({ p: V(x, yTop + 1.18, z1 + 0.05), i: i + 5, size: 0.7 });
  }
  {
    const lx = xo + 0.3;
    const ly = topAt(lx);
    parts.add('gold', cyl(0.16, 0.2, ly - 0.08, ly + 0.23, 14).translate(lx, 0, zc));
    bulbs.push({ p: V(lx, ly + 0.31, zc), i: -1, size: 1.9 });
  }
  const bulbMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.085, 10, 7), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), bulbs.length);
  {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    bulbs.forEach((b, n) => {
      bulbMesh.setMatrixAt(n, m.compose(b.p, q, V(b.size, b.size, b.size)));
      bulbMesh.setColorAt(n, C_WARM);
    });
  }
  bulbMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  bulbMesh.frustumCulled = false;
  root.add(bulbMesh);

  const c = new THREE.Color();
  return {
    railView,
    update(dt, time, rules) {
      railView.update(dt);
      const kick = rail.kick; // 刚放进一枚硬币 = 1，之后衰减
      const sb = (rules && rules.superBlend) || 0;
      for (let n = 0; n < bulbs.length; n++) {
        const b = bulbs[n];
        if (b.i < 0) {
          // 信号灯：平时绿色慢慢呼吸，放进一枚硬币时亮一下
          c.copy(C_SIGNAL).multiplyScalar(0.85 + 0.25 * Math.sin(time * 8));
        } else {
          // 两排小灯隔一颗亮一颗，一格一格往前走（同第三关）
          const on = (b.i + Math.floor(time * 6)) % 2 === 0;
          c.copy(C_WARM).multiplyScalar(on ? 1.0 : 0.3);
        }
        if (sb > 0) c.lerp(C_SUPER, sb * 0.6);
        if (kick > 0) c.lerp(C_FLASH, kick);
        bulbMesh.setColorAt(n, c);
      }
      bulbMesh.instanceColor.needsUpdate = true;
    },
  };
}

// 共用的进币轨画面把每个零件都建成了单独的网格（十几个 draw call）。不改 common/ 里的代码，
// 只把它建好的静态零件按材质合并（同第三关的 _compactRail）
function compactRail(rv) {
  const by = new Map();
  for (const m of [...rv.frame.children]) {
    if (!m.isMesh) continue;
    m.updateMatrix();
    const geo = m.geometry.clone().applyMatrix4(m.matrix);
    if (!by.has(m.material)) by.set(m.material, []);
    by.get(m.material).push(geo.index ? geo.toNonIndexed() : geo);
    rv.frame.remove(m);
    m.geometry.dispose();
  }
  let first = true;
  for (const [mat, list] of by) {
    const m = new THREE.Mesh(mergeGeometries(list, false), mat);
    m.castShadow = first; // 只让金属片投影
    m.receiveShadow = true;
    first = false;
    rv.frame.add(m);
  }
}

// ---------- 贴图：左半边是「投币」牌子（同第三关左边进币盒的牌子），右半边是斜条纹 ----------

function inletTexture() {
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 256;
  const gx = cv.getContext('2d');

  // 牌子：红到品红的底、一圈发光的金框、一枚金币 + 朝右（朝机器中间）的箭头、「投 币」
  {
    const w = 256;
    const h = 256;
    const bg = gx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#ff5a3a');
    bg.addColorStop(1, '#c0146e');
    gx.fillStyle = bg;
    gx.fillRect(0, 0, w, h);
    gx.save();
    gx.lineJoin = 'round';
    gx.strokeStyle = '#ffe680';
    gx.shadowColor = '#ffe680';
    gx.shadowBlur = 12;
    gx.lineWidth = 6;
    gx.beginPath();
    gx.roundRect(12, 12, w - 24, h - 24, 22);
    gx.stroke();
    gx.shadowBlur = 0;
    gx.strokeStyle = 'rgba(255,255,255,0.85)';
    gx.lineWidth = 2;
    gx.stroke();
    gx.restore();
    const cx = w / 2 - 46;
    const cy = h * 0.4;
    const cg = gx.createRadialGradient(cx - 10, cy - 10, 4, cx, cy, 50);
    cg.addColorStop(0, '#fff6c0');
    cg.addColorStop(0.6, '#ffc23a');
    cg.addColorStop(1, '#c97a10');
    gx.fillStyle = cg;
    gx.beginPath();
    gx.arc(cx, cy, 50, 0, TAU);
    gx.fill();
    gx.lineWidth = 5;
    gx.strokeStyle = '#8a4a00';
    gx.stroke();
    gx.fillStyle = '#a05a00';
    gx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      const rr = i % 2 ? 26 * 0.45 : 26;
      gx.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
    }
    gx.closePath();
    gx.fill();
    gx.save();
    gx.translate(w / 2 + 52, cy);
    gx.fillStyle = '#ffffff';
    gx.shadowColor = '#ffffff';
    gx.shadowBlur = 14;
    gx.beginPath();
    gx.moveTo(-26, -20);
    gx.lineTo(6, -20);
    gx.lineTo(6, -42);
    gx.lineTo(52, 0);
    gx.lineTo(6, 42);
    gx.lineTo(6, 20);
    gx.lineTo(-26, 20);
    gx.closePath();
    gx.fill();
    gx.restore();
    gx.save();
    gx.font = `900 50px ${FONT_CJK}`;
    gx.textAlign = 'center';
    gx.textBaseline = 'middle';
    gx.lineJoin = 'round';
    gx.lineWidth = 9;
    gx.strokeStyle = 'rgba(10,6,30,0.95)';
    gx.strokeText('投 币', w / 2, h * 0.8);
    gx.shadowColor = '#ffb020';
    gx.shadowBlur = 20;
    gx.fillStyle = '#fff6c8';
    gx.fillText('投 币', w / 2, h * 0.8);
    gx.restore();
  }

  // 斜条纹：黄底品红条
  {
    const x0 = 256;
    const w = 256;
    const h = 256;
    gx.save();
    gx.beginPath();
    gx.rect(x0, 0, w, h);
    gx.clip();
    gx.fillStyle = '#ffd24a';
    gx.fillRect(x0, 0, w, h);
    gx.fillStyle = '#c0146e';
    const dd = 48;
    for (let x = x0 - h; x < x0 + w + h; x += dd) {
      gx.beginPath();
      gx.moveTo(x, h);
      gx.lineTo(x + dd / 2, h);
      gx.lineTo(x + dd / 2 + h, 0);
      gx.lineTo(x + h, 0);
      gx.closePath();
      gx.fill();
    }
    gx.restore();
  }

  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
