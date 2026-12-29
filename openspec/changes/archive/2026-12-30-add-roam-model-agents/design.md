# Design

## Context

基线为 `package.json` 与 `pnpm-lock.yaml` 锁定的 Roam、Durable、pi-ai 1.11.0。以下为同版本发行包静态检查，不是 HTTP 验证。原版 `@ogulcancelik/pi-model-agents@0.1.0/index.ts` 在 `before_agent_start` 依次选择模型别名、提供商别名或原名；只借鉴按模型选择的目的，不移植文件查找或首次命中机制。

- Roam `plugins/harness/harness-part.ts` 提供 `prompt` 和 `hooks`。Durable `dist/harness/generation.js` 的 prepare 先取得 `runtime.agent`、解析 `model.provider/modelId`，再以 `conversationId, agent` 渲染分节。因此可以感知本轮模型，但 `planSystemEntry` 后会 `appendEntry(SystemEntry, ...)`，请求从截止位置重读历史。
- Durable `dist/harness/prompt.js` 用更新或删除记录表示变化，渲染异常还可能保留已显示内容。pi-ai `dist/api/openai-responses-shared.js` 对后续系统消息可调用 `renderSystemMessageUpdate`。即使最终逻辑分节正确，旧正文仍可能随位置历史外发。原生分节、包装分节、写后再删均不满足要求。
- Durable `dist/harness/generation.js:129–157` 用检查点的 `model` 解析本次请求，读出历史后以 `beforeRequest` 的返回值替换本次 `messages`，再调用 `streamResponse`。这与可信配置允许原文发送的要求相符。

## Goals / Non-Goals

**目标：** 只在宿主正常生成的临时请求副本中贡献文本，匹配与配置不依赖提供商适配器。将宿主能力核验放在插件实施前。

**非目标：** 不修改宿主，不自行包装模型流、解析协议载荷、重放历史或另做敏感信息检测。不做文件迁移、预览、命令、用量估算、外部存储或发布。

## Decisions

### 1. 以请求任务为准，在副本中加入系统指令

在 `worker.ts` 参照 Roam `plugins/providers/cache-warming.ts`，从 `@earendil-works/pi-roam/v1/worker` 导入 `hook` 和 `GenerationTask`。只在规则种类的会话 part 提供一份 `hook(GenerationTask, { beforeRequest })`，随持有列表更换和卸载撤销，不按每条规则各装一次。不挂载压缩、标题、轮询、预热或提供商载荷钩子。

钩子参数没有模型。通过 `/v1/worker/harness` 的 `SessionHarness` 注册表取当前未关闭的 OpenHarness，在钩子中（非写事务）调用 `durable.getTask(api.taskId, context)`。Durable 的 `dist/harness/harness.js:207` 从存储读取任务；`dist/harness/generation.d.ts` 定义 request 阶段的检查点。对返回的 JSON 做结构收窄，核对任务种类、运行态、`conversationId === api.conversationId`、`state.checkpoint.phase === "request"` 与有效的 `model.provider/modelId`。只用这对值。不能用 `api.agent(context)` 替代：`scheduler.js:2159` 每阶段重新解析，可能不同于准备时冻结的模型。任务或连接不可用时原样放行，不猜测、复用上次值或记录正文；正常生成发现此情况视为验证失败。

命中时复制钩子收到的消息数组，首条为系统消息则浅复制它及其 sections，在末尾加入独立的 `xzzpig.model-agents` 键（若已占用则选首个未占用的数字后缀，检查全数组），保留 content、工具声明和其他所有字段。不存在首位系统消息则在副本前置仅含专用正文的系统消息，时间字段用固定 0。正文用固定标题和空行分隔。只返回替换数组，不改原对象、历史、检查点或用户消息。无贡献返回 undefined。不得依赖二次解析协议或插件执行顺序。相同输入稳定，换模不保缓存。

