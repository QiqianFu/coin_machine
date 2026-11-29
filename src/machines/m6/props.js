// 第六关画面里不动的东西（按材质攒进 Parts，最后合并）：栈桥、隧道口、炮台塔台和矿洞口、靶子的桩、
// 风车和水塔、银行小楼、发射架、气球轮的井架、显示器的木头广告牌、招牌、飘台 / 老虎机的木台。
// 会动的东西（炮管、靶牌、火车、风车叶、风向袋、气球、火箭）在 view.js，这里只负责它们的「底座」。
// 每个函数收 ctx = { parts, bulbs, sim, cfg, land, V }，bulbs 里攒灯泡的位置 { x, y, z, group }（view.js 做成一组点精灵）。
import * as THREE from 'three';
import { box, cyl, rod, ring, ball, quad, lathe, TAU, DEG } from '../m5/kit.js';
import { HOPPER } from './train.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

// 一串灯泡：沿折线每隔 step 一颗
export function chain(bulbs, pts, step, group = 0) {
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const n = Math.max(1, Math.round(a.distanceTo(b) / step));
    for (let k = i === 0 ? 0 : 1; k <= n; k++) {
      const t = k / n;
      bulbs.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t, group });
    }
  }
}

// 下垂的灯串（两点之间一条悬链线）
export function sagChain(bulbs, a, b, sag, step, group = 0, parts = null) {
  const n = Math.max(2, Math.round(a.distanceTo(b) / step));
  const pts = [];
  for (let k = 0; k <= n; k++) {
    const t = k / n;
    const p = a.clone().lerp(b, t);
    p.y -= sag * 4 * t * (1 - t);
    pts.push(p);
    bulbs.push({ x: p.x, y: p.y - 0.05, z: p.z, group });
  }
  if (parts) for (let k = 0; k < n; k++) parts.add('wire', rod(pts[k], pts[k + 1], 0.012, 4));
}

// ---------------- 栈桥 + 两头的石砌桥台 / 隧道口 ----------------
export function buildBridge({ parts, bulbs, sim, cfg }) {
  const tr = sim.ext.train;
  const B = tr.bridge;
  const z = tr.z;
  const y = tr.deckY;
  const half = B.half;
  const X1 = B.X1;
  const P = tr.portalX;
  // 钢轨（工字形截面：画成上下两条细长方体 + 腰）
  for (const s of [-1, 1]) {
    const zz = z + s * half;
    parts.add('steel', box(-X1, X1, y - 0.05, y, zz - 0.04, zz + 0.04));
    parts.add('steel', box(-X1, X1, y - 0.1, y - 0.05, zz - 0.015, zz + 0.015));
    parts.add('steel', box(-X1, X1, y - 0.12, y - 0.1, zz - 0.06, zz + 0.06));
    // 板梁：深色铆钉钢板（物理是窄长方体）
    const gy0 = y - 0.24 - B.girderH;
    parts.add('iron', box(-X1, X1, gy0, y - 0.24, zz - 0.05, zz + 0.05));
    // 板梁上下的翼缘
    parts.add('iron', box(-X1, X1, gy0 - 0.03, gy0 + 0.02, zz - 0.11, zz + 0.11));
    parts.add('iron', box(-X1, X1, y - 0.27, y - 0.22, zz - 0.11, zz + 0.11));
    // 铆钉（一排小圆点，压在板梁外侧面上）
    for (let x = -P + 0.2; x <= P - 0.2; x += 0.45) {
      parts.add('brass', ball(0.025, x, gy0 + 0.08, zz + s * 0.055, 5, 4), ball(0.025, x, y - 0.32, zz + s * 0.055, 5, 4));
    }
  }
  // 枕木（和物理一样的位置，画成方木；物理是圆角的胶囊，宽度一致）
  for (const x of tr.ties) parts.add('woodDark', box(x - 0.1, x + 0.1, y - 0.12 - 2 * B.tieR, y - 0.12, z - B.tieHalf, z + B.tieHalf));
  // 护板（下坡那一侧）：木板 + 上沿一根铁条 + 一串灯
  const F = tr.fascia;
  if (F) {
    parts.add('wood', box(-X1, X1, F.y0, F.y1 - 0.03, F.z - F.t / 2, F.z + F.t / 2));
    parts.add('iron', box(-X1, X1, F.y1 - 0.04, F.y1, F.z - F.t / 2 - 0.01, F.z + F.t / 2 + 0.01));
    // 护板和板梁之间的托架（在板梁下面，不挡币）
    for (let x = -P + 0.5; x <= P - 0.5; x += 1.35) parts.add('iron', box(x - 0.03, x + 0.03, F.y0, F.y0 + 0.08, z + half, F.z));
    chain(bulbs, [V(-P + 0.2, F.y1 + 0.06, F.z + 0.06), V(P - 0.2, F.y1 + 0.06, F.z + 0.06)], 0.42, 1);
  }
  // 两头：石砌桥台（从崖脚外沿的窄台到隧道口）+ 隧道口的拱门 + 隧道里面（黑的，看不穿）
  const land = sim.ext.canyon.L;
  for (const s of [-1, 1]) {
    const xr = s * land.outerW;
    const xp = s * P;
    // 桥台：板梁下面一块石墩（窄台到峡谷崖脚）
    const gy0 = y - 0.24 - B.girderH;
    parts.add('stone', box(Math.min(xr - s * 0.3, xp + s * 0.4), Math.max(xr - s * 0.3, xp + s * 0.4), gy0 - 1.6, gy0 - 0.02, z - 0.9, z + 0.9));
    // 拱门（美术轮）：一块块石头砌的——两侧门柱是上下错缝的方石、拱券是一圈楔形的拱石 + 拱心石，
    // 外面一堵石砌的端墙（顶上一道檐）嵌进山里；里面是黑的隧道
    const AH = 2.45; // 拱门内高（离桥面）
    const AW = 1.0; // 内半宽
    const yb = y - 0.3;
    const ys = y + AH - 0.4; // 起拱线
    let rr = 5 + (s > 0 ? 3 : 0);
    const rnd = () => ((rr = (rr * 1664525 + 1013904223) >>> 0) / 4294967296);
    const face = xp; // 端墙正面（朝峡谷）
    const inX = (d0, d1) => [Math.min(face + s * d0, face + s * d1), Math.max(face + s * d0, face + s * d1)];
    // 门柱：每块高 0.42 ~ 0.5，宽度交替（错缝）
    for (const dz of [-1, 1]) {
      let yy = yb;
      let k = 0;
      while (yy < ys - 0.05) {
        const h = Math.min(ys - yy, 0.42 + rnd() * 0.08);
        const w = k % 2 ? 0.42 : 0.55;
        const [x0, x1] = inX(-0.04 - rnd() * 0.03, 0.5);
        parts.add('stone', box(x0, x1, yy + 0.015, yy + h - 0.015, dz > 0 ? z + AW : z - AW - w, dz > 0 ? z + AW + w : z - AW));
        yy += h;
        k++;
      }
    }
    // 拱券：11 块楔形拱石（每块是一段圆环），中间那块拱心石凸出来一点
    const NV = 11;
    for (let i = 0; i < NV; i++) {
      const a0 = (i / NV) * Math.PI + 0.012;
      const a1 = ((i + 1) / NV) * Math.PI - 0.012;
      const key = i === (NV - 1) / 2;
      const ro = AW + (key ? 0.62 : 0.5);
      const sh = new THREE.Shape();
      sh.absarc(0, 0, ro, a0, a1, false);
      sh.absarc(0, 0, AW, a1, a0, true);
      const g = new THREE.ExtrudeGeometry(sh, { depth: key ? 0.62 : 0.54, bevelEnabled: false, curveSegments: 3 });
      g.translate(0, 0, key ? -0.08 : -0.04);
      // 拱面在 zy 平面里：shape 的 x → z、y → y，挤出方向 → 朝峡谷（-s·x）
      g.applyMatrix4(new THREE.Matrix4().set(0, 0, -s, 0, 0, 1, 0, 0, s, 0, 0, 0, 0, 0, 0, 1)); // 行列式 = s·s > 0，不镜像
      g.translate(face + s * 0.5, ys, z);
      parts.add('stone', g);
    }
    // 端墙：拱门两边和上面的大块石墙（往里嵌进山），顶上一道出挑的檐
    const WW = 2.4;
    const [wx0, wx1] = inX(0.06, 0.9);
    parts.add('stone', box(wx0, wx1, yb - 0.2, ys + AW + 0.9, z + AW + 0.5, z + WW), box(wx0, wx1, yb - 0.2, ys + AW + 0.9, z - WW, z - AW - 0.5));
    parts.add('stone', box(wx0, wx1, ys + AW + 0.45, ys + AW + 0.9, z - AW - 0.5, z + AW + 0.5));
    const [cx0, cx1] = inX(-0.12, 0.9);
    parts.add('stone', box(cx0, cx1, ys + AW + 0.9, ys + AW + 1.1, z - WW - 0.15, z + WW + 0.15));
    // 拱门上面一块木牌（写着隧道号，牌子本身是木头）
    const [bx0, bx1] = inX(-0.1, -0.02);
    parts.add('woodDark', box(bx0, bx1, ys + AW + 0.5, ys + AW + 0.85, z - 0.55, z + 0.55));
    // 隧道里面：一个黑盒子（里面朝内），火车开进去就看不见了
    const inner = box(xp + s * 0.1, xp + s * 6.5, y - 0.35, ys + AW - 0.02, z - AW, z + AW);
    parts.add('tunnel', inner);
    // 拱门上的灯
    const arcPts = [];
    for (let k = 0; k <= 10; k++) {
      const a = (k / 10) * Math.PI;
      arcPts.push(V(xp - s * 0.14, ys + Math.sin(a) * (AW + 0.27), z + Math.cos(a) * (AW + 0.27)));
    }
    chain(bulbs, arcPts, 0.32, 2);
  }
}

