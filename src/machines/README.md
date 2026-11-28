# 关卡扩展（第三关起）

第一、二关的机器结构写在核心里（`layout.js` / `sim.js` / `view.js`）。从第三关起，每一关自己的机关放在
`src/machines/mN/` 里，通过下面几个钩子挂进核心，**加一关只加文件，不改核心**。先读根目录的 `NOTES.md`。

## 一关由哪些文件组成

| 文件 | 内容 |
|---|---|
| `src/levels/levelN.js` | 关卡配置（纯数据 + `simExt`）。推币机本体的尺寸可以展开 `level1.geo` 再改 |
| `src/levels/levelN.wheel.js` | 奖励和显示器的配置。展开 `level1.wheel.js` 再改；不想在显示器上画转盘就写 `screen: 'plain'` |
| `src/levels/levelN.init.js` | 固定开局，`node scripts/make-initial.mjs N` 生成，不要手写 |
| `src/levels/levelN.entry.js` | 入口：`export default { cfg, init, wheel, view }`。`main.js` 自动收集，按 `cfg.id` 排 |
| `src/machines/mN/sim.js` | 物理 + 抽奖逻辑。**不能 import three**（要能在 Node 里无头跑） |
| `src/machines/mN/view.js` | 画面（three.js） |
| `scripts/mN-test.mjs` | 这一关机关的无头测试 |

## 核心给的开关

- `geo.board: false`：没有钉板。不建钉子、前玻璃、板底斜面、篮筐、雨刷和出币口；背板、两侧高墙、顶罩、显示器还在。
  `sim.layout.hasBoard` 是它的结果。这时硬币从哪里进场完全由 `simExt.dropCoin()` 决定。
- 推币机本体（推板、梯形台面、漏币槽、出币口、护栏、静止锁存）仍然由核心负责，尺寸都在 `geo` 里。
  硬币掉出台面时核心会往 `sim.events` 里放 `{ type: 'win' | 'lost', coin, x, y, z }`。

- `camera: { yaw }`（关卡配置顶层）：默认从哪个方位看机器，绕竖直轴。0 = 正前方；`Math.PI / 2` = 相机在机器右侧（+x）
  往左看，这时画面的左边是 +z（出币口），右边是 -z（背板），靠近镜头的是 +x 那面侧墙，远处是 -x 那面。
  物理完全不变，只是把机器「侧着摆」：推板在画面里变成左右推，出币口朝左。
- `look: { acrylic: [盒子 id], hide: [盒子 id], marquee: false }`（关卡配置顶层）：异形机身用。把某些墙画成透明亚克力
  （比如侧着看时挡在镜头前的 `sideR` / `shellR` / `gutterWallR` / `channelSideR`）、不画某些盒子（碰撞体还在）、
  去掉核心自带的招牌。盒子的 id 见 `layout.js`。背板的高度是 `geo.topY`，没有钉板的机器可以调低。

- `camera.pitch`：默认俯角（度，默认 29），越小越接近平视。
- `wheelCfg.ballSkin`（写在 `levelN.wheel.js` 里）：给小球换颜色和名字，例如
  `{ blue: { name: '黑球', color: 0x15151c, emissive: 0x30303c, css: '#aeb4c2', cssDeep: '#3a3d48' } }`。
  规则里它还是 `'blue'`（集齐进 `wheelCfg.blue` 那个特殊状态，名字用 `blue.name` 改）。

## 共用零件：进币轨

`src/machines/common/coinRail.js`（物理）+ `coinRailView.js`（画面）：两片半高的金属片夹着一条正好一枚硬币厚的缝，
硬币立着夹在中间顺着斜轨滚下来，滚出轨口后倒在台面上。**第三关起所有进币口都用它，保持同一个款式**。
用法见两个文件的文件头。`rail.offset` 可以让整条轨每步平移（小幅度左右摆）。
`drop()` 返回的「乘客」还没有刚体，但垫了一个只读的 `body`（`translation` / `linvel` / `rotation`），脚本可以把它当硬币读；出轨后变成真硬币，`src` 会带过去。
`coinRailView` 每条轨有十几个独立网格，介意 draw call 的话在自己的画面扩展里按材质合并（第三关 `_compactRail`）。
出轨后立着不倒的硬币多的话，调大 `tip`，或者让出口离台面高一点、速度慢一点。

