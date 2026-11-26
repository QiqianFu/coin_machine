// 第 4 关的入口：main.js 会自动收集 levels/level*.entry.js，按 cfg.id 排成关卡列表。
import cfg from './level4.js';
import init from './level4.init.js';
import wheel from './level4.wheel.js';
import view from '../machines/m4/view.js';

export default { cfg, init, wheel, view };