// ---------------- 炮台：矿洞口伸出来的木平台 + 塔台的支撑 + 矿洞口 ----------------
// 美术轮：塔台改成粗木排架（四根方柱落在谷底的石墩上、两层水平横梁、交叉斜撑、铁抱箍）；平台面是横铺的木板 + 两道托梁 + 铁包边，
// 栏杆带扶手和立柱；平台后角放弹药箱和一桶金币。矿洞口：粗木门框（两根立柱 + 带斜撑的门楣 + 两侧挡土板）嵌在沟头崖壁里，
// 洞里是一个往里收的黑洞（BackSide 的黑盒子），外面整个包一圈石块（从后面 / 上面看是石头，不是黑盒子）
export function buildCannonBase({ parts, bulbs, sim, land }) {
  const c = sim.ext.cannon;
  const L = sim.ext.canyon.L;
  const d = c.deck;
  // 平台面：横铺的木板（沿 x 长）+ 下面两道托梁 + 前沿铁包边
  for (let z = d.z0; z < d.z1 - 1e-3; z += 0.24) parts.add('wood', box(d.x0, d.x1, d.y1 - 0.08, d.y1, z + 0.008, Math.min(d.z1, z + 0.24) - 0.008));
  parts.add('woodDark', box(d.x0 + 0.05, d.x1 - 0.05, d.y0 + 0.02, d.y1 - 0.08, d.z0 + 0.02, d.z1 - 0.02));
  for (const x of [-0.9, 0.9]) parts.add('woodDark', box(x - 0.1, x + 0.1, d.y0 - 0.12, d.y0 + 0.05, d.z0, d.z1 + 0.1));
  parts.add('iron', box(d.x0 - 0.03, d.x1 + 0.03, d.y1 - 0.1, d.y1 + 0.015, d.z1 - 0.02, d.z1 + 0.03));
  parts.add('brass', ...[-1.2, -0.6, 0, 0.6, 1.2].map((x) => new THREE.SphereGeometry(0.025, 6, 4).translate(x, d.y1 - 0.045, d.z1 + 0.035)));
  // 塔台：四根方柱（粗 0.22）从石墩落到平台下，两层横梁 + 前后、左右两面的交叉斜撑 + 铁抱箍
  const legs = [];
  for (const sx of [-1, 1]) {
    for (const zz of [d.z0 + 0.25, d.z1 - 0.15]) {
      const x = sx * (d.x1 - 0.2);
      const gy = L.heightAt(x, zz);
      legs.push({ x, z: zz, gy });
      parts.add('woodDark', box(x - 0.11, x + 0.11, gy - 0.1, d.y0, zz - 0.11, zz + 0.11));
      // 石墩（半埋在谷底的坡里）
      parts.add('stone', box(x - 0.24, x + 0.24, gy - 0.5, gy + 0.22, zz - 0.24, zz + 0.24));
      for (const y of [gy + 0.6, d.y0 - 0.25]) parts.add('iron', box(x - 0.125, x + 0.125, y - 0.04, y + 0.04, zz - 0.125, zz + 0.125));
    }
  }
  const midY = (legs[0].gy + d.y0) / 2;
  // 横梁（两层）
  for (const y of [midY, d.y0 - 0.1]) {
    for (const sx of [-1, 1]) {
      const x = sx * (d.x1 - 0.2);
      parts.add('woodDark', box(x - 0.08, x + 0.08, y - 0.07, y + 0.07, d.z0 + 0.15, d.z1 - 0.05));
    }
    for (const zz of [d.z0 + 0.25, d.z1 - 0.15]) parts.add('woodDark', box(d.x0 + 0.1, d.x1 - 0.1, y - 0.07, y + 0.07, zz - 0.08, zz + 0.08));
  }
  // 交叉斜撑：正面（朝镜头，z1 一侧）上下两格各一个 X；两个侧面各一条
  const zf = d.z1 - 0.05;
  const xa = d.x1 - 0.2;
  const gyF = Math.max(legs[1].gy, legs[3].gy);
  for (const [y0, y1] of [[gyF + 0.3, midY], [midY, d.y0 - 0.1]]) {
    parts.add('woodDark', rod(V(-xa, y0, zf), V(xa, y1, zf), 0.055, 6), rod(V(xa, y0, zf), V(-xa, y1, zf), 0.055, 6));
  }
  for (const sx of [-1, 1]) parts.add('woodDark', rod(V(sx * xa + sx * 0.02, gyF + 0.3, d.z1 - 0.15), V(sx * xa + sx * 0.02, midY, d.z0 + 0.25), 0.05, 6));
  // 栏杆（两侧和后面，前面空着打炮）：立柱 + 扶手 + 中间一道横杆
  for (const sx of [-1, 1]) {
    const x = sx * (d.x1 - 0.05);
    for (const zz of [d.z0 + 0.12, (d.z0 + d.z1) / 2, d.z1 - 0.08]) parts.add('woodDark', box(x - 0.045, x + 0.045, d.y1, d.y1 + 0.72, zz - 0.045, zz + 0.045));
    parts.add('wood', box(x - 0.06, x + 0.06, d.y1 + 0.66, d.y1 + 0.74, d.z0 + 0.06, d.z1 - 0.02), box(x - 0.025, x + 0.025, d.y1 + 0.32, d.y1 + 0.38, d.z0 + 0.1, d.z1 - 0.06));
  }
  // 平台后角：弹药箱（木箱 + 铁包角）、一只装满金币的木桶
  {
    const bx = d.x0 + 0.35;
    const bz = d.z0 + 0.32;
    parts.add('wood', box(bx - 0.22, bx + 0.22, d.y1, d.y1 + 0.3, bz - 0.17, bz + 0.17));
    parts.add('iron', box(bx - 0.23, bx + 0.23, d.y1 + 0.26, d.y1 + 0.31, bz - 0.18, bz + 0.18), box(bx - 0.23, bx - 0.19, d.y1, d.y1 + 0.3, bz - 0.18, bz + 0.18), box(bx + 0.19, bx + 0.23, d.y1, d.y1 + 0.3, bz - 0.18, bz + 0.18));
    const kx = d.x1 - 0.38;
    const kz = d.z0 + 0.34;
    parts.add('wood', lathe([[0.15, 0], [0.18, 0.12], [0.19, 0.22], [0.18, 0.33], [0.155, 0.42]], 14).translate(kx, d.y1, kz));
    for (const y of [0.06, 0.36]) parts.add('iron', ring(0.17, 0.012, V(kx, d.y1 + y, kz), V(0, 1, 0), 16, 3));
    parts.add('gold', cyl(0.15, 0.15, d.y1 + 0.38, d.y1 + 0.41, 14).translate(kx, 0, kz));
    for (let i = 0; i < 5; i++) parts.add('gold', cyl(0.06, 0.06, d.y1 + 0.41 + i * 0.012, d.y1 + 0.43 + i * 0.012, 10).translate(kx - 0.06 + i * 0.03, 0, kz + (i % 2 ? 0.04 : -0.03)));
  }
  // 灯（平台前沿一排）
  chain(bulbs, [V(d.x0, d.y1 + 0.05, d.z1 + 0.06), V(d.x1, d.y1 + 0.05, d.z1 + 0.06)], 0.27, 3);
  // 矿洞口：沟头崖壁上（zw）
  const zw = L.wallZ - L.len - 0.3;
  const top = d.y1 + 2.3;
  const ow = 1.3; // 洞口内半宽
  // 洞：往里收的黑盒子（BackSide，只看得见里面），深 1.4
  parts.add('tunnel', box(-ow, ow, d.y1 - 0.05, top - 0.05, zw - 1.4, zw - 0.02));
  // 包在黑洞外面的石块（左、右、上、后），从后面 / 上面 / 侧面看都是石头
  parts.add('stone', box(-ow - 1.0, -ow, d.y1 - 0.6, top + 0.9, zw - 1.8, zw - 0.02), box(ow, ow + 1.0, d.y1 - 0.6, top + 0.9, zw - 1.8, zw - 0.02));
  parts.add('stone', box(-ow, ow, top - 0.05, top + 0.9, zw - 1.8, zw - 0.02), box(-ow, ow, d.y1 - 0.6, top + 0.9, zw - 1.8, zw - 1.4));
  // 粗木门框：两根立柱、门楣（双层）、门楣两头的斜撑；两侧挡土板（一块块竖板）
  for (const sx of [-1, 1]) {
    const x = sx * (ow + 0.13);
    parts.add('woodDark', box(x - 0.15, x + 0.15, d.y1 - 0.1, top + 0.05, zw - 0.05, zw + 0.27));
    parts.add('woodDark', rod(V(sx * (ow - 0.05), top - 0.55, zw + 0.2), V(sx * (ow - 0.55), top - 0.02, zw + 0.2), 0.07, 6));
    for (let k = 0; k < 3; k++) {
      const x0 = sx * (ow + 0.3 + k * 0.24);
      parts.add('wood', box(Math.min(x0, x0 + sx * 0.22), Math.max(x0, x0 + sx * 0.22), d.y1 - 0.2, top - 0.3 - k * 0.35, zw - 0.02, zw + 0.08));
    }
    parts.add('iron', box(x - 0.16, x + 0.16, top - 0.5, top - 0.42, zw - 0.06, zw + 0.28));
  }
  parts.add('woodDark', box(-ow - 0.5, ow + 0.5, top - 0.05, top + 0.28, zw - 0.08, zw + 0.3), box(-ow - 0.35, ow + 0.35, top + 0.28, top + 0.48, zw - 0.1, zw + 0.22));
  // 矿车轨道从洞里伸出来（枕木 + 两条轨）
  for (const sx of [-0.4, 0.4]) parts.add('steel', box(sx - 0.03, sx + 0.03, d.y1, d.y1 + 0.05, zw - 1.35, d.z0 + 0.4));
  for (let z = zw - 1.2; z < d.z0 + 0.35; z += 0.3) parts.add('woodDark', box(-0.55, 0.55, d.y1, d.y1 + 0.02, z - 0.06, z + 0.06));
  chain(bulbs, [V(-ow - 0.13, d.y1 + 0.4, zw + 0.3), V(-ow - 0.13, top, zw + 0.3), V(ow + 0.13, top, zw + 0.3), V(ow + 0.13, d.y1 + 0.4, zw + 0.3)], 0.3, 3);
  return { lamps: [V(-ow - 0.13, top - 0.35, zw + 0.44), V(ow + 0.13, top - 0.35, zw + 0.44)], top, zw };
}

