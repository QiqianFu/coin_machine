// 第 6 关的入口：main.js 会自动收集 levels/level*.entry.js，按 cfg.id 排成关卡列表。
// view：画面扩展（峡谷、淘金炮、靶子、栈桥和小火车、风、火箭和气球轮、银行），见 src/machines/m6/view.js
import cfg from './level6.js';
import init from './level6.init.js';
import wheel from './level6.wheel.js';
import { createM6View } from '../machines/m6/view.js';

export default { cfg, init, wheel, view: (ctx) => createM6View(ctx) };
