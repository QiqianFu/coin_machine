// 钉板后面的「显示器」。只负责画；规则在 rules.js（update 的第二个参数就是它），转盘 / 老虎机的状态机在 wheel.js / slot.js。
//
// 显示器按规则层的 mode 播不同的「节目」，每个节目是一组网格（scene），同一时刻只显示一组：
//   wheel  转盘（普通盘霓虹紫蓝；超级盘红金，在同一组里按 wheel.superBlend 过渡）
//   red    红色狂热：靶心 + 篮筐通道 + 剩余连射的一排灯 + 累计出币数
//   blue   蓝色老虎机：三个转轮
// 所有节目共用的：往下流动的箭头纹、结果横幅、「出币中 ×N」的计数牌、切换节目时的闪光。
//
// 性能上的约定：背景、盘面、转轮带都只画一次 canvas 贴图，转动靠旋转网格，滚动靠改贴图 offset，
// 会变的数字用数字贴图集的贴片拼（只改 UV）；唯一会重画的是结果横幅，而且只在每次换内容时画一次。
// 全部用不受光照、不做色调映射的材质（像一块自发光的屏），亮度由 color 系数直接控制，
// 整体压得比较暗：屏幕在钉子和硬币后面，不能亮到看不清它们。
import * as THREE from 'three';
import {
  screenTexture,
  screenScrollTexture,
  glowTexture,
  wheelTexture,
  hubTexture,
  ballDotTexture,
  makeBanner,
  payoutPlateTexture,
  digitAtlasTexture,
  DIGIT_GLYPHS,
  bandTexture,
  feverScreenTexture,
  dashRingTexture,
  slotScreenTexture,
  reelTexture,
  reelShadeTexture,
  SCREEN_SKINS,
} from './textures.js';

const TAU = Math.PI * 2;
// 相邻两层在 z 方向上的间隔。整块屏幕夹在背板和硬币之间不到 0.05 的缝里，一共 LAYERS 层
const LAYER = 0.002;
const LAYERS = 12;
// 各层的用途（不同节目的网格互斥，可以共用同一层）
const L_BG = 0;
const L_BG2 = 1; // 超级转盘的背景（盖在普通背景上淡入）
const L_SCROLL = 2;
const L_UNDER = 3; // 转盘光晕 / 狂热的通道光带 / 老虎机的转轮
const L_MAIN = 4; // 盘面 / 狂热的虚线环 / 转轮上的明暗
const L_MARK = 5; // 中奖格高亮 / 狂热的连射灯 / 老虎机的中线
const L_LAMP = 6; // 跑马灯 / 狂热的累计数字
const L_HUB = 7;
const L_POINTER = 8;
const L_BANNER = 9;
const L_PLATE = 10;
const L_FLASH = 11;

const ORDER = -20; // 整块屏幕排在其它半透明物体（玻璃、光束等）之前画

const basic = (o) => new THREE.MeshBasicMaterial({ toneMapped: false, ...o });
const overlay = (o) => basic({ transparent: true, depthWrite: false, ...o });
const additive = (o) => overlay({ blending: THREE.AdditiveBlending, ...o });
const NORMAL_TINT = new THREE.Color(0x35e6ff);
const SUPER_TINT = new THREE.Color(0xffc23a);
const RED_TINT = new THREE.Color(0xff4a4a);
const BLUE_TINT = new THREE.Color(0x4aa8ff);
const WHITE = new THREE.Color(1, 1, 1);
const backOut = (u) => 1 + 2.7 * Math.pow(u - 1, 3) + 1.7 * Math.pow(u - 1, 2); // 略微过冲的缓出

function group() {
  const g = new THREE.Group();
  g.renderOrder = ORDER; // three 按「所在 Group 的 renderOrder」分组排序，每个 Group 都要设
  return g;
}

