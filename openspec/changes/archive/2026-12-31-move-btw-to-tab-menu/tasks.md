# Tasks

## 1. 标签栏入口和恢复

- [x] 1.1 读取 `subtrees/btw.json` 并运行 `pnpm audit:fork-divergence` 确认改动前基线。在 `plugins/btw/web.tsx`、`contract.web.ts`、`side-chat-pane.tsx` 接入标签栏菜单，让空路径与旧 `resume` 恢复、`new` 新建、具体键直达。更新 `test/open.test.tsx` 和 `test/history.test.ts`，覆盖命令与菜单、列表未就绪、非最新话题恢复、失效回退、来源隔离、无历史及重复打开不留临时标签。
- [x] 1.2 在 `plugins/btw/side-chat-pane.tsx`、`details-section.tsx` 和 `answer-foot.tsx` 区分显式新建、引用和历史选择。更新 `test/actions.test.tsx` 验证已有独立话题时，快捷提问将选文或整条回答带到普通新草稿，不自动发送；验证手动新建不恢复、点历史项直达指定话题。
- [x] 1.3 将 `plugins/btw/web.tsx` 的发送区贡献改为 `below`，在 `open.tsx` 仅登记来源编辑器。调整 `test/open.test.tsx` 与 `test/delivery.test.tsx`，不再等待原按钮；验证无按钮、不接管发送、旁聊起始编辑器不会误登记、保留选区文字并仅追加一次，未挂载或来源不明时只提供复制且不重放。
- [x] 1.4 更新 `plugins/btw/README.md` 的菜单、命令面板、恢复与主动新建说明，核对与界面一致且不再引导用户点击发送区图标。

## 2. 中文名称与交付边界

- [x] 2.1 统一 `plugins/btw/messages.ts`、`web.tsx` 的简体中文名称及提示，不新增繁体中文翻译。用 `plugins/btw/test/` 的页面与带回测试核对简体中文和英文入口、快捷操作和整段追加与复制文本中的 `User:`、`BTW:`；确认原有标识、历史键和用户内容未改写。
- [x] 2.2 核对并更新根 `README.md`、`plugins/btw/` 与 `plugins/answer-foot/` 下的 README 和 CHANGELOG。检查中文称呼均为「旁聊」，保留真实包名、路径和命令示例。

## 3. 集成验收

- [x] 3.1 经授权使用 `roam_dev` 独立实例，核实加载状态。在桌面和手机宽度、明暗主题下验证标签栏「＋」及命令面板可打开、恢复和切换话题，键盘可用；核对插件列表、默认标签、菜单、命令面板、分界线及提示的简体中文称呼，确认英文名称为 BTW，繁体中文界面仍回退到英文 BTW。对比启停时主输入框没有多余按钮、空行或其他按钮折叠变化。验证主任务繁忙时仍可提问，带回单条、整段、摘要时原草稿保留、不自动发送，启停 Answer Foot 不影响普通入口及面板带回。单条带回时，在唯一且可写的真实来源主输入框预填草稿，确认点击后原文末尾恰好追加一份指定回答，不能仅出现复制提示。结束后停止实例。
- [x] 3.2 对照上游逐项更新 `subtrees/btw.json` 的同步注意事项和已审阅差异，运行 `pnpm audit:fork-divergence`、`pnpm verify`（受限沙箱使用 `ROAM_DEV_AGENT=1`）和 `openspec validate move-btw-to-tab-menu --strict`，确认检查通过并报告未验证项。
