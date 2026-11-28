// 界面层：只管 DOM —— HUD、提示条、浮动文字、弹窗、调节面板、输入。
// 游戏规则在 main.js，物理在 sim.js，3D 画面在 view.js；这里不碰它们的内部状态。
//
// ===== 对外接口（main.js 依赖这些，改内部实现时请保持不变）=====
//   ui.holding                      是否正按住投币（空格按住 = 连投）
//   ui.bindInput({ onPress, onUnlock })
//        onPress()   按下的瞬间（空格 / 点一下画面）。可以返回 false 表示这一下没投出去（界面只用它决定要不要收起投币提示）
//        onUnlock()  任何一次用户交互（浏览器要求交互后才能出声）
//        页面上没有投币按钮：空格投币（按住连投），或者点 / 轻触一下画面；拖动画面是旋转视角，不算投币。
//        弹窗开着的时候空格不投币。
//   ui.bindPanel({ sim, sfx, onResetCamera, onTutorial, onMenu, perf, levels, cheats })   设置面板
//        常用：音效（开关存进 localStorage，见 prefs.js）/ 重置视角 / 看教程（onTutorial）；关卡：换关 + 回主菜单（onMenu）；
//        作弊；折叠的「高级」：弹性 / 摩擦 / 推板速度 / 画质
//        levels 可选：{ list: [{ id, name }], current, onChange(id) }，对应面板里的「关卡」按钮
//        perf 可选：{ presets, mode, onChange(mode) }，对应「高级」里的画质三个按钮
//        cheats 可选：{ labels: { 按钮名: 文字 }, titles: { 按钮名: 悬停说明 }, run(name) }。
//               按钮名见 index.html 的 data-cheat（coins / score / spin / super / red / blue / clear / restart）；
//               run 返回一句话（显示在「作弊」标题旁边，一会儿就淡出），返回 false / 空 就不提示
//        面板默认收起，点右上角的图标展开 / 收起，Esc 也能收起
//   ui.showTutorial({ pages, resolve, onClose })    新手教程（半透明分步弹窗，一步一页：上一步 / 下一步 / 跳过）
//        pages   见 src/tutorial.js 的页面格式 { icon, title, text, touchText?, target? }
//        resolve(target) → { left, top, right, bottom } | null   把页面的 target（世界坐标那种）换算成屏幕矩形；
//                界面元素（target.el）ui 自己量。每帧都会调，会动的东西高亮框会跟着走
//        onClose(skipped)  走完或跳过时调用（skipped = 是不是点了「跳过」）
//        键盘：→ / 回车 / 空格 下一步，← 上一步，Esc 跳过
//   ui.tutorialOpen                 教程开着（main.js 这时暂停物理，不投币）
//   ui.cheatNote(text)              作弊按钮旁边的小提示
//   ui.closePanel()                 收起设置面板
//   ui.setLevel({ id, name, subtitle, goal })      goal = 过关要的积分
//   ui.renderHud(state)             可以每帧调用（内部只在数值变化时才动 DOM）；所有字段都可以缺省
//        balance       持有硬币
//        score / goal  过关进度：当前积分 / 过关要的积分（goal 缺省时用 setLevel 给的）。通关看积分，不看硬币
//        guardLeft     护栏剩余秒数（0 = 没有）
//        spinsPending  还在排队的转盘次数
//        balls         { red, blue } 已经收集到的红 / 蓝小球数
//        ballGoal      集齐几个触发特殊状态（默认 3，决定收集槽画几个圆点）
//        special       当前特殊状态的名字（没有就是 null），例如 '超级转盘'
//        specialLeft   可选：特殊状态的剩余量。数字 = 秒数或次数（向上取整显示），字符串 = 原样显示
//        specialUnit   可选：specialLeft 的单位，例如 's' / '次'。缺省时：带小数的数字按秒显示（12s），整数按次数显示（剩 12）
//        specialColor  可选：特殊状态小条的颜色 'red' / 'blue' / 'gold'。缺省时按名字里的「红」「蓝」猜，猜不到用金色
//        payoutPending 可选：还没从出币口出来的奖励硬币数（> 0 时显示「奖励出币中 ×N」）
//        lamps         可选：终极大奖的三盏灯 { red, blue, gold }（布尔），画在小球那一栏的右边
//        vaultMult / vaultLeft  可选：金库时间的积分倍率和剩余秒数（倍率 > 1 时显示「金库时间 ×N 12s」）
//   ui.pop()                        余额数字弹一下
//   ui.popScore()                   积分数字弹一下
//   ui.setPerf(text)                调节面板里的性能读数
//   ui.toast(text, cls?)            屏幕上方的提示条。cls：'super'（金色大奖）
//   ui.float(text, x, y, cls?)      浮动文字，x / y 是屏幕像素。cls：'lost' / 'big' / 'basket'，可再叠加 'red' / 'blue' 上色
//   ui.showOverlay({ title, text, primary: [label, fn], secondary: [label, fn], menu: fn, tone }) / ui.hideOverlay() / ui.overlayOpen
//        secondary 可以不传（只显示一个按钮）；menu 给了就在底下多一个「回主菜单」；tone：'win'（过关，金色彩带）| 'over'（币用完）
//   ui.ready()                      加载完成：隐藏 loading，显示 HUD
//   ui.fail(message)                加载失败
//   ui.frameCamera(view)            按当前界面占位重新取景（窗口大小变化时也会自动调用）
//   ui.onResize(fn)
//   ui.layout                       只读：当前 HUD 布局，'col'（竖排在左上角）或 'bar'（顶上两行）

import { saveSound } from './prefs.js';

const $ = (id) => document.getElementById(id);

