// 主菜单（入口）：不带 ?level=N 打开网页时显示（见 src/entry.js）。
// 只依赖这个文件夹里的东西 + prefs.js + perf.js，不碰 three / Rapier / 关卡配置，所以打开就能看到。
//
// 结构：
//   背景      两层「选中那一关的实景截图」做高斯模糊（CSS filter），换关时两层交叉淡入淡出，上面压一层暗色 + 主题色渐变
//   标题      推币机 COIN PUSHER（招牌灯泡 + 金色大字）
//   选关      六张卡片排成一条，选中的那张居中放大；← → / 点卡片 / 左右滑 换，点已经选中的卡片 = 开始
//   三个按钮  设置（音效、画质、重新显示教程）· 开始游戏 · 关于（作者、仓库、反馈、声明）
// 开始游戏：地址改成 ?level=N（pushState），拆掉菜单，再动态 import main.js 进关（和直接打开 ?level=N 走同一条路）。
import './menu.css';
import { MENU_LEVELS } from './levels.js';
import { PERF_PRESETS, loadPerfMode, savePerfMode } from '../perf.js';
import { loadLastLevel, loadSound, saveSound, resetTutorials, tutorialSeenCount } from '../prefs.js';

// 预览图：src/menu/previews/levelN.webp（截图模式生成，见 NOTES 第 23 节）。vite 打包时给的是相对地址，子路径下也能用
const SHOTS = {};
for (const [path, url] of Object.entries(import.meta.glob('./previews/level*.webp', { eager: true, import: 'default' }))) {
  const m = /level(\d+)\.webp$/.exec(path);
  if (m) SHOTS[Number(m[1])] = url;
}

const REPO = 'https://github.com/QiqianFu/coin_machine';

// ---------- 图标（内联 SVG） ----------
const ICON = {
  gear:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></g></svg>',
  play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M8 5.2v13.6a1 1 0 0 0 1.52.85l10.9-6.8a1 1 0 0 0 0-1.7L9.52 4.35A1 1 0 0 0 8 5.2z"/></svg>',
  info:
    '<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="12" r="9.2"/><path d="M12 11v5.6"/></g><circle cx="12" cy="7.6" r="1.25" fill="currentColor"/></svg>',
  close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  prev: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  next: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  user: '<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="8.5" r="3.6"/><path d="M4.8 20c.9-3.6 3.7-5.6 7.2-5.6s6.3 2 7.2 5.6"/></g></svg>',
  repo: '<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M8.5 8L4.5 12l4 4M15.5 8l4 4-4 4M13.5 5.5l-3 13"/></g></svg>',
  bug: '<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 5.5h16v10H11l-4.5 3.5v-3.5H4z"/><path d="M8.5 10.5h7"/></g></svg>',
  shield: '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" d="M12 3l7 3v5.5c0 4.4-2.9 8-7 9.5-4.1-1.5-7-5.1-7-9.5V6z"/><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M9 12l2.2 2.2L15.5 10"/></svg>',
};

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function cardHtml(l, last) {
  const shot = SHOTS[l.id];
  const img = shot
    ? `<img src="${shot}" alt="" draggable="false" decoding="async" />`
    : `<span class="mm-noshot">LEVEL ${l.id}</span>`; // 还没截图：只有主题色渐变
  return `
    <li class="mm-slot">
      <button type="button" class="mm-card" role="option" aria-selected="false" data-id="${l.id}"
        style="--accent:${l.accent};--accent2:${l.accent2}" aria-label="第 ${l.id} 关 ${esc(l.name)}：${esc(l.tagline)}">
        <span class="mm-thumb">${img}<span class="mm-theme">${esc(l.theme)}</span>${
          l.id === last ? '<span class="mm-last">上次玩到</span>' : ''
        }</span>
        <span class="mm-info">
          <span class="mm-lv">LEVEL ${l.id}</span>
          <span class="mm-name">${esc(l.name)}</span>
          <span class="mm-en">${esc(l.en)}</span>
          <span class="mm-line">${esc(l.tagline)}</span>
        </span>
      </button>
    </li>`;
}