## 共用零件：终极大奖「金库大奖」（五关都有，核心统一挂）

规则在 `src/finale.js`，物理是 `common/vault.js`（`sim.vault`，独立的 Rapier world），画面是 `common/finaleView.js`
（统管 `vaultView.js` / `floatDeck.js` / `finaleSlotView.js`），细节见 NOTES 第 17 节。**加一关只要在 `levelN.js` 里写一段 `finale`**：

```js
finale: {
  vault: { x, y, z, w, d, h, capacity, prefill, face? },  // 玻璃金库：x / y / z 是柜底漏斗口的中心；face = 屏幕朝向（默认跟相机）
  lift: { riser: [{ x, y, z }, ...] },   // 提升管看得见的那一段：第一个点在机身下面（y ≤ -4），最后一个点在柜顶入口上方
  pour: { route: [{ x, y, z }, ...] },   // 出币管：从闸门下面往下（全程不能往上），最后一个点 = 硬币变成真刚体落到台面上的地方
  deck: { x, y, z, scale },              // 旋转飘台（任务进度的三盏灯）
  slot: { x, y, z, ry, tilt?, scale, from },  // 终极老虎机的停点、朝向、后仰（度）、登场起点（相对停点的偏移）
  onSuper?: 'jackpot' | false,           // 超级阶段抽中最大格也触发（默认 'jackpot'）
  rules?: { ... },                       // 覆盖 finale.js 的 FINALE_DEFAULTS（金球分、符号表、结果表、各段时长）
}
```

和扩展接口有关的变化：

- **`view.setSpotlight(amount, focus)`**（核心提供的「熄灯」）：`amount` 0 ~ 1 压暗全场，`focus` 是不被压暗的 Object3D 数组。
  终极大奖期间由 `finaleView` 调；**画面扩展可以给一个 `spotFocus`**（数组或返回数组的 getter），超级阶段（`rules.superBlend > 0.5`）
  时聚光它（第三关星轮、第四关轮盘、第五关大奖盘）。扩展自己的灯不用管：压暗是盖一层黑再把聚光的物体重画一遍，所有灯一起暗。
- **金球**：小球多了一种 `'gold'`。`sim.spawnBall('gold', 'shelf')` 照常可用；**自己调 `sim.spawnCoin` 生成金球时必须写 `ball: true`**
  （硬币的 type 也叫 'gold'）。接管 `spawnBall` 的关卡要认识 'gold'（第四关让它走红球的出球槽）。奖励表里写 `reward: { ball: 'gold' }`、
  图标 `ballGold`；`wheelCfg.goldChance` 小概率附送。
- **`sim.removeCoin(coin)`**：从核心世界里删一枚硬币（金库收漏币用）。核心的 `'lost'` 事件之后，漏掉的硬币会被金库收走（满了不收）。
- 规则层事件多了 `'lamp'` / `'finale'` / `'vaultTime'` / `'vaultTimeEnd'` 和金库的 `'vaultIn'` / `'vaultArrive'` / `'vaultOut'` / `'vaultSpawn'` / `'gate'`，
  画面扩展的 `onEvent` 都会收到（不认识的忽略就行）。格子写 `finale: true / false` 可以覆盖「超级里的最大格」的判定。

## 物理侧：`cfg.simExt = (sim) => ext`

在核心结构建好之后调用一次。`ext` 的成员都是可选的：

```js
{
  dropCoin(),            // 投币口：返回新硬币；放不出来（口被占着）返回 null，调用方下一步再试
                         //   用 sim.spawnCoin({ x, y, z, vel, angvel, rot }) 生成（平躺的自由硬币）
  beforeStep(dt),        // world.step 之前：推进自己的运动学部件（setNextKinematic...）
  afterStep(dt),         // 每步结算之后：读硬币位置、往 sim.events 里加事件
  createLottery(wheelCfg, rng),  // 返回这一关的抽奖机，继承 src/lotteryBase.js 的 LotteryBase
  setInput(input),       // 每帧：玩家的指针 / 方向键 { x, y, active, left, right }（x / y 是 -1 ~ 1）
  afterLoad(),           // loadSnapshot 之后、放硬币之前：把自己的运动学部件传送到位
  outletPos(),           // 出币火花喷在哪里 { x, y, z }
}
```

