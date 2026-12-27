# Design

## Context

Roam 1.11.0 的 `plugins/providers/contract.ts` 区分模型摘要与完整定义，`model-provider-models.ts` 共享订阅且不为外部提供商跟踪定义修订。AxonHub（上游 `19146b488d5b`）`internal/server/api/openai.go` 的 `include=all` 返回扩展信息但未声明调用协议。动机见 proposal.md。

当前 `plugin.ts` 将中文放在 `en` 下，页面、校验和目录错误还直接生成中文字符串。共享连接没有单一阅读者语言。Roam 1.11.0 的 `docs/plugins.md` 第 5 节及 `plugins/translations/web.ts` 区分消息数据、插件展示信息和英文诊断。

## Goals / Non-Goals

**目标**：连接、目录、设置及新会话从同一份有效定义取值，远端信息和人工覆盖可区分。

**非目标**：不改宿主、不拦截原生选择器、不轮询、不保证旧会话热更新；不支持非聊天模型、厂商详情、工具能力策略或自动协议探测。

## Decisions

1. **独立提供商而非写入内置配置**。`plugins/axonhub/{package.json,plugin.json,plugin.ts}` 使用 `@xzzpig/pi-roam-axonhub`、`xzzpig.axonhub`、0.1.0、默认启用，在 plugin.json 声明 `pi.providers` 依赖，package.json 的 peerDependencies 声明 `@earendil-works/pi-roam` 兼容 `^1.11.0`。插件目录提供 `README.md`，以一级标题和说明段落开头，供官方检查及展示。`plugin.ts` 通过 `@earendil-works/pi-roam/v1/providers` 声明实现 ModelProvider 的 kind；`server.ts` 提供接口所有状态与方法，沿用宿主提示缓存契约。按 Radius 示例向 `/v1/server/providers` 的 ModelDefinitions 注册按 thing、原始 ID 查询的无密钥 JSON 定义，不存在返回 undefined，typed 为空。摘要只投影 ID、名称、推理、窗口、费用。顶层 `worker.ts` 通过 `/v1/worker/harness` 的 thingHarness 注册 kind，向 `/v1/worker/providers` 的 ModelProviderCode 贡献同 kind 请求实现，不能仅注册服务端定义。按 model.api 分派 `/v1/worker` 的 openAICompletionsApi、openAIResponsesApi、anthropicMessagesApi 和 googleGenerativeAIApi，不导入宿主私有代码。实时转发时对 partial 消息对象做浅拷贝并排除 errorMessage、rawStopReason 两个原始错误字段，既不转发已写入的错误，也隔离 SDK 后写的顶层错误，不逐片复制完整对话或缓存整段回复。包装请求及返回流，捕获抛错、流失败和 error 终态；使用安全分类重建错误事件与最终结果，丢弃原始错误文本、元数据和 cause，避免进入会话及日志，保留取消语义。
2. **连接隔离**。`web.tsx` 注册创建和提供商设置视图，管理权限控制连接修改、覆盖和手动刷新。走 Roam 服务端登录流程提交密钥，普通配置只存规范化根地址、凭据引用和稀疏覆盖。校验 HTTP(S) 根地址，拒绝内嵌凭据、查询和片段，保留部署前缀，去除尾斜杠；遵守宿主 URL 限制。根地址创建后不可编辑；更换实例创建新 thing，凭据、授权、目录及覆盖均独立。同地址通过 signInAgain 更新凭据。目录服务端以 Bearer 认证，不跟随跨源跳转。仅对具备 Use 的 agent 经 authorize 按请求提供内存认证，不覆盖模型 baseUrl。错误只输出分类和状态，不记录请求、响应体或原始异常。
3. **按需快照而非定时任务**。`catalog.ts` 按提供商实例和连接代次维护内存目录、最后成功时间与在途请求。连接建立立即加载；沿用现有模型列表 watch 首次 attach 回调触发首次订阅检查，不绑定对象 onLive，info、定义或时间引用不会提前消耗检查；同一列表共享监听，detach 停止监听。目录读取 JSON 的 data 数组，空数组或仅非聊天记录是有效空目录；不含数组或非空但无任何有效 ID 则视为结构无效。发布时复用宿主 ModelChoice 的既有选择校验，不截断、不另设长度或字符策略；按原始 ID 保留首条有效聊天记录去重，按名称再按 ID 以 UTF-16 码元排序，全量无分页发布，设置列表每次挂载另行触发检查。无快照或成功已满 1800000 毫秒则请求，refreshModels 跳过时效；同代合并在途请求。只接收当前代结果。成功原子替换目录（含合法空列表）并发布 models 和 modelsRefreshedAt。请求失败或响应结构无效不推进时间；有旧目录仍报告 listed，无目录报告 failed，设置显示独立脱敏错误。更换凭据提交时同步清空旧目录并使在途结果失效；新代无成功快照时拒绝 authorize，不追溯已发请求。新目录成功即恢复授权，不等待 worker 确认，不随请求传递目录；同步窗口内旧会话可能仍发出旧 ID 的请求，由 AxonHub 裁决。服务端仅发布新目录定义，沿用宿主 models-in-use.ts 移除下架定义及 held-provider.ts 发请求前的 definedNow 检查，不假设外部 kind 的 authorize({}) 携带模型 ID；无持久目录时重新加载。覆盖按提供商实例及 ID 保存，不让覆盖单独生成可用模型。
4. **逐字段合成**。`models.ts` 只接受 `type=chat` 且有非空 ID 的条目，不猜测缺失类型。字段优先级为显式覆盖、有效远端值、Roam `compose.ts` 自定义模型默认值。名称回退 ID，context_length/max_output_tokens 为正整数，否则 128000/16384；capabilities.reasoning 默认 false；始终支持 text，按 modalities.input 是否含 image 判定图片，列表缺失或为空时用 capabilities.vision（有布尔值即标为远端），再回退纯文本。忽略 tool_call 和展示扩展。pricing 的 USD/per_1m_tokens 对应 input/output/cache_read/cache_write 到 input/output/cacheRead/cacheWrite，非负有限数直接使用，缺项或不可识别币种、单位按缺失处理，各默认 0。逐项记录来源，保留显式 false 和 0。设置编辑使用相同校验，清除只删除指定键。保存或刷新重算，定义查询始终读取最新结果，保证新会话生效而不伪造摘要变化。
5. **按 API 派生而非拼接完整端点给 SDK**。`models.ts` 为每个模型设置 api 和 baseUrl，依据 AxonHub `internal/server/routes.go`，由 pi-ai 协议实现处理认证、序列化及流式回复。默认 `openai-completions` 使用根地址加 `/v1`，最终 `/v1/chat/completions`；`openai-responses` 同基址，最终 `/v1/responses`；`anthropic-messages` 基址 `/anthropic`，最终 `/anthropic/v1/messages`；`google-generative-ai` 基址 `/v1beta`，最终 `/v1beta/models/{原始ID}:streamGenerateContent`。不把显示名当 ID。将原始 ID 直接传给 SDK。首版只验收宿主及协议原生支持的常规 ID，不模拟 URL 解析，不针对特殊字符加判断。以本地模拟服务接收的最终路径为准，避免 SDK 重复版本段。

