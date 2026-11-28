// 游戏入口：把物理（sim）、规则（rules）、画面（view）、界面（ui）、音效（sfx）接在一起。
// 奖励规则（转盘、特殊状态、出币口排队）在 rules.js，这里只把它的事件变成音效 / 火花 / 提示；
// 界面相关的 DOM 操作都在 ui.js，这里只通过 ui 的接口调用。
import RAPIER from '@dimforge/rapier3d-compat';
import { Sim } from './sim.js';
import { View } from './view.js';
import { Ui } from './ui.js';
import { Rules } from './rules.js';
import { prizeLabel } from './prize.js';
import { Sfx } from './audio.js';
import { PERF_PRESETS, loadPerfMode, savePerfMode } from './perf.js';
import { tutorialPages, tutorialSeen, markTutorialSeen } from './tutorial.js';
import { LEVEL_KEY, loadSound } from './prefs.js';

// 关卡列表：自动收集 levels/level*.entry.js（每关一个，导出 { cfg, init, wheel, view? }），按 cfg.id 排序。
// 加新关卡只要加文件，不用改这里
const LEVELS = Object.values(import.meta.glob('./levels/level*.entry.js', { eager: true }))
  .map((m) => m.default)
  .sort((a, b) => a.cfg.id - b.cfg.id);

// 玩哪一关：地址栏的 ?level=N 优先，否则接着上次玩的那一关（存在 localStorage 里，主菜单也读它来默认选中）。
// 不带 ?level 时 entry.js 显示的是主菜单，正常不会走到「接着上次」那一支
function pickLevel() {
  const q = Number(new URLSearchParams(location.search).get('level'));
  let n = q;
  if (!(n >= 1)) {
    try {
      n = Number(localStorage.getItem(LEVEL_KEY));
    } catch {
      n = 1;
    }
  }
  n = Math.floor(n) || 1;
  if (!LEVELS.some((l) => l.cfg.id === n)) n = LEVELS[0].cfg.id; // 没有这一关就回到第一关
  try {
    localStorage.setItem(LEVEL_KEY, String(n));
  } catch {
    // 无痕模式之类存不了就算了
  }
  return n;
}
// 换关：直接换地址重新加载，物理世界和画面都从头建
function gotoLevel(n) {
  const url = new URL(location.href);
  url.searchParams.set('level', String(n));
  location.href = url.toString();
}
// 回主菜单：去掉 ?level（和截图模式的参数）重新加载，entry.js 就会显示主菜单，默认选中刚才这一关
function gotoMenu() {
  const url = new URL(location.href);
  for (const k of ['level', 'capture']) url.searchParams.delete(k);
  location.href = url.toString();
}

const ui = new Ui();