// ---------------- 靶子的桩、计分灯牌 ----------------
export function buildTargetBases({ parts, bulbs, sim, land }) {
  // 第三轮：移动靶的架空轨道（工字钢，物理是同一条折线上的胶囊）、循环链两头的木棚、往返短轨的斜拉杆
  const T = sim.ext.targets;
  for (const tr of T.tracks) {
    const z = tr.z;
    const P = tr.path;
    for (let i = 0; i + 1 < P.length; i++) {
      const a = V(P[i][0], P[i][1], z);
      const b = V(P[i + 1][0], P[i + 1][1], z);
      // 工字钢：上下两道翼缘 + 腰板（沿 a→b 的细长方体用 rod 近似）
      parts.add('iron', rod(a.clone().setY(a.y + 0.06), b.clone().setY(b.y + 0.06), 0.06, 6));
      parts.add('steel', rod(a.clone().setY(a.y - 0.05), b.clone().setY(b.y - 0.05), 0.045, 6));
      // 轨道上面一串灯
      if (bulbs) chain(bulbs, [a.clone().setY(a.y + 0.2), b.clone().setY(b.y + 0.2)], 0.42, 3 + tr.i);
    }
    // 折点上一个黄铜夹
    for (const [x, y] of P) parts.add('brass', ball(0.1, x, y + 0.02, z, 8, 6));
    for (const sh of tr.sheds) {
      // 木棚：后墙、前墙（朝镜头，挡住在棚里绕回去的靶子）、外侧的山墙、棚顶，朝峡谷那面开着门洞；里面涂黑
      const { x0, x1, y0, y1, z0, z1 } = sh;
      const t = 0.12;
      const inner = sh.side < 0 ? x1 : x0;
      const outer = sh.side < 0 ? x0 : x1;
      parts.add('wood', box(x0, x1, y0, y1, z0, z0 + t));
      parts.add('wood', box(x0, x1, y0, y1, z1 - t, z1));
      parts.add('wood', box(Math.min(outer, outer - sh.side * t), Math.max(outer, outer - sh.side * t), y0, y1, z0, z1));
      // 门洞上面的门楣、门洞两边的门框
      parts.add('woodDark', box(Math.min(inner, inner + sh.side * 0.15), Math.max(inner, inner + sh.side * 0.15), y1 - 0.5, y1, z0, z1));
      for (const zz of [z0 + 0.12, z1 - 0.24]) parts.add('woodDark', box(Math.min(inner, inner + sh.side * 0.15), Math.max(inner, inner + sh.side * 0.15), y0, y1, zz, zz + 0.12));
      // 斜屋顶（往外侧低）
      const roof = box(x0 - 0.25, x1 + 0.25, y1, y1 + 0.14, z0 - 0.25, z1 + 0.25);
      parts.add('woodDark', roof);
      parts.add('tunnel', box(Math.min(x0, x1) + 0.13, Math.max(x0, x1) - 0.13, y0 + 0.05, y1 - 0.05, z0 + 0.13, z1 - 0.13));
      // 门洞一圈灯泡
      if (bulbs) chain(bulbs, [V(inner, y0 + 1.2, z1 + 0.03), V(inner, y1 - 0.05, z1 + 0.03), V(inner + sh.side * 0.6, y1 + 0.05, z1 + 0.03)], 0.3, 6);
    }
    for (const st of tr.stays) {
      parts.add('iron', rod(V(st.a.x, st.a.y, z), V(st.b.x, st.b.y, z), 0.05, 6));
      // 崖顶上的锚：一块矮石墩（底下压在石头堆里，view.js 撒石头）+ 铁环
      const gy = land ? Math.min(land.H(st.b.x - 0.3, z), land.H(st.b.x + 0.3, z), land.H(st.b.x, z - 0.3), land.H(st.b.x, z + 0.3)) : st.b.y - 2.2;
      parts.add('stone', box(st.b.x - 0.32, st.b.x + 0.32, Math.min(gy, st.b.y - 0.4) - 0.3, st.b.y + 0.15, z - 0.36, z + 0.36));
      parts.add('stone', box(st.b.x - 0.42, st.b.x + 0.42, st.b.y + 0.15, st.b.y + 0.24, z - 0.46, z + 0.46));
      parts.add('iron', ring(0.12, 0.03, V(st.b.x, st.b.y + 0.05, z), V(0, 0, 1), 10, 4));
    }
    // 往返短轨的两头：挡头
    if (tr.mode === 'shuttle') for (const e of [P[0], P[P.length - 1]]) parts.add('brass', box(e[0] - 0.08, e[0] + 0.08, e[1] - 0.18, e[1] + 0.18, z - 0.12, z + 0.12));
  }
}

