// 性能探针：卡顿记录 + 一帧的构成 + 同步计时。只读不改画面，不调用时每帧只多写几个数。
// （性能档位表在 perf.js，这个文件只管「量」。）
//
// 挂法：main.js 里 window.__game 赋值之后一行
//   import('./perfProbe.js').then((m) => m.installPerfProbe(game));
//
// 控制台里用：
//   __game.hitches()          超过 40ms 的帧（只算页面在前台、而且上一帧也在前台的），每条带「那一刻着色器程序数 /
//                             贴图数 / 几何体数有没有变」——变了多半是中途编译着色器或新建贴图（预热漏了），没变就是单纯算得慢
//   __game.hitches.clear()    清空
//   __game.perfReport()       当前关：绘制次数（主画面 / 阴影）、三角形、几何体 / 贴图 / 着色器程序数、场景里最重的网格、
//                             最近几秒的帧间隔和每帧耗时分布、物理每步耗时、同步连续渲染 N 帧的毫秒数
//   __game.perfReport({ frames: 120, full: true })   full：再量「整帧」（物理 + 更新 + 渲染，用 game.frame 推进，会让游戏往前走）
//   __game.perfAB()           逐个把场景里的大块（按绘制次数拆到够细）藏掉，量少了多少绘制次数 / 三角形 / 毫秒：找最重的东西
//   __game.perfBench(60)      只量渲染：同步连画 60 帧、最后 readPixels 等显卡画完，返回每帧毫秒
//
// 计时的办法：内置浏览器面板在后台时 rAF 被节流，帧间隔不可信。所以 perfBench / perfReport 的毫秒数都是
// 「在一次同步脚本里连画 N 帧，最后读一个像素逼显卡画完」的墙钟（CPU 提交 + 显卡执行串在一起），不依赖 rAF；
// 绘制次数和三角形直接读 renderer.info，与前后台无关。帧间隔分布和卡顿记录只在页面在前台时才有意义。

import { Box3, Vector3 } from 'three';

const HITCH_MS = 40;
const RING = 900; // 帧记录的环形缓冲（60 帧/秒约 15 秒）
const STEP_RING = 2400; // 物理步耗时的环形缓冲（120Hz 约 20 秒）