async function boot() {
  await RAPIER.init();
  const level = pickLevel();
  const entry = LEVELS.find((l) => l.cfg.id === level);
  const { cfg, init, wheel, view: viewExt } = entry;

  const sim = new Sim(RAPIER, cfg);
  if (init) {
    // 开局用预先模拟好的固定台面
    sim.loadSnapshot(init);
  } else {
    sim.prefill();
    sim.warmup(2);
  }
  // 开局默认有 1 个红球和 1 个蓝球，落在第二层的随机位置
  for (const color of cfg.rules.startBalls || []) sim.spawnBall(color, 'bed');
  sim.warmup(1.2);

  const view = new View(document.getElementById('scene'), sim, cfg, wheel, viewExt || null);
  const sfx = new Sfx();
  sfx.enabled = loadSound(); // 音效开关存在浏览器里（主菜单的设置和关卡里的设置面板共用）
  const game = new Game(cfg, wheel, sim, view, sfx, ui, entry.tutorial);
  window.__game = game; // 方便在控制台里调试
  // 着色器预热（见 view.prewarm）：在设好画质之后、加载画面淡出之前。地址里带 ?nowarm 可以关掉，对比用
  if (!new URLSearchParams(location.search).has('nowarm')) view.prewarm();
  import('./perfProbe.js').then((m) => m.installPerfProbe(game)); // 性能探针：__game.hitches() / perfReport() / perfAB()

  // 截图模式（只在开发时用：?level=N&capture=1，生成主菜单的预览图，见 src/capture.js 和 NOTES 第 23 节）：
  // 不显示界面、不弹教程，摆好机位推几秒画面再导出。正常进关不会加载 capture.js
  const capture = new URLSearchParams(location.search).get('capture');
  if (capture) {
    ui.ready();
    ui.onResize(() => view.resize());
    const { runCapture } = await import('./capture.js');
    await runCapture(game, capture, LEVELS.map((l) => l.cfg.id));
  } else {
    ui.ready();
    ui.onResize(() => view.resize());
    ui.frameCamera(view);
    // 第一次进这一关：等加载画面淡出后自动走一遍新手教程（看过的记在 localStorage，设置里可以再看）
    if (!tutorialSeen(cfg.id)) setTimeout(() => game.showTutorial(), 650);
  }

  let last = performance.now();
  const loop = (now) => {
    requestAnimationFrame(loop);
    // 帧率上限（见 perf.js）：还没到下一帧的时间就跳过，这一轮什么都不算
    const elapsed = now - last;
    if (elapsed < game.frameInterval - 1.5) return;
    last = now;
    game.frame(Math.min(elapsed / 1000, 0.1));
  };
  requestAnimationFrame(loop);
}

class Game {
  constructor(cfg, wheelCfg, sim, view, sfx, ui, tutorial = null) {
    this.cfg = cfg;
    this.tutorial = tutorial; // 关卡入口自己给的教程页（可选，见 tutorial.js）
    this.wheelCfg = wheelCfg;
    this.sim = sim;
    this.view = view;
    this.sfx = sfx;
    this.ui = ui;
    // 余额、小球、转盘、特殊状态、出币口排队都在规则模块里；这里只负责把它的事件变成音效 / 火花 / 提示
    this.rules = new Rules(cfg, wheelCfg, sim);

    this.over = false;
    this.acc = 0;
    this.physMs = 0;
    this.fps = 60;
    this.perfT = 0;

    ui.bindInput({ onPress: () => this.tryDrop(), onUnlock: () => sfx.unlock() });
    this.frameInterval = 1000 / 60;
    this.setPerf(loadPerfMode());
    const skin = wheelCfg.ballSkin || {};
    const ballName = (c) => (skin[c] && skin[c].name) || (c === 'red' ? '红球' : '蓝球');
    const superName = wheelCfg.superName || '超级转盘';
    ui.bindPanel({
      sim,
      sfx,
      onResetCamera: () => ui.frameCamera(view),
      onTutorial: () => this.showTutorial(),
      onMenu: gotoMenu,
      perf: { presets: PERF_PRESETS, mode: this.perfMode, onChange: (m) => this.setPerf(m) },
      levels: { list: LEVELS.map((l) => ({ id: l.cfg.id, name: l.cfg.name })), current: cfg.id, onChange: gotoLevel },
      cheats: {
        labels: { super: superName, red: `集满${ballName('red')}`, blue: `集满${ballName('blue')}` },
        titles: {
          coins: '手里的硬币 +20',
          score: '积分 +100',
          spin: '不用进筐，直接抽奖一次',
          super: `直接进入${superName}`,
          red: `补满${ballName('red')}，进入${wheelCfg.red.name}`,
          blue: `补满${ballName('blue')}，进入${wheelCfg.blue.name}`,
          clear: '积分直接补到过关',
          gold: '台面上方掉一个金球（推下前沿 +分，点亮金灯）',
          finale: '直接排一次金库大奖（三轴老虎机 → 开闸倒币）',
          restart: '恢复开局：硬币、积分、小球、台面全部重来',
        },
        run: (name) => this.cheat(name),
      },
    });
    ui.setLevel({ id: cfg.id, name: cfg.name, subtitle: cfg.subtitle, goal: cfg.rules.goal, ballSkin: wheelCfg.ballSkin });
    this._renderHud();
  }

