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
import { tint, merge, flip, box, cylY, rod, torus, sphere, extrudeXY, panel } from './geo.js';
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
// wallAt(i)：第 i 个采样点画出来的墙高（出口那一段画矮，上面另外补透明挡板；物理上的墙高不变）
function slideGeometry(geo, colorAt, s0 = 0, t = 0.07, wallAt = () => geo.wall) {
  const hw = geo.width / 2;
  const F = geo.frames;
  const pos = [];
  const col = [];
  const c = new THREE.Color();
  const pt = (i, k) => {
    const f = F[i];
    const H = wallAt(i);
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
    const [u, v] = prof[k % 8];
    return [f.p.x + f.L.x * u + f.N.x * v, f.p.y + f.L.y * u + f.N.y * v, f.p.z + f.L.z * u + f.N.z * v];
  };
  let i0 = 0;
  while (i0 < F.length - 1 && F[i0].s < s0) i0++;
  for (let i = i0; i + 1 < F.length; i++) {
    for (let k = 0; k < 8; k++) {
      const A0 = pt(i, k);
      const A1 = pt(i, k + 1);
      const B0 = pt(i + 1, k);
      const B1 = pt(i + 1, k + 1);
      c.set(colorAt(i, k));
      for (const v of [A0, A1, B1, A0, B1, B0]) {
        pos.push(...v);
        col.push(c.r, c.g, c.b);
      }
    }
  }
  // 出口那一头封上截面（看得见的一头）
  {
    c.set(colorAt(F.length - 1, 6));
    const ring = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => pt(F.length - 1, k));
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

// 沿一串坐标架（{ p, L, N }）把一个闭合的截面（u = 沿 L，v = 沿 N）扫出来；colorAt(k) 是截面第 k 条边的颜色
function sweep(frames, prof, colorAt) {
  const pos = [];
  const col = [];
  const c = new THREE.Color();
  const n = prof.length;
  const pt = (f, k) => {
    const [u, v] = prof[k % n];
    return [f.p.x + f.L.x * u + f.N.x * v, f.p.y + f.L.y * u + f.N.y * v, f.p.z + f.L.z * u + f.N.z * v];
  };
  for (let i = 0; i + 1 < frames.length; i++) {
    for (let k = 0; k < n; k++) {
      const A0 = pt(frames[i], k);
      const A1 = pt(frames[i], k + 1);
      const B0 = pt(frames[i + 1], k);
      const B1 = pt(frames[i + 1], k + 1);
      c.set(colorAt(k));
      for (const v of [A0, A1, B1, A0, B1, B0]) {
        pos.push(...v);
        col.push(c.r, c.g, c.b);
      }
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
    this._buildSkin();
    this._buildRiders();
  }

  // ---------- 两条滑道（和物理同一份几何） ----------
  // 出口那一段（最后 CLEAR 长）：从正面的默认视角看，靠镜头那面墙正好挡住滑道里的硬币。
  // 这一段的实心墙只画到 LOW 高，上面换成透明挡板 + 金色扶手 + 几根小立柱（物理上的墙高不变，硬币照样被挡住）
  _buildSlides() {
    const P = this.v.P;
    const CLEAR = 3.4;
    const LOW = 0.14;
    for (const ln of this.slides.lanes) {
      const geo = ln.geo;
      const F = geo.frames;
      const left = geo.side < 0;
      const H = geo.wall;
      const s0 = geo.len - CLEAR;
      // 墙高：从 s0 往后 0.5 的距离里平滑降到 LOW
      const wallAt = (i) => {
        const u = Math.min(1, Math.max(0, (F[i].s - s0) / 0.5));
        return H + (LOW - H) * u * u * (3 - 2 * u);
      };
      // 底：亮黄；两边的墙一段一段换色（左塔红白，右边青紫）；外壳深一点
      const wallA = left ? RED : TEAL;
      const wallB = left ? CREAM : PURPLE;
      const g = slideGeometry(
        geo,
        (i, k) => {
          const f = F[i];
          const seg = Math.floor(f.s / 0.9) % 2;
          if (k === 2) return YELLOW;
          if (k === 1 || k === 3) return seg ? wallA : wallB;
          if (k === 0 || k === 4) return GOLD;
          return left ? 0xb81e38 : 0x5a2ab0;
        },
        0,
        0.07,
        wallAt,
      );
      P.paint.push(g);

      // 墙顶一排小灯（沿滑道往下追），每 0.75 一颗，两边交错；透明挡板那一段灯放在扶手上
      const n = Math.floor(geo.len / 0.75);
      for (let i = 1; i < n; i++) {
        const s = i * 0.75;
        if (s > geo.len - 0.3) break;
        const f = this._frameAt(geo, s);
        const u = (i % 2 ? 1 : -1) * (geo.width / 2 + 0.035);
        const h = (s > s0 ? H : wallAt(F.indexOf(f))) + 0.07;
        this.v._addBulb(f.p.x + f.L.x * u + f.N.x * h, f.p.y + f.L.y * u + f.N.y * h, f.p.z + f.L.z * u + f.N.z * h, this.G.WALL, i, n, geo.side, 0.62);
      }

      // 出口段：两边的透明挡板（从 LOW 到原来的墙高）+ 扶手 + 立柱
      const i0 = F.findIndex((f) => f.s >= s0);
      const seg = F.slice(Math.max(0, i0));
      const hw = geo.width / 2 + 0.035;
      for (const sd of [-1, 1]) {
        const at = (f, v) => V3(f.p.x + f.L.x * sd * hw + f.N.x * v, f.p.y + f.L.y * sd * hw + f.N.y * v, f.p.z + f.L.z * sd * hw + f.N.z * v);
        const pos = [];
        for (let j = 0; j + 1 < seg.length; j++) {
          const a0 = at(seg[j], wallAt(i0 + j));
          const a1 = at(seg[j], H);
          const b0 = at(seg[j + 1], wallAt(i0 + j + 1));
          const b1 = at(seg[j + 1], H);
          for (const q of [a0, a1, b1, a0, b1, b0]) pos.push(q.x, q.y, q.z);
        }
        const pg = new THREE.BufferGeometry();
        pg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        pg.computeVertexNormals();
        P.glass.push(pg);
        // 扶手：沿挡板顶的一根金管
        const rail = [];
        for (let j = 0; j < seg.length; j += 3) rail.push(at(seg[j], H + 0.02));
        rail.push(at(seg[seg.length - 1], H + 0.02));
        P.metal.push(tint(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rail), rail.length * 2, 0.035, 6, false), GOLD));
        // 立柱：每 0.7 一根
        for (let s = s0 + 0.35; s < geo.len; s += 0.7) {
          const f = this._frameAt(geo, s);
          P.metal.push(tint(rod(at(f, LOW - 0.02), at(f, H + 0.02), 0.022, 6), GOLD));
        }
      }
      // 出口：两根矮金柱 + 两颗大灯（不要横梁：摩天轮最下面的轿厢会从出口上方转过去）
      {
        const e = geo.end;
        for (const sd of [-1, 1]) {
          const u = sd * (geo.width / 2 + 0.07);
          const a = V3(e.p.x + e.L.x * u, e.p.y + e.L.y * u, e.p.z + e.L.z * u);
          const top = a.clone().add(V3(e.N.x, e.N.y, e.N.z).multiplyScalar(H + 0.06));
          P.metal.push(tint(rod(a, top, 0.045), GOLD));
          this.v._addBulb(top.x, top.y + 0.05, top.z, this.G.HOUSE, -2, 1, geo.side, 1.0);
        }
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
    // 塔身半径：螺旋段的弯道往弯心倾斜（最大 16°），内墙顶会往塔这边歪 0.15 左右；第二期贴着塔（留 0.12）时内墙扎进了塔身，
    // 现在留 0.32，托架照样从滑道外壳底下斜着插进塔身
    const rT = sp.r - geo.width / 2 - 0.32;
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
        else P.metal.push(tint(cylY(0.09, 0.12, fy, fy + 0.07, a.x, a.z, 10), GOLD)); // 踩在侧墙顶上的脚座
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
    // 门（滑道起点）：顺着弯道扫出来的小门廊（两侧墙 + 顶，里面涂黑），从亭子侧面长出来，硬币就在里面出现
    this._hood(geo, -0.15, 0.75, BLUE, -1);
    // 塔身上竖着两串灯（追逐往下）
    for (const a of [0.9, -0.9]) {
      const n = 22;
      for (let i = 0; i < n; i++) {
        const y = GROUND + 0.9 + (i / (n - 1)) * (top - GROUND - 1.4);
        this.v._addBulb(cx + Math.sin(a) * (rT + 0.03), y, cz + Math.cos(a) * (rT + 0.03), this.G.PILLAR, n - 1 - i, n, -1, 0.7);
      }
    }
    this.framePoints.push(V3(cx - sp.r - 0.4, this.leftTop + 1, cz), V3(cx - sp.r - 0.4, GROUND + 1, cz + sp.r), V3(cx + sp.r, this.leftTop, cz));
  }

  // 滑道起点上的门廊：顺着滑道的中心线从 s0 扫到 s1（两侧墙 + 顶，外面是亭子的颜色、里面涂黑），
  // 起点那头封一块背板，出口那头上面挂一块条纹雨篷 + 一道金边 + 两颗信号灯（下一枚从这边出就亮）。
  // 跟着弯道走，所以不会像第二期的直盒子那样被弯出去的滑道墙捅穿
  _hood(geo, s0, s1, color, side) {
    const P = this.v.P;
    const F = geo.frames;
    const hw = geo.width / 2 + 0.16; // 内侧
    const t = 0.08;
    const top = geo.wall + 0.7;
    const bot = -0.12;
    // 坐标架：只取水平的左右方向和竖直向上（门廊是立着的房子，不跟着滑道倾斜）
    const fr = [];
    const f0 = F[0];
    const T0 = V3(f0.T.x, 0, f0.T.z).normalize();
    for (let s = s0; s <= s1 + 1e-6; s += 0.08) {
      let p;
      let T;
      if (s < 0) {
        p = V3(f0.p.x, f0.p.y, f0.p.z).addScaledVector(T0, s);
        T = T0;
      } else {
        const f = this._frameAt(geo, s);
        p = V3(f.p.x, f.p.y, f.p.z);
        T = V3(f.T.x, 0, f.T.z).normalize();
      }
      // 顶面保持水平：都按起点的高度
      p.y = f0.p.y;
      fr.push({ p, L: V3(T.z, 0, -T.x), N: V3(0, 1, 0) });
    }
    const prof = [
      [hw + t, bot],
      [hw + t, top + t],
      [-hw - t, top + t],
      [-hw - t, bot],
      [-hw, bot],
      [-hw, top],
      [hw, top],
      [hw, bot],
    ];
    P.paint.push(sweep(fr, prof, (k) => (k >= 4 && k <= 6 ? DARK : color)));
    // 背板（起点那头）
    {
      const f = fr[0];
      const at = (u, v) => [f.p.x + f.L.x * u, f.p.y + v, f.p.z + f.L.z * u];
      const q = [at(hw + t, bot), at(hw + t, top + t), at(-hw - t, top + t), at(-hw - t, bot)];
      const pos = [];
      for (const v of [q[0], q[2], q[1], q[0], q[3], q[2], q[0], q[1], q[2], q[0], q[2], q[3]]) pos.push(...v);
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.computeVertexNormals();
      P.paint.push(tint(g, color));
    }
    // 出口那头：条纹雨篷 + 金边 + 信号灯
    const fe = fr[fr.length - 1];
    const T = V3(-fe.L.z, 0, fe.L.x); // 前进方向（L = (T.z, 0, -T.x) 反解）
    const basis = new THREE.Matrix4().makeBasis(fe.L, V3(0, 1, 0), T);
    const aw = panel(2 * (hw + t) + 0.3, 0.55, ATLAS.stripe, ATLAS.size);
    aw.rotateX(-0.95).applyMatrix4(basis).translate(fe.p.x + T.x * 0.2, fe.p.y + top + 0.02, fe.p.z + T.z * 0.2);
    P.atlas.push(aw);
    const trim = new THREE.BoxGeometry(2 * (hw + t) + 0.1, 0.07, 0.07);
    trim.applyMatrix4(basis).translate(fe.p.x, fe.p.y + top + t + 0.02, fe.p.z);
    P.metal.push(tint(trim, GOLD));
    for (const u of [-hw - t - 0.05, hw + t + 0.05]) this.v._addBulb(fe.p.x + fe.L.x * u, fe.p.y + top - 0.12, fe.p.z + fe.L.z * u, this.G.HOUSE, -1, 1, side, 1.25);
  }

  // ---------- 右：欢乐屋 + 波浪滑梯 + 楼顶的奖品台（金库坐在上面） ----------
  // 欢乐屋两层：一楼（GROUND ~ roof）是原来的菱格方楼；二楼「奖品台」从楼顶一直到金库底座底下，
  // 正面开一个门洞，波浪滑梯从门洞里出来（硬币和金库倒出来的币都在门洞里面出现）。金库出币管藏在二楼里。
  // 背后一根条纹旗杆一直通到金库帐篷的檐下：漏掉的币就是从它里面升上去、从帐篷里的进料口掉进金库的（提升管不画）
  _buildRightHouse() {
    const P = this.v.P;
    const geo = this.slides.lanes[1].geo;
    const f0 = geo.frames[0];
    const roof = f0.p.y - 0.42; // 一楼楼顶（滑道起点在二楼门洞里）
    const x0 = 8.25;
    const x1 = 11.4;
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
      const bk = panel(hh - 0.1, x1 - x0 - 0.3, ATLAS.pillar, ATLAS.size);
      bk.rotateZ(Math.PI / 2).rotateY(Math.PI).translate((x0 + x1) / 2, GROUND + 0.4 + hh * (k + 0.5), z0 - 0.012);
      P.atlas.push(bk);
    }
    for (const [x, z] of [
      [x0, z1],
      [x1, z1],
      [x1, z0],
      [x0, z0],
    ]) P.metal.push(tint(box(x - 0.06, x + 0.06, GROUND, roof + 0.05, z - 0.06, z + 0.06), GOLD));
    P.metal.push(tint(box(x0 - 0.1, x1 + 0.1, roof, roof + 0.12, z0 - 0.1, z1 + 0.1), GOLD));
    // 楼正面两竖排灯
    for (const x of [x0 + 0.18, x1 - 0.18]) {
      const n = 16;
      for (let i = 0; i < n; i++) this.v._addBulb(x, GROUND + 0.6 + (i / (n - 1)) * (roof - GROUND - 1.0), z1 + 0.06, this.G.PILLAR, i, n, 1, 0.7);
    }

    // ---- 二楼：奖品台。顶面就是金库底座的底面（留 0.03 的缝，不和底座共面） ----
    const vg = this.sim.vault ? this.sim.vault.geo : null;
    const deckY = vg ? vg.gateY - 0.45 - 0.03 : roof + 2; // 金库底座底面（vaultView.js：by0 = gateY − 0.45）
    this.prizeTop = deckY;
    const y0 = roof + 0.12;
    // 门洞：罩住滑道起点那一段（滑道从这里朝 +z 出来）
    const dx0 = f0.p.x - 0.85;
    const dx1 = f0.p.x + 0.85;
    const dTop = f0.p.y + geo.wall + 0.65;
    const zb = z0 + 0.55; // 门洞里面的后墙
    P.paint.push(
      tint(box(x0, x1, y0, deckY, z0, zb), ORANGE), // 后半截（整块）
      tint(box(x0, dx0, y0, deckY, zb, z1), ORANGE), // 门洞左边
      tint(box(dx1, x1, y0, deckY, zb, z1), ORANGE), // 门洞右边
      tint(box(dx0, dx1, dTop, deckY, zb, z1), ORANGE), // 门楣
    );
    // 门洞里面涂黑（翻过来的盒子，只画朝里的面）
    P.paint.push(tint(flip(box(dx0 + 0.01, dx1 - 0.01, y0 + 0.01, dTop - 0.01, zb + 0.01, z1 + 0.02)), DARK));
    // 正面、侧面的条纹面板 + 金边
    {
      const h2 = deckY - y0;
      for (const [u0, u1] of [
        [x0, dx0],
        [dx1, x1],
      ]) {
        const g = panel(u1 - u0 - 0.12, h2 - 0.16, ATLAS.candy, ATLAS.size);
        g.translate((u0 + u1) / 2, (y0 + deckY) / 2, z1 + 0.012);
        P.atlas.push(g);
      }
      const sg = panel(z1 - z0 - 0.16, h2 - 0.16, ATLAS.candy, ATLAS.size);
      sg.rotateY(Math.PI / 2).translate(x1 + 0.012, (y0 + deckY) / 2, (z0 + z1) / 2);
      P.atlas.push(sg);
      const bp = panel(x1 - x0 - 0.16, h2 - 0.16, ATLAS.candy, ATLAS.size);
      bp.rotateY(Math.PI).translate((x0 + x1) / 2, (y0 + deckY) / 2, z0 - 0.012);
      P.atlas.push(bp);
      const sg2 = panel(z1 - z0 - 0.16, h2 - 0.16, ATLAS.candy, ATLAS.size);
      sg2.rotateY(-Math.PI / 2).translate(x0 - 0.012, (y0 + deckY) / 2, (z0 + z1) / 2);
      P.atlas.push(sg2);
      // 门框
      P.metal.push(tint(box(dx0 - 0.07, dx0, y0, dTop, z1 - 0.05, z1 + 0.04), GOLD), tint(box(dx1, dx1 + 0.07, y0, dTop, z1 - 0.05, z1 + 0.04), GOLD), tint(box(dx0 - 0.07, dx1 + 0.07, dTop, dTop + 0.07, z1 - 0.05, z1 + 0.04), GOLD));
      // 顶上一圈金边（托着金库底座）
      P.metal.push(tint(box(x0 - 0.06, x1 + 0.06, deckY - 0.1, deckY, z0 - 0.06, z1 + 0.06), GOLD));
      // 门洞上面的条纹雨篷 + 两颗信号灯
      const aw = panel(dx1 - dx0 + 0.5, 0.55, ATLAS.stripe, ATLAS.size);
      aw.rotateX(-0.95).translate(f0.p.x, dTop + 0.12, z1 + 0.2);
      P.atlas.push(aw);
      for (const x of [dx0 - 0.2, dx1 + 0.2]) this.v._addBulb(x, dTop - 0.1, z1 + 0.08, this.G.HOUSE, -1, 1, 1, 1.25);
      // 二楼四角的灯
      for (let i = 0; i < 6; i++) {
        const y = y0 + 0.2 + (i / 5) * (h2 - 0.4);
        this.v._addBulb(x0 + 0.1, y, z1 + 0.06, this.G.HOUSE, i, 6, 1, 0.7);
        this.v._addBulb(x1 - 0.1, y, z1 + 0.06, this.G.HOUSE, i, 6, 1, 0.7);
      }
    }

    // ---- 背后的条纹旗杆（藏着提升管）：从地面升到帐篷檐那么高，再一截横管钻进帐篷 ----
    const fin = this.sim.cfg.finale;
    if (fin && fin.lift && fin.lift.riser && vg) {
      const rp = fin.lift.riser[1];
      const rq = fin.lift.riser[2];
      const r = 0.26;
      P.paint.push(...bandedCylinder(rp.x, rp.z, GROUND, rp.y, r, 0.7, [RED, CREAM]));
      P.metal.push(tint(cylY(r + 0.1, r + 0.12, GROUND, GROUND + 0.4, rp.x, rp.z, 20), GOLD));
      P.paint.push(tint(sphere(r + 0.02, rp.x, rp.y, rp.z, 20, 12), RED));
      P.metal.push(tint(torus(r + 0.02, 0.05, V3(rp.x, rp.y - 0.05, rp.z), V3(0, 1, 0), 24), GOLD));
      // 横管：旗杆顶 → 帐篷里（管口埋进帐篷布里）
      const a = V3(rp.x, rp.y, rp.z);
      const b = V3(rq.x, rq.y, rq.z);
      P.paint.push(tint(rod(a, b, 0.2, 16), RED));
      for (const u of [0.25, 0.55]) P.metal.push(tint(torus(0.22, 0.035, a.clone().lerp(b, u), b.clone().sub(a), 20), GOLD));
      // 每隔一段一副卡箍，锁在欢乐屋 / 奖品台的背面
      for (const y of [GROUND + 2.5, roof - 1.5, (roof + deckY) / 2]) {
        P.metal.push(tint(torus(r + 0.03, 0.04, V3(rp.x, y, rp.z), V3(0, 1, 0), 24), GOLD));
        P.metal.push(tint(box(rp.x - 0.05, rp.x + 0.05, y - 0.05, y + 0.05, rp.z + r - 0.03, z0 + 0.01), CHROME));
      }
    }

    // 波浪滑梯的支柱：落地（或者落在侧墙顶上）
    for (let s = 1.6; s < geo.len - 0.6; s += 1.35) {
      const f = this._frameAt(geo, s);
      for (const du of [-0.45, 0.45]) {
        const a = this._under(f, geo, du);
        const fy = this._footY(a.x, a.z);
        P.metal.push(tint(rod(a, V3(a.x, fy, a.z), 0.05), WHITE));
        if (fy === GROUND) P.paint.push(tint(cylY(0.12, 0.16, GROUND, GROUND + 0.2, a.x, a.z, 10), PURPLE));
        else P.metal.push(tint(cylY(0.09, 0.12, fy, fy + 0.07, a.x, a.z, 10), GOLD)); // 踩在侧墙顶上的脚座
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
    // 轮轴：沿 z 的一截金色圆柱，穿在两副支架的顶点之间（第二期这里先平移再绕原点转，轴被甩到了出币槽上方 (0, 3.45, 9.2)，
    // 就是用户说的「篮子上面多余的金色柱体」）
    P.metal.push(tint(new THREE.CylinderGeometry(0.25, 0.25, 0.7, 16).rotateX(Math.PI / 2).translate(c.x, c.y, zb - 0.25), GOLD));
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
    // 轿厢和轮辋所在的竖直面：比第二期往前挪了 0.28（c.z + 0.03），轿厢不再蹭到两边格构塔的正面；
    // 车身半径 0.38，前面离进球管背面、后面离格构塔正面那串灯都还有 0.03 以上
    this.gondolaZ = c.z + 0.03;
    rim.position.set(c.x, c.y, this.gondolaZ);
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
    // 车身底离吊点 0.72（第二期 0.93）：吊杆缩短，车身矮一点
    const body = new THREE.CylinderGeometry(0.38, 0.31, 0.44, 12);
    body.translate(0, -0.5, 0);
    const roofG = new THREE.CylinderGeometry(0.06, 0.45, 0.22, 12, 1);
    roofG.translate(0, -0.17, 0);
    const hang = new THREE.CylinderGeometry(0.03, 0.03, 0.08, 6);
    hang.translate(0, -0.04, 0);
    const win = new THREE.CylinderGeometry(0.385, 0.36, 0.14, 12, 1, true);
    win.translate(0, -0.42, 0);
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
      m4.makeTranslation(x, y, this.gondolaZ);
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
    const DY = this.v.DY;
    const signL = V3(-5.2, 17.1 + DY, -4.5);
    const signR = V3(5.2, 17.1 + DY, -4.5);
    const rh = V3(8.3, this.prizeTop - 0.05, -2.4); // 奖品台左前角
    const lines = [
      [lt, signL, 1.4],
      [signR, rh, 1.8],
      [V3(sp.cx + 0.4, 9.2, sp.cz + 0.8), V3(-6.2, 15.2 + DY, -3.0), 0.9],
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

  // ---------- 机柜换皮：让核心画的机柜像游乐园里的一个摊位 / 舞台 ----------
  // 核心的盒子（背板、两侧高墙、顶罩、外壳、漏币槽外壁、出币槽前挡板）不改文件，只做两件事：
  //   1) 核心的公共材质换色（这一关的 View 自己一份，不影响别的关）：黑色喷塑 → 深紫，外壳 → 紫红
  //   2) 在看得见的外表面上贴一层薄面板（条纹布帘 / 菱格），出币槽前挡板换成奖品台招牌
  // 再铺一块游乐园的地面（机身底 GROUND 那一圈），把伸到地下的下半截机身盖住
  _buildSkin() {
    const P = this.v.P;
    const M = this.v.mats;
    const sim = this.sim;
    const L = sim.layout;
    const g = sim.cfg.geo;
    const A = ATLAS.size;
    if (M.wall) M.wall.color.setHex(0x2a1458);
    if (M.shell) M.shell.color.setHex(0x3a1268);
    if (M.dark) M.dark.color.setHex(0x1a0b2e);

    // 竖着贴一面墙：在 (cx, cz) 处、法线 (nx, nz)、宽 w、从 y0 到 y1，按 tile 宽一块一块贴
    const wallPanels = (cx, cz, nx, nz, w, y0, y1, region, tile = 1.3, tileH = 5.2) => {
      const nCol = Math.max(1, Math.round(w / tile));
      const nRow = Math.max(1, Math.round((y1 - y0) / tileH));
      const tw = w / nCol;
      const th = (y1 - y0) / nRow;
      const ry = Math.atan2(nx, nz);
      const tx = nz; // 沿墙的方向（法线转 90°）
      const tz = -nx;
      for (let i = 0; i < nCol; i++) {
        for (let j = 0; j < nRow; j++) {
          const q = panel(tw - 0.04, th - 0.04, region, A);
          const u = -w / 2 + (i + 0.5) * tw;
          q.rotateY(ry).translate(cx + tx * u + nx * 0.012, y0 + (j + 0.5) * th, cz + tz * u + nz * 0.012);
          P.atlas.push(q);
        }
      }
    };
    const W = g.halfW;
    const T = g.sideT;
    const BACK = W + T + 0.3;
    const yTop = g.topY;
    for (const sd of [-1, 1]) {
      // 推板两侧直墙的外壳外面（x = ±5.5）
      wallPanels(sd * BACK, (g.bedBackZ + g.flareZ0) / 2, sd, 0, g.flareZ0 - g.bedBackZ - 0.1, GROUND, g.sideH - 0.05, ATLAS.candy);
      // 后半段两侧高墙的外面（x = ±5.2，格构塔后面露着）
      wallPanels(sd * (W + T), (g.backWallZ - 1.2 + L.glassZ1) / 2, sd, 0, L.glassZ1 - (g.backWallZ - 1.2) - 0.05, g.sideH, yTop, ATLAS.pillar, 1.6, 4.6);
      // 漏币槽外壁（斜的）
      const b = L.boxes.find((x) => x.id === (sd > 0 ? 'gutterWallR' : 'gutterWallL'));
      if (b) {
        const ry = b.ry || 0;
        const nx = Math.cos(ry) * sd;
        const nz = -Math.sin(ry) * sd;
        wallPanels(b.c[0] + nx * b.h[0], b.c[2] + nz * b.h[0], nx, nz, b.h[2] * 2 - 0.3, GROUND, g.sideH - 0.05, ATLAS.candy);
      }
    }
    // 背面（z = backWallZ − 1.5）：整面条纹布帘
    wallPanels(0, g.backWallZ - 1.5, 0, -1, BACK * 2 - 0.1, GROUND, yTop, ATLAS.candy, 1.3, 5.2);
    // 推板缩到最后面时屁股伸出背板（核心的机柜没有罩住这一截，从后面能看见推板和两边侧墙的断头）：
    // 后面加一间「后台」小房子罩住，顶和侧墙顶一样高
    {
      const zb0 = L.boxes.find((x) => x.id === 'sideR');
      const zEnd = zb0 ? zb0.c[2] - zb0.h[2] : g.bedBackZ; // 侧墙的后端
      const zBack = g.pusherCenterZ - g.pusherAmp - L.pusher.h[2] * 2 - 0.35;
      P.paint.push(tint(box(-BACK, BACK, GROUND, g.sideH, zBack, zEnd - 0.01), PURPLE));
      P.metal.push(tint(box(-BACK - 0.06, BACK + 0.06, g.sideH - 0.1, g.sideH + 0.04, zBack - 0.06, zBack + 0.12), GOLD));
      wallPanels(0, zBack, 0, -1, BACK * 2 - 0.1, GROUND, g.sideH - 0.05, ATLAS.candy, 1.3, 6.7);
      for (const sd of [-1, 1]) wallPanels(sd * BACK, (zBack + zEnd) / 2, sd, 0, zEnd - zBack - 0.1, GROUND, g.sideH - 0.05, ATLAS.candy, 1.2, 6.7);
    }
    // 出币槽两边的前角（核心画成透明亚克力块）：下半截（挡板顶以下）贴上布帘，像奖品台的柜台；上半截照旧透明
    {
      const W1 = L.bed.halfW1;
      const OUT = L.outerHalfW;
      const FRONT = L.trayZ + 0.3;
      for (const sd of [-1, 1]) {
        wallPanels(sd * OUT, (g.bedFrontZ + FRONT) / 2, sd, 0, FRONT - g.bedFrontZ - 0.05, GROUND, -1.0, ATLAS.candy, 1.2, 2.5);
        wallPanels(sd * (W1 + OUT) / 2, FRONT, 0, 1, OUT - W1 - 0.05, GROUND, -1.0, ATLAS.candy, 0.8, 2.5);
        P.metal.push(tint(box(sd > 0 ? W1 : -OUT - 0.03, sd > 0 ? OUT + 0.03 : -W1, -1.0, -0.94, g.bedFrontZ, FRONT + 0.03), GOLD));
      }
    }
    // 出币槽前挡板：奖品台招牌（核心的 PAYOUT 面板在它后面 0.012）
    {
      const FRONT = L.trayZ + 0.3;
      const hw = L.bed.halfW1;
      const q = panel(hw * 2 - 0.1, -1.0 - GROUND - 0.1, ATLAS.prize, A);
      q.translate(0, (GROUND - 1.0) / 2, FRONT + 0.012);
      P.atlas.push(q);
      // 招牌两边各一根带灯的金柱（立在地上，顶到挡板顶）
      for (const sd of [-1, 1]) {
        P.metal.push(tint(cylY(0.09, 0.11, GROUND, -0.95, sd * (hw + 0.05), FRONT + 0.08, 12), GOLD));
        this.v._addBulb(sd * (hw + 0.05), -0.85, FRONT + 0.08, this.G.STRING, sd > 0 ? 3 : 1, 7, 0, 1.2);
      }
    }

    // 地面：一大块圆形的游乐园地面（深紫 + 一圈圈彩色的砖），比机身底低 0.02（不和下半截机身的顶面共面）
    {
      const c = document.createElement('canvas');
      c.width = c.height = 512;
      const x = c.getContext('2d');
      x.fillStyle = '#1c0c34';
      x.fillRect(0, 0, 512, 512);
      const cols = ['#3a1c6a', '#2a1450', '#4a1f72', '#2e1858'];
      for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) {
        x.fillStyle = cols[(i * 7 + j * 3 + ((i * j) % 3)) % 4];
        x.fillRect(i * 32 + 1, j * 32 + 1, 30, 30);
      }
      x.fillStyle = 'rgba(255,210,74,0.18)';
      for (let i = 0; i < 16; i += 4) for (let j = 0; j < 16; j += 4) x.fillRect(i * 32 + 12, j * 32 + 12, 8, 8);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(7, 7);
      tex.anisotropy = 4;
      const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, metalness: 0.05 });
      const floor = new THREE.Mesh(new THREE.CircleGeometry(17, 64), mat);
      floor.rotation.x = -Math.PI / 2;
      floor.position.set(0, GROUND - 0.02, 0);
      floor.receiveShadow = true;
      this.v.scene.add(floor);
      this.floor = floor;
      // 地面边上一圈灯
      const n = 56;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * TAU;
        this.v._addBulb(Math.sin(a) * 16.6, GROUND + 0.06, Math.cos(a) * 16.6, this.G.STRING, i, n, 0, 1.1);
      }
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
  //   金库顶上一顶条纹帐篷 + 一圈灯；帐篷里面封一块顶板，正中是进料口（一截深色的短管 + 金圈），
  //     漏掉的币从背后的旗杆升上来、从这里掉进柜子（riser 的最后一点就在这截短管里）
  //   帐篷尖顶上插一根条纹旗杆，飘台（三盏灯）是套在杆顶的旋转木马顶
  //   底座换成紫色（坐在奖品台上，不要腿：level3.js 的 vault.legs = false）
  skinFinale(fin) {
    const v = this.v;
    const vault = this.sim.vault;
    if (fin.vault && vault) {
      const g = vault.geo;
      const grp = new THREE.Group();
      const r = Math.hypot(g.w, g.d) / 2 + 0.35;
      const y0 = g.top + 0.12;
      const apex = y0 + 1.05;
      const parts = stripedCone(g.x, g.z, y0, apex, r, 12, [PINK, CREAM]);
      parts.push(tint(cylY(r, r, y0 - 0.12, y0, g.x, g.z, 24, true), GOLD));
      // 帐篷里面的顶板（朝下），正中留进料口
      const hole = g.lidHole ? g.lidHole.r : 0.55;
      const ceil = new THREE.RingGeometry(hole, r, 32, 1);
      ceil.rotateX(Math.PI / 2).translate(g.x, y0 - 0.005, g.z);
      parts.push(tint(ceil, 0x5a2a8a));
      // 进料口：一截深色短管（里面朝外画）+ 顶盖
      parts.push(tint(flip(cylY(hole, hole, y0 - 0.01, y0 + 0.75, g.x, g.z, 20, true)), DARK));
      const cap = new THREE.CircleGeometry(hole, 20);
      cap.rotateX(Math.PI / 2).translate(g.x, y0 + 0.74, g.z);
      parts.push(tint(cap, DARK));
      const roof = new THREE.Mesh(merge(parts), v.paint);
      roof.castShadow = true;
      grp.add(roof);
      const trim = [tint(torus(hole + 0.03, 0.04, V3(g.x, y0 - 0.02, g.z), V3(0, 1, 0), 28), GOLD)];
      // 尖顶上的旗杆（飘台套在杆顶）
      if (fin.deck) {
        const d = this.sim.cfg.finale.deck;
        const s = d.scale ?? 1;
        const topY = d.y - 0.14 * s; // 飘台上下浮动 ±0.08，杆顶一半时间藏在台身里
        trim.push(tint(cylY(0.06, 0.06, apex - 0.15, topY, d.x, d.z, 12), GOLD));
        trim.push(tint(cylY(0.16, 0.12, topY - 0.1, topY, d.x, d.z, 16), GOLD));
        trim.push(tint(sphere(0.1, d.x, apex - 0.05, d.z, 12, 8), GOLD));
      }
      const tm = new THREE.Mesh(merge(trim), v.metal);
      tm.castShadow = true;
      grp.add(tm);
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
