// 景物预览页（scenery.html）：把 src/scenery/ 的几样东西摆在一起看。不进正式游戏。
//   /scenery.html?q=high|mid|low     画质档
//   &shot=palms                      进来就是这个机位、隐藏按钮（截图用）；机位名见 VIEWS
//   &lod=near|far                    强制棕榈叶全用细模 / 粗模（默认按距离自动）
//   &t=12                            时间定在第 12 秒（风、浪不动，截图可复现）
//   &wind=0                          不摆
// 控制台：__scenery.view('pool')、__scenery.stats()
//
// 三块场景：左边热带小岛（闭合岸线的沙滩 + 棕榈 + 礁石 + 带泡沫的海）；中间一块平台上的泳池（沙子贴着池沿的轮廓）；
// 右边雪丘上的雪松和积雪岩石，前面一小片熔岩石。
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createPalms, createBeach, createWater, createRocks, createPines, chaikin, resample, polylineSDF, fbm, rng, bakeLog } from './index.js';
import { smoothstep, lin } from './util.js';

const P = new URLSearchParams(location.search);
const quality = P.get('q') || 'high';
const shot = P.get('shot');
const fixedT = P.has('t') ? Number(P.get('t')) : null;
if (shot) document.body.classList.add('shot');

const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.95;
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x9cc6e0);
scene.fog = new THREE.Fog(0x9cc6e0, 35, 95);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.45;
const camera = new THREE.PerspectiveCamera(34, 1, 0.3, 300);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;

scene.add(new THREE.HemisphereLight(0xd6ecff, 0x8a7a5a, 1.1));
const sun = new THREE.DirectionalLight(0xfff1dc, 2.4);
sun.position.set(-18, 30, 22);
sun.target.position.set(4, 0, 0);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
Object.assign(sun.shadow.camera, { left: -38, right: 38, top: 26, bottom: -26, near: 1, far: 90 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.03;
scene.add(sun, sun.target);

const T0 = performance.now();
const updaters = [];
const stats = {};

// 海床（水下面看得见的东西）
{
  const g = new THREE.PlaneGeometry(90, 70, 1, 1).rotateX(-Math.PI / 2).translate(3, -2.2, 0);
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xc7b68a, roughness: 1 }));
  m.receiveShadow = true;
  scene.add(m);
}

// ================================================================ A. 热带小岛
const IC = { x: -16, z: 0 };
const islandLine = (() => {
  const r = rng(12);
  const raw = [];
  const N = 22;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const k = 1 + (r() - 0.5) * 0.28 + 0.12 * Math.sin(a * 3 + 1);
    raw.push([IC.x + Math.cos(a) * 8.6 * k, IC.z + Math.sin(a) * 7.0 * k]);
  }
  return chaikin(raw, 3, true);
})();
const BEACH_STEP = quality === 'high' ? 0.3 : quality === 'mid' ? 0.45 : 0.7;
const sdI = polylineSDF(resample(islandLine, BEACH_STEP, true), { closed: true, side: 1 }); // 岛里为正
const islandGround = (x, z) => {
  const sd = sdI(x, z);
  return 0.4 + 1.1 * smoothstep(3.2, 8.5, sd) + 0.4 * (fbm(x * 0.25, z * 0.25, 3, 4) - 0.5) * smoothstep(3.2, 5, sd) - 1.0 * (1 - smoothstep(2.6, 3.4, sd));
};
const beach = createBeach({
  line: islandLine,
  round: 0,
  step: BEACH_STEP,
  closed: true,
  land: 'inside',
  width: 3.6,
  under: 1.6,
  edgeY: 0.04,
  underDrop: 0.9,
  rise: 0.5,
  dunes: 0.12,
  ground: islandGround,
  waterY: 0,
  wetBand: 0.4,
  seed: 5,
  quality,
});
scene.add(beach.mesh);
updaters.push((t) => beach.update(t));