// ---------------- 风车（左山顶）、水塔 ----------------
export function buildWindmillBase({ parts, bulbs, at }) {
  // 四条腿的铁架塔（往上收）+ 横撑 + 顶上的平台
  const H = 4.6;
  const b = 0.9;
  const t = 0.28;
  const legs = [];
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) legs.push([V(at.x + sx * b, at.y, at.z + sz * b), V(at.x + sx * t, at.y + H, at.z + sz * t)]);
  for (const [a, c] of legs) parts.add('iron', rod(a, c, 0.05, 6));
  for (let k = 1; k <= 3; k++) {
    const u = k / 4;
    const pts = legs.map(([a, c]) => a.clone().lerp(c, u));
    for (let i = 0; i < 4; i++) parts.add('iron', rod(pts[i], pts[(i + 1) % 4], 0.025, 4));
    if (k < 3) {
      const nxt = legs.map(([a, c]) => a.clone().lerp(c, (k + 1) / 4));
      for (let i = 0; i < 4; i++) parts.add('iron', rod(pts[i], nxt[(i + 1) % 4], 0.018, 4));
    }
  }
  parts.add('woodDark', box(at.x - 0.4, at.x + 0.4, at.y + H - 0.05, at.y + H + 0.05, at.z - 0.4, at.z + 0.4));
  chain(bulbs, [legs[0][0].clone().setY(at.y + 0.2), legs[0][1], legs[1][1], legs[1][0].clone().setY(at.y + 0.2)], 0.4, 4);
  return { hub: V(at.x, at.y + H + 0.45, at.z) };
}

