// 第三关「夜晚的游乐园」的场景（画面侧，只读物理状态）：两座游乐设施 + 滑梯、摩天轮的轿厢和 A 字支架、彩旗灯串、爆米花车。
// 由 m3/view.js 在建机身的时候调用 buildPark(v)，静态零件按材质塞进 v.P 的各个列表（最后统一合并），灯泡塞进 v._addBulb。
// 会动的东西（滑梯上的硬币 / 小球、摩天轮的轿厢）在 Park.update() 里每帧摆。
//
// 场景（不对称）：
//   左  高塔螺旋滑梯（helter-skelter）：红白条纹的圆塔，塔顶一间圆形售票亭 + 条纹尖顶 + 小旗；
//       亭子朝前开一扇小门，硬币从门里滑出来，绕塔转两圈，再顺着一段长滑道冲向中间
//   右  矮一点的「欢乐屋」：彩色图案的方楼，楼顶一间售票亭（条纹雨篷），亭门口伸出波浪滑梯，在楼前拐一个 U 形弯折回来；
//       金库架在这间售票亭上面（「奖品塔」），出币管伸进亭子里
//   中  摩天轮（星轮）：外圈的 16 个坑 = 16 个轿厢，轿厢挂在外框外面一圈会转的轮辋上、永远朝下；背后一副 A 字支架踩在侧墙顶上
//   两侧的细格构塔（原来的立柱）：顶上是储球斗（右边钢球、左边金球），做成爆米花机的样子
//   头顶  彩旗灯串从左塔尖拉到招牌，再从招牌拉到右边的售票亭
import * as THREE from 'three';
import { tint, merge, box, cylY, rod, torus, sphere, extrudeXY, panel } from './geo.js';
import { ATLAS } from './textures.js';

const TAU = Math.PI * 2;
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const GROUND = -3.5; // 设施落地的高度（机身底）

const RED = 0xe8304a;
const CREAM = 0xfff3e6;
const YELLOW = 0xffd24a;
const BLUE = 0x2f7cf6;
const TEAL = 0x18c8b8;
const PURPLE = 0x8a3cf0;
const PINK = 0xff5fb4;
const ORANGE = 0xff8a1a;
const GOLD = 0xffc94a;
const CHROME = 0xe8edf3;
const DARK = 0x120a22;
const WHITE = 0xf4f0ff;

