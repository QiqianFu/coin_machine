// 第六关画面里不动的东西（按材质攒进 Parts，最后合并）：栈桥、隧道口、炮台塔台和矿洞口、靶子的桩、
// 风车和水塔、银行小楼、发射架、气球轮的井架、显示器的木头广告牌、招牌、飘台 / 老虎机的木台。
// 会动的东西（炮管、靶牌、火车、风车叶、风向袋、气球、火箭）在 view.js，这里只负责它们的「底座」。
// 每个函数收 ctx = { parts, bulbs, sim, cfg, land, V }，bulbs 里攒灯泡的位置 { x, y, z, group }（view.js 做成一组点精灵）。
import * as THREE from 'three';
import { box, cyl, rod, ring, ball, quad, TAU, DEG } from '../m5/kit.js';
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
    // 拱门：两根门柱 + 拱券（石块）+ 上面一块写着字的木牌
    const AH = 2.45; // 拱门内高（离桥面）
    const AW = 1.0; // 内半宽
    for (const dz of [-1, 1]) parts.add('stone', box(xp - 0.25, xp + 0.25, y - 0.3, y + AH - 0.4, z + dz * AW, z + dz * (AW + 0.5)));
    const arch = new THREE.TorusGeometry(AW + 0.25, 0.25, 8, 16, Math.PI);
    arch.rotateY(Math.PI / 2);
    arch.translate(xp, y + AH - 0.4, z);
    parts.add('stone', arch);
    parts.add('stone', box(xp - 0.25, xp + 0.25, y + AH - 0.4, y + AH + 1.0, z - AW - 0.75, z - AW - 0.25));
    parts.add('stone', box(xp - 0.25, xp + 0.25, y + AH - 0.4, y + AH + 1.0, z + AW + 0.25, z + AW + 0.75));
    parts.add('stone', box(xp - 0.25, xp + 0.25, y + AH + 0.5, y + AH + 1.0, z - AW - 0.25, z + AW + 0.25));
    // 隧道里面：一个黑盒子（里面朝内），火车开进去就看不见了
    const inner = box(xp + s * 0.1, xp + s * 6.5, y - 0.35, y + AH + 0.1, z - AW, z + AW);
    parts.add('tunnel', inner);
    // 拱门上的灯
    const arcPts = [];
    for (let k = 0; k <= 10; k++) {
      const a = (k / 10) * Math.PI;
      arcPts.push(V(xp - s * 0.28, y + AH - 0.4 + Math.sin(a) * (AW + 0.25), z + Math.cos(a) * (AW + 0.25)));
    }
    chain(bulbs, arcPts, 0.32, 2);
  }
}

