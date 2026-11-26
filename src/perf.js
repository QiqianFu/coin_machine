// 性能档位：用画面质量换更低的 CPU / 显卡占用。设置面板里可以切换，选择会记在浏览器里。
// 想自己调就改这张表（或者加一档）：
//   fps        帧率上限。渲染和界面每秒最多跑这么多次（显示器是 60Hz 时只有 60 / 30 / 20 这些档位是均匀的）
//   dpr        渲染分辨率倍数的上限（Retina 屏是 2）。越低越糊，但显卡越轻松
//   shadows    实时阴影。关掉能省掉一整遍额外的绘制
//   physicsHz  物理每秒算多少步。120 是调参时用的标准值；90 实测同样稳定、省约 1/4 的物理计算；
//              60 再省一半，但偶尔会卡币、硬币轻微穿模（实测 200 秒里兜底轻推触发了 21 次），不建议
export const PERF_PRESETS = {
  high: { label: '高画质', fps: 60, dpr: 2, shadows: true, physicsHz: 120 },
  mid: { label: '均衡', fps: 60, dpr: 1.25, shadows: false, physicsHz: 120 },
  low: { label: '省电', fps: 30, dpr: 1, shadows: false, physicsHz: 90 },
};
export const PERF_DEFAULT = 'high';

const KEY = 'coin-pusher.perf';

export function loadPerfMode() {
  try {
    const v = localStorage.getItem(KEY);
    if (v && PERF_PRESETS[v]) return v;
  } catch {
    // 隐私模式下可能读不了，按默认来
  }
  return PERF_DEFAULT;
}

export function savePerfMode(mode) {
  try {
    localStorage.setItem(KEY, mode);
  } catch {
    // 存不了就算了，本次会话照样生效
  }
}