const COL_WIDTH = 208; // 竖排 HUD 的宽度，要和 style.css 里的 --hud-w 一致
const HINT_AGAIN = 45000; // 这么久没投币，再把投币提示淡淡地亮出来
const HINT_ROOM = 32; // 底部留给投币提示的一条（像素）：取景框的下沿是出币口，贴着屏幕边会和提示叠在一起
const CHIP_ROW = 34; // 顶栏布局里一行临时状态小条的高度（含行距）
const MAX_TOASTS = 3;
const MAX_FLOATS = 40;

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const count = (v) => Math.max(0, Math.round(num(v)));

export class Ui {
  constructor() {
    this.holding = false;
    // 玩家的指针 / 方向键状态，给需要「操控」的关卡机关用（main.js 每帧转给 sim.ext.setInput）：
    //   x / y   指针在画面上的位置，-1 ~ 1（左 → 右，下 → 上）；active = 指针在画面内动过
    //   left / right  ← → 或 A D 键是否按着
    //   up / down     ↑ ↓ 或 W S 键是否按着；turnL / turnR  Q / E 键是否按着（第五关调进币轨的俯仰 / 朝向）
    this.input = { x: 0, y: 0, active: false, left: false, right: false, up: false, down: false, turnL: false, turnR: false };
    this.layout = 'col';
    this._resize = [];
    this._view = null;
    this._hud = {}; // 上一次画到 HUD 上的值，用来跳过没变化的字段
    this._goal = 0;

    this._setLayout(this._pickLayout());
    this._setTouch(detectTouch());

    window.addEventListener('resize', () => {
      for (const fn of this._resize) fn();
      if (this._view) this.frameCamera(this._view);
      else this._setLayout(this._pickLayout());
    });
  }

  onResize(fn) {
    this._resize.push(fn);
  }

  // ---------- 输入 ----------

