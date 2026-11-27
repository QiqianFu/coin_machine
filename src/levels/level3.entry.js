// 第 3 关的入口：main.js 会自动收集 levels/level*.entry.js，按 cfg.id 排成关卡列表。
// view：星轮、进币轨、接币斗、进球管和这一关自己的机身造型（src/machines/m3/view.js）
import cfg from './level3.js';
import init from './level3.init.js';
import wheel from './level3.wheel.js';
import { createM3View } from '../machines/m3/view.js';

export default { cfg, init, wheel, view: createM3View };