function template(last) {
  // 背景上飘几枚金币（纯装饰，减少动效时不动）
  const coins = Array.from({ length: 9 }, (_, i) => `<i class="coin" style="--i:${i}"></i>`).join('');
  return `
  <div class="mm-bg" aria-hidden="true">
    <i class="mm-bg-img"></i><i class="mm-bg-img"></i><i class="mm-bg-shade"></i>
  </div>
  <div class="mm-coins" aria-hidden="true">${coins}</div>
  <main class="mm-main">
    <header class="mm-title">
      <span class="mm-bulbs" aria-hidden="true"></span>
      <h1><span class="mm-logo">推币机</span><span class="mm-sub">COIN PUSHER</span></h1>
      <p class="mm-tag">六台主题推币机 · 台面上每一枚硬币都是真物理</p>
    </header>

    <section class="mm-select" aria-label="选择关卡">
      <button type="button" class="mm-arrow prev" aria-label="上一关" title="上一关（←）">${ICON.prev}</button>
      <div class="mm-viewport">
        <ol class="mm-track" role="listbox" aria-label="关卡">${MENU_LEVELS.map((l) => cardHtml(l, last)).join('')}</ol>
      </div>
      <button type="button" class="mm-arrow next" aria-label="下一关" title="下一关（→）">${ICON.next}</button>
    </section>
    <div class="mm-dots" aria-hidden="true">${MENU_LEVELS.map(() => '<i></i>').join('')}</div>

    <nav class="mm-actions" aria-label="主菜单">
      <button type="button" class="mm-round" id="mm-open-settings" aria-haspopup="dialog">${ICON.gear}<span>设置</span></button>
      <button type="button" class="mm-start" id="mm-start">
        <span class="mm-start-ico">${ICON.play}</span>
        <span class="mm-start-txt"><b>开始游戏</b><small id="mm-start-sub"></small></span>
      </button>
      <button type="button" class="mm-round" id="mm-open-about" aria-haspopup="dialog">${ICON.info}<span>关于</span></button>
    </nav>
    <p class="mm-keys" aria-hidden="true"><kbd>←</kbd><kbd>→</kbd> 选关　<kbd>Enter</kbd> 开始</p>
  </main>

  <div class="mm-modal" id="mm-settings" hidden>
    <section class="mm-sheet" role="dialog" aria-modal="true" aria-labelledby="mm-settings-title">
      <header class="mm-sheet-head">
        <h2 id="mm-settings-title">设置</h2>
        <button type="button" class="mm-x" data-close aria-label="关闭" title="关闭（Esc）">${ICON.close}</button>
      </header>
      <h3>音效</h3>
      <div class="mm-seg" id="mm-sound">
        <button type="button" data-sound="1">开</button>
        <button type="button" data-sound="0">关</button>
      </div>
      <h3>画质</h3>
      <div class="mm-seg" id="mm-perf">${Object.entries(PERF_PRESETS)
        .map(([k, p]) => `<button type="button" data-perf="${k}">${esc(p.label)}</button>`)
        .join('')}</div>
      <p class="mm-note" id="mm-perf-desc"></p>
      <h3>新手教程</h3>
      <button type="button" class="mm-wide" id="mm-tut-reset">重新显示所有关卡的教程</button>
      <p class="mm-note" id="mm-tut-note"></p>
      <p class="mm-foot">视角、物理调节和作弊按钮在关卡里右上角的设置面板。</p>
    </section>
  </div>

  <div class="mm-modal" id="mm-about" hidden>
    <section class="mm-sheet" role="dialog" aria-modal="true" aria-labelledby="mm-about-title">
      <header class="mm-sheet-head">
        <h2 id="mm-about-title">关于</h2>
        <button type="button" class="mm-x" data-close aria-label="关闭" title="关闭（Esc）">${ICON.close}</button>
      </header>
      <ul class="mm-links">
        <li>${ICON.user}<span><small>作者</small><a href="https://github.com/QiqianFu" target="_blank" rel="noopener noreferrer">QiqianFu</a>（GitHub）</span></li>
        <li>${ICON.repo}<span><small>项目仓库</small><a href="${REPO}" target="_blank" rel="noopener noreferrer">github.com/QiqianFu/coin_machine</a></span></li>
        <li>${ICON.bug}<span><small>意见和 bug</small>请到仓库的 <a href="${REPO}/issues" target="_blank" rel="noopener noreferrer">Issues</a> 反馈</span></li>
      </ul>
      <h3>${ICON.shield}声明</h3>
      <p class="mm-claim">本游戏纯属娱乐。游戏里的硬币和积分都是虚拟的，不涉及真实货币，不能兑换任何奖品，不是赌博。</p>
      <p class="mm-foot">用 three.js 和 Rapier 制作。</p>
    </section>
  </div>`;
}