6. **同一覆盖结构，不维护导入层**。下述文件均在 `plugins/axonhub/`。`overrides.ts` 定义稀疏覆盖并供 `plugin.ts` 的契约、`server.ts` 的存储与 Web 共用。原十项改为 name、api、contextWindow、maxTokens、reasoning、input（文本或文本加图片）及 cost 内四项，增加 cost.tiers、thinkingLevelMap、compat、inputLimits、promptCache、samplingParams、samplingParamsByThinkingLevel。用 `/v1` 的 checkValue、ThinkingLevelMapSchema、ProviderCompatSchema、ModelInputLimitsSchema、ModelPromptCacheSchema、ModelCostSchema（稀疏价格在合成后校验完整结构）；采样参数限 JSON 参数映射，按等级版本仅七个等级。顶层白名单，保留非负有限价格及正整数限制；校验草稿及合成结果。不维护分协议的 `compat` 键清单，不推断或提示参数是否生效。合法键原样传给 SDK，不因协议切换阻止保存或导入；未支持的协议或违反公开契约的值仍按路径拒绝。采样参数不能改写模型 ID、消息、工具、流式控制、目标地址或认证；不将任意请求体当作采样参数。无新运行时依赖。
7. **合成与编辑**。`models.ts` 继续转换远端字段，`compose.ts` 输出完整模型与叶子来源（远端、已覆盖、默认、SDK 自动），供摘要、定义、预览与导出共用。标量和数组整体替换，含 input 和 tiers；cost、等级、缓存、采样按键合并，分档采样再按参数合并，inputLimits 按 images/resize 逐层合并；compat 参照宿主 compose.ts，仅 openRouterRouting、vercelGatewayRouting、chatTemplateArgs、chatTemplateKwargs 再合并一层。按键存在性判断，清除叶子并去空容器。`web.tsx` 搜索名称或 ID 子串并筛选全部/有覆盖/无覆盖，另列下架覆盖。`editor.tsx` 的常用表单、JSON 和最终配置页共享一个覆盖草稿，JSON 无效时保留文本并阻止应用，取消丢弃；显式保存前预览。`thinking-editor.tsx` 为 off/minimal/low/medium/high/xhigh/max 提供删除键、同名字符串、null、自定义合法映射；推理关闭保留映射但不启用，即使推理启用也允许全 null，空等级集遵循 SDK 原生回退。宿主选择器枚举固定全集，不改菜单；有效等级依 SDK（未映射 xhigh/max 默认不可用）。不假设后台 reasoningEfforts 已进入目录。`json-editor.tsx` 用文本区做格式化、路径提示与复制，`config-preview.tsx` 只读展示无凭据结果。模型 promptCache 不是连接级缓存偏好。
8. **本地转换而非上传文件**。`transfer.ts`、`transfer-dialog.tsx` 按选择的输入类型解析文件或粘贴文本，不存原文。完整文件选一个 provider，只有一个时预选；单模型必须带匹配 ID。按 Pi 1.10.0 `core/provider-composer.js` 的显式配置顺序：models 的 api 优先于提供商默认，兼容性合并提供商再模型，最后按 ID 一次应用 modelOverrides 支持的字段。只有 modelOverrides 时匹配目录并只导入显式覆盖，报告未解析内置基准。重复 ID 拒绝该项；不按显示名匹配。比较显式地址与推导结果，只报告差异。未知顶层字段、非聊天类型、未匹配、认证及请求头列为跳过，不显示敏感值；无效协议或字段需修正或取消选择。禁止命令解析，认证、请求头、密钥与连接字段不进入草稿、普通存储、日志或导出（包括扩展对象中的凭据字段）；导入与手写都执行相同检查。原始文件与解析错误不得回显至日志或 RPC。
9. **差异与批量保存**。高级模式默认选协议、思考映射、兼容性、输入限制、阶梯价、提示缓存及两种采样；完整模式再选基础项。按模型与字段勾选，依第 7 条粒度仅合并选中字段，目标已有覆盖默认赢，可反转；预览新增、替换、保留及跳过原因。`server.ts` 只向 configure 提供完整设置、下架覆盖及批量更新；复用 Connection.changes 与单次 connection.update，单项也走同一校验。设置附不含凭据的配置修订号和目录快照标识（换密钥、成功刷新或重建改变）；提交带两者、模式与选中 ID 的最终稀疏覆盖。在更新回调内核对当前修订、快照所属连接代次及 ID，拒绝重复、陈旧或非法批次，全部校验完成后一次写入并递增修订。仅备份恢复允许写入目录外条目，仍不能发布模型；已下架项允许删除。不要用更新时间代替修订。只读检查与手动强刷权限不变。宿主 ModelProviderPromptCache.tiers 对已登录用户公开去重后的 short、long 档位和秒数，不带模型 ID，单模型可推知时长；不拦截该聚合接口，不将其等同于逐模型配置读取。
10. **两类导出**。浏览器生成 `{"format":"xzzpig.axonhub.overrides","version":1,"disabledModels":[],"models":[{"id":"…","overrides":{}}]}` 形式的稀疏备份，含下架项；仅接受该格式及版本的备份恢复，覆盖沿用冲突预览，列表按决策 23 恢复，未知版本拒绝。Pi 快照写 `providers.axonhub.models` 全部在架聊天定义（含已禁用），逐项带实际 api 和派生 baseUrl，移除内部 provider、来源与权限状态，用户自行配置认证。不自动写入用户目录。Pi 1.10.0 与 Roam 1.11.0 可能存在 SDK 行为差异，按字段和实际请求分开验证，不以 Schema 通过代替调用验证。