  _ballName(c) {
    const skin = this.wheelCfg.ballSkin || {};
    return (skin[c] && skin[c].name) || (c === 'red' ? '红球' : c === 'blue' ? '蓝球' : '金球');
  }

  // 方便在控制台里看
  get balance() {
    return this.rules.balance;
  }
  get won() {
    return this.rules.won;
  }
  get score() {
    return this.rules.score;
  }
  get balls() {
    return this.rules.balls;
  }
  get wheel() {
    return this.rules.wheel;
  }

  // ---------- 规则 → 表现 ----------

  // 玩家投一枚：登记到出币口的队列里，真正出币（和扣币）在 rules.step() 里，见 'drop' 事件
  tryDrop() {
    if (this.over) return false;
    return this.rules.playerDrop();
  }

  // 出币口的位置（出币的火花喷在这里）：顶罩下沿、两根雨刷的轴心之间
  // 没有钉板的关卡由扩展给出自己的出币口位置（sim.ext.outletPos()），没给就用背板上方正中
  _chuteTip() {
    const sim = this.sim;
    if (sim.ext && sim.ext.outletPos) return sim.ext.outletPos();
    if (!sim.inlet) return { x: 0, y: this.cfg.geo.sideH + 2, z: this.cfg.geo.backWallZ + 0.6 };
    return { x: sim.inlet.x, y: this.cfg.geo.topY - 0.15, z: sim.layout.glassZ1 + 0.3 };
  }