若实测公开接口不能读取本次检查点或连接名，停止并给出最小建议：在 Durable 的 GenerationHooks.beforeRequest 输入中公开实际 ModelRef，必要时由 Roam 提供按该引用取得有效名称的公开读取接口。不实施宿主改动。

### 2. 原生条目与授权

以下路径相对 `plugins/model-agents/`。`plugin.json`、`plugin.ts`、`contract.ts` 注册 `xzzpig.model-agents` 和独立指令种类，参照 `plugins/prompt/contract.ts` 的 InstructionsKind，不设置 override。名称使用原生 Thing 名称；持久配置为启用值、单一表达式、有限数值优先级（默认 100）、Markdown。允许保存空正文，渲染时跳过空正文，无内容不生成空分节。`server.ts` 用宿主条目存储，编辑仅提交实际修改字段，事务内将指定字段应用到服务端当前值，校验后原子提交，禁止旧表单覆盖未改字段，创建与编辑门槛 people editor / agents admin，读取 viewer，执行原生授权和持有检查；移动、隐藏、删除沿用宿主操作，不提供旁路。`web.tsx`、`messages.ts`、`settings.module.css` 用原生设置行、主题和阅读者语言，表单与服务端共用校验，提交失败保留原有配置。继承来源由宿主列表展示。

### 3. 身份、排序与渲染

`worker.ts` 以 `thingHarness` 接收当前有效规则，仅读有权限的实时引用。`plugins/providers/held-provider.ts` 将连接 Thing ID 注册为 Durable provider；`session-models.ts` 用 `own === "" ? providerName : own`。按本轮引用的 ID 从本会话持有的 ModelProvider 接口条目取 `ref.name.value`，真空名才读原生 `providerName`。参照 `plugins/providers/worker.ts` 以 `thingHarness` 监听 `/v1/providers` 的 ModelProvider 接口，按会话替换有 Use 授权的连接引用列表，只读实时名称和 `ref.info.value.providerName`，不借用 UI、全局目录或主对话模型。未就绪不可当空名或复用旧值。

`rules.ts` 按第一个 `/` 拆分，两侧必填，连接名含斜杠无法精确表达，但 `*` 可匹配该名称。按 Unicode 字符处理 `?`，通配符以外均为字面，忽略大小写，不允许用户正则。用预分词的通配匹配器避免正则回溯；按有效条目 ID 与表达式复用分词，变更替换、移除或卸载释放。每次构建读取当前值，不缓存匹配结果或正文，避免改名失效问题。按 Thing ID 去重，深度降序（原生 `plugins/prompt/worker.ts` 使用 `b.held.depth - a.held.depth`）、优先级升序、ID 按固定字符串顺序升序。将命中正文原样以空行连接，不把名称作为标记，不插入动态元数据，无命中返回无贡献。

工具续轮、自动重试重新进入请求构建就重新计算；底层对同一载荷的重发沿用该载荷，不额外持久化快照。恢复、换模和 Fork 都用各自实际引用。插件不缓存完整请求，不另行调用模型。

## Risks / Trade-offs

- 公开读取存在阶段时序风险 → 对照任务提交与钩子执行顺序，实测恢复后的首轮和同轮换模；必须用锁定宿主核对实际请求，不能仅靠替身。
- 名称可变且不唯一 → 设置示例说明同名共同命中、重命名改变结果；不用类型 ID 或隐式别名兜底。
- 不同协议可能重放历史 → 在隔离实例以固定合成消息和不会回显标记的 Mock 响应检查完整 HTTP 包、原生历史及请求计数，不仅检查最终逻辑状态。不记录凭据；临时材料仅放被忽略的 `artifacts/`。

## Migration Plan

无旧数据迁移。清单 `default: off`，本地直接打包，不改 `versions.json`。公开能力满足后以独立源码 npm 包安装到隔离实例，显式启用并配置条目；回退时禁用插件并卸载会话贡献，不修改历史或其他条目。