11. **原生 Agent 权限**。`plugins/axonhub/plugin.ts` 将 AxonHub kind 契约版本从 1 升至 2，不改变 ModelProvider 接口或持久化版本。对照 Roam 1.11.0 `plugins/providers/contract.ts` 的 Admin 配置门槛，使用仅面向 agents、要求 admin 的独立能力 `agentConfigure`，只授予查询、更新两个方法；这是 tick 而非角色。保留人用 configure 和原 use，不直接开放携带下架数据的 settings、整表替换、登录和刷新方法。权限由宿主实时裁决，不用用户身份或自行推算角色。不新增权限界面或审批。
12. **工具入口**。内置 `plugins/providers/tools.ts` 排除其他 kind，故在 `plugins/axonhub/worker.ts` 现有 `thingHarness(self, AxonHub)` 上添加 kind part，保持推理注册不变。按会话维护当前持有连接，跟随持有和授权变化；`agent-tools.ts` 用公开 worker/harness API 和 `agentTool(AxonHub.name, …)` 注册 `config`、`configure`。每次执行先按 provider 检查当前 held、授权与引用存活，再通过对应工作区的受权引用调用服务端方法；旧工具对象也不可信，服务端以原生 tick 再把关。无匹配时统一拒绝，不回显连接内容。工具描述说明 ID 来自宿主模型提供商列表，不按名称猜测。无额外依赖或后台任务，不读本地文件、不检索文档、不试调推理。
13. **工具协议**。`config({provider, model?})` 返回同一读取时点的 revision、snapshot 和当前模型摘要列表（原始 ID、有效名称、是否有覆盖、enabled），指定 model 则只返回该行的 ID、enabled、自动配置及默认项、稀疏覆盖、最终定义和来源。复用 `compose.ts` 的 preview，按白名单投影，不返回内部连接对象、令牌、认证或下架项。`configure({provider, revision, snapshot, mode?, preview?, changes:[{model,enabled?,set?,unset?}]})`，默认 fill、preview=false；版本和快照来自 config，不以预览为前置条件。返回是否预览、当前或提交后版本和快照、逐模型逐路径的旧值、目标覆盖和生效变化，标明缺失与 null、跳过原因（已有覆盖、远端、相同或无项可删）。写工具不标为安全重放。错误只给安全类别及合法字段位置，不回显输入、凭据或上游错误。
14. **服务端局部修改**。`plugins/axonhub/agent-overrides.ts` 纯函数以当前目录行和当前持久化覆盖计算结果。非空批次按原始 ID 唯一；set 采用原 Override 结构，先用 `overrides.ts` 校验整个请求片段（包括可能被跳过的项），再按 `compose.ts` 的 mergedBranch 递归到原子值，数组及不合并的扩展对象整项处理。以字段存在而非真假判断：fill 先保护已有覆盖，再用 `models.ts` 的 row.defaults 判断远端是否提供；`input` 对应 image，四项 `cost` 费率各自对应扁平同名键，名称、协议、能力和限额直接对应，其余高级项无远端来源。不得拿合成默认值当远端。patch 只改指定项；unset 仅 patch 可用，为非根 JSON Pointer 数组（按段解码 ~0、~1），仅允许已支持的覆盖原子路径，不穿透数组或不透明对象。拒绝未知或危险路径、重复或互相冲突的路径及空操作请求，校验路径后仅操作自有属性。删除不存在的合法项跳过；清空后按 sparse 清理空分支。校验最终覆盖及 definition 后才可保存。
15. **事务与一致性**。`plugins/axonhub/server.ts` 复用原连接、目录和并发检查，不让 worker 读取整份配置再替换。预览和提交使用同一计算函数；预览读取一致快照不写，提交在单次 connection.update 内以最新配置检查凭据代次、revision、目录 snapshot、当前模型集合并重新计算。任一错误整批拒绝，过期要求重新查询；全跳过不改版本，实际变更整批递增一次，清空最后覆盖删除对应记录，保留未涉及模型及下架项。沿用现有设置派生及新会话定义，不增加 Agent 配置层，不更改 Web 导入策略。

