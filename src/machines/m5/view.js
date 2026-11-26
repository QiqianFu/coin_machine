// 第五关（硬币暴雨机）的画面扩展：入口里的 view = (ctx) => createM5View(ctx)。只读 sim / sim.ext / rules 的状态，
// 唯一的例外是把「指针对准了接币板的哪里」写回 sim.ext.aim（物理侧拿不到相机，换算只能在这里做）。
//
// 画的东西（几何全部来自物理侧的描述，和算的一致）：
//   斜坡      推板前端带 3 个洞的斜坡（apron.js 的网格）+ 洞口的发光圈 + 竖直挡板，跟着推板走
//   喷嘴      悬在推板后上方、沿一根悬空的光轨左右扫；上面是硬币滑道的料斗
//   接币板    左边的大钉子板：背板、侧墙、顶盖、钉子、导流斜板、篮子、硬币、球，顶上一块计数牌
//   管道      接到的球走的透明管（从板的左外侧一路爬上去，越过招牌，落到右边的圆盘）
//   滑道      接到的硬币顺着它飞回主机的料斗（纯画面：真正发奖的硬币由喷嘴吐出来）
//   圆盘      右边悬空的圆盘：碗、带洞的转盘（盘面写着各洞的奖）、轴帽、玻璃盖、漏斗、进球螺旋管、球
import * as THREE from 'three';
import { boardToWorld } from './geom.js';
import { CatchBoard } from './board.js';

const TAU = Math.PI * 2;
const MAX_BOARD_COINS = 160;
const MAX_SILVER = 40;
const MAX_GHOSTS = 40;

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return { tex: t, ctx: g, canvas: c };
}

