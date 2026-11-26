// 第 5 关的入口：main.js 会自动收集 levels/level*.entry.js，按 cfg.id 排成关卡列表。
// view：画面扩展（斜坡、喷嘴、接币板、悬空管道、圆盘），见 src/machines/m5/view.js
import cfg from './level5.js';
import init from './level5.init.js';
import wheel from './level5.wheel.js';
import { createM5View } from '../machines/m5/view.js';

export default { cfg, init, wheel, view: (ctx) => createM5View(ctx) };
