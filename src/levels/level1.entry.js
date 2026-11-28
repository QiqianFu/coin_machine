// 第 1 关的入口：main.js 会自动收集 levels/level*.entry.js，按 cfg.id 排成关卡列表。
// view：火山的画面扩展（见 src/terrain/volcanoView.js）
import cfg from './level1.js';
import init from './level1.init.js';
import wheel from './level1.wheel.js';
import { volcanoView } from '../terrain/volcanoView.js';

export default { cfg, init, wheel, view: volcanoView };