（画面扩展另外可以给 `spotFocus`，见上面「终极大奖」。）

要点：

- **进筐 = 往 `sim.events` 里放 `{ type: 'basket', coin, x, y, z }`**。规则层看到它就 `lottery.enqueue()`（红色狂热期间是直接出币）。
  「筐」是什么由你定：出币槽里的实体小篮子（`common/hoopBasket.js`，第三、四关在用：篮圈 + 网兜有碰撞体，真落进网兜才算）、斜坡上的洞、别的什么都行。
- `geo.trayDepth`：出币槽的深度（台面前沿到前挡板，默认 1.5）。槽里要放东西（比如上面的篮子）时加深。
- 往 `sim.world` 里加静态 / 运动学碰撞体就能改造台面。运动学刚体创建时就要给对初始位置（NOTES 4.1）。
- **会推硬币的运动学部件必须 `sim.addMover({ near(coin) })` 登记**：静止的硬币被锁成了固定刚体，
  和运动学刚体不碰撞，不提前叫醒就会被直接穿过去（NOTES 4.5）。`near` 用 `coin.cx / cy / cz / radius` 判断，宁可多算。
- 抽奖装置里的球建议用**独立的 Rapier world**（`new sim.R.World(...)`，在 `beforeStep` 或 `afterStep` 里自己 step），
  和硬币互不干扰。参考 `src/roulette.js`（第二关的转盘塔）：哪些是真算的、哪些是沿路径「摆」的、
  怎么兜底卡球、怎么保证各格等概率，文件头和 NOTES 第 10 节都有。
- 关卡里所有随机数用 `sim.rng`（脚本里是带种子的，结果要可复现）。

## 抽奖：`LotteryBase`

接口和事件格式写在 `src/lotteryBase.js` 的文件头。最少要做的：覆盖 `update(dt)`，在出结果时调
`this.emitResult(mode, index, seg, pos)`，其中 `seg = { label, text, reward: { coins } | { ball } | { super: true } }`。
`reward: { coins: N }` 是面值，规则层自动拆成 ceil(N/2) 分 + floor(N/2) 枚硬币；写了 `points`（哪怕是 0）就按 `{ coins, points }` 原样发，不拆（`src/prize.js`）。
拆完的硬币不到 `payout.creditFrom`（15）枚的从出币口（也就是你的 `dropCoin`）一枚一枚出来，再多的直接入账。
`label` / `text` 要让玩家看得出给多少分、多少币，用 `prize.js` 的 `coinSeg` / `prizeLabel` / `prizeText` 生成。
参考实现：`src/ballLottery.js`（把转盘塔包装成抽奖机）。

## 画面侧：入口里的 `view = (ctx) => ext`

`ctx = { scene, sim, cfg, wheelCfg, mats, view }`（`mats` 是 `view.js` 的公共材质表，`view` 是 View 实例）。

```js
{
  update(dt, rules),     // 每帧。只读 sim / sim.ext / rules 的状态
  onEvent(e),            // 规则层的每个事件都会转给它（事件表见 rules.js 文件头）
  framePoints,           // THREE.Vector3[]：自己的外轮廓，相机取景用。最低不要低于 y = -2.5
}
```

参考实现：`src/towerView.js`。可以用 `view.burst(x, y, z, 数量, 颜色, 速度)` 喷火花，`view.screen` 是背板上的显示器
（`rect` 是它的范围，`frontZ` 是它最前面一层的 z）。

## 验证

```bash
node scripts/make-initial.mjs N                      # 生成开局（改了物理就要重跑）
LEVEL=N node scripts/sim-test.mjs 120 - 0.5 0 snap   # 推币机本体：卡币、穿模、异常位置
node scripts/rules-test.mjs                          # 第一关的规则回归（含终极大奖）
LEVEL=N node scripts/finale-test.mjs                 # 这一关的金库 / 终极大奖
npx vite build
```

页面用 `?level=N` 打开；控制台里 `__game.debugSpin()` 排一次抽奖，`__game.sim` / `__game.rules` 可以直接看状态。
