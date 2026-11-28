// 几个存在浏览器里的小设置（主菜单和关卡里共用）。不依赖 three / Rapier，主菜单可以直接 import。
// 画质档位在 perf.js（loadPerfMode / savePerfMode），这里只放其它的。

// 上次玩的是哪一关（main.js 的 pickLevel 写，主菜单读来默认选中）
export const LEVEL_KEY = 'coin-pusher.level';
// 看过教程的关卡号数组。读写逻辑在 tutorial.js（TUTORIAL_KEY），这里只给主菜单「重新显示教程」清空用，两边的名字要一致
export const TUTORIAL_KEY = 'coin-pusher.tutorialSeen';
// 音效开关：'0' = 关，其它（含没存过）= 开
const SOUND_KEY = 'coin-pusher.sound';

function get(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null; // 无痕模式之类读不了，按默认来
  }
}

function set(key, value) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // 存不了就算了，这次照样生效
  }
}

export function loadSound() {
  return get(SOUND_KEY) !== '0';
}

export function saveSound(on) {
  set(SOUND_KEY, on ? '1' : '0');
}

// 上次玩的关卡号（没有就是 0）
export function loadLastLevel() {
  const n = Math.floor(Number(get(LEVEL_KEY)));
  return n >= 1 ? n : 0;
}

// 看过教程的关卡数
export function tutorialSeenCount() {
  try {
    const list = JSON.parse(get(TUTORIAL_KEY) || '[]');
    return Array.isArray(list) ? list.length : 0;
  } catch {
    return 0;
  }
}

// 让所有关卡的新手教程下次进关时重新自动弹出
export function resetTutorials() {
  set(TUTORIAL_KEY, null);
}