export function buildWaterTower({ parts, at }) {
  // 木桶形的水箱（一圈圈铁箍）+ 尖顶 + 四根木腿
  const H = 3.0;
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) parts.add('woodDark', rod(V(at.x + sx * 0.85, at.y - 0.3, at.z + sz * 0.85), V(at.x + sx * 0.7, at.y + H, at.z + sz * 0.7), 0.09, 6));
  parts.add('woodDark', rod(V(at.x - 0.8, at.y + 1.3, at.z - 0.8), V(at.x + 0.8, at.y + 1.3, at.z + 0.8), 0.04, 4), rod(V(at.x + 0.8, at.y + 1.3, at.z - 0.8), V(at.x - 0.8, at.y + 1.3, at.z + 0.8), 0.04, 4));
  const tank = cyl(1.05, 1.0, at.y + H, at.y + H + 1.7, 20);
  tank.translate(at.x, 0, at.z);
  parts.add('wood', tank);
  for (const yy of [0.25, 0.85, 1.45]) parts.add('iron', ring(1.04 + (yy > 1 ? 0.01 : 0), 0.03, V(at.x, at.y + H + yy, at.z), V(0, 1, 0), 24, 4));
  const roof = new THREE.ConeGeometry(1.2, 0.9, 20);
  roof.translate(at.x, at.y + H + 2.15, at.z);
  parts.add('woodDark', roof);
  return { top: V(at.x, at.y + H + 2.6, at.z) };
}