// ---------------- 炮台：矿洞口伸出来的木平台 + 塔台的支撑 + 矿洞口 ----------------
export function buildCannonBase({ parts, bulbs, sim, land }) {
  const c = sim.ext.cannon;
  const L = sim.ext.canyon.L;
  const d = c.deck;
  // 平台面：一块块木板 + 铁包边
  for (let x = d.x0; x < d.x1 - 1e-3; x += 0.27) parts.add('wood', box(x + 0.01, Math.min(d.x1, x + 0.27) - 0.01, d.y1 - 0.12, d.y1, d.z0, d.z1));
  parts.add('woodDark', box(d.x0, d.x1, d.y0, d.y1 - 0.12, d.z0, d.z1));
  parts.add('iron', box(d.x0 - 0.04, d.x1 + 0.04, d.y1 - 0.14, d.y1 + 0.02, d.z1 - 0.04, d.z1 + 0.04));
  // 支撑：四根粗木柱一直落到谷底（埋进去 0.3）+ 斜撑
  for (const sx of [-1, 1]) {
    for (const zz of [d.z0 + 0.25, d.z1 - 0.2]) {
      const x = sx * (d.x1 - 0.2);
      const g = L.heightAt(x, zz) - 0.3;
      parts.add('woodDark', box(x - 0.13, x + 0.13, g, d.y0, zz - 0.13, zz + 0.13));
    }
    const x = sx * (d.x1 - 0.2);
    parts.add('woodDark', rod(V(x, L.heightAt(x, d.z1 - 0.2) + 0.2, d.z1 - 0.2), V(x, d.y0 - 0.1, d.z0 + 0.3), 0.06));
  }
  parts.add('woodDark', rod(V(d.x0 + 0.2, d.y0 - 0.9, d.z1 - 0.2), V(d.x1 - 0.2, d.y0 - 0.1, d.z1 - 0.2), 0.06));
  // 栏杆（两侧和后面，前面空着打炮）
  for (const sx of [-1, 1]) {
    const x = sx * (d.x1 - 0.05);
    parts.add('woodDark', box(x - 0.04, x + 0.04, d.y1, d.y1 + 0.7, d.z0 + 0.1, d.z0 + 0.18), box(x - 0.04, x + 0.04, d.y1, d.y1 + 0.7, d.z1 - 0.12, d.z1 - 0.04));
    parts.add('wood', box(x - 0.05, x + 0.05, d.y1 + 0.62, d.y1 + 0.7, d.z0 + 0.1, d.z1 - 0.04));
  }
  // 灯（平台前沿一排）
  chain(bulbs, [V(d.x0, d.y1 + 0.05, d.z1 + 0.06), V(d.x1, d.y1 + 0.05, d.z1 + 0.06)], 0.27, 3);
  // 矿洞口：沟头崖壁上一个木框洞口（门柱、门楣、斜撑）+ 里面一面黑墙 + 两盏油灯
  const zw = L.wallZ - L.len - 0.3;
  const top = d.y1 + 2.3;
  for (const sx of [-1, 1]) {
    parts.add('woodDark', box(sx * 1.45 - 0.16, sx * 1.45 + 0.16, d.y1 - 0.1, top, zw - 0.1, zw + 0.25));
  }
  parts.add('woodDark', box(-1.75, 1.75, top - 0.05, top + 0.32, zw - 0.1, zw + 0.3));
  parts.add('tunnel', box(-1.3, 1.3, d.y1 - 0.05, top - 0.05, zw - 2.5, zw - 0.05));
  // 洞口上方压着一层石头（崖壁）
  parts.add('stone', box(-2.2, 2.2, top + 0.3, top + 0.9, zw - 0.6, zw + 0.25));
  // 矿车轨道从洞里伸出来
  for (const sx of [-0.4, 0.4]) parts.add('steel', box(sx - 0.03, sx + 0.03, d.y1, d.y1 + 0.05, zw - 2.4, d.z0 + 0.4));
  chain(bulbs, [V(-1.45, d.y1 + 0.4, zw + 0.3), V(-1.45, top, zw + 0.3), V(1.45, top, zw + 0.3), V(1.45, d.y1 + 0.4, zw + 0.3)], 0.3, 3);
  return { lamps: [V(-1.3, top - 0.35, zw + 0.42), V(1.3, top - 0.35, zw + 0.42)], top, zw };
}

