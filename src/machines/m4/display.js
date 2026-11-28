// 第四关自己的显示屏：轮盘远侧那座控制台的斜面上、正对着镜头的一块横屏。
//
// 为什么不用核心的显示器（screen.js）：那块屏是按钉板排版的（竖屏，贴在推币机的背板上），这一关没有钉板，
// 背板又是侧对镜头的，红色狂热 / 老虎机的画面玩家根本看不见。所以这里按同样的规则状态另画一块：
//   平时      奖励说明（红格数字 = 硬币、黑格数字 = 积分、绿 0 进超级轮盘）；超级阶段换成金色的超级说明
//   red       红色狂热：一排连射灯（射一枚灭一盏）+ 这一轮累计发了多少（这一关是硬币，带单位）
//   blue      黑色老虎机：三个转轮，和加成积分（这一关的 'blue' 是黑球，所以叫黑色老虎机）
// 共用：结果横幅（规则层每换一条 notice 重画一次）、「出币 ×N」计数牌、切换节目时的闪光。
//
// 只读 rules 的状态（mode / phase / wheel.superBlend / notice / fever / slot / payoutPending），不参与规则。
// 性能上和核心那块屏一样：底图只画一次，转轮滚动靠改贴图 offset，数字用贴图集的贴片拼；
// 唯一会重画的是横幅，而且只在换内容时画一次。全部是不受光照的自发光材质。
//
// 用法：const d = new Display({ wheelCfg, width }); parent.add(d.group); 每帧 d.update(dt, rules)
// group 的局部坐标：原点在屏幕中心，+x 右，+y 上，+z 朝外（朝着观众）。
import * as THREE from 'three';
import { DIGIT_GLYPHS, bandTexture } from '../../textures.js';
import { SCREEN_W, SCREEN_H, idleScreenTexture, superScreenTexture, feverScreenTexture, slotScreenTexture, reelStripTexture, makeBanner, plankPlateTexture, inkDigitAtlasTexture } from './textures.js';

const LAYER = 0.012; // 相邻两层在 z 上的间隔
const ORDER = 2; // 整块屏的 renderOrder 基数（在亚克力墙之前画）
const basic = (o) => new THREE.MeshBasicMaterial({ toneMapped: false, ...o });
const overlay = (o) => basic({ transparent: true, depthWrite: false, ...o });
const additive = (o) => overlay({ blending: THREE.AdditiveBlending, ...o });
const backOut = (u) => 1 + 2.7 * Math.pow(u - 1, 3) + 1.7 * Math.pow(u - 1, 2);
const TINT = { wheel: new THREE.Color(0x35e6ff), super: new THREE.Color(0xffc23a), red: new THREE.Color(0xff4a4a), blue: new THREE.Color(0xdfe6ff) };

// 一行数字：用数字贴图集的贴片拼，set() 只改 UV 和位置
class Digits {
  constructor(atlas, slots, h, order) {
    this.atlas = atlas;
    this.group = new THREE.Group();
    this.w = h * atlas.aspect * 0.8;
    this.material = overlay({ map: atlas.texture });
    this.cells = [];
    for (let i = 0; i < slots; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(h * atlas.aspect, h), this.material);
      m.renderOrder = order;
      m.visible = false;
      this.group.add(m);
      this.cells.push(m);
    }
    this.text = null;
  }

  set(text) {
    text = String(text);
    if (text === this.text) return;
    this.text = text;
    const n = Math.min(text.length, this.cells.length);
    this.cells.forEach((m, i) => {
      m.visible = i < n;
      if (i >= n) return;
      const g = Math.max(0, DIGIT_GLYPHS.indexOf(text[i]));
      const uv = m.geometry.attributes.uv; // 平面的四个顶点：左上、右上、左下、右下
      const u0 = g / this.atlas.count;
      const u1 = (g + 1) / this.atlas.count;
      uv.setX(0, u0);
      uv.setX(1, u1);
      uv.setX(2, u0);
      uv.setX(3, u1);
      uv.needsUpdate = true;
      m.position.x = (i - (n - 1) / 2) * this.w;
    });
  }
}