// ---------- 滑道的网格：沿中心线把截面拉出来 ----------
// 截面（u = 沿左右，v = 沿法向）：外沿顶 → 内沿顶 → 底左 → 底右 → 内沿顶 → 外沿顶 → 外底右 → 外底左（围一圈）
// colorAt(i, k)：第 i 个采样点、截面第 k 条边（0..7）的颜色
function slideGeometry(geo, colorAt, s0 = 0, t = 0.07) {
  const hw = geo.width / 2;
  const H = geo.wall;
  const prof = [
    [hw + t, H],
    [hw, H],
    [hw, 0],
    [-hw, 0],
    [-hw, H],
    [-hw - t, H],
    [-hw - t, -t],
    [hw + t, -t],
  ];
  const F = geo.frames;
  const pos = [];
  const col = [];
  const c = new THREE.Color();
  const pt = (f, k) => {
    const [u, v] = prof[k % 8];
    return [f.p.x + f.L.x * u + f.N.x * v, f.p.y + f.L.y * u + f.N.y * v, f.p.z + f.L.z * u + f.N.z * v];
  };
  let i0 = 0;
  while (i0 < F.length - 1 && F[i0].s < s0) i0++;
  for (let i = i0; i + 1 < F.length; i++) {
    const a = F[i];
    const b = F[i + 1];
    for (let k = 0; k < 8; k++) {
      const A0 = pt(a, k);
      const A1 = pt(a, k + 1);
      const B0 = pt(b, k);
      const B1 = pt(b, k + 1);
      c.set(colorAt(i, k));
      for (const v of [A0, A1, B1, A0, B1, B0]) {
        pos.push(...v);
        col.push(c.r, c.g, c.b);
      }
    }
  }
  // 出口那一头封上截面（看得见的一头）
  {
    const f = F[F.length - 1];
    c.set(colorAt(F.length - 1, 6));
    const ring = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => pt(f, k));
    // 只封壁和底的厚度：内沿顶-外沿顶-外底……按三角扇画外轮廓减内槽，简单起见画四块
    const quads = [
      [0, 1, 2, 7],
      [7, 2, 3, 6],
      [6, 3, 4, 5],
    ];
    for (const [p, q, r, s] of quads) for (const v of [ring[p], ring[r], ring[q], ring[p], ring[s], ring[r]]) {
      pos.push(...v);
      col.push(c.r, c.g, c.b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

// 条纹圆锥顶：n 瓣，红白相间
function stripedCone(x, z, y0, y1, r, n, colors) {
  const parts = [];
  for (let k = 0; k < n; k++) {
    const g = new THREE.ConeGeometry(r, y1 - y0, 2, 1, true, (k / n) * TAU, TAU / n);
    g.translate(x, (y0 + y1) / 2, z);
    parts.push(tint(g, colors[k % colors.length]));
  }
  return parts;
}

// 横条纹的圆柱（塔身）
function bandedCylinder(x, z, y0, y1, r, band, colors) {
  const parts = [];
  let k = 0;
  for (let y = y0; y < y1 - 1e-3; y += band, k++) {
    const g = new THREE.CylinderGeometry(r, r, Math.min(band, y1 - y), 28, 1, true);
    g.translate(x, y + Math.min(band, y1 - y) / 2, z);
    parts.push(tint(g, colors[k % colors.length]));
  }
  return parts;
}

// 一条下垂的灯串（悬链线近似成抛物线），返回点列
function sagLine(a, b, sag, n) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const u = i / n;
    pts.push(V3(a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u - sag * 4 * u * (1 - u), a.z + (b.z - a.z) * u));
  }
  return pts;
}

export function buildPark(v, G) {
  return new Park(v, G);
}

class Park {
  constructor(v, G) {
    this.v = v;
    this.G = G;
    this.sim = v.sim;
    this.slides = v.ext.slides;
    this.disc = v.disc;
    this.framePoints = [];
    this._m4 = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3(1, 1, 1);
    this.boothKick = [0, 0];

    this._buildSlides();
    this._buildLeftTower();
    this._buildRightHouse();
    this._buildAFrame();
    this._buildGondolas();
    this._buildBunting();
    this._buildCarts();
    this._buildRiders();
  }

  // ---------- 两条滑道（和物理同一份几何） ----------
  _buildSlides() {
    const P = this.v.P;
    for (const ln of this.slides.lanes) {
      const geo = ln.geo;
      const left = geo.side < 0;
      // 底：亮黄；两边的墙一段一段换色（左塔红白，右边青紫）；外壳深一点
      const wallA = left ? RED : TEAL;
      const wallB = left ? CREAM : PURPLE;
      const g = slideGeometry(geo, (i, k) => {
        const f = geo.frames[i];
        const seg = Math.floor(f.s / 0.9) % 2;
        if (k === 2) return YELLOW;
        if (k === 1 || k === 3) return seg ? wallA : wallB;
        if (k === 0 || k === 4) return GOLD;
        return left ? 0xb81e38 : 0x5a2ab0;
      });
      P.paint.push(g);

      // 墙顶一排小灯（沿滑道往下追），每 0.75 一颗，两边交错
      const n = Math.floor(geo.len / 0.75);
      for (let i = 1; i < n; i++) {
        const s = i * 0.75;
        const f = this._frameAt(geo, s);
        const u = (i % 2 ? 1 : -1) * (geo.width / 2 + 0.035);
        this.v._addBulb(f.p.x + f.L.x * u + f.N.x * (geo.wall + 0.07), f.p.y + f.L.y * u + f.N.y * (geo.wall + 0.07), f.p.z + f.L.z * u + f.N.z * (geo.wall + 0.07), this.G.WALL, i, n, geo.side, 0.62);
      }
      // 出口：一道金色的拱门 + 两颗大灯
      {
        const e = geo.end;
        const a = V3(e.p.x + e.L.x * (geo.width / 2 + 0.07), e.p.y + e.L.y * (geo.width / 2 + 0.07), e.p.z + e.L.z * (geo.width / 2 + 0.07));
        const b = V3(e.p.x - e.L.x * (geo.width / 2 + 0.07), e.p.y - e.L.y * (geo.width / 2 + 0.07), e.p.z - e.L.z * (geo.width / 2 + 0.07));
        const up = V3(e.N.x, e.N.y, e.N.z).multiplyScalar(geo.wall + 0.25);
        P.metal.push(tint(rod(a, a.clone().add(up), 0.04), GOLD), tint(rod(b, b.clone().add(up), 0.04), GOLD), tint(rod(a.clone().add(up), b.clone().add(up), 0.04), GOLD));
        const ta = a.clone().add(up);
        const tb = b.clone().add(up);
        this.v._addBulb(ta.x, ta.y + 0.06, ta.z, this.G.HOUSE, -2, 1, geo.side, 1.1);
        this.v._addBulb(tb.x, tb.y + 0.06, tb.z, this.G.HOUSE, -2, 1, geo.side, 1.1);
      }
    }
  }

  _frameAt(geo, s) {
    const F = geo.frames;
    let i = 0;
    while (i < F.length - 1 && F[i + 1].s < s) i++;
    return F[i];
  }

  // 滑道外壳底下的点（支架往这里接）
  _under(f, geo, du = 0) {
    const t = 0.07;
    return V3(f.p.x - f.N.x * t + f.L.x * du, f.p.y - f.N.y * t + f.L.y * du, f.p.z - f.N.z * t + f.L.z * du);
  }

  // 机身上（侧墙顶 / 推板区域）的点不能把柱子扎到台面里：落在侧墙顶上
  _footY(x, z) {
    const g = this.sim.cfg.geo;
    if (Math.abs(x) < g.halfW + g.sideT + 0.35 && z < g.flareZ0 && z > g.backWallZ - 1.2) return g.sideH;
    return GROUND;
  }

  // ---------- 左：高塔螺旋滑梯 ----------
  _buildLeftTower() {
    const P = this.v.P;
    const sc = this.sim.cfg.m3.slides.left;
    const sp = sc.spiral;
    const geo = this.slides.lanes[0].geo;
    const { cx, cz } = sp;
    const rT = sp.r - geo.width / 2 - 0.12; // 塔身半径：滑道内墙贴着塔
    const top = sp.y0 + 0.05;
    // 塔身：红白横条
    P.paint.push(...bandedCylinder(cx, cz, GROUND, top, rT, 0.9, [RED, CREAM]));
    // 塔脚一圈金边 + 底座
    P.paint.push(tint(cylY(rT + 0.35, rT + 0.45, GROUND, GROUND + 0.6, cx, cz, 32), PURPLE));
    P.metal.push(tint(torus(rT + 0.38, 0.05, V3(cx, GROUND + 0.62, cz), V3(0, 1, 0), 40), GOLD));
    // 螺旋滑道的托架：每 40° 一根，从滑道外壳底下斜着插进塔身
    const spiralLen = geo.frames[geo.runFrom].s;
    for (let s = 0.6; s < spiralLen; s += 1.2) {
      const f = this._frameAt(geo, s);
      const a = this._under(f, geo, 0);
      const ax = a.x - cx;
      const az = a.z - cz;
      const h = Math.hypot(ax, az) || 1;
      const b = V3(cx + (ax / h) * rT, a.y - 0.55, cz + (az / h) * rT);
      P.metal.push(tint(rod(a, b, 0.045), CHROME));
    }
    // 转出螺旋之后的直滑道：立柱落地（或落在侧墙顶上）
    for (let s = spiralLen + 0.9; s < geo.len - 0.6; s += 1.5) {
      const f = this._frameAt(geo, s);
      for (const du of [-0.45, 0.45]) {
        const a = this._under(f, geo, du);
        const fy = this._footY(a.x, a.z);
        P.metal.push(tint(rod(a, V3(a.x, fy, a.z), 0.05), WHITE));
        if (fy === GROUND) P.paint.push(tint(cylY(0.12, 0.16, GROUND, GROUND + 0.2, a.x, a.z, 10), PURPLE));
      }
    }

    // 塔顶的圆形售票亭：亭身（金边 + 一圈窗）、条纹尖顶、旗
    const ky0 = top;
    const ky1 = top + 1.35;
    const kr = rT + 0.15;
    P.paint.push(tint(cylY(kr, kr, ky0, ky1, cx, cz, 28), BLUE));
    P.metal.push(tint(torus(kr + 0.02, 0.05, V3(cx, ky0 + 0.03, cz), V3(0, 1, 0), 40), GOLD), tint(torus(kr + 0.02, 0.05, V3(cx, ky1, cz), V3(0, 1, 0), 40), GOLD));
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * TAU + TAU / 16;
      const w = panel(0.42, 0.55, ATLAS.silver, ATLAS.size);
      w.rotateY(a).translate(cx + Math.sin(a) * (kr + 0.012), (ky0 + ky1) / 2 + 0.1, cz + Math.cos(a) * (kr + 0.012));
      if (Math.cos(a) > 0.5) continue; // 朝前的那扇换成门（下面单独做）
      P.atlas.push(w);
    }
    // 屋檐（往外伸）+ 条纹尖顶
    P.paint.push(tint(cylY(kr + 0.55, kr + 0.1, ky1, ky1 + 0.3, cx, cz, 28), RED));
    P.paint.push(...stripedCone(cx, cz, ky1 + 0.3, ky1 + 2.2, kr + 0.55, 12, [RED, CREAM]));
    this.leftTop = ky1 + 2.2;
    // 顶上的旗杆 + 三角旗
    P.metal.push(tint(cylY(0.03, 0.03, this.leftTop - 0.1, this.leftTop + 0.9, cx, cz, 8), GOLD));
    P.metal.push(tint(sphere(0.08, cx, this.leftTop + 0.92, cz), GOLD));
    P.acryl.push(tint(extrudeXY([[cx, this.leftTop + 0.85], [cx + 0.75, this.leftTop + 0.66], [cx, this.leftTop + 0.47]], cz - 0.01, cz + 0.01), PINK));
    // 屋檐一圈灯
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * TAU;
      this.v._addBulb(cx + Math.sin(a) * (kr + 0.56), ky1 + 0.02, cz + Math.cos(a) * (kr + 0.56), this.G.HOUSE, i, 18, -1, 0.8);
    }
    // 门（滑道起点）：一间罩住滑道起点的小门楼，前面敞开，里面涂黑，硬币就在里面出现
    this._doorway(geo, 0.85, BLUE, -1);
    // 塔身上竖着两串灯（追逐往下）
    for (const a of [0.9, -0.9]) {
      const n = 22;
      for (let i = 0; i < n; i++) {
        const y = GROUND + 0.9 + (i / (n - 1)) * (top - GROUND - 1.4);
        this.v._addBulb(cx + Math.sin(a) * (rT + 0.04), y, cz + Math.cos(a) * (rT + 0.04), this.G.PILLAR, n - 1 - i, n, -1, 0.7);
      }
    }
    this.framePoints.push(V3(cx - sp.r - 0.4, this.leftTop + 1, cz), V3(cx - sp.r - 0.4, GROUND + 1, cz + sp.r), V3(cx + sp.r, this.leftTop, cz));
  }

  // 滑道起点上的门楼：罩住 [0, len] 那一段，顶 + 两侧 + 背面，前面敞开（里面深色）
  _doorway(geo, len, color, side) {
    const P = this.v.P;
    const F = geo.frames;
    const f0 = F[0];
    const f1 = this._frameAt(geo, len);
    const hw = geo.width / 2 + 0.2;
    const H = geo.wall + 0.75;
    const T = V3(f1.p.x - f0.p.x, 0, f1.p.z - f0.p.z).normalize();
    const L = V3(T.z, 0, -T.x);
    const o = V3(f0.p.x, Math.min(f0.p.y, f1.p.y) - 0.1, f0.p.z).addScaledVector(T, -0.25);
    const d = len + 0.25;
    const mk = (u0, u1, y0, y1, t0, t1, c) => {
      const g = new THREE.BoxGeometry(u1 - u0, y1 - y0, t1 - t0);
      const m = new THREE.Matrix4().makeBasis(L, V3(0, 1, 0), T);
      g.translate((u0 + u1) / 2, (y0 + y1) / 2, (t0 + t1) / 2).applyMatrix4(m).translate(o.x, o.y, o.z);
      return tint(g, c);
    };
    const top = f0.p.y - o.y + H;
    P.paint.push(mk(-hw - 0.08, -hw, 0, top, 0, d, color), mk(hw, hw + 0.08, 0, top, 0, d, color), mk(-hw - 0.08, hw + 0.08, 0, top, -0.08, 0, color));
    P.paint.push(mk(-hw - 0.02, -hw + 0.01, 0, top, 0, d, DARK), mk(hw - 0.01, hw + 0.02, 0, top, 0, d, DARK));
    // 门楣：条纹雨篷
    const aw = panel(2 * hw + 0.4, 0.6, ATLAS.stripe, ATLAS.size);
    aw.rotateX(-0.9).applyMatrix4(new THREE.Matrix4().makeBasis(L, V3(0, 1, 0), T)).translate(o.x + T.x * d, o.y + top + 0.12, o.z + T.z * d);
    P.atlas.push(aw);
    P.paint.push(mk(-hw - 0.1, hw + 0.1, top, top + 0.1, -0.1, d + 0.05, color));
    P.metal.push(mk(-hw - 0.12, hw + 0.12, top + 0.1, top + 0.15, -0.12, d + 0.08, GOLD));
    // 门口两侧的信号灯：下一枚从这边出就亮
    const tip = o.clone().addScaledVector(T, d + 0.02);
    for (const u of [-hw - 0.04, hw + 0.04]) this.v._addBulb(tip.x + L.x * u, o.y + top - 0.1, tip.z + L.z * u, this.G.HOUSE, -1, 1, side, 1.25);
  }

  // ---------- 右：欢乐屋 + 波浪滑梯（金库架在售票亭上面） ----------
  _buildRightHouse() {
    const P = this.v.P;
    const geo = this.slides.lanes[1].geo;
    const f0 = geo.frames[0];
    const roof = f0.p.y - 0.42; // 楼顶（滑道起点在楼顶的售票亭里）
    const x0 = 8.25;
    const x1 = 11.0;
    const z0 = -3.95;
    const z1 = -2.45;
    this.houseRoof = roof;
    // 楼身：紫色，正面三段图案面板，四个角金边
    P.paint.push(tint(box(x0, x1, GROUND, roof, z0, z1), PURPLE));
    const hh = (roof - GROUND - 0.6) / 3;
    for (let k = 0; k < 3; k++) {
      const g = panel(hh - 0.1, x1 - x0 - 0.3, ATLAS.pillar, ATLAS.size);
      g.rotateZ(Math.PI / 2).translate((x0 + x1) / 2, GROUND + 0.4 + hh * (k + 0.5), z1 + 0.012);
      P.atlas.push(g);
      const sd = panel(z1 - z0 - 0.2, hh - 0.1, ATLAS.pillar, ATLAS.size);
      sd.rotateY(Math.PI / 2).translate(x1 + 0.012, GROUND + 0.4 + hh * (k + 0.5), (z0 + z1) / 2);
      P.atlas.push(sd);
    }
    for (const [x, z] of [
      [x0, z1],
      [x1, z1],
      [x1, z0],
    ]) P.metal.push(tint(box(x - 0.06, x + 0.06, GROUND, roof + 0.05, z - 0.06, z + 0.06), GOLD));
    P.metal.push(tint(box(x0 - 0.1, x1 + 0.1, roof, roof + 0.12, z0 - 0.1, z1 + 0.1), GOLD));
    // 楼正面两竖排灯
    for (const x of [x0 + 0.18, x1 - 0.18]) {
      const n = 16;
      for (let i = 0; i < n; i++) this.v._addBulb(x, GROUND + 0.6 + (i / (n - 1)) * (roof - GROUND - 1.0), z1 + 0.06, this.G.PILLAR, i, n, 1, 0.7);
    }
    // 楼顶的售票亭：罩住滑道起点、金库出币管的出口，前面开门
    this._doorway(geo, 0.75, ORANGE, 1);
    // 亭子背后的小屋：把金库出币管的出口罩住
    {
      const fin = this.sim.cfg.finale;
      const d = fin.pour.route[fin.pour.route.length - 1];
      P.paint.push(tint(box(d.x - 0.45, Math.min(x1, d.x + 1.1), roof + 0.1, d.y + 0.55, z0 + 0.1, f0.p.z + 0.15), ORANGE));
      P.metal.push(tint(box(d.x - 0.5, Math.min(x1, d.x + 1.1) + 0.05, d.y + 0.55, d.y + 0.62, z0 + 0.05, f0.p.z + 0.2), GOLD));
    }
    // 波浪滑梯的支柱：落地（或者落在侧墙顶上）
    for (let s = 1.6; s < geo.len - 0.6; s += 1.35) {
      const f = this._frameAt(geo, s);
      for (const du of [-0.45, 0.45]) {
        const a = this._under(f, geo, du);
        const fy = this._footY(a.x, a.z);
        P.metal.push(tint(rod(a, V3(a.x, fy, a.z), 0.05), WHITE));
        if (fy === GROUND) P.paint.push(tint(cylY(0.12, 0.16, GROUND, GROUND + 0.2, a.x, a.z, 10), PURPLE));
      }
    }
    this.framePoints.push(V3(x1 + 0.2, GROUND + 1, z1), V3(x1 + 0.2, roof + 1.2, z1), V3(9.4, GROUND + 1, 1.2));
  }

  // ---------- 摩天轮背后的 A 字支架（踩在两边侧墙顶上）----------
  _buildAFrame() {
    const P = this.v.P;
    const c = this.disc.layout.center;
    const g = this.sim.cfg.geo;
    const zb = c.z - 0.75; // 盘背后
    const hub = V3(c.x, c.y, zb);
    for (const s of [-1, 1]) {
      const foot = V3(s * (g.halfW + g.sideT * 0.5), g.sideH, zb);
      // 两根主梁 + 格构斜撑
      const foot2 = V3(foot.x, foot.y, zb - 0.5);
      const hub2 = V3(hub.x, hub.y, zb - 0.5);
      P.metal.push(tint(rod(foot, hub, 0.09), WHITE), tint(rod(foot2, hub2, 0.09), WHITE));
      for (let k = 0; k < 6; k++) {
        const a = foot.clone().lerp(hub, k / 6);
        const b = foot2.clone().lerp(hub2, (k + 1) / 6);
        P.metal.push(tint(rod(a, b, 0.035), CHROME));
      }
      P.metal.push(tint(box(foot.x - 0.3, foot.x + 0.3, g.sideH, g.sideH + 0.15, zb - 0.7, zb + 0.2), GOLD));
    }
    P.metal.push(tint(cylY(0.25, 0.25, c.y - 0.25, c.y + 0.25, c.x, zb - 0.25, 16).rotateX(Math.PI / 2).translate(0, 0, 0), GOLD));
  }

  // ---------- 摩天轮的轿厢：外圈每个坑一个，挂在会转的轮辋上，永远朝下 ----------
  _buildGondolas() {
    const L = this.disc.layout;
    const c = L.center;
    const v = this.v;
    const Rp = 6.72; // 吊点半径（外框外沿 6.3 外面）
    this.gondolaR = Rp;
    // 会转的轮辋：一圈细金属环 + 16 根短辐条（从外框外沿伸到吊点）
    const rim = new THREE.Group();
    rim.position.set(c.x, c.y, c.z - 0.25);
    const parts = [tint(new THREE.TorusGeometry(Rp, 0.06, 6, 128), GOLD)];
    for (let k = 0; k < L.pockets; k++) {
      const a = (k + 0.5) * L.step;
      parts.push(tint(rod(V3(Math.cos(a) * 6.05, Math.sin(a) * 6.05, 0), V3(Math.cos(a) * Rp, Math.sin(a) * Rp, 0), 0.04, 6), GOLD));
      parts.push(tint(sphere(0.07, Math.cos(a) * Rp, Math.sin(a) * Rp, 0, 8, 6), GOLD));
    }
    const rimMesh = new THREE.Mesh(merge(parts), v.metal);
    rimMesh.castShadow = true;
    rim.add(rimMesh);
    v.scene.add(rim);
    this.rim = rim;
    // 轿厢：圆角小屋（彩色车身 + 白顶 + 金色吊杆），车身颜色 = 那个坑的底色
    const body = new THREE.CylinderGeometry(0.42, 0.34, 0.5, 12);
    body.translate(0, -0.68, 0);
    const roofG = new THREE.CylinderGeometry(0.06, 0.5, 0.24, 12, 1);
    roofG.translate(0, -0.31, 0);
    const hang = new THREE.CylinderGeometry(0.03, 0.03, 0.22, 6);
    hang.translate(0, -0.11, 0);
    const win = new THREE.CylinderGeometry(0.425, 0.4, 0.16, 12, 1, true);
    win.translate(0, -0.58, 0);
    const n = L.pockets;
    this.gBody = new THREE.InstancedMesh(body, v.paint, n);
    this.gTrim = new THREE.InstancedMesh(merge([tint(roofG, WHITE), tint(hang, GOLD)]), v.metal, n);
    this.gWin = new THREE.InstancedMesh(win, new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), n);
    const table = v.wheelCfg.normal;
    const col = new THREE.Color();
    for (let k = 0; k < n; k++) {
      col.set((table[k] && table[k].color) || '#ff5fb4');
      this.gBody.setColorAt(k, col);
      this.gWin.setColorAt(k, col.setRGB(1, 0.9, 0.6));
    }
    // InstancedMesh 的顶点色材质要求几何体带 color 属性；paint 材质是 vertexColors，补一份白色
    tint(body, 0xffffff);
    for (const m of [this.gBody, this.gTrim, this.gWin]) {
      m.frustumCulled = false;
      m.castShadow = m !== this.gWin;
      v.scene.add(m);
    }
    this.gFlash = new Float32Array(n);
    this._placeGondolas();
  }

  _placeGondolas() {
    const L = this.disc.layout;
    const c = L.center;
    const ang = this.disc.ringAngle;
    const n = L.pockets;
    const m4 = this._m4;
    const col = new THREE.Color();
    for (let k = 0; k < n; k++) {
      const a = (k + 0.5) * L.step + ang;
      const x = c.x + Math.cos(a) * this.gondolaR;
      const y = c.y + Math.sin(a) * this.gondolaR;
      m4.makeTranslation(x, y, c.z - 0.25);
      this.gBody.setMatrixAt(k, m4);
      this.gTrim.setMatrixAt(k, m4);
      this.gWin.setMatrixAt(k, m4);
      const f = this.gFlash[k];
      col.setRGB(1, 0.85, 0.5).multiplyScalar(0.55 + 1.2 * f);
      this.gWin.setColorAt(k, col);
    }
    this.rim.rotation.z = ang;
    this.gBody.instanceMatrix.needsUpdate = true;
    this.gTrim.instanceMatrix.needsUpdate = true;
    this.gWin.instanceMatrix.needsUpdate = true;
    this.gWin.instanceColor.needsUpdate = true;
  }

  flashGondola(k) {
    if (k >= 0 && k < this.gFlash.length) this.gFlash[k] = 1;
  }

  // ---------- 彩旗灯串 ----------
  _buildBunting() {
    const P = this.v.P;
    const sp = this.sim.cfg.m3.slides.left.spiral;
    const lt = V3(sp.cx, this.leftTop + 0.6, sp.cz);
    const signL = V3(-5.2, 17.1, -4.5);
    const signR = V3(5.2, 17.1, -4.5);
    const fin = this.sim.cfg.finale;
    const rh = V3(9.0, this.houseRoof + 1.6, -2.6);
    const lines = [
      [lt, signL, 1.4],
      [signR, rh, 1.8],
      [V3(sp.cx + 0.4, 9.2, sp.cz + 0.8), V3(-6.2, 15.2, -3.0), 0.9],
    ];
    const flagCols = [RED, YELLOW, BLUE, PINK, TEAL, ORANGE, PURPLE];
    let fi = 0;
    for (const [a, b, sag] of lines) {
      const n = Math.max(8, Math.round(a.distanceTo(b) / 0.42));
      const pts = sagLine(a, b, sag, n);
      for (let i = 0; i < n; i++) {
        P.metal.push(tint(rod(pts[i], pts[i + 1], 0.012, 4), 0x30304a));
        const m = pts[i].clone().lerp(pts[i + 1], 0.5);
        // 三角旗：两点挂在线上，尖朝下
        const d = pts[i + 1].clone().sub(pts[i]);
        const w = d.length() * 0.42;
        d.normalize();
        const p0 = m.clone().addScaledVector(d, -w);
        const p1 = m.clone().addScaledVector(d, w);
        const p2 = m.clone().add(V3(0, -0.34, 0));
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute([p0.x, p0.y, p0.z, p1.x, p1.y, p1.z, p2.x, p2.y, p2.z], 3));
        g.computeVertexNormals();
        P.acryl.push(tint(g, flagCols[fi++ % flagCols.length]));
        if (i % 2 === 0) this.v._addBulb(pts[i].x, pts[i].y - 0.04, pts[i].z, this.G.STRING, fi, 7, 0, 0.55);
      }
    }
  }

  // ---------- 爆米花车 / 棉花糖车（地上的小摆设，带灯）----------
  _buildCarts() {
    const P = this.v.P;
    const carts = [
      { x: -8.6, z: 2.6, body: RED, fill: 0xfff0b0, canopy: [RED, CREAM] },
      { x: 8.9, z: 2.4, body: TEAL, fill: 0xffb0e0, canopy: [PINK, CREAM] },
    ];
    for (const c of carts) {
      const y0 = GROUND + 0.35;
      P.paint.push(tint(box(c.x - 0.75, c.x + 0.75, y0, y0 + 0.8, c.z - 0.45, c.z + 0.45), c.body));
      P.metal.push(tint(box(c.x - 0.78, c.x + 0.78, y0 + 0.8, y0 + 0.86, c.z - 0.48, c.z + 0.48), GOLD));
      for (const dx of [-0.5, 0.5]) P.metal.push(tint(torus(0.3, 0.05, V3(c.x + dx, GROUND + 0.32, c.z + 0.47), V3(0, 0, 1), 20), CHROME));
      // 玻璃柜 + 里面一堆（爆米花 / 棉花糖）
      P.glass.push(box(c.x - 0.55, c.x + 0.55, y0 + 0.86, y0 + 1.6, c.z - 0.35, c.z + 0.35));
      for (let k = 0; k < 14; k++) {
        const a = k * 2.4;
        P.paint.push(tint(sphere(0.12, c.x + Math.cos(a) * 0.32 * ((k % 3) / 2), y0 + 0.98 + (k % 4) * 0.06, c.z + Math.sin(a) * 0.2, 8, 6), c.fill));
      }
      // 条纹顶棚
      P.metal.push(tint(cylY(0.025, 0.025, y0 + 1.6, y0 + 2.3, c.x, c.z, 6), GOLD));
      P.paint.push(...stripedCone(c.x, c.z, y0 + 2.0, y0 + 2.5, 0.95, 10, c.canopy));
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * TAU;
        this.v._addBulb(c.x + Math.sin(a) * 0.95, y0 + 2.0, c.z + Math.cos(a) * 0.95, this.G.STRING, i, 10, 0, 0.6);
      }
      this.framePoints.push(V3(c.x, GROUND + 0.2, c.z + 0.5));
    }
  }

  // ---------- 滑梯上的硬币和小球（InstancedMesh，和台面上的同一套几何 / 材质）----------
  _buildRiders() {
    const view = this.v.view;
    const mk = (mesh, max) => {
      const m = new THREE.InstancedMesh(mesh.geometry, mesh.material, max);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.castShadow = true;
      m.receiveShadow = true;
      m.frustumCulled = false;
      m.count = 0;
      this.v.scene.add(m);
      return m;
    };
    this.coinMesh = mk(view.coinMesh, 80);
    this.ballMeshes = {};
    for (const k of Object.keys(view.ballMeshes)) this.ballMeshes[k] = mk(view.ballMeshes[k], 12);
  }

  // 终极大奖的金库 / 飘台换成游乐园的样子（核心在关卡画面扩展建好之后才建 view.finale，所以第一帧再来改）：
  //   金库顶上加一顶条纹帐篷尖顶 + 一圈灯，底座换成紫色（飘台、老虎机保持共用的款式）
  skinFinale(fin) {
    const v = this.v;
    const vault = this.sim.vault;
    if (fin.vault && vault) {
      const g = vault.geo;
      const grp = new THREE.Group();
      const r = Math.hypot(g.w, g.d) / 2 + 0.35;
      const y0 = g.top + 0.12;
      const parts = stripedCone(g.x, g.z, y0, y0 + 1.05, r, 12, [PINK, CREAM]); // 尖顶上面是飘台，留出空
      parts.push(tint(cylY(r, r, y0 - 0.12, y0, g.x, g.z, 24, true), GOLD));
      const roof = new THREE.Mesh(merge(parts), v.paint);
      roof.castShadow = true;
      grp.add(roof);
      // 帐篷檐下一圈灯（自己的小 InstancedMesh，跟着全场闪）
      const n = 16;
      const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.075, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }), n);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU;
        this._m4.makeTranslation(g.x + Math.sin(a) * r, y0 - 0.06, g.z + Math.cos(a) * r);
        bulbs.setMatrixAt(i, this._m4);
        bulbs.setColorAt(i, new THREE.Color().setHSL(i / n, 0.9, 0.62));
      }
      grp.add(bulbs);
      this.vaultBulbs = bulbs;
      fin.vault.group.add(grp);
      fin.vault.group.traverse((o) => {
        if (o.isMesh && o.material && o.material.color && o.material.color.getHex() === 0x2a1238) o.material.color.setHex(0x4a1a7a);
      });
    }
  }

  update(dt) {
    if (!this._skinned && this.v.view.finale) {
      this._skinned = true;
      this.skinFinale(this.v.view.finale);
    }
    // 滑梯上的
    const cm = this.coinMesh;
    cm.count = 0;
    for (const k in this.ballMeshes) this.ballMeshes[k].count = 0;
    for (const c of this.slides.coins) {
      const p = c.body.translation();
      const r = c.body.rotation();
      this._m4.compose(this._p.set(p.x, p.y, p.z), this._q.set(r.x, r.y, r.z, r.w), this._s);
      const m = c.ball ? this.ballMeshes[c.type] : cm;
      if (!m || m.count >= m.instanceMatrix.count) continue;
      m.setMatrixAt(m.count++, this._m4);
    }
    cm.instanceMatrix.needsUpdate = true;
    for (const k in this.ballMeshes) this.ballMeshes[k].instanceMatrix.needsUpdate = true;
    // 轿厢
    for (let k = 0; k < this.gFlash.length; k++) this.gFlash[k] = Math.max(0, this.gFlash[k] - dt * 0.8);
    this._placeGondolas();
  }
}
