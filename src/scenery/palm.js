// 棕榈树（椰子树）：弯曲的树干带一圈圈叶痕、羽状叶（中脉 + 两排小叶，小叶往下折成 V 形、沿长度下垂）、
// 椰子串、挂在冠下的枯叶，可选的随风摆动；多棵树按材质合并成几个网格（与棵数无关：4 次绘制 + 阴影 4 次），
// 叶子分近 / 远两档细节，每棵树按离镜头的距离在两档之间切换（只改一个 uniform 数组，不重建几何）。
//
// 用法：
//   import { createPalms } from '../../scenery/palm.js';
//   const palms = createPalms({
//     trees: [{ x: -6, z: -7, height: 5.5, lean: 0.25, dir: Math.PI }, ...],  // y 不写就用 ground(x, z)
//     ground: (x, z) => 地面高度,      // 可选
//     seed: 3, quality: 'high',          // 'high' | 'mid' | 'low'
//     wind: 1,                           // 摆动幅度，0 = 不摆；windDir: [x, z]
//     lod: { nearPx: 70, farPx: 55 },    // 一片叶子在画面上长于 nearPx 像素用细模，短于 farPx 用粗模（中间保持原状，防止来回跳）；
//                                        // viewH：按多高的画面换算（默认 900）。默认值按画质档：high 70/55、mid 110/90、low 220/180
//   });
//   scene.add(palms.group);
//   每帧：palms.update(t, camera)        // t 秒；camera 可省（省了就不切细节）
//   palms.tops   每棵树冠的中心（Vector3），挂灯、放椰子用
//   palms.stats  { trees, triangles: { trunk, near, far, nuts }, drawCalls }
//   palms.dispose()
//
// trees 的每一项：x, z, y?, height（树干高，默认 5）, lean（树干顶相对根部的水平偏移 / 高，默认 0.22）,
//   dir（弯向哪边，弧度，从 +x 往 +z 量；默认随机）, fronds?（叶片数，默认按画质档）, nuts?（椰子数，默认 3~6）,
//   dead?（枯叶数）, seed?（这一棵的种子，默认由总种子派生）, scale?（叶子相对树高的比例，默认 1）
//
// 坐标：几何直接合并在世界坐标里（group 不要再移动 / 缩放，要整体挪就挪 trees 的坐标）。
// 风：顶点着色器里按「树干高度² / 叶子沿长度²」加位移；阴影的深度材质用同一段代码，影子跟着摆。
import * as THREE from 'three';
import { rng, tier, TAU, lin, mixc, GeoBuilder, smoothstep } from './util.js';
import { barkTextures, frondTexture } from './textures.js';

const Q = {
  high: { fronds: 13, leaflets: 20, leafSegs: 3, fold: true, radial: 12, ringRows: 3, nutDetail: 1, dead: 2, farRows: 7, bark: 128, frondTex: 256, nearPx: 70, farPx: 55 },
  mid: { fronds: 10, leaflets: 16, leafSegs: 2, fold: true, radial: 9, ringRows: 2, nutDetail: 1, dead: 1, farRows: 6, bark: 128, frondTex: 256, nearPx: 110, farPx: 90 },
  low: { fronds: 8, leaflets: 10, leafSegs: 1, fold: false, radial: 7, ringRows: 1, nutDetail: 0, dead: 1, farRows: 4, bark: 64, frondTex: 128, nearPx: 220, farPx: 180 },
};
const MAXT = 64; // 一批最多几棵（uniform 数组的长度）；更多的自动分批

const COL = {
  leafBase: lin(0x2c6a22),
  leaf: lin(0x4f9a33),
  leafTip: lin(0x9cbf4c),
  dry: lin(0xb89c4e),
  dead: lin(0x7c5a34),
  rachis: lin(0xc8c27a),
  crown: lin(0x8a8a52),
  nut: lin(0x5f7a2a),
  nutRipe: lin(0x7a5226),
};

