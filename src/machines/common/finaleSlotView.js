// 共用零件：终极大奖的三轴老虎机「金库大奖 VAULT JACKPOT」（纯画面，状态全读 rules.finale）。由 finaleView.js 创建。
// 和蓝色老虎机（显示器上的数字转轮）是两回事：这是一台实体的机柜，平时藏在画面外，终极大奖时登场。
//
// 机柜（局部坐标，正面朝 +z；整体按 cfg.slot 的 ry 转、scale 缩放）：紫色机身 + 金边、顶上的招牌、
// 三个横躺的转轴（圆柱，符号贴图一圈 strip.length 格）、四周一圈追逐的灯泡、右边的拉杆、顶上两盏听牌警示灯、
// 下面一块文字屏（听牌！/ 结果 / 倒出几枚）。
// 转轴的角度直接由 reel.pos 算：正面中线上显示的格子 = round(pos) mod n，和规则层反查结果用的是同一个式子。
// 登场 / 退场：从 cfg.slot.from（相对停点的偏移，默认从上方 14 处）滑到停点。
import * as THREE from 'three';
import { skinBodyMaterial } from './skin.js';

const CELL = 128;

function reelTexture(c) {
  const n = c.strip.length;
  const cv = document.createElement('canvas');
  cv.width = n * CELL;
  cv.height = 256;
  const g = cv.getContext('2d');
  const byId = Object.fromEntries(c.symbols.map((s) => [s.id, s]));
  for (let k = 0; k < n; k++) {
    const sym = byId[c.strip[k]] || { text: '?', color: '#fff' };
    const x0 = k * CELL;
    const grd = g.createLinearGradient(x0, 0, x0 + CELL, 0);
    grd.addColorStop(0, '#d9d2c4');
    grd.addColorStop(0.5, '#fffaf0');
    grd.addColorStop(1, '#d9d2c4');
    g.fillStyle = grd;
    g.fillRect(x0, 0, CELL, 256);
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(x0, 0, 2, 256);
    // 符号：画布的 +x = 转轴上「往上」，所以字转 90° 写
    g.save();
    g.translate(x0 + CELL / 2, 128);
    g.rotate(Math.PI / 2);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const big = sym.text.length <= 1;
    g.font = `900 ${big ? 104 : 62}px "PingFang SC","Microsoft YaHei","Arial Black",sans-serif`;
    g.lineWidth = 8;
    g.strokeStyle = '#2a0b3a';
    g.strokeText(sym.text, 0, 6);
    g.fillStyle = sym.color;
    g.fillText(sym.text, 0, 6);
    g.restore();
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function signTexture(name, en, skin = null) {
  const cv = document.createElement('canvas');
  cv.width = 1024;
  cv.height = 256;
  const g = cv.getContext('2d');
  const grd = g.createLinearGradient(0, 0, 0, 256);
  grd.addColorStop(0, skin ? skin.panel[0] : '#5a1a7a');
  grd.addColorStop(1, skin ? skin.panel[1] : '#1a0630');
  g.fillStyle = grd;
  g.fillRect(0, 0, 1024, 256);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '900 92px "Arial Black","PingFang SC",sans-serif';
  g.shadowColor = '#ffb400';
  g.shadowBlur = 30;
  const tg = g.createLinearGradient(0, 40, 0, 150);
  tg.addColorStop(0, '#fff6c8');
  tg.addColorStop(0.5, '#ffd04a');
  tg.addColorStop(1, '#ff9a1a');
  g.fillStyle = tg;
  g.fillText(en, 512, 100);
  g.shadowBlur = 0;
  g.font = '800 56px "PingFang SC","Microsoft YaHei",sans-serif';
  g.fillStyle = '#ffe9ff';
  g.fillText(name, 512, 196);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function infoScreen() {
  const cv = document.createElement('canvas');
  cv.width = 1024;
  cv.height = 160;
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  let last = null;
  return {
    tex,
    draw(text, color = '#ffd04a') {
      if (text === last) return;
      last = text;
      const g = cv.getContext('2d');
      g.fillStyle = '#08020f';
      g.fillRect(0, 0, 1024, 160);
      g.strokeStyle = '#ffd04a';
      g.lineWidth = 6;
      g.strokeRect(8, 8, 1008, 144);
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.font = '800 64px "PingFang SC","Microsoft YaHei",sans-serif';
      g.shadowColor = color;
      g.shadowBlur = 18;
      g.fillStyle = color;
      g.fillText(text, 512, 84, 960);
      tex.needsUpdate = true;
    },
  };
}

// skin（可选，finaleSkin 的返回值）：机身 / 招牌底色 / 顶上的染色灯跟着关卡主题换
export function buildFinaleSlot({ scene, cfg, rulesCfg, view, skin = null }) {
  const c = rulesCfg;
  const n = c.strip.length;
  const mats = view.mats;
  const root = new THREE.Group();
  // ry：朝向（绕 y）；tilt：往后仰的角度（度，俯视的关卡让机柜正面朝着镜头）
  root.rotation.set((-(cfg.tilt || 0) * Math.PI) / 180, cfg.ry || 0, 0, 'YXZ');
  root.scale.setScalar(cfg.scale ?? 1);
  root.visible = false;
  scene.add(root);
  const from = cfg.from || { x: 0, y: 14, z: 0 };
  const home = new THREE.Vector3(cfg.x, cfg.y, cfg.z);
  const away = home.clone().add(new THREE.Vector3(from.x, from.y, from.z));
  root.position.copy(away);

  const W = 4.4;
  const H = 3.4;
  const D = 1.8;
  const bodyMat = skinBodyMaterial(skin, { color: 0x40145e, roughness: 0.35, metalness: 0.65 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(W, H, D), bodyMat);
  body.castShadow = true;
  root.add(body);
  const F = D / 2; // 正面的 z
  // 金边
  const edge = (w, h, x, y) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.08), mats.gold);
    m.position.set(x, y, F + 0.02);
    root.add(m);
  };
  edge(W + 0.1, 0.1, 0, H / 2);
  edge(W + 0.1, 0.1, 0, -H / 2);
  edge(0.1, H, -W / 2, 0);
  edge(0.1, H, W / 2, 0);

  // 招牌
  const sign = new THREE.Mesh(new THREE.BoxGeometry(W + 0.3, 1.1, 0.5), [mats.gold, mats.gold, mats.gold, mats.gold, new THREE.MeshBasicMaterial({ map: signTexture(c.name, c.en, skin), toneMapped: false }), mats.gold]);
  sign.position.set(0, H / 2 + 0.6, 0.15);
  root.add(sign);

  // 转轴
  const reelTex = reelTexture(c);
  const reelMat = new THREE.MeshBasicMaterial({ map: reelTex, toneMapped: false });
  const RR = 0.86;
  const RY = 0.2;
  const RZ = F - 0.62; // 转轴埋在机身里，只露出正面一小段弧（大约一格半）
  const reelGeo = new THREE.CylinderGeometry(RR, RR, 1.0, 48, 1, true);
  reelGeo.rotateZ(Math.PI / 2); // 轴沿 x；正面「往上」= 贴图的 +u
  const reels = [-1.3, 0, 1.3].map((x) => {
    const m = new THREE.Mesh(reelGeo, reelMat);
    m.position.set(x, RY, RZ);
    root.add(m);
    // 窗框
    const hw = 0.56;
    const hh = 0.44;
    for (const [w, h, dx, dy] of [[1.2, 0.08, 0, hh], [1.2, 0.08, 0, -hh], [0.08, 2 * hh, -hw, 0], [0.08, 2 * hh, hw, 0]]) {
      const f = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.1), mats.gold);
      f.position.set(x + dx, RY + dy, F + 0.04);
      root.add(f);
    }
    return m;
  });
  // 中线两头的小三角
  const arrowMat = new THREE.MeshBasicMaterial({ color: 0xff3048, toneMapped: false });
  for (const s of [-1, 1]) {
    const sh = new THREE.Shape();
    sh.moveTo(0, 0.14);
    sh.lineTo(0, -0.14);
    sh.lineTo(-s * 0.2, 0);
    sh.closePath();
    const a = new THREE.Mesh(new THREE.ShapeGeometry(sh), arrowMat);
    a.position.set(s * 2.12, RY, F + 0.05);
    root.add(a);
  }

  // 文字屏
  const info = infoScreen();
  const infoMesh = new THREE.Mesh(new THREE.PlaneGeometry(3.9, 0.62), new THREE.MeshBasicMaterial({ map: info.tex, toneMapped: false }));
  infoMesh.position.set(0, -1.12, F + 0.02);
  root.add(infoMesh);

  // 四周的灯泡（两组交替）
  const bulbMats = [0, 1].map(() => new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
  {
    const pts = [];
    const nx = 13;
    const ny = 9;
    for (let i = 0; i <= nx; i++) {
      const x = -W / 2 + 0.15 + (i / nx) * (W - 0.3);
      pts.push([x, H / 2 - 0.16], [x, -H / 2 + 0.16]);
    }
    for (let i = 1; i < ny; i++) {
      const y = -H / 2 + 0.16 + (i / ny) * (H - 0.32);
      pts.push([-W / 2 + 0.16, y], [W / 2 - 0.16, y]);
    }
    const geo = new THREE.SphereGeometry(0.065, 10, 8);
    const groups = [[], []];
    pts.forEach((p, i) => groups[i % 2].push(p));
    const m4 = new THREE.Matrix4();
    groups.forEach((list, k) => {
      const inst = new THREE.InstancedMesh(geo, bulbMats[k], list.length);
      list.forEach((p, i) => inst.setMatrixAt(i, m4.makeTranslation(p[0], p[1], F + 0.06)));
      root.add(inst);
    });
  }

  // 拉杆
  const lever = new THREE.Group();
  lever.position.set(W / 2 + 0.12, 0.2, 0);
  root.add(lever);
  {
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.2, 18), mats.chrome);
    hub.rotation.z = Math.PI / 2;
    lever.add(hub);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.3, 10), mats.chrome);
    rod.position.set(0.12, 0.65, 0);
    lever.add(rod);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.17, 16, 12), new THREE.MeshPhysicalMaterial({ color: 0xff2040, roughness: 0.15, clearcoat: 1 }));
    knob.position.set(0.12, 1.32, 0);
    lever.add(knob);
  }

  // 顶上两盏听牌警示灯
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0x400008, toneMapped: false });
  for (const s of [-1, 1]) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 12, 0, Math.PI * 2, 0, Math.PI / 2), beaconMat);
    b.position.set(s * (W / 2 + 0.05), H / 2 + 1.15, 0.15);
    root.add(b);
  }

  // 照着机柜正面的灯
  const front = new THREE.PointLight(0xfff0d8, 30, 9, 1.4);
  front.position.set(0, 0.6, 3.2);
  root.add(front);
  const tint = new THREE.PointLight(skin ? skin.neon : 0xff60c0, 12, 7, 1.6);
  tint.position.set(0, H / 2 + 1.5, 1.5);
  root.add(tint);

  const TAU = Math.PI * 2;
  let show = 0; // 0 藏着 → 1 到位
  let leverT = 0;
  const symText = Object.fromEntries(c.symbols.map((s) => [s.id, s.text]));

  return {
    group: root,
    update(dt, time, fin) {
      const ph = fin ? fin.phase : '';
      const want = ph === 'intro' || ph === 'spin' || ph === 'result' || ph === 'pour' ? 1 : 0;
      // 登场慢一点、带一点回弹；退场快
      show += (want ? dt / 1.6 : -dt / 1.2);
      show = Math.max(0, Math.min(1, show));
      root.visible = show > 0.001;
      if (!root.visible) return;
      const u = want ? 1 - Math.pow(1 - show, 3) * (1 - 1.6 * show * (1 - show)) : show * show;
      root.position.lerpVectors(away, home, u);
      if (fin) {
        fin.reels.forEach((r, i) => {
          reels[i].rotation.x = (TAU * (r.pos + 0.5)) / n;
        });
      }
      // 灯泡：平时慢追逐，转的时候快，听牌时全亮闪
      const reach = fin && fin.reach && ph === 'spin';
      const rate = ph === 'spin' ? (reach ? 14 : 9) : ph === 'result' || ph === 'pour' ? 12 : 3;
      const phase = Math.floor(time * rate) % 2;
      bulbMats[0].color.setRGB(1, 0.85, 0.45).multiplyScalar(phase ? 1.3 : 0.25);
      bulbMats[1].color.setRGB(1, 0.85, 0.45).multiplyScalar(phase ? 0.25 : 1.3);
      const beat = reach ? 0.5 + 0.5 * Math.sin(time * 16) : 0;
      beaconMat.color.setRGB(0.25 + 1.2 * beat, 0.02, 0.05 + 0.1 * beat);
      tint.intensity = 10 + (reach ? 30 * beat : 0);
      front.intensity = 26 + (ph === 'result' ? 14 * (0.5 + 0.5 * Math.sin(time * 10)) : 0);
      // 拉杆：开转那一下往下拉
      if (ph === 'spin' && fin.phaseT < 0.05) leverT = 1;
      leverT = Math.max(0, leverT - dt * 2.2);
      lever.rotation.x = Math.sin(leverT * Math.PI) * 1.0;
      // 文字屏
      if (!fin || ph === 'intro') info.draw('金库大奖登场！');
      else if (ph === 'spin') info.draw(reach ? `听牌！${symText[fin.symbolAt(fin.reels[0].pos)] || ''} ${symText[fin.symbolAt(fin.reels[1].pos)] || ''} ？` : '★ 转 ★ 转 ★ 转 ★', reach ? '#ff5068' : '#ffd04a');
      else if (ph === 'result' && fin.outcome) info.draw(fin.outcome.label, '#fff2a0');
      else if (ph === 'pour' || ph === 'outro') info.draw(fin.pourN > 0 ? `开闸！倒出 ${fin.pourN} 枚 · 积分 ×${fin.mult}` : `金库空了 · 积分 ×${fin.mult}`, '#7dffb0');
    },
  };
}
