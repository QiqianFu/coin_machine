// 共用零件：玻璃金库的画面（物理在 vault.js）。由 finaleView.js 创建，五关一样。
//
// 画的东西（几何全部读 vault.geo / riserPts / pourPts，和物理是同一份）：
//   玻璃柜（直壁部分）+ 金色边框 + 顶盖上的入口圈；柜底的底座（不透明，盖住漏斗、喉管和闸门），
//   底座朝镜头那一面是数字屏（「金库 VAULT」+ 柜里硬币的面值之和，数字变了才重画）；
//   底座后面两条腿一直伸到地面以下（悬空的东西要有支撑，NOTES 第 15 节）；
//   提升管（透明管子，硬币一枚一枚往上送）和出币管（透明管子，开闸时硬币哗哗往下滑）；
//   柜里 / 管里的硬币：和台面上的硬币同一套几何和材质（InstancedMesh）。
// face：屏幕朝哪个方位（绕 y 的角度，0 = 朝 +z）。默认跟着关卡的相机方位走（第四关是 90°，朝 +x）
import * as THREE from 'three';
import { finaleSkin, skinBodyMaterial } from './skin.js';

const MAX = 260;

// skin（可选，见 skin.js）：数字屏的底色 / 字色 / 灯泡色跟着关卡主题换
function displayTexture(skin = null) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  let last = null;
  const draw = (value, cap, hot) => {
    const key = `${value}/${cap}/${hot ? 1 : 0}`;
    if (key === last) return;
    last = key;
    const g = c.getContext('2d');
    const grd = g.createLinearGradient(0, 0, 0, 256);
    const pal = skin ? (hot ? skin.hot : skin.panel) : hot ? ['#4a2600', '#1e0a00'] : ['#1b0f2e', '#07040f'];
    grd.addColorStop(0, pal[0]);
    grd.addColorStop(1, pal[1]);
    g.fillStyle = grd;
    g.fillRect(0, 0, 512, 256);
    // 灯泡边
    const acc = skin ? skin.accent : '#ffcf4a';
    const ink = skin ? skin.ink : '#ffe9a8';
    g.fillStyle = acc;
    for (let i = 0; i < 24; i++) {
      const x = 12 + (i * 488) / 23;
      g.beginPath();
      g.arc(x, 12, 6, 0, 7);
      g.arc(x, 244, 6, 0, 7);
      g.fill();
    }
    g.strokeStyle = acc;
    g.lineWidth = 5;
    g.strokeRect(26, 28, 460, 200);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '800 40px "PingFang SC","Microsoft YaHei",sans-serif';
    g.fillStyle = ink;
    g.fillText('金库  VAULT', 256, 64);
    g.font = '900 118px "SF Pro Rounded","Arial Rounded MT Bold",sans-serif';
    g.shadowColor = '#ffb400';
    g.shadowBlur = 24;
    g.fillStyle = hot ? '#fff3c4' : '#ffd04a';
    g.fillText(String(value), 256, 152);
    g.shadowBlur = 0;
    g.font = '700 26px "PingFang SC",sans-serif';
    g.fillStyle = 'rgba(255,233,168,0.75)';
    g.fillText(value >= cap ? '满了！' : `枚 / ${cap}`, 256, 212);
    tex.needsUpdate = true;
  };
  return { tex, draw };
}