  _handleEvents() {
    const { rules, sfx, view, ui } = this;
    const frontZ = this.cfg.geo.bedFrontZ;
    // 显示器的位置（抽奖结果、特殊状态的火花喷在这里）：主题地形的关卡显示器嵌在山上（view.screenCenter()）
    const sc = view.screenCenter ? view.screenCenter() : null;
    const screenX = sc ? sc.x : 0;
    const screenZ = sc ? sc.z : this.sim.layout.glassZ1 + 0.3;
    const basketY = sc ? sc.y - 1.6 : this.sim.layout.hasBoard ? this.cfg.geo.basket.y : this.cfg.geo.topY * 0.6;
    const vext = view.ext && view.ext.onEvent ? view.ext : null;
    const fview = view.finale; // 终极大奖的画面（金库、飘台、老虎机）
    let ticked = false;

    for (const e of rules.events) {
      // 关卡自己的画面扩展也看一眼每个事件（高亮自己的机关之类）
      if (vext) vext.onEvent(e);
      if (fview) fview.onEvent(e);
      switch (e.type) {
        case 'drop': {
          view.kickWiper(0);
          if (e.who === 'player') {
            sfx.drop();
          } else {
            // 奖励 / 狂热的硬币：出口喷一点火花，欠得越多喷得越多
            const tip = this._chuteTip();
            const fever = e.who === 'fever';
            view.burst(tip.x, tip.y, tip.z, fever ? 6 : e.left >= 20 ? 6 : 3, fever ? 0xff5060 : 0xffd060, 2.5);
            if (fever) sfx.feverShot();
            else sfx.payout(e.left);
          }
          break;
        }
        case 'basket': {
          if (e.effect === 'spin') {
            // 穿过篮筐：后面的屏幕开始抽奖（连续进筐会排队依次转）；有转盘塔的关卡是塔顶放一个球
            sfx.basket();
            view.flashBasket();
            view.burst(e.x, e.y, e.z + 0.4, 22, 0xff9a3c, 5);
            this._float('进筐！', e.x, e.y + 0.9, e.z + 0.3, 'basket');
          } else if (e.effect === 'fever') {
            sfx.feverHit();
            view.flashBasket();
            view.burst(e.x, e.y, e.z + 0.4, 34, 0xff4050, 6);
            this._float(`进筐 +${e.pay}${rules.unit('red')}`, e.x, e.y + 0.9, e.z + 0.3, 'basket');
          } else {
            // 不是从出币口出来的硬币（正常没有）：只溅一点火星
            view.burst(e.x, e.y, e.z + 0.4, 4, 0x8a8a9a, 2);
          }
          break;
        }
        case 'win': {
          sfx.win(e.value);
          view.burst(e.x, 0.2, frontZ + 0.2, 8, 0xffd060);
          // 前沿掉一枚：硬币进余额，另加 1 分（金库时间里 ×mult，见 'score'）
          this._float(`+${e.value}币 +${e.mult || 1}分`, e.x, 0.6, frontZ + 0.3, e.mult > 1 ? 'gold' : '');
          ui.pop();
          break;
        }
        case 'ball': {
          if (e.color === 'gold') {
            // 金球：一笔积分 + 点亮终极大奖的金灯
            sfx.win(8);
            view.burst(e.x, 0.2, frontZ + 0.2, 40, 0xffc23a, 6);
            this._float(`金球 +${e.points}分`, e.x, 0.6, frontZ + 0.3, 'big gold');
            break;
          }
          // 小球从出币口掉出来：收集一个
          const red = e.color === 'red';
          const skin = (this.wheelCfg.ballSkin || {})[e.color] || {};
          const name = skin.name || (red ? '红球' : '蓝球'); // 有的关卡给小球换了名字（wheelCfg.ballSkin）
          sfx.win(5);
          view.burst(e.x, 0.2, frontZ + 0.2, 30, red ? 0xff5060 : 0x50a0ff);
          this._float(`${name} +1`, e.x, 0.6, frontZ + 0.3, skin.name ? 'big' : red ? 'big red' : 'big blue');
          if (e.ready) ui.toast(`${name}集齐！`, 'super');
          break;
        }
        case 'lost':
          sfx.lost();
          // 被金库的提升管收走了（金库满了就是真漏掉）
          this._float(e.vault ? '进金库' : '漏掉', e.x, 1.0, e.z, e.vault ? 'lost vault' : 'lost');
          break;
        case 'vaultArrive':
          sfx.vaultIn();
          break;
        case 'lamp': {
          const nm = this._ballName(e.color);
          if (e.complete) {
            ui.toast(`三盏灯全亮！${this.rules.finale.c.name}来了`, 'super');
            sfx.fanfare();
          } else {
            const n = Object.values(e.lamps).filter(Boolean).length;
            ui.toast(`${nm}灯亮了 · ${this.rules.finale.c.name} ${n}/3`, 'gold');
          }
          break;
        }
        case 'finale': {
          const fc = this.rules.finale.c;
          if (e.phase === 'queued' && e.why === 'super') ui.toast(`超级大奖！追加一次${fc.name}`, 'super');
          else if (e.phase === 'start') {
            ui.toast(`${fc.name} ${fc.en}！`, 'super');
            sfx.finaleEnter();
          } else if (e.phase === 'reelStop') sfx.reelStop(e.reel);
          else if (e.phase === 'reach') {
            ui.toast('听牌！', 'super');
            sfx.reach();
          } else if (e.phase === 'result') {
            ui.toast(e.outcome.label, 'super');
            sfx.prize(e.key === 'none' || e.key === 'pair' ? 'big' : 'jackpot');
            if (e.key !== 'none' && e.key !== 'pair') sfx.fanfare();
          } else if (e.phase === 'pour') {
            sfx.vaultOpen();
            const f = this.rules.finale;
            ui.toast(e.n > 0 ? `金库开闸！倒出 ${e.n} 枚 · 金库时间 积分 ×${f.mult}` : `金库是空的 · 金库时间 积分 ×${f.mult}`, 'super');
          }
          break;
        }
        case 'vaultTimeEnd':
          ui.toast('金库时间结束', '');
          break;
        case 'tick':
          ticked = true;
          break;
        case 'ballFeed':
          sfx.ballFeed();
          break;
        case 'spinStart':
          sfx.spinStart(e.mode === 'super');
          break;
        case 'wheelMode':
          if (e.mode === 'super') sfx.superEnter();
          break;
        case 'result': {
          const r = e.seg.reward;
          const sup = e.mode === 'super';
          // 实体转盘（有转盘塔的关卡）：结果带着洞口的位置，火花喷在洞口，塔上那个洞高亮
          const phys = e.x !== undefined;
          if (phys && view.tower) view.tower.flash(sup ? 1 : 0, e.index);
          if (r.super) {
            // 这一格本身不发东西：虚拟转盘会自动接着转超级转盘；实体转盘是球掉到第二层
            ui.toast(phys ? e.seg.label : '超级转盘！', 'super');
            sfx.prize('super');
            if (phys) view.burst(e.x, e.y + 0.3, e.z, 50, 0xffc23a, 6);
          } else {
            ui.toast(e.seg.label, sup ? 'super' : '');
            sfx.prize(e.seg.jackpot ? 'jackpot' : sup ? 'big' : 'normal');
            if (phys) {
              const color = r.ball === 'red' ? 0xff5060 : r.ball === 'blue' ? 0x50a0ff : 0xffc23a;
              view.burst(e.x, e.y + 0.3, e.z, e.seg.jackpot ? 90 : sup ? 50 : 24, color, sup ? 6 : 4.5);
              // 有硬币奖就飘「+5分 +5币」，否则飘格子上的字（格子文字可能分行，并成一行）
              const txt = r.coins ? prizeLabel(r) : String(e.seg.text ?? '').replace(/\n/g, ' ');
              this._float(txt, e.x, e.y + 1.0, e.z, r.ball === 'red' ? 'big red' : r.ball === 'blue' ? 'big blue' : 'basket');
            } else if (sup) {
              // 超级奖：指针那里喷一把金色火花
              view.burst(screenX, basketY + 3.3, screenZ, e.seg.jackpot ? 80 : 40, 0xffc23a, 6);
            }
          }
          break;
        }
        case 'payout':
          if (e.credit) {
            // 大奖直接入账：不出币，余额跳一下
            sfx.payoutBig();
            ui.toast(`+${e.n}币 直接入账`, 'super');
            ui.pop();
          } else if (e.big) {
            // 出币口先喷一大把，后面每出一枚还有小火花（见 'drop'）
            const tip = this._chuteTip();
            view.burst(tip.x, tip.y, tip.z, 50, 0xffd060, 6);
            sfx.payoutBig();
          }
          break;
        case 'extScore':
          // 关卡机关直接给的积分（第六关打倒靶子）：在那里飘字
          sfx.win(3);
          this._float(e.label || `+${e.n}分`, e.x, e.y + 0.5, e.z, 'gold');
          break;
        case 'score':
          // 加了积分（前沿掉币、抽奖、特殊状态）：HUD 的积分数字弹一下；飘字由各自的事件负责
          ui.popScore();
          break;
        case 'ballReward':
          sfx.ballReward();
          break;
        case 'special': {
          const red = e.name === 'red';
          const c = this.wheelCfg[e.name];
          if (e.phase === 'start') {
            ui.toast(
              red
                ? `${c.name}！免费连射 ${c.shots} 枚，进筐每枚 +${c.perBasket}${rules.unit('red')}`
                : `${c.name}！免费转 ${c.spins} 次，${rules.payAs('blue') === 'points' ? '赢积分' : '赢硬币'}`,
              'super',
            );
            sfx.specialEnter(e.name);
            view.burst(screenX, basketY, screenZ, 70, red ? 0xff4050 : 0x40a0ff, 7);
          } else if (e.phase === 'summary') {
            ui.toast(`${c.name}结束：共 ${e.total} ${rules.unit(e.name)}`, 'super');
            sfx.specialEnd();
          }
          break;
        }
        case 'reelStop':
          sfx.reelStop(e.reel);
          break;
        case 'slotResult':
          sfx.prize(e.triple ? 'jackpot' : 'normal');
          if (e.triple) view.burst(screenX, basketY + 0.6, screenZ, 70, 0x60c0ff, 7);
          break;
        case 'guard':
          sfx.guard(e.on);
          break;
        case 'cleared':
          sfx.fanfare();
          this._showCleared();
          break;
      }
    }
    rules.events.length = 0;
    if (ticked) sfx.tick();
    this._renderHud();
  }