// ---------------------------------------------------------------- 风 + 远近细节（着色器）
const WIND_PARS = /* glsl */ `
attribute vec4 aWind;   // x: height fraction on the trunk (0 root .. 1 crown), y: weight along a frond (0 base .. 1 tip), z: phase, w: tree height
attribute float aTree;  // which tree (index into uLod)
uniform float uTime;
uniform float uWind;
uniform vec2 uWindDir;
uniform float uLod[${MAXT}];
uniform float uLodSide;  // 1: this mesh draws the trees whose uLod is 1 (near), 0: the others; -1: draw all
vec3 palmWind(vec3 p) {
  float tf = aWind.x; float fw = aWind.y; float ph = aWind.z; float th = aWind.w;
  float gust = 0.55 + 0.45 * sin(uTime * 0.71 + ph * 0.37) * sin(uTime * 0.23 + ph);
  float sway = sin(uTime * 1.3 + ph) * 0.6 + sin(uTime * 2.1 + ph * 1.7) * 0.4;
  vec3 wd = vec3(uWindDir.x, 0.0, uWindDir.y);
  vec3 off = wd * (gust * 0.7 + sway * 0.3) * uWind * th * 0.022 * tf * tf;
  float fl = sin(uTime * 3.7 + ph * 3.1 + dot(p.xz, vec2(1.3, 0.9)));
  float f2 = fw * fw;
  off += wd * f2 * uWind * (0.16 * gust + 0.05 * fl);
  off.y += f2 * uWind * (0.07 * fl - 0.05 * gust);
  return off;
}
`;
const WIND_BODY = /* glsl */ `
transformed += palmWind(transformed);
if (uLodSide > -0.5) {
  float isNear = uLod[int(aTree + 0.5)];
  if ((isNear > 0.5) != (uLodSide > 0.5)) transformed *= 0.0;
}
`;

