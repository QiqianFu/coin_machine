// 共用零件：旋转的飘台（终极大奖的任务进度，纯画面）。由 finaleView.js 创建，五关一样。
//
// 一块缓缓旋转、上下轻轻浮动的小圆台，台上三个球座：红球、蓝球（第四关是黑球，颜色读 ballSkin）、金球。
// 规则层的三盏灯（rules.finale.shownLamps）亮了哪盏，那个球座上就亮起对应颜色的球和一圈灯；没亮的球座是空的玻璃罩。
// 三盏全亮（rules.finale.celebrating）：飘台转快、跳一下、边上的灯带变彩虹、往外喷火花。
// 台子下面有一道往下的光柱（全息底座），台面边上一圈「金库大奖 JACKPOT」的跑马字。
import * as THREE from 'three';
import { skinBodyMaterial } from './skin.js';

const ORDER = ['red', 'blue', 'gold'];

function ringTextTexture(text, skin = null) {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 64;
  const g = c.getContext('2d');
  if (skin) {
    const grd = g.createLinearGradient(0, 0, 0, 64);
    grd.addColorStop(0, skin.panel[0]);
    grd.addColorStop(1, skin.panel[1]);
    g.fillStyle = grd;
  } else g.fillStyle = '#12061e';
  g.fillRect(0, 0, 1024, 64);
  g.font = '800 38px "PingFang SC","Microsoft YaHei",sans-serif';
  g.textBaseline = 'middle';
  g.fillStyle = skin ? skin.ink : '#ffd04a';
  const w = g.measureText(text).width + 40;
  for (let x = 10; x < 1024; x += w) g.fillText(text, x, 34);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

// skin（可选，finaleSkin 的返回值）：台身 / 跑马字 / 边圈的配色跟着关卡主题换
export function buildFloatDeck({ scene, cfg, colors, view, skin = null }) {
  const root = new THREE.Group();
  root.position.set(cfg.x, cfg.y, cfg.z);
  root.scale.setScalar(cfg.scale ?? 1);
  scene.add(root);
  const spin = new THREE.Group();
  root.add(spin);
  const mats = view.mats;

  // 台身：金属圆台 + 侧面跑马字 + 上下两圈灯带
  const R = 1.25;
  const plate = new THREE.Mesh(new THREE.CylinderGeometry(R, R * 0.86, 0.28, 48), skinBodyMaterial(skin, { color: 0x3a1c56, roughness: 0.35, metalness: 0.7 }));
  plate.castShadow = true;
  spin.add(plate);
  const bandTex = ringTextTexture('金库大奖 ★ VAULT JACKPOT ★', skin);
  const band = new THREE.Mesh(
    new THREE.CylinderGeometry(R + 0.012, R * 0.86 + 0.012, 0.2, 64, 1, true),
    new THREE.MeshBasicMaterial({ map: bandTex, toneMapped: false }),
  );
  spin.add(band);
  const rimMat = new THREE.MeshBasicMaterial({ color: skin ? skin.neon : 0xffc23a, toneMapped: false });
  const rimBase = skin ? new THREE.Color(skin.neon) : new THREE.Color().setRGB(1, 0.76, 0.23);
  const rimTop = new THREE.Mesh(new THREE.TorusGeometry(R, 0.045, 8, 64), rimMat);
  rimTop.rotation.x = Math.PI / 2;
  rimTop.position.y = 0.14;
  spin.add(rimTop);
  const rimBot = rimTop.clone();
  rimBot.position.y = -0.14;
  rimBot.scale.setScalar(0.86);
  spin.add(rimBot);
  // 中间的金色小尖塔
  const spire = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.6, 16), mats.gold);
  spire.position.y = 0.44;
  spin.add(spire);

  // 三个球座
  const seats = ORDER.map((color, i) => {
    const a = (i / 3) * Math.PI * 2;
    const x = Math.cos(a) * 0.78;
    const z = Math.sin(a) * 0.78;
    const seat = new THREE.Group();
    seat.position.set(x, 0.14, z);
    spin.add(seat);
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.22, 0.12, 24), mats.chrome);
    cup.position.y = 0.06;
    seat.add(cup);
    const col = new THREE.Color(colors[color]);
    const ringMat = new THREE.MeshBasicMaterial({ color: col.clone(), toneMapped: false });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.035, 8, 28), ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.13;
    seat.add(ring);
    const ballMat = new THREE.MeshPhysicalMaterial({ color: col.clone(), emissive: col.clone(), emissiveIntensity: 0.6, roughness: 0.15, metalness: color === 'gold' ? 0.7 : 0.1, clearcoat: 1 });
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.24, 24, 16), ballMat);
    ball.position.y = 0.36;
    seat.add(ball);
    // 没亮时罩着的空玻璃罩
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.27, 18, 12, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshPhysicalMaterial({ color: 0xcfe6ff, transparent: true, opacity: 0.25, roughness: 0.05, depthWrite: false }),
    );
    dome.position.y = 0.13;
    seat.add(dome);
    return { color, seat, ball, ballMat, ring, ringMat, dome, col, on: 0, pop: 0 };
  });

  // 底下的光柱（全息底座）：一个往下张开的半透明锥
  const beamMat = new THREE.MeshBasicMaterial({ color: 0xffc23a, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(R * 0.5, R * 0.95, 2.2, 32, 1, true), beamMat);
  beam.position.y = -1.3;
  beam.visible = cfg.beam !== false; // finale.deck.beam = false：不要底下那道光锥（容易和场景穿模、和主题不搭）
  root.add(beam);
  const light = new THREE.PointLight(0xffd080, 4, 5, 1.5);
  light.position.y = 1.2;
  root.add(light);

  const rainbow = new THREE.Color();
  let wasCeleb = false;
  let bounce = 0;
  let angle = 0;

  return {
    group: root,
    framePoints: [new THREE.Vector3(cfg.x - R, cfg.y + 0.8, cfg.z), new THREE.Vector3(cfg.x + R, cfg.y - 0.3, cfg.z)],
    update(dt, time, lamps, celebrating) {
      const sp = celebrating ? 4.5 : 0.45;
      angle += sp * dt;
      spin.rotation.y = angle;
      if (celebrating && !wasCeleb) {
        bounce = 1;
        view.burst(cfg.x, cfg.y + 0.5, cfg.z, 80, 0xffd060, 6);
      }
      wasCeleb = celebrating;
      bounce = Math.max(0, bounce - dt * 1.5);
      root.position.y = cfg.y + 0.08 * Math.sin(time * 1.6) + 0.5 * Math.sin(bounce * Math.PI) * bounce;
      for (const s of seats) {
        const want = lamps && lamps[s.color] ? 1 : 0;
        if (want && s.on < 0.5) s.pop = 1;
        s.on += (want - s.on) * Math.min(1, dt * 5);
        s.pop = Math.max(0, s.pop - dt * 2);
        const k = 0.25 + 0.75 * s.on;
        s.ball.scale.setScalar(Math.max(0.01, s.on) * (1 + 0.4 * s.pop));
        s.ball.visible = s.on > 0.02;
        s.ballMat.emissiveIntensity = 0.5 + 0.6 * s.on + (celebrating ? 0.5 * Math.sin(time * 12) : 0);
        s.ringMat.color.copy(s.col).multiplyScalar(k * (0.75 + 0.25 * Math.sin(time * 3 + s.seat.position.x)));
        s.dome.visible = s.on < 0.5;
      }
      if (celebrating) {
        rainbow.setHSL((time * 0.8) % 1, 1, 0.55);
        rimMat.color.copy(rainbow);
        light.intensity = 10;
        if (Math.random() < dt * 8) view.burst(cfg.x, cfg.y + 0.4, cfg.z, 6, rainbow.getHex(), 4);
      } else {
        rimMat.color.copy(rimBase).multiplyScalar(0.7 + 0.3 * Math.sin(time * 2.5));
        light.intensity = 3 + 2 * (lamps ? ORDER.filter((c) => lamps[c]).length : 0);
      }
      beamMat.opacity = 0.12 + 0.05 * Math.sin(time * 3) + (celebrating ? 0.15 : 0);
      bandTex.offset.x = (time * 0.05) % 1;
    },
  };
}
