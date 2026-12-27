# Design

## Context

见 proposal.md。Roam 1.11.0 的 `plugins/transcript/rows.ts` 不为 aborted 渲染失败行；`plugins/sessions/stop.ts` 在 abort 前写入 StopsDoc。`plugins/sessions/request-delivery.ts` 已用事务内的原生 continue，但其自动处理排队输入的触发条件不适用于本插件。Durable 的 continue 拒绝忙碌，不替调用方判断上轮是否正常结束。

## Goals / Non-Goals

**目标**：以 Worker 的会话状态同时驱动 UI 和原子准入，刷新后无需插件自建历史。

**非目标**：不替换 Transcript、不依赖私有源码或 DOM、不实现独立重试器、提示注入、队列管理、子任务或任意空闲续跑。

## Decisions

1. `plugins/continue/` 自研插件 `xzzpig.continue`（`@xzzpig/pi-roam-continue`，0.1.0），`plugin.json` 默认 on，仅用户点击才启动运行。声明 `pi.transcript`、`pi.sessions`、`pi.harness` 依赖并以锁定宿主清单核实名称。`plugin.ts` 统一身份，`package.json` 将 Roam 1.11.0 作为 peer 与开发依赖；宿主库不打包，只用 `@earendil-works/pi-roam/v1` 公开子路径。无自建 Server 或存储。
2. `contract.ts` 定义会话 Worker 对象：read 订阅当前可继续标识或空值，send 执行继续。`worker.ts` 用 `/worker` 的 `admitBySessionAccess`，仅接受获授权的本人交互调用，不信任前端身份、权限或 main 参数。读取 `/worker/harness` 的 SessionSettings.main 和 SessionHarness，等待 ready，未知、关闭、归档或非当前主会话拒绝。不同于浏览器本地标志，Worker 先订阅 Durable.observeCommits 再读取快照，关注对应 LiveDoc、StopsDoc 以及该会话 entry、task 的提交（空闲 reset 可能只写 entry），并在主会话、设置或 harness 切换时重新绑定；串行重读、丢弃旧绑定结果，断开时释放。只返回会话内 conversation key 与失败 taskId，不暴露错误详情。
3. `eligibility.ts` 为订阅和执行复用同一判定：存在 live.run 一律隐藏（包括自动重试），否则检查 live.runFailure。仅允许 reason 为 model_error（含必要压缩失败，不按文案细分），或 aborted 且 `/worker/sessions` 的 StopsDoc.run 指向本轮（kind 为 submission 时匹配 failure.inputs[0]，task 时匹配 failure.taskId）。Stop 不区分用户或其他 Agent；没有同轮 Stop 证据的 aborted 不放行。停止标志先写不等于运行已结束。其他原因一律拒绝；已回答且无失败记录的收尾不作为中断。
   - **验证仍是当前中断**：初始快照、每次订阅重读与点击准入都在同一套事务读逻辑中先检查上述条件，再用 tx.scanTasks 按 conversationId、kind = GenerationTask.definition.name、order = descending 取最新一条（不筛状态）。必须是 failure.taskId 且已终结；同提交 afterFailedRun: continue 保留旧失败时，后继 generation 即使已经成功也会有更新的任务 ID。
   - **验证未重置**：以 failure.first 对应的可见条目为下界，用 tx.scanEntries 按该 conversationId 和 minEntryId 倒序逐页读到下界（每页 64，按 next 续读）。若之后有 ResetEntry.kind 则拒绝，除非能由该条目的 byTaskId 证明是此前工具轮的运行内 handoff（同会话较早的 generation 任务，按 tx.task 核实），而非失败后的空闲 reset。不能单凭最近 head 判定，因为压缩也能改 head。缺少起点、任务或无法确认顺序时隐藏并拒绝；不比较不同种类 ID 或墙钟时间。只在候选中断时扫描，不缓存跨事务判定。
4. 点击携带展示时的 conversation key 和 taskId。在当前主会话的 `conversation.commit` 内重新读取两个文档、核对当前 main、开放状态、资格和标识，匹配后在同一事务 `conversation.admit(tx, { type: "continue" })`。不先查后异步另提交，避免两个端或新一次中断误用旧点击。原生 startRun 写入 run；后续旧请求即使延迟到另一轮失败也无法通过。拒绝或断线时重新同步，不自动重发。队列由 Durable 放置，不调用 submit、abort、清队或草稿接口。
5. `web.tsx` 使用 `/web/transcript` 的 `composerPart` controls 槽和宿主按钮，按 where 限定当前主会话、有 send 权限且状态标识匹配才渲染，排除新建页和子会话。比覆盖整个 Dock 更少耦合。非表单提交按钮，点击期间禁用，状态变化或切换会话撤掉旧入口；失败沿用宿主提示机制，仍符合资格时允许再次点击。`messages.ts` 用 plugin.messages 定义英语优先和简体中文目录，注册 Translations、PluginTexts，界面用 useMessages，后端只返回可翻译的安全错误键与参数。

## Risks / Trade-offs

- 多端存在显示延时 → 以事务判定为准，不凭按钮可见性授权。
- 宿主停止与自然结束竞争 → 以最终未回答的失败记录及同轮停止证据为准；用用户与 Agent 两条 Stop 路径、普通 abort、重试耗尽和跨端操作核实映射。
- 继续会带上已排队输入 → 在 `plugins/continue/README.md` 区分队列与未发送草稿，不承诺逐字续写。

## Migration Plan

随工作区安装并更新 `pnpm-lock.yaml`，在独立开发实例检查加载。禁用插件即可移除入口与 Worker 对象，无需迁移会话数据，已发起的运行仍由宿主管理。