function windMaterial(mat, uniforms, side) {
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms, { uLodSide: { value: side } });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\n${WIND_PARS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${WIND_BODY}`);
  };
  mat.customProgramCacheKey = () => `palm-wind-${side}`;
  return mat;
}
function windDepth(uniforms, side, map = null) {
  const d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: map ? 0.5 : 0 });
  return windMaterial(d, uniforms, side);
}

// ---------------------------------------------------------------- 一棵树的几何
function buildTree(T, ti, q, B) {
  const r = rng(T.seed);
  const h = T.height;
  const k = h / 5; // 尺寸比例（按 5 高的树调的）
  const lean = T.lean;
  const dir = T.dir;
  const dx = Math.cos(dir);
  const dz = Math.sin(dir);
  const phase = r() * 100;
  const wob = (r() - 0.5) * 0.06 * h;
  const base = new THREE.Vector3(T.x, T.y, T.z);

  // 树干中线：根部斜出去、往上慢慢变直（椰子树的典型弯法），再加一点侧向的起伏
  const center = (t) => {
    const off = lean * h * (1.6 * t - 0.6 * t * t);
    const side = wob * Math.sin(t * Math.PI);
    return new THREE.Vector3(base.x + dx * off - dz * side, base.y + h * t, base.z + dz * off + dx * side);
  };
  // 弧长表
  const NS = 64;
  const tab = [0];
  let prev = center(0);
  for (let i = 1; i <= NS; i++) {
    const p = center(i / NS);
    tab.push(tab[i - 1] + p.distanceTo(prev));
    prev = p;
  }
  const S = tab[NS];
  const tAt = (s) => {
    if (s <= 0) return 0;
    if (s >= S) return 1;
    let i = 1;
    while (tab[i] < s) i++;
    return (i - 1 + (s - tab[i - 1]) / (tab[i] - tab[i - 1])) / NS;
  };
  const tangent = (t) => center(Math.min(1, t + 0.01)).sub(center(Math.max(0, t - 0.01))).normalize();

  const r0 = 0.2 * k;
  const rTop = r0 * 0.62;
  const radius = (s, t) => {
    let R = r0 * (1 - 0.38 * t);
    R *= 1 + 0.75 * Math.exp(-Math.max(0, s) / (0.45 * k)); // 根部张开
    return R;
  };

  // ---- 树干：一圈圈的环，每节 ringRows 行（节中间鼓、叶痕处收）
  const ringS = 0.17 * Math.sqrt(k);
  const rows = [];
  rows.push({ s: -0.3 * k, p: 0 }); // 埋进地里一截
  const nRing = Math.floor(S / ringS);
  const rp = q.ringRows === 3 ? [0, 0.22, 0.6] : q.ringRows === 2 ? [0, 0.5] : [0];
  for (let i = 0; i < nRing; i++) for (const p of rp) rows.push({ s: (i + p) * ringS, p });
  rows.push({ s: S, p: 0 });
  const tb = B.trunk;
  const nr = q.radial;
  let N0 = new THREE.Vector3(-dz, 0, dx); // 横向参考（平行移动）
  const vScale = 1 / (ringS * 4); // 贴图纵向 = 4 节
  const pushRing = (pos, T3, Nv, R, v, colr, windF) => {
    const Bv = new THREE.Vector3().crossVectors(T3, Nv);
    const first = tb.count;
    for (let j = 0; j <= nr; j++) {
      const a = (j / nr) * TAU;
      const n = Nv.clone().multiplyScalar(Math.cos(a)).addScaledVector(Bv, Math.sin(a));
      const p = pos.clone().addScaledVector(n, R);
      tb.v([p.x, p.y, p.z], [n.x, n.y, n.z], [j / nr, v], { color: colr, aWind: [windF, 0, phase, h], aTree: ti });
    }
    return first;
  };
  let last = -1;
  const white = [1, 1, 1];
  for (const row of rows) {
    const t = tAt(row.s);
    const T3 = row.s < 0 ? tangent(0) : tangent(t);
    N0 = N0.sub(T3.clone().multiplyScalar(N0.dot(T3))).normalize();
    const pos = row.s < 0 ? center(0).addScaledVector(T3, row.s) : center(t);
    // 节：中间鼓 6%，叶痕处收
    const bulge = 1 + 0.06 * Math.sin(Math.PI * row.p) - 0.02 * (row.p === 0 ? 1 : 0);
    const R = radius(row.s, t) * bulge;
    const shade = 0.92 + 0.12 * r();
    const cur = pushRing(pos, T3, N0, R, row.s * vScale, [shade, shade, shade * 0.98], Math.max(0, t));
    if (last >= 0) for (let j = 0; j < nr; j++) tb.quad(last + j, last + j + 1, cur + j + 1, cur + j);
    last = cur;
  }
  // ---- 冠下的「叶鞘」：比树顶粗一点的一截，偏绿褐，收成一个顶
  const top = center(1);
  const Tt = tangent(1);
  const crownLen = 0.42 * k;
  const crown = [
    [0.1, 1.12],
    [0.45, 1.3],
    [0.8, 1.18],
    [1.0, 0.75],
    [1.12, 0.05],
  ];
  for (const [f, m] of crown) {
    const pos = top.clone().addScaledVector(Tt, crownLen * f);
    const c = mixc(white, COL.crown, smoothstep(0, 0.5, f));
    const cur = pushRing(pos, Tt, N0, rTop * m, (S + crownLen * f) * vScale, c, 1);
    for (let j = 0; j < nr; j++) tb.quad(last + j, last + j + 1, cur + j + 1, cur + j);
    last = cur;
  }
  const hub = top.clone().addScaledVector(Tt, crownLen * 0.72);

  // ---- 椰子：冠下一串
  const nNuts = T.nuts ?? 3 + Math.floor(r() * 4);
  for (let i = 0; i < nNuts; i++) {
    const a = (i / nNuts) * TAU + r() * 0.6;
    const rr = rTop * (1.05 + r() * 0.4);
    const g = new THREE.IcosahedronGeometry(0.15 * k * (0.85 + r() * 0.3), q.nutDetail);
    g.scale(1, 1.12, 1);
    g.translate(hub.x + Math.cos(a) * rr, hub.y - crownLen * (0.35 + r() * 0.35), hub.z + Math.sin(a) * rr);
    const c = mixc(COL.nut, COL.nutRipe, r() * r());
    const p = g.attributes.position;
    const n = g.attributes.normal;
    const uvs = g.attributes.uv;
    for (let v = 0; v < p.count; v++) {
      B.nuts.v([p.getX(v), p.getY(v), p.getZ(v)], [n.getX(v), n.getY(v), n.getZ(v)], [uvs.getX(v), uvs.getY(v)], { color: c, aWind: [1, 0.05, phase, h], aTree: ti });
    }
    const b0 = B.nuts.count - p.count;
    for (let v = 0; v < p.count; v += 3) B.nuts.tri(b0 + v, b0 + v + 1, b0 + v + 2);
  }

  // ---- 叶子
  const nF = T.fronds ?? q.fronds + Math.floor(r() * 3) - 1;
  const nDead = T.dead ?? (r() < 0.75 ? q.dead : Math.max(0, q.dead - 1));
  const up = new THREE.Vector3(0, 1, 0);
  const fronds = [];
  for (let i = 0; i < nF; i++) {
    const age = nF > 1 ? i / (nF - 1) : 0.5; // 0 = 最新（朝上）… 1 = 最老（下垂）
    fronds.push({
      age,
      dead: false,
      az: i * 2.39996 + (r() - 0.5) * 0.35 + phase,
      elev: THREE.MathUtils.degToRad(62 - 70 * Math.pow(age, 0.9) + (r() - 0.5) * 12),
      droop: 0.45 + 0.75 * age + r() * 0.25,
      len: h * 0.5 * (T.scale ?? 1) * (0.85 + 0.25 * r()) * (age < 0.15 ? 0.78 : 1),
    });
  }
  for (let i = 0; i < nDead; i++) {
    fronds.push({ age: 1, dead: true, az: r() * TAU, elev: THREE.MathUtils.degToRad(-62 - r() * 15), droop: 0.3, len: h * 0.42 * (T.scale ?? 1) });
  }
  fronds.forEach((F, fi) => {
    const hx = Math.cos(F.az);
    const hz = Math.sin(F.az);
    const horiz = new THREE.Vector3(hx, 0, hz);
    const o = hub.clone().addScaledVector(horiz, rTop * 0.7).addScaledVector(up, -0.1 * k * F.age);
    const M = 12;
    const pts = [o.clone()];
    const tans = [];
    const curl = (r() - 0.5) * 0.4; // 叶子往一侧拐一点
    const L = F.len;
    for (let m = 0; m < M; m++) {
      const u = (m + 0.5) / M;
      const el = F.elev - F.droop * Math.pow(u, 1.4);
      const hd = horiz.clone().applyAxisAngle(up, curl * u);
      const d = hd.multiplyScalar(Math.cos(el)).addScaledVector(up, Math.sin(el)).normalize();
      tans.push(d);
      pts.push(pts[m].clone().addScaledVector(d, L / M));
    }
    tans.push(tans[M - 1]);
    const at = (u) => {
      const f = Math.min(M - 1e-6, u * M);
      const m = Math.floor(f);
      return pts[m].clone().lerp(pts[m + 1], f - m);
    };
    const tanAt = (u) => tans[Math.min(M - 1, Math.floor(u * M))].clone();
    const ph = phase + fi * 0.7;
    const leafC = F.dead ? COL.dead : mixc(COL.leaf, COL.dry, Math.max(0, F.age - 0.55) * 1.1 * (0.6 + 0.4 * r()));
    const tipC = F.dead ? mixc(COL.dead, COL.dry, 0.4) : mixc(COL.leafTip, COL.dry, Math.max(0, F.age - 0.5));
    const baseC = F.dead ? mixc(COL.dead, [0.1, 0.07, 0.04], 0.3) : COL.leafBase;
    const leafLen = L * (F.dead ? 0.22 : 0.3);
    const vAng = THREE.MathUtils.degToRad(F.dead ? 70 : 28 + 26 * F.age); // 小叶往下折的角度
    const frame = (u) => {
      const Tg = tanAt(u);
      const Sd = new THREE.Vector3().crossVectors(Tg, up);
      if (Sd.lengthSq() < 1e-4) Sd.set(-hz, 0, hx);
      Sd.normalize();
      const Nv = new THREE.Vector3().crossVectors(Sd, Tg).normalize();
      return { Tg, Sd, Nv };
    };
    const wind = (u) => [1, Math.min(1, u), ph, h];

    // -- 细模：中脉（窄的 ^ 形条）+ 两排真小叶
    {
      const fb = B.near;
      let prevRow = -1;
      const RM = 10;
      for (let m = 0; m <= RM; m++) {
        const u = m / RM;
        const p = at(u);
        const { Sd, Nv } = frame(u);
        const w = 0.045 * k * (1 - 0.75 * u);
        const ex = { color: mixc(COL.rachis, leafC, 0.3), aWind: wind(u), aTree: ti };
        const a = fb.v([p.x - Sd.x * w, p.y - Sd.y * w - 0.01, p.z - Sd.z * w], [Nv.x - Sd.x, Nv.y - Sd.y, Nv.z - Sd.z], [0, u], ex);
        fb.v([p.x + Nv.x * w * 0.5, p.y + Nv.y * w * 0.5, p.z + Nv.z * w * 0.5], [Nv.x, Nv.y, Nv.z], [0.5, u], ex);
        fb.v([p.x + Sd.x * w, p.y + Sd.y * w - 0.01, p.z + Sd.z * w], [Nv.x + Sd.x, Nv.y + Sd.y, Nv.z + Sd.z], [1, u], ex);
        if (prevRow >= 0) {
          fb.quad(prevRow, prevRow + 1, a + 1, a);
          fb.quad(prevRow + 1, prevRow + 2, a + 2, a + 1);
        }
        prevRow = a;
      }
      const nL = F.dead ? Math.max(6, Math.round(q.leaflets * 0.6)) : q.leaflets;
      const segs = q.leafSegs;
      for (let li = 0; li < nL; li++) {
        const u = 0.1 + (0.88 * li) / (nL - 1);
        const prof = Math.pow(Math.sin(Math.PI * (0.06 + 0.86 * u)), 0.6);
        const p0 = at(u);
        const { Tg, Sd, Nv } = frame(u);
        for (const sd of [-1, 1]) {
          if (r() < (F.dead ? 0.25 : 0.05)) continue; // 偶尔缺一片：叶子边缘不齐
          const l = leafLen * prof * (0.85 + 0.25 * r());
          const fwd = THREE.MathUtils.degToRad(38 + 14 * r()); // 斜向叶尖
          const va = vAng + (r() - 0.5) * 0.25;
          // 小叶的方向：横向转向叶尖、再往下折
          const dirL = Sd.clone().multiplyScalar(sd * Math.cos(fwd)).addScaledVector(Tg, Math.sin(fwd));
          dirL.multiplyScalar(Math.cos(va)).addScaledVector(Nv, -Math.sin(va)).normalize();
          const acr = new THREE.Vector3().crossVectors(dirL, Nv).normalize(); // 小叶的宽度方向
          const wl = 0.052 * k * (0.8 + 0.4 * prof) * (F.dead ? 0.6 : 1);
          const bend = (F.dead ? 0.15 : 0.32 + 0.25 * F.age) * l; // 沿小叶长度下垂
          const shade = 0.88 + 0.22 * r();
          const dryTip = !F.dead && r() < 0.12 + 0.3 * F.age;
          let prevI = -1;
          for (let sg = 0; sg <= segs; sg++) {
            const w = sg / segs;
            const c = mixc(mixc(baseC, leafC, Math.min(1, w * 2.2)), dryTip ? COL.dry : tipC, smoothstep(0.55, 1, w) * (dryTip ? 1 : 0.6)).map((x) => x * shade);
            const pc = p0.clone().addScaledVector(dirL, l * w).addScaledVector(up, -bend * w * w);
            const half = wl * (1 - 0.85 * w * w) * (sg === 0 ? 0.5 : 1);
            const tangentW = dirL.clone().addScaledVector(up, -2 * bend * w / Math.max(l, 1e-3)).normalize();
            let nrm = new THREE.Vector3().crossVectors(acr, tangentW).normalize();
            if (nrm.y < 0) nrm.negate();
            const ex = { color: c, aWind: wind(Math.min(1, u + w * 0.15)), aTree: ti };
            const fold = q.fold ? half * 0.35 : 0;
            const pa = pc.clone().addScaledVector(acr, -half).addScaledVector(nrm, -fold);
            const pb = pc.clone().addScaledVector(nrm, fold * 0.3);
            const pcc = pc.clone().addScaledVector(acr, half).addScaledVector(nrm, -fold);
            const na = nrm.clone().addScaledVector(acr, q.fold ? -0.45 : 0).normalize();
            const nc = nrm.clone().addScaledVector(acr, q.fold ? 0.45 : 0).normalize();
            const i0 = fb.v(pa.toArray(), na.toArray(), [0, w], ex);
            if (q.fold) fb.v(pb.toArray(), nrm.toArray(), [0.5, w], ex);
            fb.v(pcc.toArray(), nc.toArray(), [1, w], ex);
            if (prevI >= 0) {
              if (q.fold) {
                fb.quad(prevI, prevI + 1, i0 + 1, i0);
                fb.quad(prevI + 1, prevI + 2, i0 + 2, i0 + 1);
              } else fb.quad(prevI, prevI + 1, i0 + 1, i0);
            }
            prevI = i0;
          }
        }
      }
    }
    // -- 粗模：一条带透明小叶贴图的 V 形长条（中脉在中间）
    {
      const fb = B.far;
      const RF = q.farRows;
      let prevRow = -1;
      for (let m = 0; m <= RF; m++) {
        const u = m / RF;
        const p = at(u);
        const { Sd, Nv } = frame(u);
        const half = leafLen * 1.05;
        const c = mixc(leafC, tipC, u * 0.5);
        const ex = { color: c, aWind: wind(u), aTree: ti };
        const ca = Math.cos(vAng);
        const sa = Math.sin(vAng);
        const L1 = p.clone().addScaledVector(Sd, -half * ca).addScaledVector(Nv, -half * sa).addScaledVector(up, -0.08 * leafLen);
        const R1 = p.clone().addScaledVector(Sd, half * ca).addScaledVector(Nv, -half * sa).addScaledVector(up, -0.08 * leafLen);
        const nl = Nv.clone().addScaledVector(Sd, -0.5).normalize();
        const nrr = Nv.clone().addScaledVector(Sd, 0.5).normalize();
        const a = fb.v(L1.toArray(), nl.toArray(), [0, u], ex);
        fb.v(p.toArray(), Nv.toArray(), [0.5, u], ex);
        fb.v(R1.toArray(), nrr.toArray(), [1, u], ex);
        if (prevRow >= 0) {
          fb.quad(prevRow, prevRow + 1, a + 1, a);
          fb.quad(prevRow + 1, prevRow + 2, a + 2, a + 1);
        }
        prevRow = a;
      }
    }
  });
  return hub;
}

// ---------------------------------------------------------------- 入口
export function createPalms(opts = {}) {
  const q = Q[tier(opts.quality)];
  const seed = opts.seed ?? 1;
  const r = rng(seed);
  const ground = opts.ground || (() => 0);
  const list = (opts.trees || []).map((t, i) => ({
    x: t.x,
    z: t.z,
    y: t.y ?? ground(t.x, t.z),
    height: t.height ?? 5,
    lean: t.lean ?? 0.22,
    dir: t.dir ?? r() * TAU,
    fronds: t.fronds,
    nuts: t.nuts,
    dead: t.dead,
    scale: t.scale,
    seed: t.seed ?? Math.floor(r() * 1e9) + i,
  }));
  const lod = { nearPx: opts.lod?.nearPx ?? q.nearPx, farPx: opts.lod?.farPx ?? q.farPx, viewH: opts.lod?.viewH ?? 900 };
  const wd = opts.windDir || [1, 0.35];
  const wl = Math.hypot(wd[0], wd[1]) || 1;
  const bark = barkTextures(seed % 7, q.bark);
  const ftex = frondTexture(seed % 5, q.frondTex);
  const group = new THREE.Group();
  group.name = 'palms';
  const tops = [];
  const batches = [];
  const tri = { trunk: 0, near: 0, far: 0, nuts: 0 };

  for (let b0 = 0; b0 < list.length; b0 += MAXT) {
    const part = list.slice(b0, b0 + MAXT);
    const attrs = { color: 3, aWind: 4, aTree: 1 };
    const B = { trunk: new GeoBuilder(attrs), near: new GeoBuilder(attrs), far: new GeoBuilder(attrs), nuts: new GeoBuilder(attrs) };
    part.forEach((T, i) => tops.push(buildTree(T, i, q, B)));
    const uniforms = {
      uTime: { value: 0 },
      uWind: { value: opts.wind ?? 1 },
      uWindDir: { value: new THREE.Vector2(wd[0] / wl, wd[1] / wl) },
      uLod: { value: new Array(MAXT).fill(1) },
    };
    const mk = (geo, mat, side, depthMap = null) => {
      const m = new THREE.Mesh(geo, windMaterial(mat, uniforms, side));
      m.customDepthMaterial = windDepth(uniforms, side, depthMap);
      m.castShadow = opts.castShadow ?? true;
      m.receiveShadow = true;
      group.add(m);
      return m;
    };
    const trunkGeo = B.trunk.build();
    const nearGeo = B.near.build();
    const farGeo = B.far.build();
    const nutGeo = B.nuts.build();
    const trunk = mk(trunkGeo, new THREE.MeshStandardMaterial({ map: bark.map, normalMap: bark.normalMap, normalScale: new THREE.Vector2(0.8, 0.8), vertexColors: true, roughness: 0.95 }), -1);
    trunk.name = 'palm-trunk';
    const nuts = mk(nutGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 }), -1);
    nuts.name = 'palm-nuts';
    const leafMat = (extra = {}) => new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, shadowSide: THREE.DoubleSide, roughness: 0.62, ...extra });
    const near = mk(nearGeo, leafMat(), 1);
    near.name = 'palm-fronds-near';
    const far = mk(farGeo, leafMat({ map: ftex, alphaTest: 0.5 }), 0, ftex);
    far.name = 'palm-fronds-far';
    const idx = (g) => (g.index ? g.index.count / 3 : 0);
    tri.trunk += idx(trunkGeo);
    tri.near += idx(nearGeo);
    tri.far += idx(farGeo);
    tri.nuts += idx(nutGeo);
    batches.push({ uniforms, trees: part, nearMesh: near, farMesh: far, tops: tops.slice(b0, b0 + part.length) });
  }

  const _v = new THREE.Vector3();
  // 一批里没有一棵用某一档时，那一档的网格整个不画（省一次绘制 + 一次阴影；第四关俯视全是细模）
  const syncVisible = (b) => {
    const L = b.uniforms.uLod.value;
    let anyNear = false;
    let anyFar = false;
    for (let i = 0; i < b.trees.length; i++) {
      if (L[i] > 0.5) anyNear = true;
      else anyFar = true;
    }
    b.nearMesh.visible = anyNear;
    b.farMesh.visible = anyFar;
  };
  for (const b of batches) syncVisible(b);
  return {
    group,
    tops,
    lod,
    stats: { trees: list.length, triangles: tri, drawCalls: batches.length * 4 },
    /** t：秒；camera：可选，给了就按距离切换远近细节 */
    update(t, camera) {
      for (const b of batches) {
        b.uniforms.uTime.value = t;
        if (!camera) continue;
        camera.getWorldPosition(_v);
        const L = b.uniforms.uLod.value;
        // 按「一片叶子在画面上有多少像素」切：透视相机用 fov 和画面高度换算，正交相机按 zoom
        const f = camera.isPerspectiveCamera ? lod.viewH / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2)) : (lod.viewH * camera.zoom) / (camera.top - camera.bottom);
        for (let i = 0; i < b.trees.length; i++) {
          const size = b.trees[i].height * 0.56;
          const px = camera.isPerspectiveCamera ? (size / Math.max(0.01, _v.distanceTo(b.tops[i]))) * f : size * f;
          if (px > lod.nearPx) L[i] = 1;
          else if (px < lod.farPx) L[i] = 0;
        }
        syncVisible(b);
      }
    },
    /** 强制全部用细模（1）/ 粗模（0），比较或截图用 */
    forceLod(v) {
      for (const b of batches) {
        b.uniforms.uLod.value.fill(v);
        syncVisible(b);
      }
    },
    setWind(w) {
      for (const b of batches) b.uniforms.uWind.value = w;
    },
    dispose() {
      group.traverse((o) => {
        if (o.isMesh) {
          o.geometry.dispose();
          o.material.dispose();
          o.customDepthMaterial?.dispose();
        }
      });
    },
  };
}