16. **沿用宿主语言链**。下列代码路径相对 `plugins/axonhub/`。在 `messages.ts` 导出以英语为首的 `en`、`zh-Hans` 等键目录，`plugin.ts` 用已有 `axonhubPlugin.messages` 创建消息，目录不反向导入插件。`web.tsx` 注册 `Translations`，用 `PluginTexts` 提供本插件中文展示信息，`plugin.json` 保留品牌、使用英文默认描述。按宿主语言链查找，无匹配回退首目录，不读浏览器语言、不设全局当前语言、不修改内置翻译插件。只覆盖宿主可翻译的展示面，不要求纯清单读取器翻译。
17. **面向人的数据在阅读时翻译**。`catalog.ts` 保存无语言的失败类别和可选 HTTP 状态；`plugin.ts`、`server.ts` 按宿主契约升级受影响的 kind（含 models 及内部 Account），同步修改非持久化 Account 刷新结果、设置和 inspect 的 problem 契约，使用可空 `MessageSchema` 承载 `messages.message`，代替拼好的字符串。手动刷新失败以共享消息为准，避免同时显示同一失败的 `useAction` 静态错误；临时操作错误若仅有旧译文则切换语言后清除，仍可见的问题按当前语言渲染。保持宿主 Problem 的 message 为消息、details 为安全英文或空串。手动刷新仍拒绝，其他服务端拒绝同样用 `invalid` 等的英文诊断和本地化 message；凭据流程可翻译标签用消息，纯字符串 secret 提示用英文。禁止按请求者语言写共享状态或把敏感原文塞进参数。无需变更连接存储。
18. **拆开语义与显示**。`web.tsx`、`editor.tsx`、`thinking-editor.tsx`、`json-editor.tsx`、`config-preview.tsx`、`transfer-dialog.tsx` 用 `useMessages` 在渲染时处理可见文本、辅助标签和完整参数化句子；收到的消息按当前语言渲染。`models.ts`、`overrides.ts`、`transfer.ts` 将面向人的校验、行列位置、跳过与差异提示保留为消息或语义数据，避免将已翻译字串保存在草稿或预览中；不直接展示异常文本。`compose.ts` 来源用稳定英文语义值，页面映射文案；不以译文作分支、键、保存值或导出内容。`agent-tools.ts`、`agent-overrides.ts` 与服务端 Agent 投影使用英文工具说明、来源、跳过原因和安全错误，结构和操作语义不变。`worker.ts` 的流式失败、取消和异常仅有纯文本，保留脱敏逻辑并使用英文。用户、模型、上游提供的值原样保留。
19. **把要求放进现有开发流程**。根 `CONTRIBUTING.md` 添加自研插件交付要求，`plugins/AGENTS.md` 写通用约定，`.agents/skills/roam-plugin-maintainer/SKILL.md` 写实施与验证步骤。要求英语和简体中文随文案一起更新、服务端消息延迟翻译、Agent 和诊断使用英语、目录测试和实机切换。避免新建框架、全仓扫描、译文服务或要求第三方上游全面改造；不翻译仓库文档或新增其他语言。