// ---------------- 银行小楼（右山）：前面敞开（玻璃金库在里面）、两层的假门脸 ----------------
// 美术轮：墙是竖板 + 压缝条（board-and-batten），两侧墙各一扇带百叶的窗，后墙一扇小窗；假门脸顶上是西部小镇那种
// 中间高起来的山花 + 出挑的檐口和托架、两根壁柱；门廊是木板走廊 + 两级台阶，柱子有斜撑，门口一根拴马桩
export function buildBank({ parts, bulbs, vault }) {
  const G = vault.geo;
  const x0 = G.x - G.w / 2 - 1.0;
  const x1 = G.x + G.w / 2 + 1.0;
  const zb = G.z - G.d / 2 - 0.9;
  const zf = G.z + G.d / 2 + 0.8;
  const y0 = G.gateY - 1.4; // 底座的地坪（在平顶山上）
  const y1 = G.top + 0.75; // 美术轮：屋檐压低一点（取景的顶由银行门脸决定，越低峡谷越大）
  const T = 0.15;
  // 地坪（石砌的基座）
  parts.add('stone', box(x0 - 0.3, x1 + 0.3, y0 - 0.8, y0, zb - 0.3, zf + 0.25));
  // 后墙 + 两侧墙
  parts.add('woodLight', box(x0, x1, y0, y1, zb - T, zb));
  for (const x of [x0, x1 - T]) parts.add('woodLight', box(x, x + T, y0, y1, zb, zf));
  // 压缝条：每 0.45 一根竖条（两侧墙外面、后墙外面）
  for (let z = zb + 0.2; z < zf - 0.05; z += 0.45) {
    parts.add('woodDark', box(x0 - 0.035, x0, y0, y1, z - 0.03, z + 0.03), box(x1, x1 + 0.035, y0, y1, z - 0.03, z + 0.03));
  }
  for (let x = x0 + 0.2; x < x1 - 0.05; x += 0.45) parts.add('woodDark', box(x - 0.03, x + 0.03, y0, y1, zb - T - 0.035, zb - T));
  // 墙脚、墙角的角板
  for (const [xa, xb] of [[x0 - 0.05, x0 + 0.12], [x1 - 0.12, x1 + 0.05]]) for (const zz of [zb - T - 0.05, zf - 0.12]) parts.add('woodDark', box(xa, xb, y0, y1, zz, zz + 0.17));
  parts.add('woodDark', box(x0 - 0.05, x1 + 0.05, y0, y0 + 0.22, zb - T - 0.05, zb - T + 0.02));
  // 窗：两侧墙各一扇（暗玻璃 + 窗框 + 十字窗棂 + 两扇百叶），后墙一扇小的
  const win = (x, zc, outward, w = 0.7, h = 1.0, yc = y0 + 2.1) => {
    const xo = x + outward * 0.04;
    const xa = Math.min(x, xo);
    const xb = Math.max(x, xo);
    parts.add('glassDark', box(xa - 0.005, xb + 0.005, yc - h / 2, yc + h / 2, zc - w / 2, zc + w / 2));
    const fx0 = Math.min(x, x + outward * 0.08);
    const fx1 = Math.max(x, x + outward * 0.08);
    parts.add('woodDark', box(fx0, fx1, yc - h / 2 - 0.08, yc - h / 2, zc - w / 2 - 0.08, zc + w / 2 + 0.08), box(fx0, fx1, yc + h / 2, yc + h / 2 + 0.1, zc - w / 2 - 0.12, zc + w / 2 + 0.12));
    parts.add('woodDark', box(fx0, fx1, yc - h / 2, yc + h / 2, zc - w / 2 - 0.08, zc - w / 2), box(fx0, fx1, yc - h / 2, yc + h / 2, zc + w / 2, zc + w / 2 + 0.08));
    parts.add('woodDark', box(fx0, fx1, yc - 0.025, yc + 0.025, zc - w / 2, zc + w / 2), box(fx0, fx1, yc - h / 2, yc + h / 2, zc - 0.025, zc + 0.025));
    // 百叶（两扇，开着靠在墙上）
    for (const sz of [-1, 1]) parts.add('shutter', box(fx0, fx1, yc - h / 2, yc + h / 2, sz > 0 ? zc + w / 2 + 0.1 : zc - w / 2 - 0.1 - w / 2, sz > 0 ? zc + w / 2 + 0.1 + w / 2 : zc - w / 2 - 0.1));
  };
  win(x0, (zb + zf) / 2, -1);
  win(x1, (zb + zf) / 2, 1);
  {
    // 后墙的小窗（朝 −z）
    const xc = (x0 + x1) / 2;
    const yc = y0 + 2.3;
    parts.add('glassDark', box(xc - 0.3, xc + 0.3, yc - 0.35, yc + 0.35, zb - T - 0.045, zb - T - 0.04));
    parts.add('woodDark', box(xc - 0.38, xc + 0.38, yc - 0.43, yc - 0.35, zb - T - 0.09, zb - T), box(xc - 0.38, xc + 0.38, yc + 0.35, yc + 0.45, zb - T - 0.09, zb - T));
    parts.add('woodDark', box(xc - 0.38, xc - 0.3, yc - 0.35, yc + 0.35, zb - T - 0.09, zb - T), box(xc + 0.3, xc + 0.38, yc - 0.35, yc + 0.35, zb - T - 0.09, zb - T));
  }
  // 屋顶（往后低的单坡顶，出挑）+ 屋脊的铁皮
  {
    // 前高后低（后沿压在后墙上，从后面看不到缝）：先在原点转，再挪到墙顶
    const zc = (zb - 0.45 + zf + 0.15) / 2;
    const roof = box(x0 - 0.25, x1 + 0.25, -0.06, 0.06, zb - 0.45 - zc, zf + 0.15 - zc);
    roof.rotateX(-0.1);
    roof.translate(0, y1 + 0.1, zc);
    parts.add('woodDark', roof);
  }
  // 假门脸：中间高起来的山花（台阶形）+ 檐口 + 托架 + 两根壁柱
  const fz0 = zf + 0.1;
  const fz1 = zf + 0.25;
  const W = x1 - x0 + 0.3;
  const xm = (x0 + x1) / 2;
  {
    const sh = new THREE.Shape();
    const L0 = x0 - 0.15;
    const R0 = x1 + 0.15;
    const hTop = 0.8;
    sh.moveTo(L0, y1 - 0.2);
    sh.lineTo(R0, y1 - 0.2);
    sh.lineTo(R0, y1 + hTop);
    sh.lineTo(xm + W * 0.3, y1 + hTop);
    sh.lineTo(xm + W * 0.3, y1 + hTop + 0.16);
    sh.lineTo(xm + W * 0.12, y1 + hTop + 0.16);
    sh.lineTo(xm, y1 + hTop + 0.3);
    sh.lineTo(xm - W * 0.12, y1 + hTop + 0.16);
    sh.lineTo(xm - W * 0.3, y1 + hTop + 0.16);
    sh.lineTo(xm - W * 0.3, y1 + hTop);
    sh.lineTo(L0, y1 + hTop);
    sh.closePath();
    const g = new THREE.ExtrudeGeometry(sh, { depth: fz1 - fz0, bevelEnabled: false });
    g.translate(0, 0, fz0);
    parts.add('woodLight', g);
    // 檐口（出挑的一条）+ 下面一排托架
    parts.add('woodDark', box(L0 - 0.12, R0 + 0.12, y1 + hTop - 0.02, y1 + hTop + 0.12, fz0 - 0.05, fz1 + 0.18));
    parts.add('woodDark', box(xm - W * 0.3 - 0.08, xm + W * 0.3 + 0.08, y1 + hTop + 0.14, y1 + hTop + 0.22, fz0 - 0.05, fz1 + 0.12));
    for (let x = L0 + 0.15; x <= R0 - 0.1; x += 0.42) parts.add('woodDark', box(x - 0.04, x + 0.04, y1 + hTop - 0.2, y1 + hTop - 0.02, fz1, fz1 + 0.14));
    // 壁柱
    for (const x of [L0 + 0.1, R0 - 0.1]) parts.add('woodDark', box(x - 0.1, x + 0.1, y1 - 0.2, y1 + hTop, fz1, fz1 + 0.06));
    // 下沿（门脸和门洞之间）一道横楣
    parts.add('woodDark', box(x0 - 0.1, x1 + 0.1, y1 - 0.35, y1 - 0.15, zf - 0.02, fz1 + 0.06));
  }
  // 门廊：木板走廊（比地坪高一点，两级台阶）+ 柱子 + 斜撑 + 雨棚
  const pz1 = zf + 1.3;
  for (let x = x0 - 0.2; x < x1 + 0.2; x += 0.24) parts.add('wood', box(x + 0.01, Math.min(x1 + 0.2, x + 0.24) - 0.01, y0 + 0.08, y0 + 0.16, zf - 0.05, pz1));
  parts.add('woodDark', box(x0 - 0.2, x1 + 0.2, y0 - 0.3, y0 + 0.08, pz1 - 0.12, pz1));
  // 门廊两头各两级台阶（往两边下，前面就是崖边）
  for (const sx of [-1, 1]) for (const [dx, h] of [[0.3, 0.0], [0.6, -0.08]]) parts.add('wood', box(Math.min(sx > 0 ? x1 + 0.2 + dx - 0.3 : x0 - 0.2 - dx, sx > 0 ? x1 + 0.2 + dx : x0 - 0.2 - dx + 0.3), Math.max(sx > 0 ? x1 + 0.2 + dx - 0.3 : x0 - 0.2 - dx, sx > 0 ? x1 + 0.2 + dx : x0 - 0.2 - dx + 0.3), y0 + h - 0.12, y0 + h, zf + 0.1, pz1 - 0.1));
  for (const x of [x0 + 0.1, x1 - 0.1]) {
    parts.add('woodDark', box(x - 0.08, x + 0.08, y0 + 0.16, y0 + 2.25, pz1 - 0.24, pz1 - 0.08));
    for (const sx of [-1, 1]) parts.add('woodDark', rod(V(x, y0 + 1.75, pz1 - 0.16), V(x + sx * 0.4, y0 + 2.2, pz1 - 0.16), 0.035, 4));
  }
  const aw = new THREE.BoxGeometry(x1 - x0 + 0.5, 0.08, 1.55);
  aw.rotateX(-0.22);
  aw.translate((x0 + x1) / 2, y0 + 2.4, zf + 0.62);
  parts.add('woodDark', aw);
  chain(bulbs, [V(x0 - 0.15, y1 + 0.87, zf + 0.45), V(x1 + 0.15, y1 + 0.87, zf + 0.45)], 0.3, 5);
  chain(bulbs, [V(x0, y0 + 2.25, pz1 - 0.02), V(x1, y0 + 2.25, pz1 - 0.02)], 0.32, 5);
  return { sign: { x: (x0 + x1) / 2, y: y1 + 0.3, z: fz1 + 0.02, w: x1 - x0 }, floorY: y0, x0, x1, zb, zf, y1, pz1, top: y1 + 1.12 };
}

