// 第 2 关的入口：main.js 会自动收集 levels/level*.entry.js，按 cfg.id 排成关卡列表。
// 可选的 view：(ctx) => 画面扩展（见 src/machines/README.md）；第 2 关没有
import cfg from './level2.js';
import init from './level2.init.js';
import wheel from './level2.wheel.js';

export default { cfg, init, wheel };