  _checkGameOver() {
    // 过关弹窗还开着时不叠加；关掉后继续玩，币用完照样要结算
    if (this.over || this.ui.overlayOpen) return;
    // 没币了，而且转盘转完了、奖励出完了、特殊状态结束了、台面上也好一会儿没有硬币掉下来（见 rules.broke）
    if (!this.rules.broke) return;
    this.over = true;
    this.ui.showOverlay({
      tone: 'over',
      title: '硬币用完了',
      text: `这一局得了 ${this.rules.score} / ${this.cfg.rules.goal} 分。\n玩法忘了的话，设置里可以再看一遍教程。`,
      primary: ['再来一局', () => gotoLevel(this.cfg.id)],
      secondary: ['借 20 枚继续', () => this._addCoins(20)],
      menu: gotoMenu,
    });
  }

  // 过关弹窗
  _showCleared() {
    const ui = this.ui;
    const rules = this.rules;
    const next = LEVELS.find((l) => l.cfg.id === this.cfg.id + 1); // 下一关
    const stay = ['继续玩这一关', () => ui.hideOverlay()];
    ui.closePanel();
    ui.showOverlay({
      tone: 'win',
      title: `第 ${this.cfg.id} 关完成！`,
      text:
        `积分 ${rules.score} / ${this.cfg.rules.goal}，累计赢得 ${rules.won} 枚硬币，共投入 ${rules.dropped} 枚。\n` +
        (next ? `下一关：${next.cfg.name}。` : `第 ${this.cfg.id + 1} 关的机器还在组装中，敬请期待。`),
      primary: next ? [`去第 ${next.cfg.id} 关`, () => gotoLevel(next.cfg.id)] : stay,
      secondary: next ? stay : ['重新开始', () => gotoLevel(this.cfg.id)],
      menu: gotoMenu,
    });
  }