20. **分离目录与可选范围**。下列路径相对 `plugins/axonhub/`。`server.ts` 在同一个连接值中增加 `disabledModels: string[]`，以原始 ID 去重，初始为空；不把开关混入 Pi Override，不修改远端目录。刷新、换钥、下架、清除或删除参数均保留该集合。由同一设置快照派生已启用行，供 `modelRows` 摘要和按 ID 查询的 `definition` 共用，避免只过滤 UI 后仍能解析。全禁用时仍是已连接且目录已列出，沿用原刷新、错误和连接授权；不改 worker 推理路径、原生菜单或缓存中的旧定义。
21. **管理视图与单项操作**。`plugin.ts` 的 Settings 向人类 configure 返回完整 rows 和禁用列表；`web.tsx` 管理视图改从 Settings.rows 取行与有效名称，保留 models 订阅和只读用户的已启用视图。按未筛选在架行计算已启用数和总数，组合搜索、覆盖和启用筛选。模型编辑入口与原生 SwitchRow 分开，开关有模型标签，使用 `messages.ts` 双语文案；无匹配、全部禁用、空目录与加载失败分别提示。用 configure 专属方法 `setModelEnabled({id,enabled,revision,snapshot})` 指定目标状态，不发送覆盖；提交中禁止重复操作，失败不改变已保存状态。无批量按钮。
22. **统一事务**。`server.ts` 在单次 connection.update 内校验 token、revision、snapshot，逐个开关和 Agent 限在架 ID。状态实际改变时整批只加一次 revision，使旧编辑、导入或 Agent 预览失效；重复切换到原状态且无参数变化不增版本。`plugin.ts`、`agent-tools.ts`、`agent-overrides.ts` 与服务端同步更新工具输入和英文说明。Agent 从完整在架行投影 enabled；在 `changes[]` 顶层按字段存在判断布尔值，允许只传 model 和 enabled，既无状态又无参数操作仍拒绝。set/unset 不接受启用字段。仅参数使用 fill/patch；预览和提交共用计算，报告状态前后值、参数差异及跳过原因。拒绝重复或下架 ID、非法参数、过期或失权批次，不分步写入。
23. **列表整表恢复，参数按项合并**。`transfer.ts` 在现有 v1 备份增加可选顶层 disabledModels，新备份总写完整列表，包括仅禁用、无覆盖或已下架的 ID。旧备份缺字段表示不动，空数组明确清空。浏览器和服务端均校验数组元素为非空白、符合宿主模型 ID 契约的唯一字符串，不改写 ID。`transfer-dialog.tsx` 用原预览快照列出将取消禁用和将加入禁用列表的 ID（下架项只表示记忆状态），不随勾选或冲突策略变化；即使无参数项也可确认状态变化。Batch 仅 restore 可附完整列表；确认后与所选参数原子替换和合并，取消、非法或过期不写。不把禁用列表传给 Pi，Pi 导入匹配和快照均基于完整在架行。