  bindInput({ onPress, onUnlock }) {
    const release = () => {
      this.holding = false;
    };
    const press = () => {
      // onPress 返回 false = 没投出去（没币 / 冷却中 / 出口被占），提示先留着
      if (onPress() !== false) this._noteDrop();
    };
    window.addEventListener('blur', release);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) release();
    });

    // 空格：按一下投一枚，按住连投
    window.addEventListener('keydown', (e) => {
      if (this.tutorialOpen) {
        // 教程开着：方向键 / 回车 / 空格翻页，Esc 跳过；都不投币
        if (this._tutKey(e)) e.preventDefault();
        return;
      }
      if (e.code === 'Escape') {
        this._setPanel(false);
        return;
      }
      if (e.code !== 'Space' || e.metaKey || e.ctrlKey || e.altKey) return;
      e.preventDefault();
      if (e.repeat || this.overlayOpen) return; // 弹窗开着：不投币，也别误触弹窗上的按钮
      this._setTouch(false);
      onUnlock();
      this.holding = true;
      press();
    });
    window.addEventListener('keyup', (e) => {
      if (e.code !== 'Space') return;
      if (this.overlayOpen || this.tutorialOpen) e.preventDefault();
      release();
    });

    // 点 / 轻触一下画面投一枚；拖动是旋转视角、双指是缩放，都不算
    const canvas = $('scene');
    let down = null;

    // 指针位置和方向键（见 this.input）
    const input = this.input;
    canvas.addEventListener('pointermove', (e) => {
      const r = canvas.getBoundingClientRect();
      input.x = ((e.clientX - r.left) / Math.max(1, r.width)) * 2 - 1;
      input.y = 1 - ((e.clientY - r.top) / Math.max(1, r.height)) * 2;
      input.active = true;
    });
    const arrow = (e, on) => {
      if (e.code === 'ArrowLeft' || e.code === 'KeyA') input.left = on;
      else if (e.code === 'ArrowRight' || e.code === 'KeyD') input.right = on;
      else if (e.code === 'ArrowUp' || e.code === 'KeyW') input.up = on;
      else if (e.code === 'ArrowDown' || e.code === 'KeyS') input.down = on;
      else if (e.code === 'KeyQ') input.turnL = on;
      else if (e.code === 'KeyE') input.turnR = on;
    };
    window.addEventListener('keydown', (e) => arrow(e, true));
    window.addEventListener('keyup', (e) => arrow(e, false));
    window.addEventListener('blur', () => {
      input.left = input.right = input.up = input.down = input.turnL = input.turnR = false;
    });
    canvas.addEventListener('pointerdown', (e) => {
      onUnlock();
      if (e.pointerType === 'touch') this._setTouch(true);
      if (down || (e.pointerType === 'mouse' && e.button !== 0)) {
        down = null; // 第二根手指 / 右键：这次不算点击
        return;
      }
      down = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now() };
    });
    canvas.addEventListener('pointerup', (e) => {
      if (!down || down.id !== e.pointerId) return;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      const slop = e.pointerType === 'touch' ? 10 : 6; // 手指比鼠标抖
      const quick = performance.now() - down.t < 400;
      down = null;
      if (moved < slop && quick) press();
    });
    canvas.addEventListener('pointercancel', () => {
      down = null;
    });
  }

  // ---------- 调节面板 ----------

  bindPanel({ sim, sfx, onResetCamera, onTutorial, onMenu, perf, levels, cheats }) {
    // 换关：每关一个按钮，点了就重新加载到那一关
    const lv = $('level-btns');
    if (lv && levels) {
      for (const l of levels.list) {
        const b = document.createElement('button');
        b.type = 'button';
        const n = document.createElement('b');
        n.textContent = l.id;
        const t = document.createElement('span');
        t.textContent = l.name;
        b.append(n, t);
        b.title = `第 ${l.id} 关 · ${l.name}`;
        b.classList.toggle('on', l.id === levels.current);
        if (l.id === levels.current) b.setAttribute('aria-current', 'true');
        b.addEventListener('click', () => {
          if (l.id !== levels.current) levels.onChange(l.id);
        });
        lv.appendChild(b);
      }
    }

    // 作弊：按钮写在 index.html（data-cheat），文字可以按关卡换（集满黑球、流星雨之类）
    const cheatBox = $('cheat-btns');
    if (cheatBox) {
      if (!cheats) cheatBox.hidden = true;
      for (const b of cheatBox.querySelectorAll('button[data-cheat]')) {
        const name = b.dataset.cheat;
        if (cheats) {
          const label = cheats.labels && cheats.labels[name];
          if (label) {
            const span = b.querySelector('span');
            if (span) span.textContent = label;
          }
          const title = cheats.titles && cheats.titles[name];
          if (title) b.title = title;
          if (cheats.hide && cheats.hide.includes(name)) b.hidden = true;
        }
        b.addEventListener('click', () => {
          if (!cheats) return;
          const msg = cheats.run(name);
          b.classList.remove('flash');
          void b.offsetWidth;
          b.classList.add('flash');
          if (msg) this.cheatNote(msg);
        });
      }
    }

    const rest = $('s-rest');
    const fric = $('s-fric');
    const push = $('s-push');
    const presets = [...document.querySelectorAll('.presets button[data-rest]')];

    // 性能档位：画质换 CPU 占用（档位表在 perf.js）
    if (perf) {
      const btns = [...document.querySelectorAll('.presets button[data-perf]')];
      const show = (mode) => {
        for (const b of btns) b.classList.toggle('on', b.dataset.perf === mode);
        const p = perf.presets[mode];
        const desc = $('perf-desc');
        if (p && desc) {
          desc.textContent = `${p.fps} 帧 · 分辨率 ×${Math.min(window.devicePixelRatio || 1, p.dpr).toFixed(2)} · 阴影${p.shadows ? '开' : '关'} · 物理 ${p.physicsHz}Hz`;
        }
      };
      for (const b of btns) {
        if (perf.presets[b.dataset.perf]) b.textContent = perf.presets[b.dataset.perf].label;
        b.addEventListener('click', () => {
          perf.onChange(b.dataset.perf);
          show(b.dataset.perf);
        });
      }
      show(perf.mode);
    }

    // 滑块左边已经划过的那一段的长度，给 CSS 画进度用
    const fill = (el) => {
      const min = Number(el.min) || 0;
      const max = Number(el.max) || 1;
      el.style.setProperty('--p', `${(((Number(el.value) - min) / (max - min)) * 100).toFixed(1)}%`);
    };

    const setRest = (v) => {
      sim.setRestitution(v);
      rest.value = v;
      fill(rest);
      $('v-rest').textContent = v.toFixed(2);
      for (const b of presets) b.classList.toggle('on', Math.abs(Number(b.dataset.rest) - v) < 0.005);
    };
    rest.addEventListener('input', () => setRest(Number(rest.value)));
    for (const b of presets) b.addEventListener('click', () => setRest(Number(b.dataset.rest)));
    setRest(sim.restitution);

    const setFric = (v) => {
      sim.setFriction(v);
      fric.value = v;
      fill(fric);
      $('v-fric').textContent = v.toFixed(2);
    };
    fric.addEventListener('input', () => setFric(Number(fric.value)));
    setFric(sim.friction);

    const setPush = (v) => {
      sim.pusherSpeed = v;
      push.value = v;
      fill(push);
      $('v-push').textContent = `×${v.toFixed(2)}`;
    };
    push.addEventListener('input', () => setPush(Number(push.value)));
    setPush(1);

    const sound = $('btn-sound');
    const showSound = () => {
      sound.textContent = sfx.enabled ? '音效：开' : '音效：关';
      sound.classList.toggle('on', !!sfx.enabled);
      sound.setAttribute('aria-pressed', sfx.enabled ? 'true' : 'false');
    };
    sound.addEventListener('click', () => {
      sfx.unlock();
      sfx.enabled = !sfx.enabled;
      saveSound(sfx.enabled); // 记下来，下次进关 / 主菜单的设置里都是这个
      showSound();
    });
    showSound();

    $('btn-camera').addEventListener('click', onResetCamera);
    // 回主菜单（关卡区下面那个按钮）
    const menu = $('btn-menu');
    if (menu) {
      menu.hidden = !onMenu;
      if (onMenu) menu.addEventListener('click', onMenu);
    }
    const tut = $('btn-tutorial');
    if (tut) {
      tut.hidden = !onTutorial;
      tut.addEventListener('click', () => {
        this._setPanel(false);
        if (onTutorial) onTutorial();
      });
    }
    $('panel-toggle').addEventListener('click', () => this._setPanel($('panel').hidden));
    $('panel-close').addEventListener('click', () => this._setPanel(false));
  }

  // 作弊按钮点完的小提示：显示在「作弊」标题旁边，1.6 秒后淡出
  cheatNote(text) {
    const el = $('cheat-note');
    if (!el) return;
    el.textContent = text;
    el.classList.remove('show');
    void el.offsetWidth;
    el.classList.add('show');
    clearTimeout(this._cheatT);
    this._cheatT = setTimeout(() => el.classList.remove('show'), 1600);
  }

  closePanel() {
    this._setPanel(false);
  }

  _setPanel(open) {
    const panel = $('panel');
    const toggle = $('panel-toggle');
    if (!panel || !toggle || panel.hidden === !open) return;
    panel.hidden = !open;
    toggle.classList.toggle('open', open);
    toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  // ---------- HUD ----------

  // ballSkin（可选）：{ red | blue: { name, css, cssDeep } }，给 HUD 上的小球计数换名字和颜色
  setLevel({ id, name, subtitle, goal, ballSkin }) {
    this._ballNames = { red: '红球', blue: '蓝球' };
    for (const [color, sk] of Object.entries(ballSkin || {})) {
      if (sk.name) this._ballNames[color] = sk.name;
      const el = $(`hud-ball-${color}`);
      if (el && sk.css) {
        el.style.setProperty('--c', sk.css);
        el.style.setProperty('--c-deep', sk.cssDeep || sk.css);
        el.style.setProperty('--c-ring', sk.css + '99');
        el.style.setProperty('--c-glow', sk.css + 'cc');
      }
      // 金库大奖那三盏灯里对应的那一盏也换色
      const lamp = document.querySelector(`#hud-lamps i.${color}`);
      if (lamp && sk.css) {
        lamp.style.setProperty('--c', sk.css);
        lamp.style.setProperty('--c-deep', sk.cssDeep || sk.css);
      }
      // 设置面板里「集满 X 球」按钮上的小球也换色
      const cb = document.querySelector(`.cheats button.${color}`);
      if (cb && sk.css) {
        cb.style.setProperty(`--ball-${color}`, sk.css);
        cb.style.setProperty(`--ball-${color}-deep`, sk.cssDeep || sk.css);
      }
    }
    $('hud-level').textContent = `第 ${id} 关`;
    document.title = `推币机 · 第 ${id} 关`;
    $('hud-name').textContent = name || '';
    $('hud-sub').textContent = subtitle || '';
    this._goal = num(goal);
    $('hud-goal').textContent = this._goal;
    this._hud.goal = undefined; // 下次 renderHud 重画进度
  }

  // 每帧都可能被调用：只有数值变了才动 DOM
  renderHud(s = {}) {
    const c = this._hud;
    const first = c.balance === undefined;

    // 持有硬币
    const balance = count(s.balance);
    if (balance !== c.balance) {
      const el = $('hud-balance');
      el.textContent = balance;
      el.parentElement.classList.toggle('empty', balance === 0);
      if (!first && balance < c.balance) this._noteDrop(); // 余额减少 = 刚投了一枚（按住连投时也算）
      c.balance = balance;
      if (balance === 0) this._showHint(false); // 没币可投，别再提示
    }

    // 过关进度：积分
    const score = count(s.score);
    const goal = count(s.goal) || this._goal;
    if (score !== c.score || goal !== c.goal) {
      $('hud-score').textContent = score;
      $('hud-goal').textContent = goal;
      const ratio = goal > 0 ? Math.min(1, score / goal) : 0;
      $('hud-bar').style.width = `${(ratio * 100).toFixed(1)}%`;
      $('hud-goal-box').classList.toggle('done', goal > 0 && score >= goal);
      c.score = score;
      c.goal = goal;
    }

    // 小球收集槽
    const balls = s.balls || {};
    const ballGoal = Math.min(8, Math.max(1, count(s.ballGoal ?? 3)));
    const names = this._ballNames || { red: '红球', blue: '蓝球' };
    this._renderBalls('red', names.red, count(balls.red), ballGoal);
    this._renderBalls('blue', names.blue, count(balls.blue), ballGoal);

    // 终极大奖的三盏灯
    const lamps = s.lamps || {};
    const lsig = ['red', 'blue', 'gold'].map((k) => (lamps[k] ? 1 : 0)).join('');
    if (lsig !== c.lamps) {
      const box = $('hud-lamps');
      if (box) {
        let on = 0;
        for (const el of box.children) {
          const lit = !!lamps[el.dataset.lamp];
          if (lit) on++;
          if (lit && !el.classList.contains('on') && c.lamps !== undefined) {
            el.classList.remove('pop');
            void el.offsetWidth;
            el.classList.add('pop');
          }
          el.classList.toggle('on', lit);
        }
        box.classList.toggle('full', on === 3);
        box.setAttribute('aria-label', `金库大奖 ${on} / 3`);
      }
      c.lamps = lsig;
    }

    // 金库时间
    const vm = num(s.vaultMult);
    const vt = vm > 1 ? Math.ceil(num(s.vaultLeft)) : 0;
    const vsig = vm > 1 && vt > 0 ? `${vm}/${vt}` : '';
    if (vsig !== c.vault) {
      const el = $('hud-vault');
      if (el) {
        el.hidden = !vsig;
        $('hud-vault-mult').textContent = vm;
        $('hud-vault-t').textContent = vt;
        el.classList.toggle('low', vt > 0 && vt <= 3);
      }
      c.vault = vsig;
    }

    // 特殊状态
    const special = s.special ? String(s.special) : '';
    if (special !== c.special) {
      const el = $('hud-special');
      $('hud-special-name').textContent = special;
      if (special && !el.hidden) {
        // 从一个特殊状态直接换成另一个：重播一次出现动画
        el.hidden = true;
        void el.offsetWidth;
      }
      el.hidden = !special;
      c.special = special;
    }
    const tint = special ? s.specialColor || (special.includes('红') ? 'red' : special.includes('蓝') ? 'blue' : 'gold') : '';
    if (tint !== c.tint) {
      const el = $('hud-special');
      el.classList.toggle('red', tint === 'red');
      el.classList.toggle('blue', tint === 'blue');
      c.tint = tint;
    }
    let left = '';
    if (special && s.specialLeft != null && s.specialLeft !== '') {
      if (typeof s.specialLeft === 'number') {
        const n = Math.max(0, Math.ceil(s.specialLeft));
        if (s.specialUnit != null) left = `${n}${s.specialUnit}`;
        else left = Number.isInteger(s.specialLeft) ? `剩 ${n}` : `${n}s`;
      } else {
        left = String(s.specialLeft);
      }
    }
    if (left !== c.specialLeft) {
      const el = $('hud-special-left');
      el.textContent = left;
      el.hidden = !left;
      c.specialLeft = left;
    }

    // 护栏
    const guard = Math.max(0, Math.ceil(num(s.guardLeft)));
    if (guard !== c.guard) {
      const el = $('hud-buff');
      el.hidden = guard <= 0;
      el.classList.toggle('low', guard > 0 && guard <= 3); // 快没了：闪一闪
      $('hud-buff-t').textContent = guard;
      c.guard = guard;
    }

    // 转盘排队
    const spins = count(s.spinsPending);
    if (spins !== c.spins) {
      $('hud-spins').hidden = spins <= 0;
      $('hud-spins-n').textContent = spins;
      c.spins = spins;
    }

    // 奖励出币中
    const payout = count(s.payoutPending);
    if (payout !== c.payout) {
      $('hud-payout').hidden = payout <= 0;
      $('hud-payout-n').textContent = payout;
      c.payout = payout;
    }
  }

  // 一种颜色的收集槽：goal 个圆点，前 n 个点亮
  _renderBalls(color, label, n, goal) {
    const c = this._hud;
    const key = `ball_${color}`;
    const sig = `${n}/${goal}`;
    if (c[key] === sig) return;
    const el = $(`hud-ball-${color}`);
    if (!el) return;
    const animate = c[key] !== undefined; // 第一次画（开局 / 读档）不播动画
    if (el.childElementCount !== goal) {
      el.textContent = '';
      for (let i = 0; i < goal; i++) {
        const dot = document.createElement('i');
        // 点亮动画播完就摘掉，好让「集齐」的呼吸动画接上
        dot.addEventListener('animationend', (e) => {
          if (e.animationName === 'dot-pop') dot.classList.remove('pop');
        });
        el.appendChild(dot);
      }
    }
    [...el.children].forEach((dot, i) => {
      const on = i < n;
      if (on && !dot.classList.contains('on') && animate) {
        dot.classList.remove('pop');
        void dot.offsetWidth;
        dot.classList.add('pop');
      }
      if (!on) dot.classList.remove('pop');
      dot.classList.toggle('on', on);
    });
    el.classList.toggle('full', n >= goal);
    el.setAttribute('aria-label', `${label} ${Math.min(n, goal)} / ${goal}`);
    c[key] = sig;
  }

  pop() {
    const now = performance.now();
    if (now - (this._popAt || 0) < 90) return; // 一口气掉下来好几枚：弹一次就够
    this._popAt = now;
    const v = $('hud-balance').parentElement;
    v.classList.remove('pop');
    void v.offsetWidth; // 连续得币时重新起播
    v.classList.add('pop');
  }

  popScore() {
    const now = performance.now();
    if (now - (this._popScoreAt || 0) < 90) return;
    this._popScoreAt = now;
    const v = $('hud-score-box');
    v.classList.remove('pop');
    void v.offsetWidth;
    v.classList.add('pop');
  }

  setPerf(text) {
    $('perf').textContent = text;
  }

  // ---------- 投币提示 ----------

  // 触屏上提示写「点一下画面」，有键盘的写「空格」
  _setTouch(touch) {
    document.body.classList.toggle('touch', !!touch);
  }

  _showHint(show) {
    const el = $('hint');
    if (!el) return;
    if (show && (this.overlayOpen || this.tutorialOpen || this._hud.balance === 0)) return; // 这时候投不了，别提示
    el.classList.toggle('show', show);
  }

  // 玩家已经会投币了：收起提示；很久没再投，再淡淡地提醒一次
  _noteDrop() {
    this._showHint(false);
    clearTimeout(this._hintT);
    this._hintT = setTimeout(() => this._showHint(true), HINT_AGAIN);
  }

  // ---------- 提示 ----------

  toast(text, cls = '') {
    const box = $('toasts');
    if (this.layout === 'bar') {
      // 顶栏布局：排在 HUD 下面（临时状态小条多的时候 HUD 会多出一行）
      const bottom = $('hud').getBoundingClientRect().bottom;
      if (bottom > 0) document.documentElement.style.setProperty('--toast-top', `${Math.round(bottom + 8)}px`);
    }
    const el = document.createElement('div');
    el.className = `toast ${cls}`;
    el.textContent = text;
    box.appendChild(el);
    while (box.childElementCount > MAX_TOASTS) box.firstElementChild.remove();
    setTimeout(() => el.remove(), 2400);
  }

  float(text, x, y, cls = '') {
    const box = $('floats');
    const el = document.createElement('div');
    el.className = `float ${cls}`;
    el.textContent = text;
    el.style.left = `${x}px`;
    el.style.top = `${y}px`;
    box.appendChild(el);
    while (box.childElementCount > MAX_FLOATS) box.firstElementChild.remove();
    setTimeout(() => el.remove(), 1000);
  }

  // ---------- 弹窗 ----------

  get overlayOpen() {
    return !$('overlay').hidden;
  }

  showOverlay({ title, text, primary, secondary, menu, tone = '' } = {}) {
    this.holding = false;
    this._showHint(false);
    $('overlay').dataset.tone = tone;
    $('ov-title').textContent = title || '';
    $('ov-text').textContent = text || '';
    const set = (id, pair) => {
      const b = $(id);
      b.hidden = !pair;
      b.textContent = pair ? pair[0] : '';
      b.onclick = pair ? pair[1] : null;
    };
    set('ov-primary', primary);
    set('ov-secondary', secondary);
    // 弹窗底下的一行小字按钮「回主菜单」（menu 是点了之后调的函数，不传就不显示）
    const mb = $('ov-menu');
    if (mb) {
      mb.hidden = !menu;
      mb.onclick = menu || null;
    }
    $('overlay').hidden = false;
  }

  hideOverlay() {
    $('overlay').hidden = true;
  }

  // ---------- 新手教程 ----------

  get tutorialOpen() {
    return !!this._tut;
  }

  showTutorial({ pages, resolve, onClose } = {}) {
    if (!pages || !pages.length) return;
    if (this._tut) this._tutClose(true);
    this.holding = false;
    this._showHint(false);
    this._setPanel(false);
    const root = $('tutorial');
    const dots = $('tut-dots');
    dots.textContent = '';
    for (let i = 0; i < pages.length; i++) dots.appendChild(document.createElement('i'));
    this._tut = { pages, i: -1, resolve, onClose, raf: 0, place: '' };
    clearTimeout(this._tutHideT);
    root.hidden = false;
    root.classList.remove('out');
    $('tut-prev').onclick = () => this._tutGo(this._tut.i - 1);
    $('tut-next').onclick = () => this._tutGo(this._tut.i + 1);
    $('tut-skip').onclick = () => this._tutClose(true);
    this._tutGo(0);
    const tick = () => {
      if (!this._tut) return;
      this._tut.raf = requestAnimationFrame(tick);
      this._tutTrack();
    };
    tick();
    setTimeout(() => {
      if (this._tut) $('tut-next').focus({ preventScroll: true });
    }, 60);
  }

  // 教程里的按键。返回 true = 吃掉这个键
  _tutKey(e) {
    const t = this._tut;
    if (!t) return false;
    if (e.code === 'Escape') {
      this._tutClose(true);
      return true;
    }
    if (e.repeat) return e.code === 'Space';
    if (e.code === 'ArrowRight' || e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space') {
      // 焦点在「上一步 / 跳过」按钮上时回车交给按钮自己
      const f = document.activeElement;
      if (e.code !== 'Space' && f && (f.id === 'tut-prev' || f.id === 'tut-skip')) return false;
      this._tutGo(t.i + 1);
      return true;
    }
    if (e.code === 'ArrowLeft') {
      this._tutGo(t.i - 1);
      return true;
    }
    return e.code === 'Space';
  }

  _tutGo(i) {
    const t = this._tut;
    if (!t) return;
    if (i >= t.pages.length) {
      this._tutClose(false);
      return;
    }
    i = Math.max(0, i);
    if (i === t.i) return;
    const back = i < t.i;
    t.i = i;
    const page = t.pages[i];
    const touch = document.body.classList.contains('touch');
    $('tut-title').textContent = page.title || '';
    $('tut-text').innerHTML = (touch && page.touchText) || page.text || ''; // 文字都是 tutorial.js 里自己写的
    $('tut-icon').innerHTML = ICONS[page.icon] || ICONS.star;
    $('tut-icon').dataset.icon = page.icon || 'star';
    $('tut-count').textContent = `${i + 1} / ${t.pages.length}`;
    [...$('tut-dots').children].forEach((d, k) => {
      d.classList.toggle('on', k === i);
      d.classList.toggle('done', k < i);
    });
    $('tut-prev').disabled = i === 0;
    const last = i === t.pages.length - 1;
    const next = $('tut-next');
    next.textContent = last ? '开始玩！' : '下一步';
    next.classList.toggle('go', last);
    $('tut-skip').hidden = last;
    // 翻页动画：卡片里的内容从翻页方向滑进来
    const card = $('tut-card');
    card.classList.remove('flip', 'flip-back');
    void card.offsetWidth;
    card.classList.add(back ? 'flip-back' : 'flip');
    t.place = '';
    this._tutTrack(true);
  }

  // 这一页要高亮的东西在屏幕上的矩形（没有 / 不在屏幕上就是 null）
  _tutRect(page) {
    const tg = page && page.target;
    if (!tg) return null;
    let r = null;
    if (tg.el) {
      const el = document.querySelector(tg.el);
      if (el && !el.hidden && el.getClientRects().length) {
        const b = el.getBoundingClientRect();
        if (b.width > 0 && b.height > 0) r = padRect({ left: b.left, top: b.top, right: b.right, bottom: b.bottom }, tg.pad ?? 6);
      }
    } else if (this._tut.resolve) {
      r = this._tut.resolve(tg);
    }
    if (!r || !Number.isFinite(r.left + r.top + r.right + r.bottom)) return null;
    // 限制在屏幕里（留 6 像素）；整个都在屏幕外就当没有
    const W = window.innerWidth;
    const H = window.innerHeight;
    if (r.right < 0 || r.left > W || r.bottom < 0 || r.top > H) return null;
    const m = 6;
    r = { left: Math.max(m, r.left), top: Math.max(m, r.top), right: Math.min(W - m, r.right), bottom: Math.min(H - m, r.bottom) };
    // 太小的东西给个最小尺寸，好看见
    const minS = 44;
    for (const [a, b] of [
      ['left', 'right'],
      ['top', 'bottom'],
    ]) {
      if (r[b] - r[a] < minS) {
        const c = (r[a] + r[b]) / 2;
        r[a] = c - minS / 2;
        r[b] = c + minS / 2;
      }
    }
    return r;
  }

  // 每帧：高亮框跟着目标走；卡片只在翻页 / 窗口变了的时候重新摆（不然会跟着移动的篮筐晃）
  _tutTrack(force = false) {
    const t = this._tut;
    if (!t) return;
    const r = this._tutRect(t.pages[t.i]);
    const root = $('tutorial');
    const spot = $('tut-spot');
    root.classList.toggle('has-spot', !!r);
    spot.hidden = !r;
    if (r) {
      const s = spot.style;
      s.left = `${r.left.toFixed(1)}px`;
      s.top = `${r.top.toFixed(1)}px`;
      s.width = `${(r.right - r.left).toFixed(1)}px`;
      s.height = `${(r.bottom - r.top).toFixed(1)}px`;
    }
    const key = `${t.i}|${window.innerWidth}x${window.innerHeight}|${r ? 1 : 0}`;
    if (!force && key === t.place) return;
    t.place = key;
    this._tutPlace(r);
  }

  // 卡片摆在高亮框旁边放得下的一侧（下 → 上 → 右 → 左），都放不下就压在它上面、靠离它中心远的那一头；没有高亮就居中
  _tutPlace(r) {
    const card = $('tut-card');
    const W = window.innerWidth;
    const H = window.innerHeight;
    const cw = card.offsetWidth;
    const ch = card.offsetHeight;
    const m = 12; // 离屏幕边
    const gap = 18; // 离高亮框（箭头在这条缝里）
    const clampX = (v) => Math.min(W - m - cw, Math.max(m, v));
    const clampY = (v) => Math.min(H - m - ch, Math.max(m, v));
    let x = (W - cw) / 2;
    let y = (H - ch) / 2;
    let side = 'none';
    if (r) {
      const cx = (r.left + r.right) / 2;
      const cy = (r.top + r.bottom) / 2;
      if (r.bottom + gap + ch <= H - m) {
        side = 'below';
        x = clampX(cx - cw / 2);
        y = r.bottom + gap;
      } else if (r.top - gap - ch >= m) {
        side = 'above';
        x = clampX(cx - cw / 2);
        y = r.top - gap - ch;
      } else if (r.right + gap + cw <= W - m) {
        side = 'right';
        x = r.right + gap;
        y = clampY(cy - ch / 2);
      } else if (r.left - gap - cw >= m) {
        side = 'left';
        x = r.left - gap - cw;
        y = clampY(cy - ch / 2);
      } else {
        x = clampX(cx - cw / 2);
        y = cy > H / 2 ? m : H - m - ch;
      }
      // 箭头对准目标中心
      card.style.setProperty('--ax', `${Math.min(cw - 26, Math.max(26, cx - x)).toFixed(0)}px`);
      card.style.setProperty('--ay', `${Math.min(ch - 26, Math.max(26, cy - y)).toFixed(0)}px`);
    }
    card.dataset.side = side;
    card.style.left = `${Math.round(x)}px`;
    card.style.top = `${Math.round(y)}px`;
  }

  _tutClose(skipped) {
    const t = this._tut;
    if (!t) return;
    cancelAnimationFrame(t.raf);
    this._tut = null;
    const root = $('tutorial');
    root.classList.add('out');
    this._tutHideT = setTimeout(() => {
      if (!this._tut) root.hidden = true;
    }, 240);
    if (t.onClose) t.onClose(skipped);
    setTimeout(() => this._showHint(true), 500);
  }

  // ---------- 加载 / 取景 ----------

  ready() {
    const loading = $('loading');
    loading.classList.add('out'); // 淡出，期间不挡点击
    setTimeout(() => {
      loading.hidden = true;
    }, 400);
    for (const id of ['hud', 'panel-toggle', 'hint']) {
      const el = $(id);
      if (el) el.hidden = false;
    }
    this._setPanel(false); // 调节面板默认收起，任何屏幕宽度都一样
    setTimeout(() => this._showHint(true), 700);
  }

  fail(message) {
    $('loading').classList.add('failed');
    $('loading-text').textContent = `加载失败：${message}`;
  }

  // 两边的空地放得下竖排 HUD 就用竖排（'col'），否则压成顶上两行（'bar'）。
  // 取景框（招牌顶 ~ 出币口）的宽高比大约 0.61，这里按 0.62 估，两边各要留出 HUD 宽度 + 一点余量；
  // frameCamera 里还会按实际取景结果再核一次
  _pickLayout() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    return w - 0.62 * h >= 2 * (COL_WIDTH + 27) && h >= 340 ? 'col' : 'bar';
  }

  _setLayout(mode) {
    this.layout = mode;
    document.body.dataset.layout = mode;
  }

  // HUD 常驻部分（关卡 / 硬币 / 进度 / 小球）在屏幕上占的范围。
  // 护栏、排队这些临时出现的小条不算，免得取景忽大忽小
  _hudRect() {
    let right = 0;
    let bottom = 0;
    for (const id of ['hud-main', 'hud-balls']) {
      const el = $(id);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      right = Math.max(right, r.right);
      bottom = Math.max(bottom, r.bottom);
    }
    return { right, bottom };
  }

  // 刘海 / 底部横条占掉的像素
  _safeArea() {
    if (!this._probe) {
      const p = document.createElement('div');
      p.style.cssText =
        'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;' +
        'padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)';
      document.body.appendChild(p);
      this._probe = p;
    }
    const cs = getComputedStyle(this._probe);
    return { top: parseFloat(cs.paddingTop) || 0, bottom: parseFloat(cs.paddingBottom) || 0 };
  }

  // 机器在屏幕上的左上角。view.frame 返回的是招牌顶的位置；机器底座比招牌宽，
  // 能拿到取景用的参考点就用它们算出真正的包围框
  _machineBox(view, fit) {
    let left = fit && Number.isFinite(fit.left) ? fit.left : 0;
    let top = fit && Number.isFinite(fit.top) ? fit.top : 0;
    const pts = view.framePoints;
    if (Array.isArray(pts) && typeof view.project === 'function') {
      for (const p of pts) {
        const q = view.project(p.x, p.y, p.z);
        if (Number.isFinite(q.x)) left = Math.min(left, q.x);
        if (Number.isFinite(q.y)) top = Math.min(top, q.y);
      }
    }
    return { left, top };
  }

  // 取景：底部没有按钮了，只留投币提示那一小条和安全区；HUD 竖排时在机器旁边，不用让；
  // 压成顶栏时如果压到机器，就把机器往下让
  frameCamera(view) {
    this._view = view;
    const bottom = this._safeArea().bottom + HINT_ROOM;
    let mode = this._pickLayout();
    this._setLayout(mode);
    let box = this._machineBox(view, view.frame({ bottom }));

    if (mode === 'col' && this._hudRect().right > box.left - 8) {
      // 机器比估计的宽，竖排会压到它：改用顶栏
      mode = 'bar';
      this._setLayout(mode);
    }
    if (mode === 'bar') {
      const hud = this._hudRect();
      const top = hud.bottom + 2;
      box = this._machineBox(view, view.frame({ top, bottom }));
      // 机器是被宽度卡住的（手机竖屏）：上下还有空，把顶上的空让给第三行小条，机器不会因此变小
      const spare = 2 * (box.top - top - 10);
      if (spare > 4) view.frame({ top: top + Math.min(spare, CHIP_ROW), bottom });
      // 提示条排在 HUD 下面（toast() 里还会按当时的 HUD 高度再量一次）
      document.documentElement.style.setProperty('--toast-top', `${Math.round(hud.bottom + 8)}px`);
    } else {
      // 竖排：提示条贴着屏幕顶（CSS 默认值）
      document.documentElement.style.removeProperty('--toast-top');
    }
  }
}