// 岛上的草地（高度场，只建在沙带里侧；沙带外沿钻到它下面）
{
  const S = 0.45;
  const xs = [];
  const zs = [];
  for (let x = IC.x - 11; x <= IC.x + 11; x += S) xs.push(x);
  for (let z = IC.z - 10; z <= IC.z + 10; z += S) zs.push(z);
  const pos = [];
  const col = [];
  const idx = [];
  const id = new Map();
  const grass = lin(0x5d8f3a);
  const dry = lin(0x9a9a5a);
  const sandC = lin(0xcdbb92);
  for (let j = 0; j < zs.length; j++) {
    for (let i = 0; i < xs.length; i++) {
      const x = xs[i];
      const z = zs[j];
      if (sdI(x, z) < 2.2) continue;
      id.set(j * 1000 + i, pos.length / 3);
      pos.push(x, islandGround(x, z), z);
      const n = fbm(x * 0.4, z * 0.4, 3, 9);
      const g0 = grass.map((g, k) => (g + (dry[k] - g) * smoothstep(0.45, 0.75, n)) * (0.8 + 0.3 * n));
      const c = g0.map((g, k) => sandC[k] + (g - sandC[k]) * smoothstep(3.7, 5.2, sdI(x, z) + (n - 0.5) * 1.5));
      col.push(...c);
    }
  }
  for (let j = 0; j < zs.length - 1; j++) {
    for (let i = 0; i < xs.length - 1; i++) {
      const a = id.get(j * 1000 + i);
      const b = id.get(j * 1000 + i + 1);
      const c = id.get((j + 1) * 1000 + i);
      const d = id.get((j + 1) * 1000 + i + 1);
      if (a === undefined || b === undefined || c === undefined || d === undefined) continue;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
  m.receiveShadow = true;
  m.name = 'island-grass';
  scene.add(m);
}

// 棕榈：沙滩上一圈，朝海歪；草地上两棵直一点的
const palmTrees = [];
{
  const r = rng(77);
  const angles = [0.3, 1.2, 1.9, 2.8, 3.6, 4.4, 5.3];
  for (const a0 of angles) {
    const a = a0 + (r() - 0.5) * 0.3;
    // 沿这个方向从岛心往外找 sd ≈ 2.0 的点
    let d = 0;
    while (d < 14 && sdI(IC.x + Math.cos(a) * d, IC.z + Math.sin(a) * d) > 2.0 + r() * 0.8) d += 0.1;
    const x = IC.x + Math.cos(a) * d;
    const z = IC.z + Math.sin(a) * d;
    palmTrees.push({ x, z, y: beach.heightAt(x, z) ?? islandGround(x, z), height: 4.6 + r() * 1.8, lean: 0.18 + r() * 0.16, dir: a + (r() - 0.5) * 0.5 });
  }
  palmTrees.push({ x: IC.x + 1.5, z: IC.z - 1.2, height: 6.2, lean: 0.08, dir: 2 });
  palmTrees.push({ x: IC.x - 2, z: IC.z + 1.6, height: 5.3, lean: 0.12, dir: -1 });
}
// 泳池边的三棵
palmTrees.push({ x: 0.2, z: -5.6, y: 0.33, height: 5.0, lean: 0.2, dir: -2.4 }, { x: 9.6, z: -5.9, y: 0.33, height: 4.4, lean: 0.24, dir: -0.6 }, { x: 10.2, z: 5.6, y: 0.33, height: 5.4, lean: 0.2, dir: 0.7 });
const palms = createPalms({ trees: palmTrees, ground: islandGround, seed: 3, quality, wind: P.get('wind') === '0' ? 0 : 1 });
scene.add(palms.group);
stats.palms = palms.stats;
const lodMode = P.get('lod');
if (lodMode === 'near') palms.forceLod(1);
if (lodMode === 'far') palms.forceLod(0);
updaters.push((t) => palms.update(t, lodMode ? null : camera));

// 礁石（水里，沿岸线外侧）+ 沙滩上的几块花岗岩
{
  const r = rng(31);
  const reef = [];
  const beachRocks = [];
  for (let i = 0; i < 26; i++) {
    const a = r() * Math.PI * 2;
    let d = 0;
    const want = -0.3 - r() * 1.4;
    while (d < 16 && sdI(IC.x + Math.cos(a) * d, IC.z + Math.sin(a) * d) > want) d += 0.1;
    const x = IC.x + Math.cos(a) * d;
    const z = IC.z + Math.sin(a) * d;
    const s = 0.25 + Math.pow(r(), 1.7) * 1.0;
    reef.push({ x, z, y: (beach.heightAt(x, z) ?? -0.9) - 0.15 * s, size: s, squash: 0.8 });
    if (r() < 0.5) reef.push({ x: x + (r() - 0.5) * 1.2, z: z + (r() - 0.5) * 1.2, y: (beach.heightAt(x, z) ?? -0.9) - 0.1, size: s * 0.45 });
  }
  for (let i = 0; i < 7; i++) {
    const a = r() * Math.PI * 2;
    let d = 0;
    const want = 1.6 + r() * 1.6;
    while (d < 16 && sdI(IC.x + Math.cos(a) * d, IC.z + Math.sin(a) * d) > want) d += 0.1;
    const x = IC.x + Math.cos(a) * d;
    const z = IC.z + Math.sin(a) * d;
    beachRocks.push({ x, z, y: (beach.heightAt(x, z) ?? 0.4) - 0.12, size: 0.3 + r() * 0.5 });
  }
  const rr = createRocks({ items: reef, kind: 'reef', waterY: 0, seed: 9, quality });
  const gr = createRocks({ items: beachRocks, kind: 'granite', waterY: 0, seed: 10, quality });
  scene.add(rr.mesh, gr.mesh);
  stats.reef = { rocks: rr.count, triangles: rr.triangles };
  stats.granite = { rocks: gr.count, triangles: gr.triangles };
}

// ================================================================ B. 平台上的泳池（沙子贴着池沿轮廓）
const PC = { x: 5, z: 0 };
const roundRect = (cx, cz, hx, hz, rad, n = 6) => {
  const pts = [];
  const corners = [
    [hx - rad, hz - rad, 0],
    [-(hx - rad), hz - rad, Math.PI / 2],
    [-(hx - rad), -(hz - rad), Math.PI],
    [hx - rad, -(hz - rad), (Math.PI * 3) / 2],
  ];
  for (const [ox, oz, a0] of corners) {
    for (let i = 0; i <= n; i++) {
      const a = a0 + (i / n) * (Math.PI / 2);
      pts.push([cx + ox + Math.cos(a) * rad, cz + oz + Math.sin(a) * rad]);
    }
  }
  return pts;
};
const poolIn = roundRect(PC.x, PC.z, 3.8, 2.5, 1.3);
const poolOut = roundRect(PC.x, PC.z, 4.35, 3.05, 1.85);
const DECK = 0.42;
const PLAT = 0.3;
{
  // 平台
  // 平台：挤出的方块，中间挖掉泳池（池沿外轮廓）
  const ps = new THREE.Shape([new THREE.Vector2(PC.x - 7, -(PC.z - 7.75)), new THREE.Vector2(PC.x + 8, -(PC.z - 7.75)), new THREE.Vector2(PC.x + 8, -(PC.z + 7.75)), new THREE.Vector2(PC.x - 7, -(PC.z + 7.75))]);
  ps.holes.push(new THREE.Path(poolOut.map(([x, z]) => new THREE.Vector2(x, -z))));
  const pg = new THREE.ExtrudeGeometry(ps, { depth: 2.6, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, PLAT - 2.6, 0);
  const plat = new THREE.Mesh(pg, new THREE.MeshStandardMaterial({ color: 0xb9a888, roughness: 0.95 }));
  plat.receiveShadow = true;
  plat.castShadow = true;
  scene.add(plat);
  // 池沿（外轮廓 − 内轮廓，挤出）
  const sh = new THREE.Shape(poolOut.map(([x, z]) => new THREE.Vector2(x, -z)));
  sh.holes.push(new THREE.Path(poolIn.map(([x, z]) => new THREE.Vector2(x, -z)).reverse()));
  const deck = new THREE.ExtrudeGeometry(sh, { depth: DECK + 1.2, bevelEnabled: false });
  deck.rotateX(-Math.PI / 2).translate(0, -1.2, 0);
  const dm = new THREE.Mesh(deck, new THREE.MeshStandardMaterial({ color: 0xf2f4f6, roughness: 0.4 }));
  dm.castShadow = true;
  dm.receiveShadow = true;
  scene.add(dm);
  // 池底（瓷砖蓝）
  const fl = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(poolIn.map(([x, z]) => new THREE.Vector2(x, -z)))).rotateX(-Math.PI / 2).translate(0, -1.0, 0), new THREE.MeshStandardMaterial({ color: 0x3fa8d8, roughness: 0.5 }));
  scene.add(fl);
  const pw = createWater({ y: 0.22, shape: poolIn, shores: [{ line: poolIn, closed: true }], colors: { shallow: 0x7fe8ee, deep: 0x23a6d0 }, deepAt: 1.4, foamWidth: 0.22, opacity: [0.5, 0.8], waveTile: 3, waveStrength: 0.25, seed: 43, quality });
  scene.add(pw.mesh);
  updaters.push((t) => pw.update(t));
  const sand = createBeach({ line: poolOut, closed: true, land: 'outside', width: 2.4, under: 0.35, edgeY: DECK - 0.05, underDrop: 0, rise: 0.06, dunes: 0.07, ground: () => PLAT, tuck: 0.03, seed: 8, quality });
  scene.add(sand.mesh);
  stats.poolSand = { triangles: sand.mesh.geometry.index.count / 3 };
}

// ================================================================ C. 雪丘 + 雪松 + 熔岩石
const MC = { x: 25, z: -2 };
const mound = (x, z) => {
  const dx = x - MC.x;
  const dz = z - MC.z;
  return -0.8 + 4.2 * Math.exp(-(dx * dx + dz * dz * 1.3) / 30) + 0.5 * (fbm(x * 0.3, z * 0.3, 4, 2) - 0.5);
};
{
  const g = new THREE.PlaneGeometry(22, 20, 110, 100).rotateX(-Math.PI / 2).translate(MC.x, 0, MC.z);
  const p = g.attributes.position;
  const col = [];
  const snow = lin(0xeef3fb);
  const ice = lin(0x9fb4cc);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const z = p.getZ(i);
    const y = mound(x, z);
    p.setY(i, y);
    const n = fbm(x * 0.6, z * 0.6, 3, 5);
    col.push(...snow.map((s, k) => s + (ice[k] - s) * smoothstep(0.55, 0.8, n) * 0.6));
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7 }));
  m.receiveShadow = true;
  scene.add(m);
  const r = rng(55);
  const trees = [];
  for (let i = 0; i < 11; i++) {
    const a = r() * Math.PI * 2;
    const d = 1.2 + r() * 4.2;
    const x = MC.x + Math.cos(a) * d;
    const z = MC.z + Math.sin(a) * d * 0.85;
    if (mound(x, z) < 0.3) continue;
    trees.push({ x, z, height: 2.4 + r() * 2.2 });
  }
  const pines = createPines({ trees, ground: mound, snow: 0.85, seed: 4, quality });
  scene.add(pines.mesh);
  stats.pines = { trees: trees.length, triangles: pines.triangles };
  const items = [];
  for (let i = 0; i < 9; i++) {
    const a = r() * Math.PI * 2;
    const d = 2 + r() * 4.5;
    items.push({ x: MC.x + Math.cos(a) * d, z: MC.z + Math.sin(a) * d * 0.85, size: 0.35 + r() * 0.7, sink: 0.2 });
  }
  const sr = createRocks({ items, ground: mound, kind: 'snow', seed: 12, quality });
  scene.add(sr.mesh);
  // 熔岩：黑地 + 熔岩石 + 几块玄武岩
  const LC = { x: 25, z: 10 };
  const lg = new THREE.Mesh(new THREE.CylinderGeometry(4.6, 5, 0.6, 40).translate(LC.x, 0.05, LC.z), new THREE.MeshStandardMaterial({ color: 0x1c1816, roughness: 0.85 }));
  lg.receiveShadow = true;
  scene.add(lg);
  const lava = [];
  const bas = [];
  for (let i = 0; i < 10; i++) {
    const a = r() * Math.PI * 2;
    const d = r() * 3.6;
    lava.push({ x: LC.x + Math.cos(a) * d, z: LC.z + Math.sin(a) * d, y: 0.3, size: 0.35 + r() * 0.6 });
  }
  for (let i = 0; i < 6; i++) {
    const a = r() * Math.PI * 2;
    bas.push({ x: LC.x + Math.cos(a) * 4.1, z: LC.z + Math.sin(a) * 4.1, y: 0.25, size: 0.5 + r() * 0.6, squash: 1.3 });
  }
  const lr = createRocks({ items: lava, kind: 'lava', seed: 21, quality });
  const br = createRocks({ items: bas, kind: 'basalt', seed: 22, quality });
  scene.add(lr.mesh, br.mesh);
  updaters.push((t) => lr.update(t));
}