  // 手里加硬币（借币 / 作弊）：币用完的弹窗开着的话顺手关掉，接着玩
  _addCoins(n) {
    this.rules.balance += n;
    this.rules.lastActivity = this.sim.time;
    if (this.over) {
      this.over = false;
      this.ui.hideOverlay();
    }
    this.ui.pop();
    this._renderHud();
  }

  // ---------- 作弊（设置面板里的「作弊」一组）----------
  // 返回一句提示（ui 显示在按钮旁边）
  cheat(name) {
    const rules = this.rules;
    const w = this.wheelCfg;
    const ballName = (c) => ((w.ballSkin || {})[c] || {}).name || (c === 'red' ? '红球' : '蓝球');
    switch (name) {
      case 'coins':
        this._addCoins(20);
        return '+20 硬币';
      case 'score':
        rules.debugScore(100);
        return '+100 分';
      case 'clear': {
        if (rules.cleared) {
          this._showCleared();
          return '已经过关了';
        }
        rules.debugScore(Math.max(1, this.cfg.rules.goal - rules.score)); // 下一步规则层发 'cleared'，弹过关窗
        return '过关！';
      }
      case 'spin':
        rules.debugSpin();
        return '抽奖 +1';
      case 'super':
        rules.debugSpin('super');
        return `${w.superName || '超级转盘'}！`;
      case 'red':
      case 'blue':
        rules.debugFillBalls(name);
        this._renderHud();
        return `${ballName(name)}集齐 → ${w[name].name}`;
      case 'gold':
        rules.debugGold();
        return '金球 +1（推下前沿才算）';
      case 'finale':
        rules.debugFinale();
        return `${rules.finale.c.name}！`;
      case 'restart': {
        // 防误触：2 秒内再点一次才重开。整页重新加载这一关：硬币、积分、小球、台面快照都回到开局（教程看过了不会再弹）
        const now = performance.now();
        if (now - (this._restartAt || -1e9) > 2000) {
          this._restartAt = now;
          return '再点一次确认重开';
        }
        gotoLevel(this.cfg.id);
        return '重开中…';
      }
    }
    return '';
  }