// 金库的进料斗（柜顶上方，提升管藏在银行后墙里）：木头斗 + 后墙伸出来的一截矿槽
export function buildVaultHopper({ parts, vault, lift }) {
  const G = vault.geo;
  const last = lift[lift.length - 1];
  const yb = G.top + 0.15;
  // 斗：四块斜木板围成上大下小的方口
  const h = 0.55;
  const a = 0.55;
  const b = 0.32;
  for (const s of [-1, 1]) {
    const gx = new THREE.BoxGeometry(0.06, h, 2 * a);
    gx.rotateZ(s * 0.35);
    gx.translate(last.x + s * ((a + b) / 2), yb + h / 2, last.z);
    parts.add('wood', gx);
    const gz = new THREE.BoxGeometry(2 * a, h, 0.06);
    gz.rotateX(-s * 0.35);
    gz.translate(last.x, yb + h / 2, last.z + s * ((a + b) / 2));
    parts.add('wood', gz);
  }
  // 后墙伸过来的矿槽（U 形木槽，斜着往下进斗）
  const z0 = G.z - G.d / 2 - 0.95;
  const p0 = V(last.x + 0.3, yb + 0.55, z0);
  const p1 = V(last.x, yb + 0.6, last.z - 0.3);
  parts.add('wood', rod(p0, p1, 0.16, 6));
  parts.add('iron', ring(0.2, 0.03, p1, new THREE.Vector3().subVectors(p1, p0).normalize(), 12, 4));
}

// ---------------- 右边崖壁上的矿槽口（金库开闸，币从这里出来落进峡谷） ----------------
export function buildChuteAdit({ parts, bulbs, exit, dir }) {
  // 一个木框的小洞口（在崖面上）+ 一截往峡谷里伸的木槽，硬币在槽口出现
  const back = V(exit.x - dir.x * 1.1, exit.y - dir.y * 1.1 + 0.15, exit.z);
  for (const dz of [-0.5, 0.5]) parts.add('woodDark', box(back.x - 0.15, back.x + 0.15, exit.y - 0.5, exit.y + 0.75, exit.z + dz - 0.08, exit.z + dz + 0.08));
  parts.add('woodDark', box(back.x - 0.18, back.x + 0.18, exit.y + 0.7, exit.y + 0.88, exit.z - 0.66, exit.z + 0.66));
  parts.add('tunnel', box(back.x, back.x + Math.sign(back.x) * 1.4, exit.y - 0.5, exit.y + 0.72, exit.z - 0.42, exit.z + 0.42));
  // 木槽：底板 + 两边
  const a = V(back.x, exit.y - 0.2 + 0.12, exit.z);
  const b = V(exit.x - dir.x * 0.1, exit.y - 0.25, exit.z);
  const len = a.distanceTo(b);
  const mid = a.clone().add(b).multiplyScalar(0.5);
  const ang = Math.atan2(b.y - a.y, b.x - a.x);
  for (const [w, hh, dz] of [[0.7, 0.05, 0], [0.05, 0.25, -0.33], [0.05, 0.25, 0.33]]) {
    const g = new THREE.BoxGeometry(len, hh, w);
    g.translate(0, hh / 2 - 0.02, dz);
    g.rotateZ(ang);
    g.translate(mid.x, mid.y, mid.z);
    parts.add('wood', g);
  }
  chain(bulbs, [V(back.x, exit.y + 0.95, exit.z - 0.6), V(back.x, exit.y + 0.95, exit.z + 0.6)], 0.24, 5);
}

// ---------------- 发射架（美术轮挪到低台上、气球轮左下）：四条腿的木台 + 斜撑 + 横铺的台面，台上一副铁架托着 5 根发射管 ----------------
export function buildLaunchRack({ parts, bulbs, rockets, land }) {
  const c = rockets;
  const z = c.ring.z;
  const xs = c.pads.map((p) => p.x);
  const x0 = Math.min(...xs) - 0.6;
  const x1 = Math.max(...xs) + 0.6;
  const y = c.pads[0].y;
  const top = y - 0.5;
  const z0 = z - 0.65;
  const z1 = z + 0.65;
  for (const x of [x0 + 0.12, x1 - 0.12]) {
    for (const zz of [z0 + 0.12, z1 - 0.12]) {
      const g = land.H(x, zz) - 0.25;
      parts.add('woodDark', box(x - 0.08, x + 0.08, g, top - 0.08, zz - 0.08, zz + 0.08));
    }
  }
  const gm = Math.min(land.H(x0, z0), land.H(x1, z1), land.H(x0, z1), land.H(x1, z0));
  for (const zz of [z0 + 0.12, z1 - 0.12]) parts.add('woodDark', rod(V(x0 + 0.12, gm + 0.05, zz), V(x1 - 0.12, top - 0.2, zz), 0.045, 5), box(x0 + 0.05, x1 - 0.05, top - 0.2, top - 0.08, zz - 0.06, zz + 0.06));
  for (let x = x0; x < x1 - 1e-3; x += 0.22) parts.add('wood', box(x + 0.01, Math.min(x1, x + 0.22) - 0.01, top - 0.08, top, z0, z1));
  // 铁架：两道横梁（管子根部、半腰）托着管子
  for (const p of c.pads) {
    const a = ((c.launchAngle + (p.da || 0)) * Math.PI) / 180;
    const d = V(Math.cos(a), Math.sin(a), 0);
    const base = V(p.x, p.y, z).addScaledVector(d, -0.5);
    const tip = V(p.x, p.y, z).addScaledVector(d, 0.3);
    parts.add('iron', rod(base, tip, 0.12, 14));
    parts.add('glassDark', new THREE.CircleGeometry(0.1, 12).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), d)).translate(tip.x + d.x * 0.002, tip.y + d.y * 0.002, z));
    parts.add('brass', ring(0.125, 0.022, tip, d, 14, 4), ring(0.125, 0.018, base.clone().addScaledVector(d, 0.25), d, 14, 4));
    parts.add('iron', rod(V(base.x, top, z), base, 0.035, 5));
  }
  const pa = c.pads.map((p) => p.x);
  parts.add('iron', box(Math.min(...pa) - 0.3, Math.max(...pa) + 0.3, top, top + 0.06, z - 0.18, z + 0.18));
  // 台上：火药桶 + 一卷引信
  const kx = x0 + 0.25;
  parts.add('wood', lathe([[0.13, 0], [0.155, 0.1], [0.16, 0.18], [0.155, 0.27], [0.13, 0.36]], 12).translate(kx, top, z1 - 0.28));
  parts.add('iron', ring(0.15, 0.01, V(kx, top + 0.06, z1 - 0.28), V(0, 1, 0), 14, 3), ring(0.15, 0.01, V(kx, top + 0.3, z1 - 0.28), V(0, 1, 0), 14, 3));
  chain(bulbs, [V(x0, top - 0.04, z1 + 0.04), V(x1, top - 0.04, z1 + 0.04)], 0.28, 6);
  return { x0, x1, y, z };
}