**范围边界：项目级限制暂缓。** Roam 1.11.0 的 `plugins/providers/session-models.ts` 按工作区选择可用连接，却只用 `{ provider }` 订阅 `ModelProviderModels`；`plugins/providers/model-provider-models.ts` 在页面与会话间共享同一列表。本期只按连接生效，不增加项目设置、代理连接或宿主改动，不向项目管理员授予上级连接管理权。若未来有工作区级过滤接口，再评估由项目管理员（无需上级连接管理权）仅收窄本项目和后代的可选范围，各级禁用取并集，不能在下级恢复上级禁用项，兄弟项目不受影响。该问题不阻塞本期，也不是本期验收项。

## Risks / Trade-offs

- 整表恢复可能重新启用目标连接的模型 → 预览明确显示双向变化，确认前不写。开关不能代替上游权限控制。

- 英语回退会掩盖缺译 → 直接比较两份目录键和参数样例，再验证宿主实际呈现。宿主示例中的 `checkCatalog` 使用内部测试路径，改在插件测试用公开 API 与本地断言，不导入宿主私有文件。
- 前后端共享状态契约改变 → 同步部署和回退各 facet，重载后重建订阅；多语言改动本身不改变存储及备份格式。

- Admin 修改影响共享连接的新会话 → 在工具描述和 README 明示作用域、可选预览和显式 patch，撤权后下一调用拒绝；不承诺中止已提交操作。

- Gemini 路径中的特殊名称可能被 SDK 或上游解析为不同 ID → 文档注明仅对协议原生支持的常规名称保证调用身份，不自动切换协议。

- 缺失价格回退为零可能低估费用 → 在设置标注默认来源，不将远端真实零价标错。
- 原生选择器复用长订阅 → 设置列表每次打开检查，手动刷新不依赖订阅变化。
- 外部提供商的旧定义可能仍被持有 → 新会话验证协议等仅定义字段；连接更换不得将新凭据交给旧地址的定义，按连接隔离授权生命周期。

## Migration Plan

启用管理将 models kind 从 v3 升至 v4、Account 从 v2 升至 v3。初始开发期在 `plugins/axonhub/server.ts` 将连接值改用新的 `model-connection`（v1），不在同名同版本修改指纹；保留缓存值契约。直接使用新连接结构，不增加旧数据迁移、双读或回填；既有开发连接不保证可读，使用新连接验证，不自动清除用户数据。工作区安装依赖后在隔离的 `.roam/` 实例启用并配置；回退时禁用插件、移除测试连接，不更改内置提供商。