export function installPerfProbe(game) {
  const view = game.view;
  const renderer = view.renderer;
  const sim = game.sim;
  const info = renderer.info;

  // ---------- 每帧记录 ----------
  const fr = {
    at: new Float64Array(RING), // 帧开始的时刻（performance.now）
    gap: new Float32Array(RING), // 和上一帧的间隔
    work: new Float32Array(RING), // game.frame 本身用了多少毫秒（物理 + 更新 + 提交渲染）
    render: new Float32Array(RING), // 其中渲染提交（view._render）的毫秒
    vis: new Uint8Array(RING), // 1 = 前台
    n: 0,
  };
  const hitchList = [];
  let lastAt = 0;
  let lastVis = false;
  let visibleSince = performance.now();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') visibleSince = performance.now();
  });
  const snap = () => ({
    programs: info.programs ? info.programs.length : 0,
    textures: info.memory.textures,
    geometries: info.memory.geometries,
  });
  let prev = snap();
  let renderMs = 0;

  const origRender = view._render.bind(view);
  view._render = (dt) => {
    const t0 = performance.now();
    origRender(dt);
    renderMs += performance.now() - t0;
  };

  const origFrame = game.frame;
  game.frame = function (dt) {
    const now = performance.now();
    const vis = document.visibilityState === 'visible';
    renderMs = 0;
    origFrame.call(this, dt);
    const work = performance.now() - now;
    const gap = lastAt ? now - lastAt : 0;
    const k = fr.n % RING;
    fr.at[k] = now;
    fr.gap[k] = gap;
    fr.work[k] = work;
    fr.render[k] = renderMs;
    fr.vis[k] = vis ? 1 : 0;
    fr.n++;
    const cur = snap();
    // 卡顿：前台、上一帧也在前台、切回前台超过 0.3 秒（切回来的第一帧间隔是后台的时长，不算）
    if (vis && lastVis && now - visibleSince > 300 && (gap > HITCH_MS || work > HITCH_MS)) {
      hitchList.push({
        t: +(now / 1000).toFixed(2),
        gapMs: +gap.toFixed(1),
        workMs: +work.toFixed(1),
        renderMs: +renderMs.toFixed(1),
        newPrograms: cur.programs - prev.programs,
        newTextures: cur.textures - prev.textures,
        newGeometries: cur.geometries - prev.geometries,
        simTime: +sim.time.toFixed(2),
      });
      if (hitchList.length > 500) hitchList.shift();
    }
    prev = cur;
    lastAt = now;
    lastVis = vis;
  };

  // ---------- 物理每步耗时 ----------
  const st = { ms: new Float32Array(STEP_RING), at: new Float64Array(STEP_RING), n: 0 };
  const origStep = sim.step;
  sim.step = function (...args) {
    const t0 = performance.now();
    const r = origStep.apply(this, args);
    const t1 = performance.now();
    const k = st.n % STEP_RING;
    st.ms[k] = t1 - t0;
    st.at[k] = t1;
    st.n++;
    return r;
  };

  // ---------- 工具 ----------
  const gl = renderer.getContext();
  const px = new Uint8Array(4);
  const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);

  /** 同步连画 n 帧（只渲染，不走物理和动画），返回每帧毫秒 */
  function bench(n = 60) {
    sync();
    const t0 = performance.now();
    for (let i = 0; i < n; i++) origRender(0);
    sync();
    return (performance.now() - t0) / n;
  }

  /** 画一帧并数 renderer.info（三遍熄灯渲染也算在内）。noShadow：这一帧不重画阴影图 */
  function count({ noShadow = false } = {}) {
    const auto = info.autoReset;
    const sAuto = renderer.shadowMap.autoUpdate;
    info.autoReset = false;
    info.reset();
    if (noShadow) {
      renderer.shadowMap.autoUpdate = false;
      renderer.shadowMap.needsUpdate = false;
    }
    origRender(0);
    renderer.shadowMap.autoUpdate = sAuto;
    const r = { calls: info.render.calls, triangles: info.render.triangles, points: info.render.points, lines: info.render.lines };
    info.reset();
    info.autoReset = auto;
    return r;
  }

  const stats = (arr) => {
    if (!arr.length) return null;
    const a = Float64Array.from(arr).sort();
    const q = (p) => a[Math.min(a.length - 1, Math.floor(p * a.length))];
    const sum = a.reduce((s, v) => s + v, 0);
    return { n: a.length, mean: +(sum / a.length).toFixed(2), p50: +q(0.5).toFixed(2), p90: +q(0.9).toFixed(2), p99: +q(0.99).toFixed(2), max: +a[a.length - 1].toFixed(2) };
  };

  /** 一个网格画一次的三角形数（实例化的乘实例数） */
  function tris(o) {
    const g = o.geometry;
    if (!g) return 0;
    let n = g.index ? g.index.count : g.attributes.position ? g.attributes.position.count : 0;
    if (g.drawRange && g.drawRange.count !== Infinity) n = Math.min(n, g.drawRange.count);
    if (o.isPoints || o.isLine) return 0;
    n /= 3;
    if (o.isInstancedMesh) n *= o.count;
    else if (g.isInstancedBufferGeometry) n *= g.instanceCount === Infinity ? 1 : g.instanceCount;
    return Math.round(n);
  }
  const visibleChain = (o) => {
    for (let p = o; p; p = p.parent) if (!p.visible) return false;
    return true;
  };
  function label(o) {
    if (o.name) return o.name;
    if (!(o.isMesh || o.isPoints || o.isLine) && o.children.length) {
      // 组：报它的包围盒中心和尺寸（组一般没名字，靠位置认）
      const b = new Box3().setFromObject(o);
      const c = b.getCenter(new Vector3());
      const s = b.getSize(new Vector3());
      let n = 0;
      o.traverse((q) => {
        if (q.isMesh || q.isPoints || q.isLine) n++;
      });
      return `Group(${n}) @(${c.x.toFixed(1)},${c.y.toFixed(1)},${c.z.toFixed(1)}) ${s.x.toFixed(1)}x${s.y.toFixed(1)}x${s.z.toFixed(1)}`;
    }
    let m = null;
    o.traverse((c) => {
      if (!m && (c.isMesh || c.isPoints || c.isLine)) m = c;
    });
    const mat = m && (Array.isArray(m.material) ? m.material[0] : m.material);
    const col = mat && mat.color ? '#' + mat.color.getHexString() : '';
    const pos = o.getWorldPosition ? o.getWorldPosition(new o.position.constructor()) : o.position;
    let c = '';
    if (m && m.geometry) {
      if (!m.geometry.boundingSphere) m.geometry.computeBoundingSphere();
      const s = m.geometry.boundingSphere;
      if (s) c = `@(${(s.center.x + pos.x).toFixed(1)},${(s.center.y + pos.y).toFixed(1)},${(s.center.z + pos.z).toFixed(1)}) r${s.radius.toFixed(1)}`;
    }
    return `${o.type}${m && m !== o ? '>' + m.type : ''}${m && m.geometry ? ':' + m.geometry.type.replace('Geometry', '') : ''}${mat ? ' ' + mat.type.replace('Material', '') + col : ''} ${c}`.trim();
  }

  function census() {
    let meshes = 0;
    let instanced = 0;
    let instances = 0;
    let casters = 0;
    let lights = 0;
    let shadowLights = 0;
    let triangles = 0;
    const mats = new Set();
    const list = [];
    view.scene.traverse((o) => {
      if (o.isLight) {
        lights++;
        if (o.castShadow) shadowLights++;
      }
      if (!(o.isMesh || o.isPoints || o.isLine) || !visibleChain(o)) return;
      meshes++;
      if (o.isInstancedMesh) {
        instanced++;
        instances += o.count;
      }
      if (o.castShadow) casters++;
      (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => mats.add(m));
      const t = tris(o);
      triangles += t;
      list.push({ what: label(o), tris: t, cast: o.castShadow ? 1 : 0, inst: o.isInstancedMesh ? o.count : 0 });
    });
    list.sort((a, b) => b.tris - a.tris);
    return { meshes, instanced, instances, casters, lights, shadowLights, materials: mats.size, sceneTriangles: triangles, heaviest: list.slice(0, 12) };
  }

  function recent(seconds = 5) {
    const now = performance.now();
    const gaps = [];
    const works = [];
    const rend = [];
    const m = Math.min(fr.n, RING);
    for (let i = 0; i < m; i++) {
      const k = (fr.n - 1 - i + RING) % RING;
      if (now - fr.at[k] > seconds * 1000) break;
      if (!fr.vis[k]) continue;
      gaps.push(fr.gap[k]);
      works.push(fr.work[k]);
      rend.push(fr.render[k]);
    }
    const steps = [];
    const sm = Math.min(st.n, STEP_RING);
    for (let i = 0; i < sm; i++) {
      const k = (st.n - 1 - i + STEP_RING) % STEP_RING;
      if (now - st.at[k] > seconds * 1000) break;
      steps.push(st.ms[k]);
    }
    return {
      seconds,
      visibleFrames: gaps.length,
      frameGapMs: stats(gaps),
      frameWorkMs: stats(works),
      renderSubmitMs: stats(rend),
      physicsStepMs: stats(steps),
      physicsStepsPerSec: +(steps.length / seconds).toFixed(1),
    };
  }

  function perfReport({ frames = 60, full = false, seconds = 5, quiet = false } = {}) {
    const all = count();
    const main = count({ noShadow: true });
    const c = census();
    const mem = snap();
    const canvas = renderer.domElement;
    const r = {
      level: game.cfg.id,
      canvas: `${canvas.width}x${canvas.height} (dpr ${renderer.getPixelRatio()})`,
      drawCalls: all.calls,
      drawCallsMain: main.calls,
      drawCallsShadow: all.calls - main.calls,
      triangles: all.triangles,
      trianglesMain: main.triangles,
      points: all.points,
      lines: all.lines,
      geometries: mem.geometries,
      textures: mem.textures,
      programs: mem.programs,
      ...c,
      renderMsSync: (bench(frames), +bench(frames).toFixed(2)),
      renderCpuMs: 0,
      renderMsSyncNoShadow: 0,
      fullFrameMsSync: null,
      recent: recent(seconds),
      hitches: hitchList.length,
      coins: sim.coins ? sim.coins.length : 0,
    };
    {
      const sAuto = renderer.shadowMap.autoUpdate;
      renderer.shadowMap.autoUpdate = false;
      r.renderMsSyncNoShadow = +bench(frames).toFixed(2);
      renderer.shadowMap.autoUpdate = sAuto;
    }
    {
      // 只算 CPU：连画 n 帧不等显卡（提交命令的 JS 开销，绘制次数多时它是大头）
      sync();
      const t0 = performance.now();
      for (let i = 0; i < frames; i++) origRender(0);
      r.renderCpuMs = +((performance.now() - t0) / frames).toFixed(2);
      sync();
    }
    if (full) {
      sync();
      const t0 = performance.now();
      for (let i = 0; i < frames; i++) origFrame.call(game, 1 / 60);
      sync();
      r.fullFrameMsSync = +((performance.now() - t0) / frames).toFixed(2);
    }
    if (!quiet) {
      console.log(`[perf] 第 ${r.level} 关 ${r.canvas}：绘制 ${r.drawCalls}（主 ${r.drawCallsMain} + 阴影 ${r.drawCallsShadow}），三角形 ${r.triangles}，程序 ${r.programs}，贴图 ${r.textures}，几何体 ${r.geometries}；同步渲染 ${r.renderMsSync} ms/帧（不画阴影 ${r.renderMsSyncNoShadow}）`);
      console.table(r.heaviest);
    }
    return r;
  }

  /** 找最重的东西：把场景按绘制次数拆成若干大块，逐块藏掉、交替量 */
  function perfAB({ frames = 20, rounds = 3, maxParts = 24 } = {}) {
    const calls = (o) => {
      let n = 0;
      o.traverse((c) => {
        if ((c.isMesh || c.isPoints || c.isLine) && c.visible) n++;
      });
      return n;
    };
    let parts = view.scene.children.filter((o) => o.visible && calls(o) > 0);
    // 一个大块占了四成以上的网格就拆开看它的孩子（最多拆 4 层）
    for (let depth = 0; depth < 4; depth++) {
      const total = parts.reduce((s, o) => s + calls(o), 0);
      const big = parts.find((o) => o.children.length > 1 && calls(o) > total * 0.4);
      if (!big) break;
      parts = parts.filter((o) => o !== big).concat(big.children.filter((o) => o.visible && calls(o) > 0));
    }
    parts.sort((a, b) => calls(b) - calls(a));
    parts = parts.slice(0, maxParts);
    const base = count();
    bench(frames);
    bench(frames); // 预热：第一批总是偏慢，不算在任何一块头上
    const out = [];
    for (const o of parts) {
      o.visible = false;
      const cut = count();
      o.visible = true;
      let on = 0;
      let off = 0;
      for (let k = 0; k < rounds; k++) {
        on += bench(frames);
        o.visible = false;
        off += bench(frames);
        o.visible = true;
      }
      out.push({
        what: label(o),
        meshes: calls(o),
        calls: base.calls - cut.calls,
        tris: base.triangles - cut.triangles,
        ms: +((on - off) / rounds).toFixed(2),
      });
    }
    out.sort((a, b) => b.ms - a.ms);
    console.table(out);
    return out;
  }

  const hitches = () => {
    const list = hitchList.slice();
    const worst = list.reduce((m, h) => Math.max(m, h.gapMs, h.workMs), 0);
    return {
      count: list.length,
      worstMs: worst,
      withNewPrograms: list.filter((h) => h.newPrograms > 0).length,
      withNewTextures: list.filter((h) => h.newTextures > 0).length,
      list,
    };
  };
  hitches.clear = () => {
    hitchList.length = 0;
  };

  game.hitches = hitches;
  game.perfReport = perfReport;
  game.perfAB = perfAB;
  game.perfBench = bench;
  game.perfCount = count;
}