// 透明管：正对着看几乎全透，越斜越亮（同 towerView 的做法，简化版）
function glassMat(color, a0 = 0.05, a1 = 0.55) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uA0: { value: a0 }, uA1: { value: a1 } },
    vertexShader: `varying vec3 vN; varying vec3 vV;
      void main(){ vec4 mv = modelViewMatrix * vec4(position,1.0); vN = normalMatrix * normal; vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`,
    fragmentShader: `uniform vec3 uColor; uniform float uA0; uniform float uA1; varying vec3 vN; varying vec3 vV;
      void main(){ float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.0); gl_FragColor = vec4(uColor * (1.0 + 0.6 * f), mix(uA0, uA1, f));
      #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    forceSinglePass: true,
  });
}

const PRIZE_COLORS = { coins: '#ffb020', star: '#ff4fd8', ballRed: '#ff3348', ballBlue: '#2f86ff', crown: '#ffe14a', coin: '#ffb020' };

export function createM5View(ctx) {
  const { scene, sim, cfg, wheelCfg, mats: M, view } = ctx;
  const ext = sim.ext;
  const g = cfg.geo;
  const bc = cfg.board;
  const ap = ext.apron.L;
  const disc = ext.disc;
  const DL = disc.layout;
  const T0 = DL.tiers[0];

  const root = new THREE.Group();
  scene.add(root);
  const lit = (color) => new THREE.MeshBasicMaterial({ color, toneMapped: false });
  const std = (o) => new THREE.MeshStandardMaterial(o);
  const tmpM = new THREE.Matrix4();
  const tmpQ = new THREE.Quaternion();
  const tmpP = new THREE.Vector3();
  const tmpS = new THREE.Vector3(1, 1, 1);
  const AXIS_Z = new THREE.Vector3(0, 0, 1);
  const AXIS_X = new THREE.Vector3(1, 0, 0);
  const QX90 = new THREE.Quaternion(Math.SQRT1_2, 0, 0, Math.SQRT1_2);
  const tmpE = new THREE.Euler();

  // 主光源的阴影范围扩一点，盖住两边的机关（核心按第一关的宽度设的）
  if (view.keyLight) {
    const sc = view.keyLight.shadow.camera;
    sc.left = -20;
    sc.right = 17;
    sc.top = 14;
    sc.bottom = -10;
    sc.updateProjectionMatrix();
  }

  // ================= 斜坡（跟着推板走） =================
  const apronGroup = new THREE.Group();
  root.add(apronGroup);
  const holeMats = [];
  const holeFlash = ap.holes.map(() => 0);
  {
    // 斜坡面：拉丝金属 + 洞下面的字
    const { tex } = canvasTex(1024, 160, (c, w, h) => {
      const grd = c.createLinearGradient(0, 0, 0, h);
      grd.addColorStop(0, '#3a2a5e');
      grd.addColorStop(1, '#1c1430');
      c.fillStyle = grd;
      c.fillRect(0, 0, w, h);
      // 斜纹
      c.strokeStyle = 'rgba(255,255,255,0.06)';
      c.lineWidth = 6;
      for (let x = -h; x < w; x += 22) {
        c.beginPath();
        c.moveTo(x, h);
        c.lineTo(x + h, 0);
        c.stroke();
      }
      c.fillStyle = '#ffd34a';
      c.font = 'bold 30px sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      const W = ap.halfW;
      for (const hl of ap.holes) {
        const px = ((hl.x + W) / (2 * W)) * w;
        // 洞两边的小箭头
        c.fillText('▼', px - 110, h * 0.5);
        c.fillText('▼', px + 110, h * 0.5);
      }
      // 两个洞之间写字
      c.fillStyle = 'rgba(255,255,255,0.8)';
      c.font = 'bold 24px sans-serif';
      for (let k = 0; k + 1 < ap.holes.length; k++) {
        const mx = (ap.holes[k].x + ap.holes[k + 1].x) / 2;
        c.fillText('进洞 = 硬币雨', ((mx + W) / (2 * W)) * w, h * 0.5);
      }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(ap.mesh.vertices, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(ap.mesh.uvs, 2));
    geo.setIndex(ap.mesh.indices);
    geo.computeVertexNormals();
    const slope = new THREE.Mesh(geo, std({ map: tex, roughness: 0.35, metalness: 0.6, side: THREE.DoubleSide }));
    slope.castShadow = true;
    slope.receiveShadow = true;
    apronGroup.add(slope);
    // 空腔里涂黑：从洞里看下去是黑的
    const cav = new THREE.Mesh(
      new THREE.BoxGeometry(ap.halfW * 2 - 0.1, ap.topY - 0.05, ap.depth - ap.plateT - 0.02),
      new THREE.MeshBasicMaterial({ color: 0x050308, side: THREE.BackSide }),
    );
    cav.position.set(0, (ap.topY - 0.05) / 2, (ap.depth - ap.plateT) / 2);
    apronGroup.add(cav);
    // 竖直挡板
    const plate = new THREE.Mesh(
      new THREE.BoxGeometry(ap.plate.h[0] * 2, ap.plate.h[1] * 2, ap.plate.h[2] * 2),
      std({ color: 0xc9a14a, roughness: 0.3, metalness: 0.95 }),
    );
    plate.position.set(...ap.plate.c);
    plate.castShadow = true;
    apronGroup.add(plate);
    // 洞口的发光圈（贴在坡面上）
    const ang = Math.atan2(ap.topY - ap.lowY, ap.depth); // 坡角
    for (const hl of ap.holes) {
      const mat = lit(0xff9a2a);
      holeMats.push(mat);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(ap.holeR + 0.02, 0.035, 8, 40), mat);
      ring.position.set(hl.x, hl.y + 0.012 * Math.cos(ang), hl.z + 0.012 * Math.sin(ang));
      // 圆环默认在 xy 平面（法线 +z）；转到坡面上：法线 (0, cos, sin)
      ring.rotation.x = -(Math.PI / 2 - ang);
      apronGroup.add(ring);
    }
  }

  // ================= 投币喷嘴 + 悬空光轨 + 料斗 =================
  const inl = cfg.inlet;
  const nozzle = new THREE.Group();
  root.add(nozzle);
  const nozzleGlow = lit(0xffc23a);
  {
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.36, 0.7, 24, 1, true), std({ color: 0xdfe6ee, roughness: 0.2, metalness: 1, side: THREE.DoubleSide }));
    body.position.y = 0.55;
    const lip = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.06, 8, 28), nozzleGlow);
    lip.rotation.x = Math.PI / 2;
    lip.position.y = 0.2;
    nozzle.add(body, lip);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(inl.amp * 2 + 1.4, 0.06, 0.06), lit(0x7fd8ff));
    rail.position.set(0, inl.y + 0.95, inl.z);
    root.add(rail);
    const hop = ext.routes.hopper;
    const hopper = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.3, 0.6, 24, 1, true), glassMat(0xffd070, 0.12, 0.7));
    hopper.position.set(hop.x, hop.y - 0.1, hop.z);
    root.add(hopper);
  }

  // ================= 接币板 =================
  const board = ext.board;
  const W = bc.halfW;
  const boardGroup = new THREE.Group();
  boardGroup.position.set(bc.origin.x, bc.origin.y, bc.origin.z);
  boardGroup.rotation.y = bc.yaw;
  root.add(boardGroup);
  const signState = { text: '', canvas: null };
  let sign;
  let basketGroup;
  let basketMat;
  let boardCoins;
  let boardBalls;
  {
    // 背板：深色带网格的「夜空」
    const { tex } = canvasTex(512, 1024, (c, w, h) => {
      const grd = c.createLinearGradient(0, 0, 0, h);
      grd.addColorStop(0, '#0d1640');
      grd.addColorStop(0.6, '#1a0d36');
      grd.addColorStop(1, '#2a0a24');
      c.fillStyle = grd;
      c.fillRect(0, 0, w, h);
      c.strokeStyle = 'rgba(120,180,255,0.08)';
      c.lineWidth = 2;
      for (let y = 0; y < h; y += 32) {
        c.beginPath();
        c.moveTo(0, y);
        c.lineTo(w, y);
        c.stroke();
      }
      for (let x = 0; x < w; x += 32) {
        c.beginPath();
        c.moveTo(x, 0);
        c.lineTo(x, h);
        c.stroke();
      }
      // 雨滴装饰
      c.fillStyle = 'rgba(255,210,90,0.10)';
      for (let i = 0; i < 70; i++) {
        const x = (i * 137) % w;
        const y = (i * 251) % h;
        c.fillRect(x, y, 3, 26);
      }
    });
    const back = new THREE.Mesh(
      new THREE.PlaneGeometry(W * 2 + bc.wallT * 2, bc.height + 1.6),
      std({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.55, roughness: 0.6, metalness: 0.1 }),
    );
    back.position.set(0, bc.height / 2 - 0.4, -0.32);
    back.receiveShadow = true;
    boardGroup.add(back);
    // 侧墙、顶盖
    const wallMat = std({ color: 0x2a1f48, roughness: 0.4, metalness: 0.7 });
    const edgeL = lit(0x35e6ff);
    const edgeR = lit(0xff3fb4);
    for (const s of [-1, 1]) {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(bc.wallT, bc.height + 1.6, 0.7), wallMat);
      wall.position.set(s * (W + bc.wallT / 2), bc.height / 2 - 0.4, 0);
      wall.castShadow = true;
      boardGroup.add(wall);
      const led = new THREE.Mesh(new THREE.BoxGeometry(0.08, bc.height + 1.6, 0.04), s < 0 ? edgeL : edgeR);
      led.position.set(s * (W + bc.wallT / 2), bc.height / 2 - 0.4, 0.37);
      boardGroup.add(led);
    }
    const cap = new THREE.Mesh(new THREE.BoxGeometry(W * 2 + bc.wallT * 2, 0.5, 0.8), wallMat);
    cap.position.set(0, bc.height + 0.25, 0);
    boardGroup.add(cap);
    // 前玻璃
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(W * 2, bc.height + 1.4), M.glass);
    glass.position.set(0, bc.height / 2 - 0.5, 0.3);
    glass.renderOrder = 5;
    boardGroup.add(glass);
    // 钉子
    const pegs = CatchBoard.pegLayout(bc);
    const pegGeo = new THREE.CylinderGeometry(bc.pegR, bc.pegR, 0.5, 12);
    pegGeo.rotateX(Math.PI / 2);
    const pegMesh = new THREE.InstancedMesh(pegGeo, M.gold, pegs.length);
    pegs.forEach((p, i) => pegMesh.setMatrixAt(i, tmpM.makeTranslation(p.x, p.y, -0.05)));
    boardGroup.add(pegMesh);
    // 导流斜板
    for (const d of board.deflectors) {
      const len = Math.hypot(d.x1 - d.x0, d.y1 - d.y0);
      const m = new THREE.Mesh(new THREE.BoxGeometry(len, bc.deflector.t, 0.55), M.chrome);
      m.position.set((d.x0 + d.x1) / 2, (d.y0 + d.y1) / 2 - bc.deflector.t / 2, 0);
      m.rotation.z = Math.atan2(d.y1 - d.y0, d.x1 - d.x0);
      boardGroup.add(m);
    }
    // 篮子：两根发光的筐沿 + 半透明的兜
    const bk = bc.basket;
    basketGroup = new THREE.Group();
    basketGroup.position.set(0, bk.y, 0);
    boardGroup.add(basketGroup);
    basketMat = lit(0xffb020);
    for (const s of [-1, 1]) {
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(bk.rimR * 1.6, bk.rimR * 1.6, 0.7, 12), basketMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.x = s * bk.halfOpen;
      basketGroup.add(rim);
    }
    const shape = new THREE.Shape();
    shape.moveTo(-bk.halfOpen, 0);
    shape.lineTo(bk.halfOpen, 0);
    shape.lineTo(bk.halfOpen * 0.7, -0.9);
    shape.lineTo(-bk.halfOpen * 0.7, -0.9);
    shape.closePath();
    const net = new THREE.Mesh(
      new THREE.ExtrudeGeometry(shape, { depth: 0.6, bevelEnabled: false }),
      new THREE.MeshStandardMaterial({ color: 0xffc040, transparent: true, opacity: 0.35, roughness: 0.4, metalness: 0.5, depthWrite: false }),
    );
    net.position.z = -0.3;
    basketGroup.add(net);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(bk.halfOpen * 2 + 0.2, 0.06, 0.66), basketMat);
    bar.position.y = -0.93;
    basketGroup.add(bar);
    // 篮子的滑轨（纯画面）
    const rail = new THREE.Mesh(new THREE.BoxGeometry((bk.range + bk.halfOpen) * 2 + 0.4, 0.05, 0.05), lit(0x7fd8ff));
    rail.position.set(0, bk.y - 1.02, -0.2);
    boardGroup.add(rail);

    // 板上的硬币（用核心硬币的几何和材质）和球
    boardCoins = new THREE.InstancedMesh(view.coinMesh.geometry, view.coinMesh.material, MAX_BOARD_COINS);
    boardCoins.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    boardCoins.frustumCulled = false;
    boardCoins.count = 0;
    boardGroup.add(boardCoins);
    boardBalls = new THREE.InstancedMesh(new THREE.SphereGeometry(board.ballR, 24, 16), std({ color: 0xf4f7ff, roughness: 0.08, metalness: 1, envMapIntensity: 1.6 }), 8);
    boardBalls.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    boardBalls.frustumCulled = false;
    boardBalls.count = 0;
    boardGroup.add(boardBalls);

    // 顶上的计数牌：接到几枚 / 连击
    const s = canvasTex(1024, 256, () => {});
    signState.canvas = s;
    sign = new THREE.Mesh(
      new THREE.PlaneGeometry(W * 2 + 0.8, (W * 2 + 0.8) / 4),
      new THREE.MeshBasicMaterial({ map: s.tex, toneMapped: false, transparent: true }),
    );
    sign.position.set(0, bc.height + 0.5 + (W * 2 + 0.8) / 8, 0.1);
    boardGroup.add(sign);
  }

  function drawSign(title, big, sub, color) {
    const key = `${title}|${big}|${sub}|${color}`;
    if (key === signState.text) return;
    signState.text = key;
    const { ctx: c, canvas, tex } = signState.canvas;
    const w = canvas.width;
    const h = canvas.height;
    c.clearRect(0, 0, w, h);
    c.fillStyle = 'rgba(14,8,34,0.92)';
    c.beginPath();
    c.roundRect(6, 6, w - 12, h - 12, 36);
    c.fill();
    c.lineWidth = 8;
    c.strokeStyle = color;
    c.stroke();
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = '#9fdcff';
    c.font = 'bold 44px sans-serif';
    c.fillText(title, w / 2, 52);
    c.fillStyle = color;
    c.font = 'bold 112px sans-serif';
    c.fillText(big, w / 2, 142);
    c.fillStyle = '#ffffff';
    c.font = 'bold 36px sans-serif';
    c.fillText(sub, w / 2, 214);
    tex.needsUpdate = true;
  }

  // ================= 球的悬空管道 + 硬币滑道 =================
  const routeCurve = (path) => new THREE.CatmullRomCurve3(path.points.map((p) => new THREE.Vector3(p.x, p.y, p.z)));
  {
    const tube = new THREE.Mesh(new THREE.TubeGeometry(routeCurve(ext.routes.ball), 400, 0.46, 14, false), glassMat(0x9fd0ff, 0.05, 0.6));
    tube.renderOrder = 4;
    root.add(tube);
    // 管道里的导光线：一根细亮线贴着管底
    const line = new THREE.Mesh(new THREE.TubeGeometry(routeCurve(ext.routes.ball), 400, 0.04, 6, false), lit(0x4fb8ff));
    line.position.y = -0.38;
    root.add(line);
    const chute = new THREE.Mesh(new THREE.TubeGeometry(routeCurve(ext.routes.coin), 300, 0.55, 14, false), glassMat(0xffd070, 0.05, 0.55));
    chute.renderOrder = 4;
    root.add(chute);
  }
  // 滑道里飞回去的硬币（纯画面）
  const ghosts = [];
  const ghostMesh = new THREE.InstancedMesh(view.coinMesh.geometry, view.coinMesh.material, MAX_GHOSTS);
  ghostMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  ghostMesh.frustumCulled = false;
  ghostMesh.count = 0;
  root.add(ghostMesh);
  let lastSerial = board.caughtSerial;

  // 银球（管道里的 + 圆盘上的）
  const silver = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1, 24, 16),
    std({ color: 0xf4f7ff, roughness: 0.08, metalness: 1, envMapIntensity: 1.6 }),
    MAX_SILVER,
  );
  silver.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  silver.frustumCulled = false;
  silver.castShadow = true;
  root.add(silver);

  // ================= 圆盘 =================
  const prizes = wheelCfg.super || [];
  const discFlash = T0.holes.map(() => 0);
  let discMesh;
  const discRingMats = [];
  {
    const C = DL.center;
    const tierGroup = new THREE.Group();
    root.add(tierGroup);
    // 碗（世界坐标的网格）
    const bowlGeo = new THREE.BufferGeometry();
    bowlGeo.setAttribute('position', new THREE.Float32BufferAttribute(T0.bowl.vertices, 3));
    bowlGeo.setIndex(T0.bowl.indices);
    bowlGeo.computeVertexNormals();
    tierGroup.add(new THREE.Mesh(bowlGeo, std({ color: 0x3a2a66, roughness: 0.35, metalness: 0.7, side: THREE.DoubleSide })));
    // 漏斗（透明）
    const fGeo = new THREE.BufferGeometry();
    fGeo.setAttribute('position', new THREE.Float32BufferAttribute(T0.funnelMesh.vertices, 3));
    fGeo.setIndex(T0.funnelMesh.indices);
    fGeo.computeVertexNormals();
    tierGroup.add(new THREE.Mesh(fGeo, glassMat(0x86b4ff, 0.06, 0.5)));
    // 盖板（玻璃）+ 一圈灯
    const lid = new THREE.Mesh(new THREE.CircleGeometry(T0.rimR + 0.05, 64), M.glass);
    lid.rotation.x = -Math.PI / 2;
    lid.position.set(C.x, T0.wallTopY, C.z);
    lid.renderOrder = 5;
    tierGroup.add(lid);
    const rimLed = new THREE.Mesh(new THREE.TorusGeometry(T0.rimR + 0.04, 0.06, 8, 96), lit(0xffc23a));
    rimLed.rotation.x = Math.PI / 2;
    rimLed.position.set(C.x, T0.wallTopY, C.z);
    tierGroup.add(rimLed);
    const rimLed2 = rimLed.clone();
    rimLed2.position.y = T0.rimY;
    tierGroup.add(rimLed2);

    // 转盘：带洞的网格，盘面贴图按俯视坐标映射，写上每个洞的奖
    const R1 = T0.band.r1;
    const S = 1024;
    const { tex } = canvasTex(S, S, (c) => {
      c.fillStyle = '#1b1238';
      c.fillRect(0, 0, S, S);
      const n = T0.holes.length;
      for (let k = 0; k < n; k++) {
        const a = (k / n) * TAU;
        const seg = prizes[k] || { text: '?', icon: 'coins' };
        // 扇区底色
        c.beginPath();
        c.moveTo(S / 2, S / 2);
        c.arc(S / 2, S / 2, S / 2, a - Math.PI / n, a + Math.PI / n);
        c.closePath();
        c.fillStyle = PRIZE_COLORS[seg.icon] || '#888';
        c.globalAlpha = 0.55;
        c.fill();
        c.globalAlpha = 1;
        c.strokeStyle = 'rgba(255,255,255,0.5)';
        c.lineWidth = 4;
        c.stroke();
        // 字：写在洞的内侧，字头朝盘心（转到玩家这一侧时正着读）
        const rr = (T0.ringR - T0.holeR - 0.22) / (2 * R1) * S;
        const [px, py] = [S / 2 + rr * Math.cos(a), S / 2 + rr * Math.sin(a)];
        c.save();
        c.translate(px, py);
        c.rotate(a - Math.PI / 2);
        c.fillStyle = seg.jackpot ? '#fff36a' : '#ffffff';
        c.font = `bold ${seg.text.length > 3 ? 40 : 52}px sans-serif`;
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.strokeStyle = 'rgba(0,0,0,0.7)';
        c.lineWidth = 8;
        c.strokeText(seg.text, 0, 0);
        c.fillText(seg.text, 0, 0);
        c.restore();
      }
    });
    const dGeo = new THREE.BufferGeometry();
    const v = T0.disc.vertices;
    const uv = [];
    for (let i = 0; i < v.length; i += 3) uv.push(v[i] / (2 * R1) + 0.5, 1 - (v[i + 2] / (2 * R1) + 0.5));
    dGeo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    dGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    dGeo.setIndex(T0.disc.indices);
    dGeo.computeVertexNormals();
    discMesh = new THREE.Group();
    discMesh.position.set(C.x, T0.y, C.z);
    tierGroup.add(discMesh);
    discMesh.add(new THREE.Mesh(dGeo, std({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.35, roughness: 0.4, metalness: 0.4, side: THREE.DoubleSide })));
    const hub = new THREE.Mesh(new THREE.ConeGeometry(T0.hub.r, T0.hub.h, 32), M.chrome);
    hub.position.y = T0.hub.baseY + T0.hub.h / 2;
    discMesh.add(hub);
    // 洞口的光圈（结果出来时闪）
    T0.holes.forEach((h, k) => {
      const seg = prizes[k] || { icon: 'coins' };
      const mat = lit(PRIZE_COLORS[seg.icon] || '#888');
      discRingMats.push({ mat, base: new THREE.Color(PRIZE_COLORS[seg.icon] || '#888') });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(T0.holeR, 0.035, 8, 32), mat);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(h.x, T0.height(T0.ringR) + 0.01, h.z);
      discMesh.add(ring);
    });
    // 进球螺旋管
    const feedTube = new THREE.Mesh(new THREE.TubeGeometry(routeCurve(DL.feed), 300, 0.42, 12, false), glassMat(0x9fd0ff, 0.05, 0.6));
    feedTube.renderOrder = 4;
    tierGroup.add(feedTube);
    // 一块悬空的名牌
    const { tex: plateTex } = canvasTex(1024, 256, (c, w, h) => {
      c.fillStyle = 'rgba(30,10,50,0.9)';
      c.beginPath();
      c.roundRect(6, 6, w - 12, h - 12, 40);
      c.fill();
      c.strokeStyle = '#ffc23a';
      c.lineWidth = 8;
      c.stroke();
      c.fillStyle = '#ffd34a';
      c.font = 'bold 92px sans-serif';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('悬空大奖盘', w / 2, 100);
      c.fillStyle = '#ffffff';
      c.font = 'bold 40px sans-serif';
      c.fillText('接到银球 → 球落进哪个洞发哪个奖', w / 2, 196);
    });
    const plate = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 1.3), new THREE.MeshBasicMaterial({ map: plateTex, toneMapped: false, transparent: true }));
    plate.position.set(C.x, T0.y - 2.4, C.z + T0.rimR * 0.6);
    plate.rotation.x = -0.2;
    tierGroup.add(plate);
    const lamp = new THREE.PointLight(0xffe0b0, 14, 10, 1.6);
    lamp.position.set(C.x + 0.5, T0.wallTopY + 2, C.z + 2);
    tierGroup.add(lamp);
  }
  // 接币板的补光
  {
    const p = boardToWorld(bc, 0, bc.height * 0.5);
    const lamp = new THREE.PointLight(0xc8d8ff, 18, 16, 1.4);
    lamp.position.set(p.x + 2.5, p.y, p.z + 4);
    root.add(lamp);
  }

  // ================= 取景 =================
  const framePoints = [];
  for (const [x, y] of [
    [-W - 1.2, -0.6],
    [-W - 1.2, bc.height + 4.2],
    [W + 0.6, bc.height + 3.2],
  ]) {
    const p = boardToWorld(bc, x, y);
    framePoints.push(new THREE.Vector3(p.x, p.y, p.z));
  }
  {
    const C = DL.center;
    framePoints.push(
      new THREE.Vector3(C.x + T0.rimR + 0.2, T0.wallTopY, C.z),
      new THREE.Vector3(C.x, T0.y - 2.8, C.z + T0.rimR),
      new THREE.Vector3(C.x + T0.rimR, DL.feed.points[0].y + 0.6, C.z),
      new THREE.Vector3(0, 20.6, -5.6), // 横跨机器的那段管道
    );
  }

  // ================= 指针 → 接币板上的位置 =================
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const plane = new THREE.Plane();
  const hit = new THREE.Vector3();
  const boardNormal = new THREE.Vector3(Math.sin(bc.yaw), 0, Math.cos(bc.yaw));
  const boardOrigin = new THREE.Vector3(bc.origin.x, bc.origin.y, bc.origin.z);
  plane.setFromNormalAndCoplanarPoint(boardNormal, boardOrigin);
  let lastPX = null;
  let lastPY = null;
  function updateAim() {
    const inp = ext.input;
    if (!inp || !inp.active) {
      ext.aim = null;
      return;
    }
    // 指针没动过就不更新（停在板上的指针一直有效，挪到别处才放手）
    if (inp.x === lastPX && inp.y === lastPY && ext.aim === null) return;
    lastPX = inp.x;
    lastPY = inp.y;
    ndc.set(inp.x, inp.y);
    ray.setFromCamera(ndc, view.camera);
    if (!ray.ray.intersectPlane(plane, hit)) {
      ext.aim = null;
      return;
    }
    hit.sub(boardOrigin);
    const lx = hit.x * Math.cos(bc.yaw) - hit.z * Math.sin(bc.yaw);
    const ly = hit.y;
    // 指针在板的范围附近（左右各放宽 2，上下整块板）才算在操控篮子
    if (lx > -W - 2 && lx < W + 2 && ly > -2.5 && ly < bc.height + 3) ext.aim = Math.max(-bc.basket.range, Math.min(bc.basket.range, lx));
    else ext.aim = null;
  }

  let time = 0;
  let signFlash = 0;
  let lastResultSerial = -1;

  return {
    framePoints,

    onEvent(e) {
      if (e.type === 'basket' && e.hole !== undefined) holeFlash[e.hole] = 1;
      else if (e.type === 'basket') {
        // 找最近的洞
        let k = 0;
        let bd = Infinity;
        ap.holes.forEach((h, i) => {
          const d = Math.abs(h.x - e.x);
          if (d < bd) {
            bd = d;
            k = i;
          }
        });
        holeFlash[k] = 1;
      } else if (e.type === 'result' && e.mode === 'super' && e.index >= 0) {
        discFlash[e.index] = 1.8;
      } else if (e.type === 'result' && e.seg && e.seg.rain) {
        signFlash = 1;
      }
    },

    update(dt, rules) {
      time += dt;
      updateAim();

      // 斜坡
      apronGroup.position.z = sim.pusherZ;
      for (let k = 0; k < holeMats.length; k++) {
        holeFlash[k] = Math.max(0, holeFlash[k] - dt * 1.5);
        const f = holeFlash[k];
        holeMats[k].color.setRGB(1, 0.55 + 0.45 * f, 0.12 + 0.88 * f).multiplyScalar(0.7 + 0.3 * Math.sin(time * 4 + k) ** 2 + 1.5 * f);
      }

      // 喷嘴
      nozzle.position.set(ext.nozzle.x, inl.y, inl.z);
      nozzleGlow.color.setRGB(1, 0.76, 0.23).multiplyScalar(0.7 + 1.6 * ext.nozzle.kick);

      // 篮子
      basketGroup.position.x = board.basketX;
      const manual = board.control.mode !== 'auto';
      signFlash = Math.max(0, signFlash - dt * 1.2);
      basketMat.color.set(manual ? 0x6cff9a : 0xffb020).multiplyScalar(1 + signFlash * 1.5);

      // 板上的硬币 / 球
      let nc = 0;
      let nb = 0;
      for (const it of board.items) {
        if (it.kind === 'coin') {
          if (nc >= MAX_BOARD_COINS) continue;
          tmpQ.setFromAxisAngle(AXIS_Z, it.angle).multiply(QX90);
          tmpM.compose(tmpP.set(it.x, it.y, 0), tmpQ, tmpS.set(1, 1, 1));
          boardCoins.setMatrixAt(nc++, tmpM);
        } else if (nb < 8) {
          tmpM.makeTranslation(it.x, it.y, 0);
          boardBalls.setMatrixAt(nb++, tmpM);
        }
      }
      boardCoins.count = nc;
      boardCoins.instanceMatrix.needsUpdate = true;
      boardBalls.count = nb;
      boardBalls.instanceMatrix.needsUpdate = true;

      // 计数牌
      const lot = rules && rules.wheel;
      if (lot && lot.lastCatch) {
        const open = board.rains.size;
        if (open > 0) {
          let caught = 0;
          let total = 0;
          let mega = false;
          let combo = 0;
          for (const r of board.rains.values()) {
            caught += r.caught;
            total += r.total;
            mega = mega || r.mega;
            combo = Math.max(combo, r.combo);
          }
          drawSign(mega ? '超级暴雨！' : combo > 0 ? `硬币雨 ${combo + 1} 连击！` : '硬币雨！', `${caught} / ${total}`, manual ? '← → 或鼠标移到板上操控篮子' : '篮子自动摆动中 · 鼠标移到板上接管', mega ? '#ffd34a' : combo > 0 ? '#ff7ad9' : '#7fe0ff');
        } else if (lot.lastCatch.serial !== lastResultSerial && lot.lastCatch.serial > 0) {
          const c = lot.lastCatch;
          drawSign('上一阵接到', `${c.n} 枚`, c.n <= (cfg.rain.pourMax || 0) ? '从喷嘴灌回台面' : '直接入账', '#ffd34a');
        } else if (lot.lastCatch.serial === 0) {
          drawSign('接币板', '等雨来', '硬币掉进推板斜坡上的洞 → 下雨', '#7fe0ff');
        }
      }

      // 滑道里飞回去的硬币：每接到一枚放一枚进去（太多就只放一部分）
      const ser = board.caughtSerial;
      if (ser > lastSerial) {
        const add = Math.min(ser - lastSerial, 8);
        for (let i = 0; i < add && ghosts.length < MAX_GHOSTS; i++) ghosts.push({ s: -i * 0.9, v: 9 + Math.random() * 2, spin: Math.random() * TAU });
        lastSerial = ser;
      }
      const path = ext.routes.coin;
      let ng = 0;
      for (let i = ghosts.length - 1; i >= 0; i--) {
        const gh = ghosts[i];
        gh.s += gh.v * dt;
        gh.spin += dt * 9;
        if (gh.s >= path.len) {
          ghosts.splice(i, 1);
          continue;
        }
        if (gh.s < 0) continue;
        const p = path.at(gh.s);
        tmpQ.setFromEuler(tmpE.set(gh.spin, 0, gh.spin * 0.7));
        tmpM.compose(tmpP.set(p.x, p.y, p.z), tmpQ, tmpS.set(1, 1, 1));
        ghostMesh.setMatrixAt(ng++, tmpM);
      }
      ghostMesh.count = ng;
      ghostMesh.instanceMatrix.needsUpdate = true;

      // 银球：管道里的 + 圆盘上的
      let ns = 0;
      const r0 = board.ballR;
      for (const b of ext.transfers) {
        if (ns >= MAX_SILVER) break;
        tmpQ.setFromAxisAngle(AXIS_X, b.spin);
        tmpM.compose(tmpP.set(b.x, b.y, b.z), tmpQ, tmpS.set(r0, r0, r0));
        silver.setMatrixAt(ns++, tmpM);
      }
      const rb = DL.ballR;
      for (const b of disc.balls) {
        if (ns >= MAX_SILVER) break;
        if (b.state === 'gone') continue;
        tmpQ.set(b.qx, b.qy, b.qz, b.qw);
        tmpM.compose(tmpP.set(b.x, b.y, b.z), tmpQ, tmpS.set(rb, rb, rb));
        silver.setMatrixAt(ns++, tmpM);
      }
      silver.count = ns;
      silver.instanceMatrix.needsUpdate = true;

      // 圆盘
      discMesh.rotation.y = disc.discs[0].angle;
      const sb = (rules && rules.superBlend) || 0;
      for (let k = 0; k < discRingMats.length; k++) {
        discFlash[k] = Math.max(0, discFlash[k] - dt);
        const f = discFlash[k];
        const blink = f > 0 ? 0.5 + 0.5 * Math.sin(time * 30) : 0;
        discRingMats[k].mat.color.copy(discRingMats[k].base).multiplyScalar(0.6 + 0.4 * sb + 2.5 * f * blink);
      }
    },
  };
}