export function showMenu() {
  document.title = '推币机 COIN PUSHER';
  const last = loadLastLevel();
  const root = document.createElement('div');
  root.id = 'menu';
  root.className = 'mm';
  root.innerHTML = template(last);
  document.body.appendChild(root);

  const $ = (sel) => root.querySelector(sel);
  const cards = [...root.querySelectorAll('.mm-card')];
  const dots = [...root.querySelectorAll('.mm-dots i')];
  const track = $('.mm-track');
  const viewport = $('.mm-viewport');
  const bgs = [...root.querySelectorAll('.mm-bg-img')];
  let front = 0; // 现在显示的是哪一层背景
  let index = Math.max(
    0,
    MENU_LEVELS.findIndex((l) => l.id === last),
  );
  const cleanups = [];
  const on = (target, type, fn, opt) => {
    target.addEventListener(type, fn, opt);
    cleanups.push(() => target.removeEventListener(type, fn, opt));
  };

  // 选中的卡片居中：整条平移，不用原生滚动（换关的动画和键盘 / 滑动一致）
  const center = (instant) => {
    const c = cards[index];
    const x = viewport.clientWidth / 2 - (c.offsetLeft + c.offsetWidth / 2);
    if (instant) track.style.transition = 'none';
    track.style.transform = `translate3d(${x.toFixed(1)}px,0,0)`;
    if (instant) {
      void track.offsetWidth;
      track.style.transition = '';
    }
  };

  // 背景：两层轮流，新的那层换图后淡入
  const setBg = (l, instant) => {
    const url = SHOTS[l.id];
    const next = instant ? front : 1 - front;
    const el = bgs[next];
    el.style.backgroundImage = url ? `url("${url}")` : ''; // 没截图就用 CSS 里的主题色渐变
    el.style.setProperty('--accent', l.accent);
    el.style.setProperty('--accent2', l.accent2);
    if (instant) {
      el.classList.add('on');
      return;
    }
    bgs[front].classList.remove('on');
    el.classList.add('on');
    front = next;
  };

  const select = (i, instant = false) => {
    i = Math.max(0, Math.min(cards.length - 1, i)); // 两头不绕回去（和滑动的手感一致）
    const changed = i !== index;
    index = i;
    const l = MENU_LEVELS[i];
    cards.forEach((c, k) => {
      c.classList.toggle('on', k === i);
      c.setAttribute('aria-selected', k === i ? 'true' : 'false');
      c.tabIndex = k === i ? 0 : -1;
    });
    dots.forEach((d, k) => d.classList.toggle('on', k === i));
    $('.mm-arrow.prev').disabled = i === 0;
    $('.mm-arrow.next').disabled = i === cards.length - 1;
    root.style.setProperty('--accent', l.accent);
    root.style.setProperty('--accent2', l.accent2);
    $('#mm-start-sub').textContent = `LEVEL ${l.id} · ${l.name}`;
    center(instant);
    if (changed || instant) setBg(l, instant);
  };

  // ---------- 进关 ----------
  let started = false;
  const start = () => {
    if (started) return;
    started = true;
    const id = MENU_LEVELS[index].id;
    const url = new URL(location.href);
    url.searchParams.set('level', String(id));
    history.pushState({ level: id }, '', url);
    for (const fn of cleanups) fn();
    root.remove();
    document.documentElement.dataset.mode = 'game';
    import('../main.js').catch((err) => {
      console.error(err);
      location.reload();
    });
  };

  // ---------- 弹窗（设置 / 关于） ----------
  let modal = null;
  let opener = null;
  const openModal = (id, from) => {
    closeModal();
    modal = $(id);
    opener = from || null;
    modal.hidden = false;
    const x = modal.querySelector('[data-close]');
    if (x) x.focus({ preventScroll: true });
  };
  const closeModal = () => {
    if (!modal) return;
    modal.hidden = true;
    modal = null;
    if (opener) opener.focus({ preventScroll: true });
    opener = null;
  };
  for (const m of root.querySelectorAll('.mm-modal')) {
    m.addEventListener('click', (e) => {
      if (e.target === m || e.target.closest('[data-close]')) closeModal();
    });
  }
  $('#mm-open-settings').addEventListener('click', (e) => openModal('#mm-settings', e.currentTarget));
  $('#mm-open-about').addEventListener('click', (e) => openModal('#mm-about', e.currentTarget));
  $('#mm-start').addEventListener('click', start);

  // 设置：音效（存起来，进关后 main.js 读）、画质（perf.js 那一套）、重新显示教程
  const soundBtns = [...root.querySelectorAll('[data-sound]')];
  const showSound = () => {
    const v = loadSound() ? '1' : '0';
    for (const b of soundBtns) {
      b.classList.toggle('on', b.dataset.sound === v);
      b.setAttribute('aria-pressed', b.dataset.sound === v ? 'true' : 'false');
    }
  };
  for (const b of soundBtns) {
    b.addEventListener('click', () => {
      saveSound(b.dataset.sound === '1');
      showSound();
    });
  }
  showSound();

  const perfBtns = [...root.querySelectorAll('[data-perf]')];
  const showPerf = () => {
    const mode = loadPerfMode();
    for (const b of perfBtns) {
      b.classList.toggle('on', b.dataset.perf === mode);
      b.setAttribute('aria-pressed', b.dataset.perf === mode ? 'true' : 'false');
    }
    const p = PERF_PRESETS[mode];
    $('#mm-perf-desc').textContent = p
      ? `${p.fps} 帧 · 分辨率 ×${Math.min(window.devicePixelRatio || 1, p.dpr).toFixed(2)} · 阴影${p.shadows ? '开' : '关'}`
      : '';
  };
  for (const b of perfBtns) {
    b.addEventListener('click', () => {
      savePerfMode(b.dataset.perf);
      showPerf();
    });
  }
  showPerf();

  const tutBtn = $('#mm-tut-reset');
  const showTut = (done) => {
    const n = tutorialSeenCount();
    tutBtn.disabled = n === 0;
    $('#mm-tut-note').textContent = done
      ? '好了，进每一关都会先走一遍教程。'
      : n
        ? `已经看过 ${n} 关的教程；点一下，下次进关时重新弹出。`
        : '每关第一次进去都会自动弹出教程。';
  };
  tutBtn.addEventListener('click', () => {
    resetTutorials();
    showTut(true);
  });
  showTut(false);

  // ---------- 选关的操作：点、键盘、滑 ----------
  $('.mm-arrow.prev').addEventListener('click', () => select(index - 1));
  $('.mm-arrow.next').addEventListener('click', () => select(index + 1));

  let swiped = false; // 刚滑过：这次松手不算点卡片
  cards.forEach((c, k) => {
    c.addEventListener('click', () => {
      if (swiped) return;
      if (k === index) start(); // 点已经选中的那张 = 开始
      else select(k);
    });
  });

  // 左右滑（触屏和鼠标拖都行）：在选关区域或背景上横着滑超过 40px 就换一关
  let sx = 0;
  let sy = 0;
  let sid = null;
  on(root, 'pointerdown', (e) => {
    if (modal || e.button > 0 || e.target.closest('.mm-actions, .mm-arrow')) return;
    sid = e.pointerId;
    sx = e.clientX;
    sy = e.clientY;
    swiped = false;
  });
  on(root, 'pointerup', (e) => {
    if (e.pointerId !== sid) return;
    sid = null;
    const dx = e.clientX - sx;
    const dy = e.clientY - sy;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.3) {
      swiped = true;
      select(index + (dx < 0 ? 1 : -1));
      setTimeout(() => (swiped = false), 0); // 紧跟着的 click 吃掉
    }
  });
  on(root, 'pointercancel', () => (sid = null));

  on(window, 'keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (modal) {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeModal();
      }
      return;
    }
    const onButton = e.target instanceof Element && e.target.closest('button, a') && !e.target.closest('.mm-card');
    switch (e.key) {
      case 'ArrowLeft':
      case 'a':
      case 'A':
        e.preventDefault();
        select(index - 1);
        cards[index].focus({ preventScroll: true });
        break;
      case 'ArrowRight':
      case 'd':
      case 'D':
        e.preventDefault();
        select(index + 1);
        cards[index].focus({ preventScroll: true });
        break;
      case 'Enter':
        if (onButton) return; // 焦点在设置 / 关于按钮上：让按钮自己处理
        e.preventDefault();
        start();
        break;
    }
  });
  on(window, 'resize', () => center(true));
  // 字体 / 图片撑开卡片之后再对一次中
  on(window, 'load', () => center(true));

  select(index, true);
  // 返回键回到菜单（进关时用的是 pushState）：整页重新加载
  return { select: (id) => select(MENU_LEVELS.findIndex((l) => l.id === id)), start };
}