// ---------------- 靶子的桩、计分灯牌 ----------------
export function buildTargetBases({ parts, bulbs, sim }) {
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
      // 崖顶上的锚：一块石墩 + 铁环
      parts.add('stone', box(st.b.x - 0.3, st.b.x + 0.3, st.b.y - 2.2, st.b.y + 0.15, z - 0.35, z + 0.35));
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
export function buildBank({ parts, bulbs, vault }) {
  const G = vault.geo;
  const x0 = G.x - G.w / 2 - 1.0;
  const x1 = G.x + G.w / 2 + 1.0;
  const zb = G.z - G.d / 2 - 0.9;
  const zf = G.z + G.d / 2 + 0.8;
  const y0 = G.gateY - 1.4; // 底座的地坪（在平顶山上）
  const y1 = G.top + 0.9;
  // 地坪（石板）+ 后墙 + 两侧墙（木板）+ 屋顶 + 门廊的两根柱子和雨棚
  parts.add('stone', box(x0 - 0.3, x1 + 0.3, y0 - 0.6, y0, zb - 0.3, zf + 0.6));
  parts.add('woodLight', box(x0, x1, y0, y1, zb - 0.15, zb));
  for (const x of [x0, x1 - 0.15]) parts.add('woodLight', box(x, x + 0.15, y0, y1, zb, zf));
  parts.add('woodDark', box(x0 - 0.2, x1 + 0.2, y1, y1 + 0.18, zb - 0.3, zf + 0.25));
  // 假门脸（高过屋顶的一块招牌墙，西部小镇的样子）
  parts.add('woodLight', box(x0 - 0.15, x1 + 0.15, y1, y1 + 1.4, zf + 0.1, zf + 0.25));
  parts.add('woodDark', box(x0 - 0.25, x1 + 0.25, y1 + 1.4, y1 + 1.55, zf + 0.05, zf + 0.3));
  // 雨棚
  for (const x of [x0 + 0.1, x1 - 0.1]) parts.add('woodDark', box(x - 0.08, x + 0.08, y0, y0 + 2.2, zf + 1.1, zf + 1.26));
  const aw = new THREE.BoxGeometry(x1 - x0 + 0.4, 0.08, 1.4);
  aw.rotateX(-0.22);
  aw.translate((x0 + x1) / 2, y0 + 2.35, zf + 0.62);
  parts.add('woodDark', aw);
  chain(bulbs, [V(x0 - 0.15, y1 + 1.5, zf + 0.32), V(x1 + 0.15, y1 + 1.5, zf + 0.32)], 0.3, 5);
  chain(bulbs, [V(x0, y0 + 2.2, zf + 1.3), V(x1, y0 + 2.2, zf + 1.3)], 0.32, 5);
  return { sign: { x: (x0 + x1) / 2, y: y1 + 0.75, z: zf + 0.27, w: x1 - x0 }, floorY: y0, x0, x1, zb, zf, y1 };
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
  const p0 = V(last.x + 0.3, yb + 1.2, z0);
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

// ---------------- 发射架（第三轮挪到左边台地、气球轮左下）：木头台子 + 5 根斜着的铁管 ----------------
export function buildLaunchRack({ parts, bulbs, rockets, land }) {
  const c = rockets;
  const z = c.ring.z;
  const xs = c.pads.map((p) => p.x);
  const x0 = Math.min(...xs) - 0.5;
  const x1 = Math.max(...xs) + 0.5;
  const y = c.pads[0].y;
  const g = Math.min(land.H(x0, z), land.H(x1, z)) - 0.3;
  parts.add('woodDark', box(x0, x1, g, y - 0.55, z - 0.6, z + 0.6));
  parts.add('wood', box(x0 - 0.1, x1 + 0.1, y - 0.55, y - 0.45, z - 0.7, z + 0.7));
  for (const p of c.pads) {
    const a = ((c.launchAngle + (p.da || 0)) * Math.PI) / 180;
    const d = V(Math.cos(a), Math.sin(a), 0);
    const base = V(p.x, p.y, z).addScaledVector(d, -0.55);
    const tip = V(p.x, p.y, z).addScaledVector(d, 0.25);
    parts.add('iron', rod(base, tip, 0.13, 12));
    parts.add('brass', ring(0.14, 0.025, tip, d, 12, 4));
    parts.add('iron', rod(V(p.x, y - 0.45, z), base, 0.04, 6));
  }
  chain(bulbs, [V(x0, y - 0.4, z + 0.72), V(x1, y - 0.4, z + 0.72)], 0.3, 6);
  return { x0, x1, y, z };
}

// ---------------- 气球轮的井架（沟头后面的台地上，像矿井的提升架）----------------
export function buildHeadframe({ parts, bulbs, ring: rg, groundY }) {
  const { cx, cy, z } = rg;
  // 两片 A 字木架（前后各一片），顶上托着轮轴
  for (const dz of [-0.9, 0.9]) {
    for (const sx of [-1, 1]) parts.add('woodDark', rod(V(cx + sx * 2.6, groundY - 0.3, z + dz * 1.6), V(cx, cy, z + dz * 0.55), 0.16, 8));
    for (const u of [0.35, 0.65]) {
      const yy = groundY + (cy - groundY) * u;
      const w = 2.6 * (1 - u) + 0.15;
      parts.add('woodDark', box(cx - w, cx + w, yy - 0.08, yy + 0.08, z + dz * (1.6 - 1.05 * u) - 0.08, z + dz * (1.6 - 1.05 * u) + 0.08));
    }
    parts.add('woodDark', rod(V(cx - 2.0, groundY + 0.8, z + dz * 1.45), V(cx + 1.0, cy - 1.8, z + dz * 0.8), 0.07, 6));
  }
  // 轮轴
  parts.add('iron', rod(V(cx, cy, z - 0.75), V(cx, cy, z + 0.75), 0.18, 12));
  // 脚下的石墩
  for (const dz of [-1, 1]) for (const sx of [-1, 1]) parts.add('stone', box(cx + sx * 2.6 - 0.35, cx + sx * 2.6 + 0.35, groundY - 0.4, groundY + 0.3, z + dz * 1.45 - 0.35, z + dz * 1.45 + 0.35));
  chain(bulbs, [V(cx - 2.6, groundY + 0.3, z + 1.7), V(cx, cy - 0.3, z + 0.66), V(cx + 2.6, groundY + 0.3, z + 1.7)], 0.35, 7);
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