// 每关可以在 levelN.js 的 finale 段里关掉不想要的零件（用户嫌透明管子丑、和主题地形穿模）：
//   finale.lift.hidden = true   不画提升管、金箍，也不画管里的硬币（漏掉的币从看不见的地方进金库，只在柜顶入口掉进来时才看得见）
//   finale.pour.tube = false    不画出币管和出口的金环（管里的硬币照画：出币路径短、或者关卡自己画了滑槽时用）
//   finale.pour.hidden = true   出币管和管里的硬币都不画（出币路径藏在山体 / 建筑里面时用）
//   finale.vault.legs = false   不画底座后面伸到地下的两条腿（金库坐在山上时用）
//   finale.skin                 机身配色 / 花纹 / 霓虹色 / 数字屏配色跟着关卡主题换（见 skin.js）
export function buildVaultView({ scene, vault, view, face = 0, fin = {} }) {
  const skin = finaleSkin(fin);
  const liftHidden = !!(fin.lift && fin.lift.hidden);
  const pourHidden = !!(fin.pour && fin.pour.hidden);
  const pourTubeOn = !pourHidden && !(fin.pour && fin.pour.tube === false);
  const legsOn = !(fin.vault && fin.vault.legs === false);
  const g = vault.geo;
  const t = g.wallT;
  const group = new THREE.Group();
  scene.add(group);
  const mats = view.mats;
  const glass = new THREE.MeshPhysicalMaterial({ color: 0xd8ecff, transparent: true, opacity: 0.14, roughness: 0.04, metalness: 0, depthWrite: false, side: THREE.DoubleSide });
  const tubeGlass = new THREE.MeshPhysicalMaterial({ color: 0xcfe8ff, transparent: true, opacity: 0.2, roughness: 0.05, metalness: 0, depthWrite: false, side: THREE.DoubleSide });
  const gold = mats.gold;
  const body = skinBodyMaterial(skin, { color: 0x2a1238, roughness: 0.45, metalness: 0.6 });
  const neon = new THREE.MeshBasicMaterial({ color: skin ? skin.neon : 0xffc23a, toneMapped: false });
  const neonBase = skin ? new THREE.Color(skin.neon) : new THREE.Color().setRGB(1, 0.76, 0.23);
  const add = (geo, mat, x, y, z, o) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    if (o) o(m);
    group.add(m);
    return m;
  };

  // ---- 玻璃柜（直壁部分）----
  const W = g.w + 2 * t;
  const D = g.d + 2 * t;
  const y0 = g.funnelTop;
  const y1 = g.top + 0.05;
  const box = add(new THREE.BoxGeometry(W, y1 - y0, D), glass, g.x, (y0 + y1) / 2, g.z);
  box.renderOrder = 6;
  // 金色边框：四根立柱 + 上下两圈
  const e = 0.07;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(new THREE.BoxGeometry(e, y1 - y0, e), gold, g.x + (sx * W) / 2, (y0 + y1) / 2, g.z + (sz * D) / 2);
  for (const y of [y0, y1]) {
    for (const sz of [-1, 1]) add(new THREE.BoxGeometry(W + e, e, e), gold, g.x, y, g.z + (sz * D) / 2);
    for (const sx of [-1, 1]) add(new THREE.BoxGeometry(e, e, D + e), gold, g.x + (sx * W) / 2, y, g.z);
  }
  // 顶盖上提升管的入口（物理上是顶盖开的方口）：一圈金箍
  if (g.lidHole && !liftHidden) {
    const ring = add(new THREE.TorusGeometry(g.lidHole.r * 0.9, 0.05, 8, 28), gold, g.lidHole.x, y1 + 0.02, g.lidHole.z);
    ring.rotation.x = Math.PI / 2;
  }
  // 顶上一圈霓虹
  for (const sz of [-1, 1]) add(new THREE.BoxGeometry(W, 0.04, 0.04), neon, g.x, y1 + 0.06, g.z + (sz * (D / 2 + 0.02)));

  // ---- 底座：盖住漏斗、喉管和闸门，朝镜头那面是数字屏 ----
  const by0 = g.gateY - 0.45;
  const by1 = y0 + 0.02;
  const baseW = W + 0.16;
  const baseD = D + 0.16;
  const disp = displayTexture(skin);
  const screen = new THREE.MeshBasicMaterial({ map: disp.tex, toneMapped: false });
  const base = add(new THREE.BoxGeometry(baseW, by1 - by0, baseD), body, g.x, (by0 + by1) / 2, g.z, (m) => {
    m.castShadow = true;
  });
  // 屏幕：贴在底座朝 face 方向的那一面外面
  const fx = Math.sin(face);
  const fz = Math.cos(face);
  const half = Math.abs(fx) > 0.5 ? baseW / 2 : baseD / 2;
  const scrW = (Math.abs(fx) > 0.5 ? baseD : baseW) - 0.16;
  const scrH = Math.min(by1 - by0 - 0.12, scrW * 0.5);
  add(new THREE.PlaneGeometry(scrW, scrH), screen, g.x + fx * (half + 0.012), (by0 + by1) / 2, g.z + fz * (half + 0.012), (m) => {
    m.rotation.y = face;
  });
  void base;
  // 底座下沿一圈金边
  add(new THREE.BoxGeometry(baseW + 0.06, 0.08, baseD + 0.06), gold, g.x, by0, g.z);
  add(new THREE.BoxGeometry(baseW + 0.06, 0.08, baseD + 0.06), gold, g.x, by1, g.z);
  // 两条腿：底座后面两个角一直伸到地面以下。「后面」= 离屏幕远的那一侧
  const legY0 = -6;
  for (const s of legsOn ? [-1, 1] : []) {
    const lx = Math.abs(fx) > 0.5 ? g.x - fx * (baseW / 2 - 0.14) : g.x + s * (baseW / 2 - 0.14);
    const lz = Math.abs(fx) > 0.5 ? g.z + s * (baseD / 2 - 0.14) : g.z - fz * (baseD / 2 - 0.14);
    add(new THREE.CylinderGeometry(0.09, 0.11, by0 - legY0, 12), mats.chrome, lx, (by0 + legY0) / 2, lz);
  }

  // ---- 管子 ----
  const tube = (pts, r, minY) => {
    const list = pts.filter((p) => p.y >= minY).map((p) => new THREE.Vector3(p.x, p.y, p.z));
    if (list.length < 2) return null;
    const curve = new THREE.CatmullRomCurve3(list, false, 'centripetal');
    const m = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(24, list.length * 3), r, 14, false), tubeGlass);
    m.renderOrder = 6;
    group.add(m);
    // 两根金色导轨贴着管子下沿（硬币是「摆」的，导轨只是让管子看起来有东西托着）
    return m;
  };
  const liftTube = liftHidden ? null : tube(vault.riserPts, 0.5, -6);
  const pourPts = [{ x: g.x, y: by0, z: g.z }, ...vault.pourPts.slice(1)];
  const pourTube = pourTubeOn ? tube(pourPts, 0.5, -6) : null;
  // 出币口的金色喇叭口
  if (pourTubeOn) {
    const P = vault.pourPts;
    const a = P[P.length - 2];
    const b = P[P.length - 1];
    const dir = new THREE.Vector3(b.x - a.x, b.y - a.y, b.z - a.z).normalize();
    const ring = add(new THREE.TorusGeometry(0.52, 0.06, 10, 28), gold, b.x, b.y, b.z);
    ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
  }
  // 提升管每隔一段一个金箍
  if (!liftHidden) {
    const pts = vault.riserPts;
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(p.x, p.y, p.z)));
    const L = curve.getLength();
    for (let s = 1.4; s < L - 0.5; s += 2.6) {
      const u = s / L;
      const p = curve.getPointAt(u);
      if (p.y < -3.5) continue;
      const tg = curve.getTangentAt(u);
      const ring = add(new THREE.TorusGeometry(0.52, 0.03, 8, 24), gold, p.x, p.y, p.z);
      ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), tg);
    }
  }

  // ---- 硬币 ----
  const coins = new THREE.InstancedMesh(view.coinMesh.geometry, view.coinMesh.material, MAX);
  coins.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  coins.castShadow = true;
  coins.receiveShadow = true;
  coins.frustumCulled = false;
  coins.count = 0;
  group.add(coins);

  // 柜子里的暖光：开闸时变亮
  const lamp = new THREE.PointLight(0xffc870, 6, 6, 1.6);
  lamp.position.set(g.x + fx * 1.2, (y0 + y1) / 2 + 0.3, g.z + fz * 1.2);
  group.add(lamp);

  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const q2 = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const Y = new THREE.Vector3(0, 1, 0);
  const ax = new THREE.Vector3();
  let flash = 0;

  // 管里的乘客：立着，硬币的轴水平、和前进方向垂直，绕轴滚动
  const putRider = (r, i) => {
    ax.set(r.tz || 0, 0, -(r.tx || 0));
    if (ax.lengthSq() < 1e-4) ax.set(Math.cos(face), 0, -Math.sin(face)); // 竖直走的：轴朝屏幕的左右
    ax.normalize();
    q.setFromUnitVectors(Y, ax);
    q2.setFromAxisAngle(Y, r.spin || 0);
    q.multiply(q2);
    m4.compose(p.set(r.x, r.y, r.z), q, one);
    coins.setMatrixAt(i, m4);
  };

  return {
    group,
    focus: [group],
    framePoints: [
      new THREE.Vector3(g.x - W / 2, y1 + 0.3, g.z),
      new THREE.Vector3(g.x + W / 2, y1 + 0.3, g.z),
      new THREE.Vector3(g.x - W / 2, by0, g.z),
      new THREE.Vector3(g.x + W / 2, by0, g.z),
      ...(liftHidden ? [] : vault.riserPts.filter((p) => p.y > -2.5).map((p) => new THREE.Vector3(p.x, p.y + 0.5, p.z))),
    ],
    kick() {
      flash = 1;
    },
    update(dt, time, hot) {
      let n = 0;
      for (const c of vault.coins) {
        if (n >= MAX) break;
        const tr = c.body.translation();
        const ro = c.body.rotation();
        m4.compose(p.set(tr.x, tr.y, tr.z), q.set(ro.x, ro.y, ro.z, ro.w), one);
        coins.setMatrixAt(n++, m4);
      }
      if (!liftHidden) for (const r of vault.lift) if (n < MAX && r.y > -4) putRider(r, n++);
      if (!pourHidden) for (const r of vault.pour) if (n < MAX) putRider(r, n++);
      coins.count = n;
      coins.instanceMatrix.needsUpdate = true;
      disp.draw(vault.value, vault.c.capacity, hot || vault.gateOpen > 0);
      flash = Math.max(0, flash - dt * 2);
      const pulse = 0.5 + 0.5 * Math.sin(time * (hot ? 9 : 2.2));
      lamp.intensity = 4 + (hot ? 10 * pulse : 2 * pulse) + 14 * flash;
      neon.color.copy(neonBase).multiplyScalar(0.6 + 0.4 * pulse + flash);
      void liftTube;
      void pourTube;
    },
  };
}