// ---------------- 气球轮的井架（像矿井的提升架）----------------
// 美术轮：两片 A 字架都挪到轮子后面（原来前面那片 A 字架横在下面几个气球前面，挡字），
// 轮轴从后面伸过来穿过轮毂；后面一道斜撑落地，脚下石墩
export function buildHeadframe({ parts, bulbs, ring: rg, groundY }) {
  const { cx, cy, z } = rg;
  const frames = [
    // 气球的厚度（z 方向）是 ±1.13，架子整个在它后面（−1.45 以后），轮子转的时候气球不会穿过架腿
    { top: z - 1.45, foot: z - 2.0 },
    { top: z - 2.15, foot: z - 3.4 },
  ];
  for (const f of frames) {
    for (const sx of [-1, 1]) parts.add('woodDark', rod(V(cx + sx * 2.7, groundY - 0.3, f.foot), V(cx + sx * 0.18, cy - 0.1, f.top), 0.17, 8));
    for (const u of [0.3, 0.62]) {
      const yy = groundY + (cy - groundY) * u;
      const w = 2.7 * (1 - u) + 0.18 * u;
      const zz = f.foot + (f.top - f.foot) * u;
      parts.add('woodDark', box(cx - w - 0.1, cx + w + 0.1, yy - 0.09, yy + 0.09, zz - 0.09, zz + 0.09));
      // 横梁两头的铁抱箍
      for (const sx of [-1, 1]) parts.add('iron', box(cx + sx * w - 0.13, cx + sx * w + 0.13, yy - 0.11, yy + 0.11, zz - 0.11, zz + 0.11));
    }
    // 交叉斜撑（下格）
    const y0 = groundY + 0.25;
    const y1 = groundY + (cy - groundY) * 0.3;
    const zz0 = f.foot + (f.top - f.foot) * 0.03;
    const zz1 = f.foot + (f.top - f.foot) * 0.3;
    parts.add('woodDark', rod(V(cx - 2.5, y0, zz0), V(cx + 1.9, y1, zz1), 0.06, 6), rod(V(cx + 2.5, y0, zz0), V(cx - 1.9, y1, zz1), 0.06, 6));
  }
  // 两片架子之间的连梁（顶上、中间）
  for (const [yy, w] of [[cy - 0.35, 0.3], [groundY + (cy - groundY) * 0.62, 1.2]]) for (const sx of [-1, 1]) parts.add('woodDark', box(cx + sx * w - 0.08, cx + sx * w + 0.08, yy - 0.08, yy + 0.08, z - 2.5, z - 1.4));
  // 后面落地的斜撑
  parts.add('woodDark', rod(V(cx, groundY - 0.2, z - 5.0), V(cx, cy - 0.6, z - 2.15), 0.12, 8));
  // 轮轴（从后面的架子穿过来）+ 轴承座
  parts.add('iron', rod(V(cx, cy, z - 2.35), V(cx, cy, z + 0.6), 0.17, 14));
  for (const f of frames) parts.add('brass', box(cx - 0.3, cx + 0.3, cy - 0.32, cy + 0.32, f.top - 0.14, f.top + 0.14));
  // 脚下的石墩
  for (const f of frames) for (const sx of [-1, 1]) parts.add('stone', box(cx + sx * 2.7 - 0.38, cx + sx * 2.7 + 0.38, groundY - 0.45, groundY + 0.28, f.foot - 0.38, f.foot + 0.38));
  parts.add('stone', box(cx - 0.35, cx + 0.35, groundY - 0.45, groundY + 0.25, z - 5.35, z - 4.65));
  chain(bulbs, [V(cx - 2.7, groundY + 0.3, z - 1.85), V(cx - 0.2, cy - 0.35, z - 1.3), V(cx + 0.2, cy - 0.35, z - 1.3), V(cx + 2.7, groundY + 0.3, z - 1.85)], 0.35, 7);
}

// ---------------- 显示器的木头广告牌框（核心的显示器挂在里面） ----------------
export function buildBillboard({ parts, bulbs, rect, ry, groundY }) {
  // rect：屏幕在世界里的中心 / 半宽 / 半高（屏幕平面的法线朝 ry）
  const { cx, cy, cz, hw, hh } = rect;
  const c = Math.cos(ry);
  const s = Math.sin(ry);
  const P = (u, v, w) => V(cx + u * c + w * s, cy + v, cz - u * s + w * c);
  const m = new THREE.Matrix4().makeRotationY(ry).setPosition(cx, cy, cz);
  const frame = (x0, x1, y0, y1, z0, z1, key) => {
    const g = box(x0, x1, y0, y1, z0, z1);
    g.applyMatrix4(m);
    parts.add(key, g);
  };
  const F = 0.28;
  frame(-hw - F, hw + F, -hh - F, -hh, -0.25, 0.05, 'woodDark');
  frame(-hw - F, hw + F, hh, hh + F, -0.25, 0.05, 'woodDark');
  frame(-hw - F, -hw, -hh, hh, -0.25, 0.05, 'woodDark');
  frame(hw, hw + F, -hh, hh, -0.25, 0.05, 'woodDark');
  frame(-hw - F, hw + F, -hh - F, hh + F, -0.45, -0.25, 'wood');
  // 顶上的小三角楣 + 两根落地的木柱 + 斜撑
  frame(-hw * 0.5, hw * 0.5, hh + F, hh + F + 0.45, -0.22, 0.02, 'woodDark');
  for (const u of [-hw * 0.7, hw * 0.7]) {
    const top = P(u, -hh - F, -0.35);
    const bot = P(u, groundY - cy - 0.4, -0.35);
    parts.add('woodDark', rod(bot, top, 0.14, 8));
    parts.add('woodDark', rod(P(u, groundY - cy + 0.2, -1.6), P(u, -hh * 0.2, -0.45), 0.07, 6));
  }
  const pts = [P(-hw - 0.14, -hh - 0.14, 0.08), P(-hw - 0.14, hh + 0.14, 0.08), P(hw + 0.14, hh + 0.14, 0.08), P(hw + 0.14, -hh - 0.14, 0.08), P(-hw - 0.14, -hh - 0.14, 0.08)];
  chain(bulbs, pts, 0.3, 8);
}

// ---------------- 木头台子（飘台 / 老虎机脚下） ----------------
export function buildStage({ parts, bulbs, x, z, y, r, h, sides = 8, group = 9 }) {
  const g = new THREE.CylinderGeometry(r, r * 1.06, h, sides);
  g.translate(x, y - h / 2, z);
  parts.add('wood', g);
  const t = new THREE.CylinderGeometry(r + 0.08, r + 0.08, 0.1, sides);
  t.translate(x, y - 0.05, z);
  parts.add('woodDark', t);
  const pts = [];
  for (let k = 0; k <= sides * 3; k++) {
    const a = (k / (sides * 3)) * TAU;
    pts.push(V(x + Math.cos(a) * (r + 0.1), y - 0.12, z + Math.sin(a) * (r + 0.1)));
  }
  chain(bulbs, pts, 0.34, group);
}

export { V, HOPPER, quad, DEG };