export class Display {
  constructor({ wheelCfg, width = 6.6 }) {
    const cfg = (this.cfg = wheelCfg);
    const W = (this.w = width);
    const H = (this.h = (width * SCREEN_H) / SCREEN_W);
    this.group = new THREE.Group();
    this.time = 0;
    this.tint = new THREE.Color();
    this._c = new THREE.Color();
    const plane = new THREE.PlaneGeometry(W, H);
    // 贴图坐标（0 ~ 1，y 从上往下）→ 屏幕局部坐标
    const X = (u) => (u - 0.5) * W;
    const Y = (v) => (0.5 - v) * H;
    const put = (parent, obj, x, y, layer) => {
      obj.position.set(x, y, LAYER * layer);
      obj.traverse((o) => {
        if (o.isMesh && !o.userData.keepOrder) o.renderOrder = ORDER + layer * 0.1;
      });
      parent.add(obj);
      return obj;
    };

    this.scenes = { wheel: new THREE.Group(), red: new THREE.Group(), blue: new THREE.Group() };
    for (const g of Object.values(this.scenes)) this.group.add(g);
    this.scenes.red.visible = false;
    this.scenes.blue.visible = false;
    this.shown = 'wheel';
    const atlas = inkDigitAtlasTexture(DIGIT_GLYPHS); // 墨水衬线字（和羊皮纸的画风一致）

    // ---- 平时 / 超级 ----
    this.idleMat = basic({ map: idleScreenTexture(cfg) });
    put(this.scenes.wheel, new THREE.Mesh(plane, this.idleMat), 0, 0, 0);
    this.superMat = overlay({ map: superScreenTexture(cfg), opacity: 0 });
    this.superMesh = put(this.scenes.wheel, new THREE.Mesh(plane, this.superMat), 0, 0, 1);
    this.superMesh.visible = false;

    // ---- 红色狂热 ----
    {
      const S = this.scenes.red;
      this.feverMat = basic({ map: feverScreenTexture(cfg.red) });
      put(S, new THREE.Mesh(plane, this.feverMat), 0, 0, 0);
      const n = cfg.red.shots;
      const span = Math.min(W * 0.8, n * 0.5);
      const r = Math.min(0.2, (span / n) * 0.36);
      this.lamps = new THREE.InstancedMesh(new THREE.CircleGeometry(r, 16), basic({ color: 0xffffff }), n);
      this.lamps.frustumCulled = false;
      const m4 = new THREE.Matrix4();
      for (let i = 0; i < n; i++) {
        this.lamps.setMatrixAt(i, m4.makeTranslation((n === 1 ? 0 : i / (n - 1) - 0.5) * span, 0, 0));
        this.lamps.setColorAt(i, this._c.setRGB(0.62, 0.5, 0.36));
      }
      put(S, this.lamps, 0, Y(0.47), 2);
      this.lampsLit = -1;
      this.lampsPhase = -1;
      this.feverDigits = new Digits(atlas, 6, H * 0.24, 0);
      this.feverDigits.material.color.set(0x8a160e); // 暗红的墨水
      put(S, this.feverDigits.group, 0, Y(0.69), 3);
      this.feverKick = 0;
      this.lastHits = 0;
    }

    // ---- 黑色老虎机 ----
    {
      const S = this.scenes.blue;
      const win = { x0: 0.15, x1: 0.85, y0: 0.22, y1: 0.78 }; // 上下给羊皮纸上的标题和「三连」留出地方
      this.slotMat = basic({ map: slotScreenTexture(cfg.blue, win) });
      put(S, new THREE.Mesh(plane, this.slotMat), 0, 0, 0);
      const strip = cfg.blue.reel;
      const reels = 3;
      const winW = (win.x1 - win.x0) * W;
      const winH = (win.y1 - win.y0) * H;
      const rw = winW / reels;
      const cellH = rw / (200 / 128); // 转轮带贴图每格 200 × 128
      const cy = Y((win.y0 + win.y1) / 2);
      this.reelRepeat = winH / cellH / strip.length; // 窗口里能看到的格数占整条带子的比例
      this.reelTex = [];
      this.reelMat = [];
      const reelGeo = new THREE.PlaneGeometry(rw - 0.05, winH);
      for (let i = 0; i < reels; i++) {
        const tex = reelStripTexture(strip);
        tex.repeat.set(1, this.reelRepeat);
        this.reelTex.push(tex);
        const mat = basic({ map: tex });
        this.reelMat.push(mat);
        put(S, new THREE.Mesh(reelGeo, mat), X(win.x0) + rw * (i + 0.5), cy, 2);
      }
      // 中线上的光带：停下出结果时闪
      this.lineMat = additive({ map: bandTexture(), color: 0xffe27a, opacity: 0.12 });
      put(S, new THREE.Mesh(new THREE.PlaneGeometry(winW, cellH), this.lineMat), 0, cy, 3);
      this.lineFlash = 0;
      this.lastSlotSerial = 0;
      this.slotTriple = false;
    }

    // ---- 共用：结果横幅（压在屏幕底边：不挡老虎机中线上的那一排数字）----
    this.banner = makeBanner();
    const bw = W * 0.92;
    const bh = bw / this.banner.aspect;
    this.bannerMesh = put(this.group, new THREE.Mesh(new THREE.PlaneGeometry(bw, bh), overlay({ map: this.banner.texture, opacity: 0 })), 0, Y(0.845), 6);
    this.bannerMesh.visible = false;
    this.bannerT = -1;
    this.bannerDur = 0;
    this.lastNotice = 0;

    // ---- 共用：「出币 ×N」计数牌（和横幅同一个位置，横幅不在的时候显示）----
    {
      const pt = plankPlateTexture(); // 烙字的小木牌
      const g = new THREE.Group();
      const pw = W * 0.5;
      const ph = pw / pt.aspect;
      this.plateMat = overlay({ map: pt.texture, opacity: 0 });
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(pw, ph), this.plateMat);
      g.add(plate);
      this.plateDigits = new Digits(atlas, 4, ph * 0.66, 0);
      this.plateDigits.group.position.set((pt.digitsX - 0.5) * pw, -ph * 0.02, LAYER * 0.5);
      this.plateDigits.material.color.set(0xf0d8a8);
      g.add(this.plateDigits.group);
      this.plate = put(this.group, g, 0, Y(0.88), 5);
      this.plateDigits.cells.forEach((m) => (m.renderOrder += 0.05));
      this.plate.visible = false;
      this.plateA = 0;
      this.plateKick = 0;
      this.lastPending = 0;
    }

