// 第 1 关的入口：main.js 会自动收集 levels/level*.entry.js，按 cfg.id 排成关卡列表。
// 可选的 view：(ctx) => 画面扩展（见 src/machines/README.md）；第 1 关没有
import cfg from './level1.js';
import init from './level1.init.js';
import wheel from './level1.wheel.js';

export default { cfg, init, wheel };
