// 第 2 关的入口：main.js 会自动收集 levels/level*.entry.js，按 cfg.id 排成关卡列表。
// view：水上乐园的画面扩展（见 src/terrain/waterparkView.js）；左边的转盘塔由核心画（towerView.js 的 water 主题）
import cfg from './level2.js';
import init from './level2.init.js';
import wheel from './level2.wheel.js';
import { waterparkView } from '../terrain/waterparkView.js';

export default { cfg, init, wheel, view: waterparkView };
