// 截图模式（只在开发时用）：给主菜单生成每关的预览图 src/menu/previews/levelN.webp。
// main.js 在地址带 ?capture=… 时才动态 import 这个文件，正常进关完全不加载它。
//
//   ?level=N&capture=view   摆好机位、跑几秒，停在那里给人看（不存图），调机位用
//   ?level=N&capture=1      同上，然后把画面导出成 webp，POST 给开发服务器的 /__capture（vite.config.js 里的中间件）写进仓库
//   ?level=1&capture=all    存完这一关自动跳到下一关，一直到最后一关
// 机位在 src/menu/shots.js。结果也写在 window.__capture 里（{ level, bytes, saved, error }），方便在控制台 / 自动化里读。
import * as THREE from 'three';
import { CAPTURE_SHOTS } from './menu/shots.js';

const OUT_W = 960; // 导出的尺寸（16:10）。卡片缩略图和模糊背景共用这一张
const OUT_H = 600;
const SUPER = 2; // 先按 2 倍分辨率画，再缩小导出（相当于超采样抗锯齿）
const QUALITY = 0.8; // webp 质量

const tick = () => new Promise((r) => setTimeout(r, 0));

function status(text) {
  let el = document.getElementById('capture-status');
  if (!el) {
    el = document.createElement('div');
    el.id = 'capture-status';
    document.body.appendChild(el);
  }
  el.textContent = text;
}

export async function runCapture(game, mode, levelIds = []) {
  const { view, cfg } = game;
  const shot = CAPTURE_SHOTS[cfg.id] || {};
  window.__capture = { level: cfg.id, done: false };
  document.body.classList.add('capture'); // style.css：除了画布和状态条，界面全部藏掉
  status(`截图模式 · 第 ${cfg.id} 关 · 准备中…`);

  // 画布固定成导出尺寸（CSS 像素），渲染按 SUPER 倍
  const canvas = view.canvas;
  canvas.style.width = `${OUT_W}px`;
  canvas.style.height = `${OUT_H}px`;
  view.renderer.setPixelRatio(SUPER);
  view.resize();

  // 机位：先按关卡默认的方位 / 俯角把整台机器框进画面，再拉近 / 平移
  view.yaw += THREE.MathUtils.degToRad(shot.yaw || 0);
  if (shot.pitch !== undefined) view.pitch = shot.pitch;
  const ctl = view.controls;
  ctl.minAzimuthAngle = -Infinity;
  ctl.maxAzimuthAngle = Infinity;
  ctl.minPolarAngle = 0;
  ctl.maxPolarAngle = Math.PI;
  view.frame({});
  ctl.minDistance = 0;
  ctl.maxDistance = Infinity;
  const cam = view.camera;
  const zoom = shot.zoom || 1;
  cam.position.sub(ctl.target).multiplyScalar(1 / zoom).add(ctl.target);
  if (shot.shift) {
    const d = new THREE.Vector3(...shot.shift);
    cam.position.add(d);
    ctl.target.add(d);
  }
  ctl.update();

  // 跑几秒：物理、机关动画、灯都走起来，顺手投几枚币
  const frames = shot.frames ?? 240;
  const drops = shot.drops ?? 6;
  const every = drops > 0 ? Math.max(1, Math.floor(frames / (drops + 1))) : Infinity;
  for (let i = 0; i < frames; i++) {
    if (i > 0 && i % every === 0) game.tryDrop();
    game.frame(1 / 60);
    if (i % 20 === 0) {
      status(`截图模式 · 第 ${cfg.id} 关 · 跑画面 ${Math.round((i / frames) * 100)}%`);
      await tick();
    }
  }

  // 再画一帧，紧接着（同一个任务里，缓冲区还没被清掉）缩小拷到 2D 画布上
  game.frame(1 / 60);
  const out = document.createElement('canvas');
  out.width = OUT_W;
  out.height = OUT_H;
  const ctx = out.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  // 画布是透明的（游戏里透出去的是 body 的 CSS 背景），先铺一层和 style.css 里 body 差不多的底色
  const bg = ctx.createRadialGradient(OUT_W / 2, OUT_H * 0.4, 0, OUT_W / 2, OUT_H * 0.4, OUT_W * 0.6);
  bg.addColorStop(0, '#2c1d6a');
  bg.addColorStop(1, '#07060f');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, OUT_W, OUT_H);
  ctx.drawImage(canvas, 0, 0, OUT_W, OUT_H);
  const blob = await new Promise((r) => out.toBlob(r, 'image/webp', QUALITY));
  window.__capture.bytes = blob ? blob.size : 0;

  if (mode === 'view' || !blob) {
    window.__capture.done = true;
    status(`截图模式 · 第 ${cfg.id} 关 · 只看不存（${Math.round((blob ? blob.size : 0) / 1024)} KB）`);
    return;
  }
  try {
    const res = await fetch(`/__capture?level=${cfg.id}`, { method: 'POST', headers: { 'Content-Type': 'image/webp' }, body: blob });
    if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
    window.__capture.saved = (await res.json()).file;
    status(`截图模式 · 第 ${cfg.id} 关 · 已保存 ${window.__capture.saved}（${Math.round(blob.size / 1024)} KB）`);
  } catch (err) {
    window.__capture.error = String(err && err.message ? err.message : err);
    status(`截图模式 · 第 ${cfg.id} 关 · 保存失败：${window.__capture.error}（要用 npx vite 开发服务器打开）`);
    console.error('[截图] 保存失败', err);
  }
  window.__capture.done = true;

  // capture=all：接着截下一关
  if (mode === 'all' && !window.__capture.error) {
    const next = levelIds.find((id) => id > cfg.id);
    if (next) {
      const url = new URL(location.href);
      url.searchParams.set('level', String(next));
      setTimeout(() => (location.href = url.toString()), 300);
    } else {
      status(`截图模式 · 全部 ${levelIds.length} 关都存好了`);
    }
  }
}