  // ---------- 新手教程 ----------

  // 走一遍这一关的教程（首次进关自动调，设置里的「看教程」也调它）。教程开着时 frame() 不走物理
  showTutorial() {
    const cfg = this.cfg;
    const pages = this.tutorial
      ? this.tutorial({ cfg, wheel: this.wheelCfg })
      : tutorialPages({ cfg, wheel: this.wheelCfg, inlet: (g) => this._inletPoints(g) });
    this.ui.showTutorial({
      pages,
      resolve: (tg) => this._screenRect(tg),
      onClose: () => markTutorialSeen(cfg.id),
    });
  }

  // 投币口附近的几个点（教程「投币」那页高亮用）
  _inletPoints() {
    const t = this._chuteTip();
    return [
      { x: t.x - 0.6, y: t.y + 0.6, z: t.z },
      { x: t.x + 0.6, y: t.y - 1.0, z: t.z },
    ];
  }

  // 教程页的 target.world（一组世界坐标）→ 投到屏幕上的包围框，外扩 target.pad 像素
  _screenRect(tg) {
    if (!tg || typeof tg.world !== 'function') return null;
    let pts;
    try {
      pts = tg.world(this);
    } catch (err) {
      console.warn('[教程] 高亮目标算不出来', err);
      return null;
    }
    if (!pts || !pts.length) return null;
    let l = Infinity;
    let t = Infinity;
    let r = -Infinity;
    let b = -Infinity;
    for (const p of pts) {
      const q = this.view.project(p.x, p.y, p.z);
      if (!Number.isFinite(q.x) || !Number.isFinite(q.y)) continue;
      l = Math.min(l, q.x);
      r = Math.max(r, q.x);
      t = Math.min(t, q.y);
      b = Math.max(b, q.y);
    }
    if (!(r >= l && b >= t)) return null;
    const pad = tg.pad ?? 12;
    return { left: l - pad, top: t - pad, right: r + pad, bottom: b + pad };
  }

  // ---------- 每帧 ----------

  frame(dt) {
    const sim = this.sim;
    this.acc += dt;
    const t0 = performance.now();
    let n = 0;
    // 新手教程开着：游戏暂停（物理不走、不投币），画面照常画
    if (this.ui.tutorialOpen) this.acc = 0;
    // 需要玩家操控的关卡机关：把指针 / 方向键状态交给它
    if (sim.ext && sim.ext.setInput) sim.ext.setInput(this.ui.input);
    while (this.acc >= sim.dt && n < 6) {
      if (this.ui.holding) this.tryDrop();
      this.rules.step(); // 出币口排队 → 物理走一步 → 结算 → 转盘 / 特殊状态
      this.acc -= sim.dt;
      n++;
    }
    if (n === 6) this.acc = 0; // 掉帧太多就丢弃积压，避免越追越慢
    const ms = performance.now() - t0;
    this.physMs += (ms - this.physMs) * 0.08;
    this.fps += (1 / Math.max(dt, 1e-3) - this.fps) * 0.05;

    this._handleEvents();
    this._checkGameOver();
    this._animateCoins(dt);

    // 第二个参数给显示器和机身灯光读状态：传整个规则对象（它有 superBlend）
    this.view.update(dt, this.rules);

    this.perfT += dt;
    if (this.perfT > 0.3) {
      this.perfT = 0;
      this._renderPerf();
    }
  }

  // 撞击 → 音效 + 果冻形变（弹簧振子）
  _animateCoins(dt) {
    const jelly = Math.min(1, Math.max(0, (this.sim.restitution - 0.12) / 0.45));
    let loud = 0;
    for (const c of this.sim.coins) {
      if (c.impact > 1.5) {
        if (c.impact > loud) loud = c.impact;
        c.squashV -= Math.min(c.impact, 16) * 1.1 * jelly;
      }
      c.impact = 0;
      if (c.squash !== 0 || c.squashV !== 0) {
        c.squashV += (-700 * c.squash - 16 * c.squashV) * dt;
        c.squash += c.squashV * dt;
        if (c.squash < -0.55) c.squash = -0.55;
        else if (c.squash > 0.45) c.squash = 0.45;
        if (Math.abs(c.squash) < 0.002 && Math.abs(c.squashV) < 0.05) c.squash = c.squashV = 0;
      }
    }
    if (loud > 0) this.sfx.clink(loud);
  }

