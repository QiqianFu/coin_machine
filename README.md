# coin_machine · 推币机

**在线试玩 / Play online：<https://qiqianfu.github.io/coin_machine/>**

[中文](#中文) | [English](#english)

---

## 中文

一个用 **three.js + Rapier** 做的网页推币机游戏。台面上的每一枚硬币、每一个小球都是真实的刚体物理：硬币被推板推下前沿就是赢到手，掉进篮子就触发抽奖，抽奖装置里的球也是真的在盘上滚，落进哪一格就发哪一格的奖。

### 六个关卡

| 关 | 名字 | 玩法 |
|---|---|---|
| 1 | 火山 VOLCANO | 硬币从火山口的熔岩泉喷出来，顺着熔岩沟滑下、被圆石弹开；从断崖掉进左右移动的熔岩桶 = 进筐，转一次嵌在山上的屏幕转盘 |
| 2 | 水上乐园 WATER PARK | 硬币从水箱滑梯口冲下 S 形滑道；从跳水台掉进漂着的泳圈 = 进筐，左边的滑梯塔放一个球进两层漩涡池，落进特殊洞掉到第二层抢大奖 |
| 3 | 夜晚游乐园 CARNIVAL | 硬币从两座游乐设施顶上的售票亭出来，顺着螺旋滑梯 / 波浪滑梯真的滑到推板上；出币槽里一个实体小篮子；抽奖是摩天轮，球在钉阵里弹来弹去落进外圈的轿厢 |
| 4 | 藏宝岛 TREASURE ISLAND | 俯视的海岛：硬币从岩山山顶的洞口出来、顺着山沟滑到石台上，推板左右推；沉船甲板上一台罗盘造型的轮盘，红格数字 = 硬币，黑格数字 = 积分 |
| 5 | 硬币暴雨机 COIN STORM（雪山） | 硬币从雪山顶上可以调方向的雪炮里打出来，顺着冰沟滑到推板上；推板前端斜坡上的冰洞触发冰瀑上的硬币雨，篮子左右移动接硬币；接到银球，冰湖上的大奖盘放球 |
| 6 | 淘金峡谷 GOLD RUSH CANYON | 黄昏的红岩峡谷：矿洞口的淘金炮自己左右扫、高低换档，看准金色瞄准线扫过目标的那一下开炮，阵风会把空中的硬币吹偏（看风向袋）；打倒挂在架空轨道上来回走的铁皮靶加分（倒下的不会自己立起来，全部打倒 = 全中，奖小球后一起立起来）；硬币落进栈桥上小火车的敞口矿斗 = 进筐（每节每趟算一次；水罐车挡币，金矿斗 = 两枚金火箭），火车把斗里的金子运进银行的金库；左边台地上的发射架点烟花火箭，撞上旁边哪个奖品气球发哪个的奖 |

### 规则

- 攒够**积分**过关（不是比手上的硬币数）。
- 推板前沿每掉下一枚硬币：+1 分，硬币也进余额。
- 抽奖奖励一半积分、一半硬币（第四关红格只给硬币、黑格只给积分）。
- 集齐 3 个红球 / 蓝球（第四关是黑球）进入特殊模式：红色狂热、蓝色老虎机。
- **金球**：抽奖偶尔会掉出金球，推下前沿 +20 分。
- **终极大奖「金库大奖」**：红球、蓝球（第四关黑球）、金球各推下前沿一次，三盏灯全亮就触发；超级阶段抽中最大的格子也会触发。全场熄灯，一台三轴老虎机登场（前两个对上就「听牌」），结果决定：
  - 机器旁边的**玻璃金库**倒出多少硬币（1/3、2/3 或全部）——金库里是真的硬币，平时两侧漏掉的硬币会顺着提升管送进去攒着；
  - 「**金库时间**」里推下前沿的每枚硬币积分 ×2 / ×3 / ×5。

### 操作

| 按键 | 作用 |
|---|---|
| 空格 / 点击画面 | 投币（按住连投）；第六关：淘金炮开炮（炮自己转，只管时机） |
| ← → / A D | 第三关：选走哪条滑梯；第五关：移动接币篮 |
| ↑ ↓ / W S | 第五关：雪炮抬高 / 压低 |
| Q E | 第五关：雪炮往左 / 往右转 |
| 拖动 / 双指 | 旋转、缩放视角 |
| Esc | 关闭面板 / 跳过教程 |

第一次进入每一关会弹出分步的新手教程（→ / 回车下一步，← 上一步，Esc 跳过），讲这一关怎么投币、怎么得分、抽奖装置和特殊操作。

打开网页先是**主菜单**：六关的卡片可以直接选（不用解锁），背景是选中那一关的模糊实景，下面三个按钮是设置（音效、画质、重新显示教程）、开始游戏、关于（作者、仓库、反馈和声明）；← → 选关、Enter 开始，手机上点卡片或左右滑。

关卡里右上角的设置面板可以切换关卡、回主菜单、再看一遍教程、开关音效，里面还有一组「作弊」按钮（+20 硬币、+100 积分、抽奖一次、超级抽奖、集满小球、金球 +1、金库大奖、直接过关、重开本关）；物理和画质在折叠的「高级」里。也可以在网址后面加 `?level=N` 跳过主菜单、直接进入第 N 关。

### 运行

需要 Node.js 20 以上。

```bash
npm install
npm run dev      # 开发服务器
npm run build    # 打包到 dist/
```

### 目录

```
src/
  sim.js, layout.js       推币机核心物理（不依赖 three，能在 Node 里无头运行）
  rules.js                奖励规则状态机：余额、积分、抽奖、特殊模式
  finale.js               终极大奖「金库大奖」：三盏灯、金库老虎机、金库时间
  view.js, ui.js, main.js 画面、界面、入口
  tutorial.js             每关的新手教程内容
  levels/                 每关的配置（levelN.js）、奖励表（levelN.wheel.js）、开局快照（levelN.init.js）
  machines/               第三关起每关自己的机关（m3 / m4 / m5）和共用零件（common：进币轨、小篮子、玻璃金库、飘台、终极老虎机）
scripts/                  无头测试和工具脚本
NOTES.md                  开发笔记：结构、物理踩坑、调参说明
```

### 测试

```bash
node scripts/rules-test.mjs                          # 规则层单元测试
LEVEL=3 node scripts/sim-test.mjs 120 - 0.5 0 snap   # 某一关的物理冒烟测试
LEVEL=3 node scripts/finale-test.mjs                 # 终极大奖：金库进币、开闸倒币、数量守恒
node scripts/make-initial.mjs 3                      # 改了几何 / 物理后重新生成开局快照
```

---

## English

A browser coin pusher game built with **three.js + Rapier**. Every coin and ball is a real rigid body: coins pushed off the front edge are yours, coins that drop into the basket trigger a draw, and the draw itself is physical too — a real ball rolls around a wheel and pays out whichever pocket it lands in.

### Six levels

| # | Name | What's special |
|---|---|---|
| 1 | Volcano | Coins erupt from a lava fountain in the crater and slide down a rocky lava gully; dropping off the cliff into the moving lava bucket spins the wheel on the screen set into the mountain |
| 2 | Water Park | Coins shoot out of a water-tank slide spout down an S-curved slide; dropping through the floating swim ring releases a ball down the spiral slide tower into two whirlpool tiers (special hole drops to the jackpot tier) |
| 3 | Carnival | Coins appear in ticket booths atop two fairground rides and really slide down a helter-skelter / wave slide onto the pusher; a physical hoop basket; the draw is a Ferris wheel with a peg field and spinning gondola pockets |
| 4 | Treasure Island | Top-down island: coins come out of a cave at the top of a rocky hill and slide down a gully onto the stone deck, pushed sideways; a compass-styled roulette sits on a shipwreck deck — red numbers pay coins, black numbers pay points |
| 5 | Coin Storm (Snow Mountain) | Coins are fired from a snow cannon you aim on the summit and slide down an ice gully onto the pusher; ice holes on the pusher's front ramp trigger coin storms down the frozen waterfall, caught by a basket you move left and right |
| 6 | Gold Rush Canyon | A red-rock canyon at dusk: the gold cannon at the mine mouth sweeps left and right on its own and steps between three elevations — watch the golden aiming line and fire when it crosses your target, while gusts of wind push coins sideways (watch the windsocks); knock down the glowing tin targets that ride back and forth on overhead tracks for points (they stay down until the whole set is cleared, which pays a ball and resets them); a coin that lands in an open hopper of the passing mine train counts as a basket (once per hopper per run; water tank cars deflect coins, the gold hopper fires two gold rockets) and the coins are hauled into the bank vault; a firework rocket flies into a ring of prize balloons and pays whichever balloon it pops |

### Rules

- Clear a level by reaching the **point** goal (not by hoarding coins).
- Every coin pushed off the front edge: +1 point, and the coin goes to your balance.
- Draw prizes pay half points, half coins (level 4: red pays coins only, black pays points only).
- Collect 3 red / blue balls (black on level 4) to enter a special mode: Red Fever or Blue Slots.
- **Gold balls** occasionally drop out of a draw; pushing one off the edge is worth +20 points.
- **Vault Jackpot (the grand prize)**: push a red, a blue (black on level 4) and a gold ball off the edge at least once each to light all three lamps — or hit the top prize during a super phase. The lights go out and a three-reel slot machine descends (two matching reels = "reach"). The result decides:
  - how much of the **glass vault** beside the machine is dumped back onto the field (1/3, 2/3 or all of it) — the vault holds real coins, filled by the coins that fall into the side gutters via a lift tube;
  - a **vault time** multiplier (×2 / ×3 / ×5) on the points for every coin pushed off the front edge.

### Controls

| Key | Action |
|---|---|
| Space / click | Drop a coin (hold to keep dropping); level 6: fire the gold cannon (it aims itself — you only pick the moment) |
| ← → / A D | Level 3: choose a slide; level 5: move the catch basket |
| ↑ ↓ / W S | Level 5: snow cannon up / down |
| Q E | Level 5: snow cannon left / right |
| Drag / pinch | Orbit and zoom the camera |
| Esc | Close the panel / skip the tutorial |

The first time you enter each level, a step-by-step tutorial pops up (→ / Enter next, ← back, Esc skip) explaining how to drop coins, score, trigger that level's draw, and any special controls.

The page opens on a **main menu**: pick any of the six levels directly (no unlocking) from a row of cards while the background shows a blurred shot of the selected level; three buttons below are Settings (sound, graphics, reset tutorials), Start, and About (author, repository, feedback, disclaimer). Use ← → and Enter, or tap / swipe on a phone.

Inside a level, the settings panel in the top-right corner switches levels, returns to the main menu, replays the tutorial, and toggles sound. It also has a "cheats" group (+20 coins, +100 points, free draw, super draw, fill a ball set, +1 gold ball, vault jackpot, clear the level, restart the level); physics and graphics options live under "Advanced". You can also open `?level=N` to skip the menu and go straight to level N.

### Run

Requires Node.js 20+.

```bash
npm install
npm run dev      # dev server
npm run build    # production build into dist/
```

### Layout

```
src/
  sim.js, layout.js       core pusher physics (no three.js, runs headless in Node)
  rules.js                reward state machine: balance, points, draws, special modes
  finale.js               the Vault Jackpot: three lamps, vault slot machine, vault time
  view.js, ui.js, main.js rendering, HUD, entry point
  tutorial.js             per-level tutorial pages
  levels/                 per-level config, prize tables, and opening snapshots
  machines/               level-specific machines from level 3 on (m3 / m4 / m5) and shared parts (common: coin rail, hoop basket, glass vault, floating deck, jackpot slot)
scripts/                  headless tests and tools
NOTES.md                  dev notes (Chinese): architecture, physics pitfalls, tuning
```

### Tests

```bash
node scripts/rules-test.mjs                          # rules unit tests
LEVEL=3 node scripts/sim-test.mjs 120 - 0.5 0 snap   # physics smoke test for one level
LEVEL=3 node scripts/finale-test.mjs                 # vault jackpot: vault intake, pouring, coin conservation
node scripts/make-initial.mjs 3                      # regenerate a level's opening snapshot after geometry/physics changes
```