// 一行数字：用数字贴图集的贴片拼，set() 只改 UV 和位置，不重画贴图
class Digits {
  // atlas: digitAtlasTexture() 的返回值；slots: 最多几个字符；h: 字高（世界单位）
  constructor(atlas, slots, h, renderOrder) {
    this.atlas = atlas;
    this.group = group();
    this.w = h * atlas.aspect * 0.8; // 字距收紧一点
    this.material = overlay({ map: atlas.texture });
    this.cells = [];
    for (let i = 0; i < slots; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(h * atlas.aspect, h), this.material);
      m.renderOrder = renderOrder;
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

export class WheelScreen {
  // rect: { x0, x1, y0, y1, z } 屏幕在世界里的范围；center: 转盘中心 { x, y }（对着篮筐的滑轨）；radius: 转盘半径；
  // cfg: 显示器 + 奖励配置（levels/level1.wheel.js）
  // tower（可选）：有实体转盘塔的关卡传 { holes: [{ ring, r }, ...], ballR }（每层洞心的圈 / 洞的半径 / 球的半径，
  //   都按盘面贴图半径的比例）。这时「转盘」这个节目画的是塔上那层盘的俯视图：盘面跟着真盘转，球的位置实时画在上面，没有指针
  // plain：这一关的抽奖装置是关卡自己的实体机关（cfg.screen === 'plain'），显示器上不画转盘，
  //   只留背景、流动箭头、结果横幅和「出币中」计数牌；红 / 蓝特殊状态的节目照常
  // skin（可选）：'volcano' | 'water'，显示器的配色和纹样跟着关卡主题换（textures.js 的 SCREEN_SKINS）；不写 = 原来的霓虹样子
  constructor(rect, center, radius, cfg, tower = null, skin = null) {
    this.group = group();
    this.cfg = cfg;
    this.skin = skin && SCREEN_SKINS[skin] ? skin : null;
    const st = this.skin && SCREEN_SKINS[this.skin].tint;
    this.tints = st
      ? { normal: new THREE.Color(st.normal), super: new THREE.Color(st.super), red: new THREE.Color(st.red), blue: new THREE.Color(st.blue) }
      : { normal: NORMAL_TINT, super: SUPER_TINT, red: RED_TINT, blue: BLUE_TINT };
    this.tower = tower;
    this.plain = cfg.screen === 'plain';
    this.radius = radius;
    this.time = 0;
    this.tint = new THREE.Color();
    this._c = new THREE.Color();

    const w = rect.x1 - rect.x0;
    const h = rect.y1 - rect.y0;
    const mx = (rect.x0 + rect.x1) / 2;
    const my = (rect.y0 + rect.y1) / 2;
    this.rect = rect;
    this.center = center;
    // 每层往前叠一点；renderOrder 也按层号，保证半透明层之间的先后固定。sub 用来在同一层里再分先后
    const put = (parent, obj, x, y, layer, sub = 0) => {
      obj.position.set(x, y, rect.z + LAYER * (layer + sub));
      const order = layer + sub;
      if (obj.isGroup) obj.traverse((c) => (c.renderOrder = c.isGroup ? ORDER : c.renderOrder || order));
      else obj.renderOrder = order;
      parent.add(obj);
      return obj;
    };
    this._put = put;

    // 文字和数字都摆在两排钉子之间的空当里。gapY(i)：从滑轨往上（i > 0）/ 往下（i < 0）数第 |i| 个空当的中心
    const lay = cfg.layout;
    const gapY = (i) => center.y + Math.sign(i) * (Math.abs(i) === 1 ? lay.firstRow / 2 : lay.firstRow + (Math.abs(i) - 1.5) * lay.rowPitch);
    const geom = {
      w,
      h,
      x0: rect.x0,
      y1: rect.y1,
      cx: (center.x - rect.x0) / w,
      cy: (rect.y1 - center.y) / h,
      r: radius / w,
    };
    const plane = new THREE.PlaneGeometry(w, h);
    this.scenes = { wheel: group(), red: group(), blue: group() };
    for (const g of Object.values(this.scenes)) this.group.add(g);
    this.scenes.red.visible = false;
    this.scenes.blue.visible = false;
    this.shown = 'wheel';

    const atlas = digitAtlasTexture();

    this._buildWheel(geom, plane, mx, my);
    this._buildFever(geom, plane, mx, my, gapY, atlas);
    this._buildSlot(geom, plane, mx, my, gapY);

    // ---- 共用：往下流动的箭头纹 ----
    this.scrollTex = screenScrollTexture();
    this.scroll = put(this.group, new THREE.Mesh(plane, additive({ map: this.scrollTex, opacity: 0.1 })), mx, my, L_SCROLL);

    // ---- 共用：结果横幅 ----
    // 放在下半边：不挡指针和中奖的那一格，文字正好落在两排钉子之间
    this.banner = makeBanner(this.skin);
    const bw = Math.min(w * 0.86, radius * 2.25);
    const bh = bw / this.banner.aspect;
    const by = gapY(-2);
    this.bannerMesh = put(
      this.group,
      new THREE.Mesh(new THREE.PlaneGeometry(bw, bh), overlay({ map: this.banner.texture, opacity: 0 })),
      center.x,
      by,
      L_BANNER,
    );
    this.bannerMesh.visible = false;
    this.bannerT = -1; // 横幅出现后经过的时间；< 0 表示不显示
    this.bannerDur = 0;
    this.lastNotice = 0;

    // ---- 共用：「出币中 ×N」计数牌（和横幅同一个位置，横幅不在的时候显示）----
    {
      const pt = payoutPlateTexture(this.skin);
      const g = group();
      this.plateMat = overlay({ map: pt.texture, opacity: 0 });
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(bw, bh), this.plateMat);
      plate.renderOrder = L_PLATE;
      g.add(plate);
      this.plateDigits = new Digits(atlas, 4, bh * 0.66, L_PLATE + 0.5);
      this.plateDigits.group.position.set((pt.digitsX - 0.5) * bw, -bh * 0.02, LAYER * 0.5);
      this.plateDigits.material.color.set(0xffe27a);
      g.add(this.plateDigits.group);
      this.plate = put(this.group, g, center.x, by, L_PLATE);
      this.plate.visible = false;
      this.plateA = 0; // 当前透明度
      this.plateKick = 0; // 数字变化时弹一下
      this.lastPending = 0;
    }

    // ---- 共用：切换节目时的闪光 ----
    this.flashMat = additive({ color: 0xffffff, opacity: 0 });
    this.flashMesh = put(this.group, new THREE.Mesh(plane, this.flashMat), mx, my, L_FLASH);
    this.flashMesh.visible = false;
    this.flash = 0;

    this.frontZ = rect.z + LAYER * LAYERS; // 屏幕最前面一层的 z，再往前才能放别的东西
  }

  // ---------- 转盘 ----------

  _buildWheel(geom, plane, mx, my) {
    const S = this.scenes.wheel;
    const put = this._put;
    const { center, radius, cfg } = this;
    this.act = 0; // 0 待机 → 1 正在抽奖，用来调亮度
    this.kick = 0; // 指针被小钉拨动的幅度
    this.lastTicks = 0;
    this.lastSerial = 0;
    this.wedgeT = -1;
    this.wedgeDur = 0;
    this.shownMode = 'normal';

    // 背景（普通 / 超级两张，超级那张盖在上面按透明度淡入）
    this.bg = put(S, new THREE.Mesh(plane, basic({ map: screenTexture('normal', geom, this.skin) })), mx, my, L_BG);
    this.bgSuper = put(S, new THREE.Mesh(plane, overlay({ map: screenTexture('super', geom, this.skin), opacity: 0 })), mx, my, L_BG2);
    this.bgSuper.visible = false;

    // 转盘外圈的光晕
    this.glow = put(
      S,
      new THREE.Mesh(new THREE.PlaneGeometry(radius * 2.5, radius * 2.5), additive({ map: glowTexture(), opacity: 0.2 })),
      center.x,
      center.y,
      L_UNDER,
    );

    // 盘面
    const tower = this.tower;
    const blank = [{ text: '', icon: 'coin', reward: {} }];
    const segs = { normal: cfg.normal && cfg.normal.length ? cfg.normal : blank, super: cfg.super && cfg.super.length ? cfg.super : blank };
    this.faces = {
      normal: wheelTexture(segs.normal, 'normal', tower && tower.holes[0], this.skin),
      super: wheelTexture(segs.super, 'super', tower && tower.holes[1], this.skin),
    };
    this.counts = { normal: segs.normal.length, super: segs.super.length };
    this.disc = put(S, new THREE.Mesh(new THREE.CircleGeometry(radius, 72), basic({ map: this.faces.normal })), center.x, center.y, L_MAIN);

    // 中奖格高亮：指针固定在正上方，所以高亮的扇形也固定在正上方
    this.wedgeGeos = {};
    for (const mode of ['normal', 'super']) {
      const seg = TAU / this.counts[mode];
      this.wedgeGeos[mode] = new THREE.CircleGeometry(radius * 0.93, 12, Math.PI / 2 - seg / 2, seg);
    }
    this.wedge = put(S, new THREE.Mesh(this.wedgeGeos.normal, additive({ color: 0xffffff, opacity: 0 })), center.x, center.y, L_MARK);
    this.wedge.visible = false;

    // 外圈的跑马灯（两组交替亮）
    {
      const n = 16;
      const geo = new THREE.CircleGeometry(radius * 0.028, 10);
      this.bulbMats = [basic({ color: 0xffffff }), basic({ color: 0xffffff })];
      const m4 = new THREE.Matrix4();
      const lights = (this.lamps2 = group());
      for (let k = 0; k < 2; k++) {
        const inst = new THREE.InstancedMesh(geo, this.bulbMats[k], n / 2);
        for (let i = 0; i < n / 2; i++) {
          const a = ((i * 2 + k) / n) * TAU;
          inst.setMatrixAt(i, m4.makeTranslation(Math.cos(a) * radius * 1.075, Math.sin(a) * radius * 1.075, 0));
        }
        lights.add(inst);
      }
      put(S, lights, center.x, center.y, L_LAMP);
    }

    // 轴盖
    this.hub = put(S, new THREE.Mesh(new THREE.CircleGeometry(radius * 0.15, 32), basic({ map: hubTexture(this.skin) })), center.x, center.y, L_HUB);

    // 指针：挂在转盘正上方，尖朝下
    {
      const tri = (s) => {
        const sh = new THREE.Shape();
        sh.moveTo(-0.3 * s, 0.12 * s);
        sh.lineTo(0.3 * s, 0.12 * s);
        sh.lineTo(0, -0.62 * s);
        sh.closePath();
        return new THREE.ShapeGeometry(sh);
      };
      const k = radius / 3;
      const grp = group();
      const edge = new THREE.Mesh(tri(k * 1.28), basic({ color: 0x2a1400 }));
      edge.position.y = 0.05 * k;
      const body = new THREE.Mesh(tri(k), basic({ color: 0xffd24a }));
      body.position.z = LAYER * 0.4;
      grp.add(edge, body);
      this.pointer = put(S, grp, center.x, center.y + radius + 0.36 * k, L_POINTER);
      if (tower) this.pointer.visible = false; // 实体转盘没有指针：球落进哪个洞就是哪个
    }
    // 不画转盘的关卡：盘面、光晕、跑马灯、轴盖、指针全部藏起来（中奖格高亮在 _updateWheel 里也跳过）
    if (this.plain) for (const m of [this.disc, this.glow, this.lamps2, this.hub, this.pointer]) m.visible = false;

    // 实体转盘的俯视图：盘上的钢珠（位置每帧从规则层的 wheel.dots 读）
    this.dots = [];
    if (tower) {
      const mat = overlay({ map: ballDotTexture() });
      const geo = new THREE.PlaneGeometry(tower.ballR * radius * 2.3, tower.ballR * radius * 2.3); // 画得比实际略大一点，远看才找得到
      for (let i = 0; i < 12; i++) {
        const m = put(S, new THREE.Mesh(geo, mat), center.x, center.y, L_POINTER);
        m.visible = false;
        this.dots.push(m);
      }
    }
  }

  _updateWheel(dt, wheel) {
    const t = this.time;
    const sb = wheel.superBlend;
    const busy = wheel.state !== 'idle';
    this.act += ((busy ? 1 : 0) - this.act) * Math.min(1, dt * 5);
    const act = this.act;
    const spinning = wheel.state === 'spin';

    // 盘面：换贴图、转角、缩放
    if (wheel.mode !== this.shownMode) {
      this.shownMode = wheel.mode;
      this.disc.material.map = this.faces[wheel.mode];
      this.wedge.geometry = this.wedgeGeos[wheel.mode];
    }
    this.disc.rotation.z = wheel.angle;
    const pop = Math.max(0.001, wheel.pop);
    // 钢珠
    if (this.dots.length) {
      const dots = wheel.dots || [];
      for (let i = 0; i < this.dots.length; i++) {
        const m = this.dots[i];
        const d = dots[i];
        m.visible = !!d && pop > 0.3;
        if (!d) continue;
        m.position.x = this.center.x + d.x * this.radius * pop;
        m.position.y = this.center.y + d.y * this.radius * pop;
        m.scale.setScalar(pop);
      }
    }
    this.disc.scale.setScalar(pop);
    this.hub.scale.setScalar(0.4 + 0.6 * pop);
    // 待机时压暗一点，抽奖时提亮
    this.disc.material.color.setScalar(0.62 + 0.3 * act);
    this.bg.material.color.setScalar(0.8 - 0.12 * act);

    // 超级模式的背景
    this.bgSuper.visible = sb > 0.01;
    this.bgSuper.material.opacity = sb;
    this.bgSuper.material.color.setScalar(0.85 + 0.1 * Math.sin(t * 6));

    // 光晕
    this.glow.material.color.copy(this.tint);
    this.glow.material.opacity = 0.14 + act * (0.2 + 0.1 * Math.sin(t * 10)) + sb * 0.2;
    this.glow.scale.setScalar(1 + 0.02 * Math.sin(t * 3));

    // 跑马灯：转的时候追逐得快
    const rate = spinning ? 9 : busy ? 5 : 1.6;
    const phase = Math.floor(t * rate) % 2;
    const hi = 0.95;
    const lo = 0.22;
    this.bulbMats[0].color.copy(this.tint).lerp(WHITE, 0.45).multiplyScalar(phase ? hi : lo);
    this.bulbMats[1].color.copy(this.tint).lerp(WHITE, 0.45).multiplyScalar(phase ? lo : hi);

    // 指针：每划过一条格线被拨一下
    if (wheel.ticks !== this.lastTicks) {
      this.lastTicks = wheel.ticks;
      this.kick = 1;
    }
    this.kick = Math.max(0, this.kick - dt * 9);
    this.pointer.rotation.z = -0.38 * this.kick;

    // 出结果：亮中奖格（横幅由规则层的 notice 统一管）
    if (!this.plain && wheel.result && wheel.result.serial !== this.lastSerial) {
      this.lastSerial = wheel.result.serial;
      this.wedgeT = 0;
      this.wedgeDur = wheel.dur;
    }
    if (this.wedgeT >= 0) {
      this.wedgeT += dt;
      const wt = this.wedgeT;
      const fade = 0.3;
      // 实体转盘：结果出来后盘还在转（别的球可能还在滚），高亮跟着那一格转；显示器切到另一层盘时收掉
      const phys = wheel.physical;
      if (phys) this.wedge.rotation.z = wheel.screenAngle(wheel.result.index) - Math.PI / 2;
      if (wt > this.wedgeDur + fade || (phys ? wheel.result.mode !== wheel.mode : wheel.state === 'spin')) {
        this.wedgeT = -1;
        this.wedge.visible = false;
      } else {
        const a = wt > this.wedgeDur ? 1 - (wt - this.wedgeDur) / fade : Math.min(1, wt / 0.25);
        this.wedge.visible = true;
        this.wedge.material.opacity = a * (0.16 + 0.14 * Math.sin(wt * 16));
      }
    }
  }

  // ---------- 红色狂热 ----------

  _buildFever(geom, plane, mx, my, gapY, atlas) {
    const S = this.scenes.red;
    const put = this._put;
    const { center, rect, cfg } = this;
    const w = rect.x1 - rect.x0;
    const laneH = cfg.layout.firstRow * 2 - 0.3; // 滑轨上下两排钉子之间
    const lay = { titleY: gapY(3), laneY: center.y, laneH, infoY: gapY(-3), info2Y: gapY(-4) };

    this.feverBg = put(S, new THREE.Mesh(plane, basic({ map: feverScreenTexture(geom, lay, cfg.red, this.skin) })), mx, my, L_BG);

    // 篮筐通道上的光带：平时慢慢呼吸，进筐时猛闪一下
    this.laneMat = additive({ map: bandTexture(), color: 0xff5040, opacity: 0.2 });
    this.lane = put(S, new THREE.Mesh(new THREE.PlaneGeometry(w, laneH), this.laneMat), mx, center.y, L_UNDER);
    this.laneFlash = 0;
    this.lastHits = 0;

    // 慢慢转的虚线环
    this.ringMat = additive({ map: dashRingTexture(), color: 0xff7a50, opacity: 0.35 });
    this.ring = put(S, new THREE.Mesh(new THREE.PlaneGeometry(6.6, 6.6), this.ringMat), center.x, center.y, L_MAIN);

    // 剩余免费连射数：一排灯，射一枚灭一盏
    {
      const n = cfg.red.shots;
      const span = Math.min(w - 1.2, n * 0.56);
      const r = Math.min(0.2, (span / n) * 0.38);
      this.lamps = new THREE.InstancedMesh(new THREE.CircleGeometry(r, 14), basic({ color: 0xffffff }), n);
      const m4 = new THREE.Matrix4();
      for (let i = 0; i < n; i++) {
        this.lamps.setMatrixAt(i, m4.makeTranslation((n === 1 ? 0 : i / (n - 1) - 0.5) * span, 0, 0));
        this.lamps.setColorAt(i, this._c.setRGB(0.25, 0.04, 0.05));
      }
      put(S, this.lamps, center.x, gapY(2), L_MARK);
      this.lampsLit = -1;
      this.lampsPhase = -1;
    }

    // 这一轮狂热累计了多少：+N分 / +N枚（滑轨下面那个空当里）
    this.feverDigits = new Digits(atlas, 6, cfg.layout.firstRow * 0.72, L_LAMP);
    this.feverDigits.material.color.set(0xffd8a0);
    put(S, this.feverDigits.group, center.x, gapY(-1), L_LAMP);
    this.feverKick = 0;
  }

  _updateFever(dt, show) {
    const t = this.time;
    const f = show.fever;
    const run = show.phase === 'run';

    this.feverBg.material.color.setScalar(0.78 + 0.05 * Math.sin(t * 5));
    this.ring.rotation.z -= dt * (run ? 0.9 : 0.3);
    this.ringMat.opacity = 0.28 + 0.1 * Math.sin(t * 4);

    // 进筐：通道猛闪，数字弹一下
    if (f.hits !== this.lastHits) {
      if (f.hits > this.lastHits) {
        this.laneFlash = 1;
        this.feverKick = 1;
        this.flash = Math.max(this.flash, 0.5);
        this.flashMat.color.copy(this.tints.red);
      }
      this.lastHits = f.hits;
    }
    this.laneFlash = Math.max(0, this.laneFlash - dt * 2.2);
    this.laneMat.opacity = 0.16 + 0.1 * Math.sin(t * 6) + 0.6 * this.laneFlash;
    this.lane.scale.y = 1 + 0.5 * this.laneFlash;

    // 连射灯：还没射的亮着（最前面一盏闪），射掉的暗下去。只在数量或闪烁相位变了的时候改颜色
    const lit = show.phase === 'intro' ? f.shots : f.shotsLeft;
    const blink = Math.floor(t * 6) % 2;
    if (lit !== this.lampsLit || blink !== this.lampsPhase) {
      this.lampsLit = lit;
      this.lampsPhase = blink;
      for (let i = 0; i < f.shots; i++) {
        if (i >= lit) this._c.setRGB(0.25, 0.04, 0.05);
        else if (i === lit - 1 && run) this._c.setRGB(1, blink ? 0.95 : 0.35, blink ? 0.8 : 0.2);
        else this._c.setRGB(1, 0.32, 0.22);
        this.lamps.setColorAt(i, this._c);
      }
      this.lamps.instanceColor.needsUpdate = true;
    }

    this.feverDigits.set(`+${f.total}${show.unit ? show.unit('red') : ''}`);
    this.feverKick = Math.max(0, this.feverKick - dt * 3);
    this.feverDigits.group.scale.setScalar(1 + 0.45 * this.feverKick);
  }

  // ---------- 蓝色老虎机 ----------

  _buildSlot(geom, plane, mx, my, gapY) {
    const S = this.scenes.blue;
    const put = this._put;
    const { center, rect, cfg } = this;
    const w = rect.x1 - rect.x0;
    const strip = cfg.blue.reel;
    const reels = 3;
    // 中线放在滑轨上面那个空当里；每格和「滑轨到上一排钉子再多一点」一样高，上下各露出小半格
    const lineY = gapY(1);
    const cellH = cfg.layout.firstRow + 0.15;
    const winH = cellH * 2.08;
    const winW = w * 0.88;
    const win = { x0: center.x - winW / 2, x1: center.x + winW / 2, y0: lineY - winH / 2, y1: lineY + winH / 2 };
    const lay = { titleY: gapY(3), infoY: gapY(-3), info2Y: gapY(-4), win, lineY };

    this.slotBg = put(S, new THREE.Mesh(plane, basic({ map: slotScreenTexture(geom, lay, cfg.blue, this.skin) })), mx, my, L_BG);

    // 三个转轮：每个一张转轮带贴图，滚动靠改 offset
    this.reelTex = [];
    this.reelRepeat = winH / cellH / strip.length; // 窗口里能看到的格数占整条带子的比例
    const rw = winW / reels;
    const reelGeo = new THREE.PlaneGeometry(rw, winH);
    this.reelMat = [];
    for (let i = 0; i < reels; i++) {
      const tex = reelTexture(strip, this.skin);
      tex.repeat.set(1, this.reelRepeat);
      this.reelTex.push(tex);
      const mat = basic({ map: tex });
      this.reelMat.push(mat);
      put(S, new THREE.Mesh(reelGeo, mat), win.x0 + rw * (i + 0.5), lineY, L_UNDER);
    }
    // 转轮上的明暗（上下压暗、竖缝）
    put(S, new THREE.Mesh(new THREE.PlaneGeometry(winW, winH), overlay({ map: reelShadeTexture(reels) })), center.x, lineY, L_MAIN);
    // 中线上的光带：停下出结果时闪
    this.lineMat = additive({ map: bandTexture(), color: 0x7ad0ff, opacity: 0.12 });
    this.line = put(S, new THREE.Mesh(new THREE.PlaneGeometry(winW, cellH), this.lineMat), center.x, lineY, L_MARK);
    this.lineFlash = 0;
    this.lastSlotSerial = 0;
    this.slotTriple = false;
  }

  _updateSlot(dt, show) {
    const t = this.time;
    const slot = show.slot;
    const n = this.cfg.blue.reel.length;
    this.slotBg.material.color.setScalar(0.8 + 0.04 * Math.sin(t * 3));

    slot.reels.forEach((r, i) => {
      // 第 pos 格的中心对到窗口正中（贴图里第 k 格的中心在 v = (k + 0.5) / n）
      const off = (r.pos + 0.5) / n - this.reelRepeat / 2;
      this.reelTex[i].offset.y = off - Math.floor(off);
      // 还在转的转轮暗一点，停下的提亮
      this.reelMat[i].color.setScalar(r.stopped ? 0.92 : 0.6);
    });

    if (slot.result && slot.result.serial !== this.lastSlotSerial) {
      this.lastSlotSerial = slot.result.serial;
      this.lineFlash = 1;
      this.slotTriple = slot.result.triple;
      if (this.slotTriple) {
        this.flash = 0.8;
        this.flashMat.color.copy(this.tints.blue);
      }
    }
    const showing = slot.state === 'show';
    this.lineFlash = Math.max(0, this.lineFlash - dt * 1.5);
    this.lineMat.color.set(this.slotTriple && showing ? 0xffe27a : 0x7ad0ff);
    this.lineMat.opacity = 0.1 + (showing ? 0.14 + 0.12 * Math.sin(t * (this.slotTriple ? 22 : 12)) : 0) + 0.5 * this.lineFlash;
  }

  // ---------- 每帧 ----------

  // show: 规则对象（rules.js 的 Rules）。只读它的状态
  update(dt, show) {
    this.time += dt;
    const t = this.time;
    const wheel = show.wheel;
    const mode = show.mode;
    const sb = wheel.superBlend;

    // 切换节目：换一组网格，闪一下
    if (mode !== this.shown) {
      this.scenes[this.shown].visible = false;
      this.scenes[mode].visible = true;
      this.shown = mode;
      this.flash = 1;
      this.flashMat.color.copy(mode === 'red' ? this.tints.red : mode === 'blue' ? this.tints.blue : this.tints.normal);
    }

    if (mode === 'red') this.tint.copy(this.tints.red);
    else if (mode === 'blue') this.tint.copy(this.tints.blue);
    else this.tint.copy(this.tints.normal).lerp(this.tints.super, sb);

    if (mode === 'wheel') this._updateWheel(dt, wheel);
    else if (mode === 'red') this._updateFever(dt, show);
    else this._updateSlot(dt, show);

    // 流动箭头：抽奖 / 特殊状态 / 正在出币时更快更亮（往下流 = 硬币往下掉）
    const pending = show.payoutPending;
    const pour = Math.min(1, pending / 30);
    const special = mode === 'wheel' ? sb : 1;
    const act = mode === 'wheel' ? this.act : 0.6;
    this.scrollTex.offset.y = (this.scrollTex.offset.y + dt * (0.12 + 0.25 * act + 0.5 * special + 0.9 * pour)) % 1;
    this.scroll.material.color.copy(this.tint).lerp(this.tints.super, pour * 0.6);
    this.scroll.material.opacity = 0.09 + 0.05 * act + 0.1 * special + 0.14 * pour;

    // 横幅：规则层换了一条 notice 就重画一次
    const notice = show.notice;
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
        // 弹出（略微过冲）→ 停留 → 淡出
        const u = Math.min(1, bt / 0.25);
        const s = 0.5 + 0.5 * backOut(u);
        this.bannerMesh.visible = true;
        this.bannerMesh.scale.set(s, s, 1);
        this.bannerMesh.material.opacity = bt > this.bannerDur ? 1 - (bt - this.bannerDur) / fade : u;
      }
    }

    // 「出币中 ×N」：有没出完的奖励硬币、而且横幅不在的时候显示；每出一枚数字弹一下，欠得多时整块牌子跟着闪
    if (pending !== this.lastPending) {
      if (pending - this.lastPending >= this.cfg.payout.bigFrom) {
        // 一下子记了一大笔（大奖）：整块屏幕闪一下金光
        this.flash = 1;
        this.flashMat.color.copy(this.tints.super);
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
      this.plate.scale.setScalar(1 + 0.03 * pour * Math.sin(t * 14));
    }

    // 闪光
    this.flash = Math.max(0, this.flash - dt * 2.5);
    this.flashMesh.visible = this.flash > 0.01;
    this.flashMat.opacity = this.flash * 0.55;
  }
}