// 矩形往外扩 p 像素
function padRect(r, p) {
  return { left: r.left - p, top: r.top - p, right: r.right + p, bottom: r.bottom + p };
}

// 教程卡片上的小图标（内联 SVG，颜色在 style.css 里按 .tut-icon[data-icon] 给）
const svg = (body) => `<svg viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
const ICONS = {
  star: svg('<path fill="currentColor" d="M12 2.5l2.9 6.1 6.6.9-4.8 4.6 1.2 6.6L12 17.5l-5.9 3.2 1.2-6.6L2.5 9.5l6.6-.9z"/>'),
  coin: svg('<circle cx="12" cy="12" r="8.5" fill="currentColor" opacity=".25"/><circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="4.6" fill="none" stroke="currentColor" stroke-width="1.6"/>'),
  score: svg('<path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" d="M4 19h16M7 15l3-4 3 2.5L18 7"/><path fill="currentColor" d="M15.5 6H19v3.5z"/>'),
  basket: svg('<path fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" d="M3.5 9h17l-2.2 10H5.7z"/><path fill="none" stroke="currentColor" stroke-width="1.5" d="M8 9l1 10M12 9v10M16 9l-1 10M4.6 13.5h14.8"/><circle cx="12" cy="5" r="2.4" fill="currentColor"/>'),
  wheel: svg('<circle cx="12" cy="12" r="8.6" fill="none" stroke="currentColor" stroke-width="2"/><path fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" d="M12 3.4v17.2M3.4 12h17.2M5.9 5.9l12.2 12.2M18.1 5.9L5.9 18.1"/><circle cx="12" cy="12" r="2.6" fill="currentColor"/>'),
  ball: svg('<circle cx="8" cy="13" r="5" fill="#ff4d63"/><circle cx="16.5" cy="11" r="5" fill="#4d9dff"/><circle cx="6.5" cy="11.3" r="1.3" fill="#fff" opacity=".8"/><circle cx="15" cy="9.3" r="1.3" fill="#fff" opacity=".8"/>'),
  keys: svg('<rect x="2.5" y="12" width="6" height="6" rx="1.4" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="9" y="12" width="6" height="6" rx="1.4" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="15.5" y="12" width="6" height="6" rx="1.4" fill="none" stroke="currentColor" stroke-width="1.6"/><rect x="9" y="5" width="6" height="6" rx="1.4" fill="none" stroke="currentColor" stroke-width="1.6"/><path fill="currentColor" d="M12 6.6l1.6 2.2h-3.2zM4.1 15l2.2-1.6v3.2zM19.9 15l-2.2-1.6v3.2z"/>'),
  gear: svg('<circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="1.8"/><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" d="M12 2.8l1.6 2.4 2.8-.7.6 2.8 2.6 1.2-1.1 2.6 1.1 2.6-2.6 1.2-.6 2.8-2.8-.7L12 21.2l-1.6-2.4-2.8.7-.6-2.8-2.6-1.2 1.1-2.6-1.1-2.6L7 9.1l.6-2.8 2.8.7z"/>'),
  vault: svg('<rect x="4" y="4" width="16" height="11" rx="1.5" fill="none" stroke="currentColor" stroke-width="2"/><path fill="currentColor" d="M8 15h8l-2 5h-4z"/><circle cx="9" cy="11" r="1.8" fill="currentColor"/><circle cx="13" cy="10.5" r="1.8" fill="currentColor"/><circle cx="15.5" cy="12" r="1.5" fill="currentColor" opacity=".7"/>'),
  goldball: svg('<circle cx="7" cy="14" r="3.6" fill="#ff4d63"/><circle cx="12" cy="8" r="3.6" fill="#ffc23a"/><circle cx="17" cy="14" r="3.6" fill="#4d9dff"/><circle cx="11" cy="7" r="1" fill="#fff" opacity=".85"/>'),
  rain: svg('<path fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" d="M4 15h16l-2 5H6z"/><circle cx="7" cy="5" r="1.8" fill="currentColor"/><circle cx="12.5" cy="8" r="1.8" fill="currentColor"/><circle cx="17" cy="4" r="1.8" fill="currentColor"/><circle cx="10" cy="12" r="1.5" fill="currentColor" opacity=".7"/>'),
};

// 主要靠触屏操作的设备？（有鼠标 / 触控板的触屏笔记本算键盘设备）
function detectTouch() {
  const mq = (q) => typeof matchMedia === 'function' && matchMedia(q).matches;
  if (mq('(pointer: coarse)')) return true;
  if ((navigator.maxTouchPoints || 0) > 0 && !mq('(any-pointer: fine)')) return true;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
}