// ================================================================ 海
{
  const moundShore = [];
  for (let i = 0; i < 64; i++) {
    const a = (i / 64) * Math.PI * 2;
    let d = 0;
    while (d < 14 && mound(MC.x + Math.cos(a) * d, MC.z + Math.sin(a) * d) > 0) d += 0.1;
    moundShore.push([MC.x + Math.cos(a) * d, MC.z + Math.sin(a) * d]);
  }
  const plat = [
    [PC.x + 0.5 - 7.5, PC.z - 7.75],
    [PC.x + 0.5 + 7.5, PC.z - 7.75],
    [PC.x + 0.5 + 7.5, PC.z + 7.75],
    [PC.x + 0.5 - 7.5, PC.z + 7.75],
  ];
  const lavaRing = [];
  for (let i = 0; i < 40; i++) lavaRing.push([25 + Math.cos((i / 40) * Math.PI * 2) * 5, 10 + Math.sin((i / 40) * Math.PI * 2) * 5]);
  const sea = createWater({
    y: 0,
    bounds: { x0: -42, z0: -34, x1: 48, z1: 34 },
    shores: [{ line: islandLine, closed: true }, { line: plat, closed: true }, { line: moundShore, closed: true }, { line: lavaRing, closed: true }],
    deepAt: 6,
    foamWidth: 0.7,
    seed: 41,
    quality,
  });
  scene.add(sea.mesh);
  updaters.push((t) => sea.update(t));
  stats.seaBakeMs = Math.round(sea.field.userData.bakeMs);
}
stats.buildMs = Math.round(performance.now() - T0);
stats.bakes = bakeLog();

