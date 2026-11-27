# 推币机（coin_machine）

three.js + Rapier 的推币机网页游戏，共 5 关，机制和第一轮美术都已完成：新手机、双层转盘机、星轮弹珠机、横推轮盘机、硬币暴雨机。

**动手之前先读 [NOTES.md](NOTES.md)**：里面是机器结构、文件分工、常用命令、物理踩坑、做新关卡的注意事项，以及用户的设计偏好（第 15 节）。

工作约定：

- 代码注释和界面文字用中文。
- 每做完一块能跑的东西就 `git commit` 一次。远端是 GitHub（origin），只有用户要求时才 push。提交信息里不要加 Co-Authored-By 之类的 AI 署名（用户明确要求提交记录里不出现 Claude）。子代理不许动主工作区的 git；在自己的 worktree 里可以提交到自己的分支。
- 改了几何或物理之后，必须重新生成开局快照：`node scripts/make-initial.mjs <关卡号>`。
- 交付前只做冒烟检查（`npx vite build` 通过、`LEVEL=N node scripts/sim-test.mjs 120 - 0.5 0 snap` 没有卡币和异常位置）。完整的试玩验收由用户自己做，不要花时间做长时间的浏览器实测。
- 数值平衡按「好玩」随手定。不要测回报率（不跑 `economy.mjs`、不汇报回报率），数值由用户自己调。
- 并行派子代理时，同一个文件只能有一个修改者，先划清文件归属。
- 第三关起每关的机关放在 `src/machines/mN/`，通过扩展接口挂进核心，接口见 [src/machines/README.md](src/machines/README.md)。