  // ---------- 性能档位 ----------

  // 切换性能档位（high / mid / low，见 perf.js）：帧率上限、渲染分辨率、阴影、物理频率
  setPerf(mode) {
    const p = PERF_PRESETS[mode];
    if (!p) return;
    this.perfMode = mode;
    this.frameInterval = 1000 / p.fps;
    this.view.setQuality({ dpr: p.dpr, shadows: p.shadows });
    this.sim.setHz(p.physicsHz);
    savePerfMode(mode);
  }

  // ---------- 调试入口（控制台里用）----------

  // __game.debugSpin()              排一次普通转盘（结果随机，和进筐完全一样）
  // __game.debugSpin('normal', 2)   普通转盘，指定停在第 2 格（从 0 数，顺序见 levels/level1.wheel.js）
  // __game.debugSpin('super')       跳过普通转盘，直接进超级模式转一次（结果随机）
  // __game.debugSpin('super', 7)    超级转盘，指定停在第 7 格（×100）
  // 连续调用会排队。返回当前排队数
  // 有转盘塔的关卡：debugSpin() 往塔顶放一个球，debugSpin('super') 直接放一个球进第二层；落进哪个洞由物理决定，没法指定
  debugSpin(mode = 'normal', index = null) {
    return this.rules.debugSpin(mode, index);
  }

  // __game.debugSpecial('red')             直接进红色狂热（不动小球计数；要等转盘空下来才进场）
  // __game.debugSpecial('blue')            直接进蓝色老虎机
  // __game.debugSpecial('blue', [5, 5, 5]) 老虎机第一次指定三个转轮停在第几格（这里是三个 8 → 三连）
  debugSpecial(color, force = null) {
    return this.rules.debugSpecial(color, force);
  }

  // __game.debugBalls('red', 3)     直接加小球计数（和小球从出币口掉出来一样，凑齐就进特殊状态）
  debugBalls(color, n = 1) {
    return this.rules.debugBalls(color, n);
  }

  // __game.debugFinale()           直接排一次终极大奖「金库大奖」；debugFinale([0, 0, 0]) 指定三个转轴停在转轴带的第几格（0 = 7）
  debugFinale(force = null) {
    return this.rules.debugFinale(force);
  }

  // __game.debugPay(100)            直接从出币口出 100 枚奖励硬币
  debugPay(n) {
    return this.rules.debugPay(n);
  }

  // ---------- 界面 ----------

  _renderHud() {
    // 字段见 rules.hud()：balance, score, won, goal, guardLeft, spinsPending, balls, ballGoal, special, specialLeft, payoutPending
    this.ui.renderHud(this.rules.hud());
  }

  _renderPerf() {
    let awake = 0;
    // 已静止的硬币被临时锁成固定刚体，引擎不认为它「睡着」，要用 sim 自己的判定
    for (const c of this.sim.coins) if (!this.sim.isAtRest(c)) awake++;
    const info = this.view.renderer.info.render;
    this.ui.setPerf(
      `硬币 ${this.sim.coins.length} 枚（活动 ${awake}）\n` +
        `物理 ${this.physMs.toFixed(1)} ms/帧 · ${Math.round(this.fps)} FPS\n` +
        `绘制 ${info.calls} 次 · ${Math.round(info.triangles / 1000)}k 三角形`,
    );
  }

  // 世界坐标处冒一个浮动文字
  _float(text, x, y, z, cls = '') {
    const p = this.view.project(x, y, z);
    this.ui.float(text, p.x, p.y, cls);
  }
}

boot().catch((err) => {
  console.error(err);
  ui.fail(err.message);
});