// ================================================================ 机位
const VIEWS = {
  overview: [[2, 26, 44], [3, 0, 0]],
  palms: [[-6.5, 4.6, 12.5], [-14, 3.2, 3]],
  crown: [[-3.2, 7.4, 6.8], [-8.4, 6.0, 1.8]],
  beach: [[-9.5, 1.4, 8.6], [-13.2, 0.1, 4.6]],
  shore: [[-4, 7, 12], [-12, 0, 2]],
  pool: [[10.5, 4.2, 8.5], [5.2, 0.3, 1.0]],
  pines: [[32, 5.2, 9], [25, 2.2, -2]],
  lava: [[30, 3.6, 17], [25, 0.4, 10]],
  top: [[-16, 34, 0.01], [-16, 0, 0]],
  game: [[-16, 9, 22], [-16, 2.5, 0]],
};
function view(name) {
  const v = VIEWS[name] || VIEWS.overview;
  camera.position.set(...v[0]);
  controls.target.set(...v[1]);
  controls.update();
  for (const b of document.querySelectorAll('#bar button')) b.classList.toggle('on', b.dataset.v === name);
}
const bar = document.getElementById('bar');
for (const k of Object.keys(VIEWS)) {
  const b = document.createElement('button');
  b.textContent = k;
  b.dataset.v = k;
  b.onclick = () => view(k);
  bar.appendChild(b);
}
for (const qq of ['high', 'mid', 'low']) {
  const b = document.createElement('button');
  b.textContent = `画质 ${qq}`;
  b.classList.toggle('on', qq === quality);
  b.onclick = () => {
    P.set('q', qq);
    location.search = P.toString();
  };
  bar.appendChild(b);
}
view(shot || 'overview');

function resize() {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);
resize();

const info = document.getElementById('info');
let infoT = 0;
const clock = new THREE.Clock();
function frame() {
  const t = fixedT ?? clock.getElapsedTime();
  for (const u of updaters) u(t);
  controls.update();
  renderer.render(scene, camera);
  infoT -= 1;
  if (infoT <= 0) {
    infoT = 20;
    const i = renderer.info;
    info.textContent = `画质 ${quality}  绘制 ${i.render.calls}  三角形 ${i.render.triangles}\n程序 ${i.programs.length}  贴图 ${i.memory.textures}  几何 ${i.memory.geometries}\n棕榈 ${stats.palms.trees} 棵 细模 ${stats.palms.triangles.near} 粗模 ${stats.palms.triangles.far} 树干 ${stats.palms.triangles.trunk}\n生成 ${stats.buildMs} ms（海的距离图 ${stats.seaBakeMs} ms）`;
  }
  requestAnimationFrame(frame);
}
frame();
window.__scenery = { view, stats: () => ({ ...stats, info: { ...renderer.info.render } }), renderer, scene, camera, palms };
document.title = `景物预览 · ${quality}`;