    // ---- 共用：切换节目时的闪光 ----
    this.flashMat = additive({ color: 0xffffff, opacity: 0 });
    this.flashMesh = put(this.group, new THREE.Mesh(plane, this.flashMat), 0, 0, 9);
    this.flashMesh.visible = false;
    this.flash = 0;
  }

  update(dt, rules) {
    this.time += dt;
    const t = this.time;
    const mode = rules.mode; // 'wheel' | 'red' | 'blue'
    const sb = rules.wheel.superBlend || 0;

    // 切换节目：换一组网格，闪一下
    if (mode !== this.shown) {
      this.scenes[this.shown].visible = false;
      this.scenes[mode].visible = true;
      this.shown = mode;
      this.flash = 1;
      this.flashMat.color.copy(TINT[mode] || TINT.wheel);
    }
    if (mode === 'wheel') {
      this.tint.copy(TINT.wheel).lerp(TINT.super, sb);
      this.idleMat.color.setScalar(0.9); // 羊皮纸：不呼吸，只比纯白暗一点（不受光照的材质，太亮会发白）
      this.superMesh.visible = sb > 0.01;
      this.superMat.opacity = sb;
      this.superMat.color.setScalar(0.9 + 0.1 * Math.sin(t * 7));
    } else if (mode === 'red') {
      this.tint.copy(TINT.red);
      this._updateFever(dt, rules);
    } else {
      this.tint.copy(TINT.blue);
      this._updateSlot(dt, rules);
    }

    // 横幅：规则层换了一条 notice 就重画一次
    const notice = rules.notice;
    if (notice.serial !== this.lastNotice) {
      this.lastNotice = notice.serial;
      this.banner.draw(notice.text, notice.style);
      this.bannerT = 0;
      this.bannerDur = notice.dur;
    }
    if (this.bannerT >= 0) {
      this.bannerT += dt;
      const bt = this.bannerT;
      const fade = 0.3;
      if (bt > this.bannerDur + fade) {
        this.bannerT = -1;
        this.bannerMesh.visible = false;
      } else {
        const u = Math.min(1, bt / 0.25);
        const s = 0.5 + 0.5 * backOut(u);
        this.bannerMesh.visible = true;
        this.bannerMesh.scale.set(s, s, 1);
        this.bannerMesh.material.opacity = bt > this.bannerDur ? 1 - (bt - this.bannerDur) / fade : u;
      }
    }

    // 「出币 ×N」
    const pending = rules.payoutPending;
    const pour = Math.min(1, pending / 30);
    if (pending !== this.lastPending) {
      if (pending - this.lastPending >= this.cfg.payout.bigFrom) {
        this.flash = 1;
        this.flashMat.color.copy(TINT.super);
      }
      if (pending > 0) this.plateDigits.set(`×${pending}`);
      this.plateKick = 1;
      this.lastPending = pending;
    }
    const plateOn = pending > 0 && this.bannerT < 0;
    this.plateA += ((plateOn ? 1 : 0) - this.plateA) * Math.min(1, dt * 12);
    this.plate.visible = this.plateA > 0.02;
    if (this.plate.visible) {
      this.plateKick = Math.max(0, this.plateKick - dt * 8);
      this.plateMat.opacity = this.plateA;
      this.plateMat.color.setScalar(0.85 + 0.15 * pour * Math.sin(t * 14));
      this.plateDigits.material.opacity = this.plateA;
      this.plateDigits.group.scale.setScalar(1 + 0.18 * this.plateKick);
    }

    // 闪光
    this.flash = Math.max(0, this.flash - dt * 2.5);
    this.flashMesh.visible = this.flash > 0.01;
    this.flashMat.opacity = this.flash * 0.55;
  }

  _updateFever(dt, rules) {
    const t = this.time;
    const f = rules.fever;
    const run = rules.phase === 'run';
    this.feverMat.color.setScalar(0.84 + 0.06 * Math.sin(t * 5));
    if (f.hits !== this.lastHits) {
      if (f.hits > this.lastHits) {
        this.feverKick = 1;
        this.flash = Math.max(this.flash, 0.5);
        this.flashMat.color.copy(TINT.red);
      }
      this.lastHits = f.hits;
    }
    // 连射灯：还没射的亮着（最前面一盏闪），射掉的暗下去。只在数量或闪烁相位变了的时候改颜色
    const lit = rules.phase === 'intro' ? f.shots : f.shotsLeft;
    const blink = Math.floor(t * 6) % 2;
    if (lit !== this.lampsLit || blink !== this.lampsPhase) {
      this.lampsLit = lit;
      this.lampsPhase = blink;
      const n = Math.min(f.shots, this.lamps.count);
      for (let i = 0; i < n; i++) {
        if (i >= lit) this._c.setRGB(0.62, 0.5, 0.36); // 射掉的：褪色的空印
        else if (i === lit - 1 && run) this._c.setRGB(blink ? 0.95 : 0.6, blink ? 0.3 : 0.06, blink ? 0.2 : 0.05);
        else this._c.setRGB(0.6, 0.06, 0.05); // 还没射的：红火漆
        this.lamps.setColorAt(i, this._c);
      }
      this.lamps.instanceColor.needsUpdate = true;
    }
    this.feverDigits.set(`+${f.total}${rules.unit ? rules.unit('red') : ''}`);
    this.feverKick = Math.max(0, this.feverKick - dt * 3);
    this.feverDigits.group.scale.setScalar(1 + 0.45 * this.feverKick);
  }

  _updateSlot(dt, rules) {
    const t = this.time;
    const slot = rules.slot;
    const n = this.cfg.blue.reel.length;
    this.slotMat.color.setScalar(0.88 + 0.05 * Math.sin(t * 3));
    slot.reels.forEach((r, i) => {
      if (!this.reelTex[i]) return;
      // 第 pos 格的中心对到窗口正中（贴图里第 k 格的中心在 v = (k + 0.5) / n）
      const off = (r.pos + 0.5) / n - this.reelRepeat / 2;
      this.reelTex[i].offset.y = off - Math.floor(off);
      this.reelMat[i].color.setScalar(r.stopped ? 1 : 0.62); // 还在转的暗一点，停下的提亮
    });
    if (slot.result && slot.result.serial !== this.lastSlotSerial) {
      this.lastSlotSerial = slot.result.serial;
      this.lineFlash = 1;
      this.slotTriple = slot.result.triple;
      if (this.slotTriple) {
        this.flash = 0.8;
        this.flashMat.color.copy(TINT.super);
      }
    }
    const showing = slot.state === 'show';
    this.lineFlash = Math.max(0, this.lineFlash - dt * 1.5);
    this.lineMat.color.set(this.slotTriple && showing ? 0xff3fb4 : 0xffe27a);
    this.lineMat.opacity = 0.1 + (showing ? 0.16 + 0.12 * Math.sin(t * (this.slotTriple ? 22 : 12)) : 0) + 0.5 * this.lineFlash;
  }
}
