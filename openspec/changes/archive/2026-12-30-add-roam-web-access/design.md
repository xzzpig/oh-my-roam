# Design

## Context

现有工作树已导入上游并通过首轮无 Work 和打包验证。本次以该实现为基线增量改造，不重复导入或恢复 Work。仓库锁定 Roam 1.11.0。其 `plugins/harness/tool-switches-worker.ts` 的 `switchedTools` 以最近 Thing 的 use 和 disabled 筛选一组工具，`switchesTools` 面向管理工具，并非按参数授权。上游 `worker.ts` 同时把 canWork 用于 run、testRun 和探测，`engine.ts` 后续才合并 fetchPages。`pi-web-access@0.49.0` 的 `web-tool-core.ts` 能补抓结果，`extract.ts` 可读本地 PDF，`github-extract.ts` 能启动 git。因此先封闭执行边界，最后解除 Work 检查。仓库 `scripts/release.mjs` 当前按顶层路径检查且 pack 忽略生命周期脚本。

## Goals / Non-Goals

**Goals:** 单一 Worker 授权入口、搜索与目标抓取两个信任域、按会话隔离状态、可审计的最小上游补丁与可验证 npm 运行包。

**Non-Goals:** 不迁移、清理或兼容开发期旧数据，不单独管理 OpenAI 密钥，不跟随聊天模型，不调整其他 Provider 插件。 不修改宿主、重写搜索引擎或另建 SSRF 框架，不提供命令、文件、视频、第三方正文抓取、代理信任、内网网页例外、MCP 服务、外部存储或跨重启缓存承诺。不是全仓源码目录规则重构。

## Decisions

### 1. 独立派生与构建边界

按 `docs/upstream.md` 导入 Eldadkro/roam-web-search，记录完整 SHA、版本、independent 身份、同步注意事项及复核后的差异到 `subtrees/web-access.json`。subtree 产生提交，实施时须先取得明确授权，不能用复制绕开。以下插件文件均相对 `plugins/web-access/`。同步 `plugin.json`、`package.json`、`plugin.ts`、契约命名和引用，默认不自动启用新联网插件。保留 LICENSE、MITNC-1.0 排除与传递条款，将 `licenses/pi-web-access-MIT.txt` 全文及打包依赖所需声明汇入顶层 `NOTICE`。上游 `settings.test.mjs`、`test.mjs` 移至 `test/`，调整相对引用、测试脚本与测试发现，npm files 不包含测试目录；不将派生包标为纯 MIT。Roam 只作 peer/开发依赖，插件独立版本，根 `pnpm-lock.yaml` 精确解析核心和构建工具。

保留 `build.mjs` 的 esbuild 路线，适配集中在 `native-entry.mjs`、`upstream.mjs` 和独立本地模块。核对核心版本、目标模块命中和每个替换的预期次数，构建结束检查必需补丁清单（OpenAI 授权、Exa 模式、凭据注入、受控提取和存储）；零次、重复或模块未加载均失败，不发布旧输出。检查实际 bundle 依赖图和运行入口，不能凭源码字符串消失判定安全。只在所有检查通过后产出 `generated/core.cjs`，不提交生成状态。

### 2. 服务端是授权来源

`contract.ts`、`preferences.ts` 区分普通偏好、工具开关和安全策略。沿用原生 use，configure 由对应作用域的原生 edit 授权落实；以受保护的 fetch 开关而非同角色自动授予的第二个名义 Tick 区分抓取。`server.ts` 通过公开身份和持有关系验证操作；全局策略和 SearXNG 地址限受信工作区管理者，沿用上游 OwnerAccess 检查并核对其在锁定 SDK 中的主体范围，不以项目 edit 推断全局授权。项目、会话编辑者只写本级偏好和限制，管理工具同样受服务端字段白名单约束。普通使用者不能写配置。

`policy.ts` 逐字段取最近显式普通值，恢复继承即删除本级值；原生工具开关逐工具处理。安全限制单独存储，按可信 Session 身份查全局、可信路径上的全部项目祖先及当前会话，不能只读最近 Thing。全局初始 use 允许、fetch 禁止；子级只能继承或禁止，删除本级限制不能取消上级限制。有效 use = 当前原生 use 且各层允许，fetch = 有效 use 且各层允许抓取。策略未加载、读取失败或身份不符拒绝，区别于已确认的无配置默认值。

`worker.ts` 复用 switchedTools 做发现，`engine.ts` 为普通、Code Mode、连接测试和回退共用执行边界。每次调用从服务端按当前 Worker 会话重新核对授权、作用域、工具启用状态和有效偏好，不信任发现时的闭包或调用参数里的身份。严格验证参数类型并只投影允许字段；显式布尔值优先于 fetchPages，默认不自动抓取。四工具全需 use，fetch_content 恒需 fetch，另两项按最终布尔值检查；get_search_content 仅查缓存。拒绝先于任何外部请求，区分缺 use、缺 fetch、工具关闭和提供商未授权，给出本地化操作提示。原生 use 撤销时 switchedTools 可能在 execute 前终止旧引用，保留宿主原生错误，不绕开拦截；策略撤权保留原生 use，在执行边界给出缺失能力与授权途径。两者均立即停止且无外部请求。拒绝不可触发回退。探测使用独立的实例入口，见下文。

### 3. 搜索与正文分离

**实例而非服务商枚举。** 在 `contract.ts` 用现有插件声明一个不自动创建、不覆盖同类实例的 Search Provider 种类；`server.ts` 注册，`web.tsx` 注册原生创建与设置面。允许本人 editor 在项目等可创建作用域新增；服务商类型创建后固定以防密钥串用，名称允许重复。make 为 people/editor，use 不限主体且 atLeast viewer，edit 为 people/editor，依原生角色按实例调整。Editor 自带 use，无 edit 却有 use 用 Viewer 验证；edit 无 use 不是正常角色组合，仍在探测入口分别检查两者。定义独立 use 和本人 edit，use 不提供取密钥方法。只公开名称、类型、认证方式和配置状态；编辑者可改本实例配置，不能读回密钥。SearXNG 创建填地址、修改和清空均由服务端校验本人 Owner 及相应创建或编辑权，普通项目编辑者不能写入。固定地址类只接受对应认证字段，Exa 明确选免密钥或密钥，DuckDuckGo 无密钥；缺必要配置不隐式降级。

`connections.ts` 以实例 ID 作为 Secrets 归属和连接存储键，withSecret 仅按需解密。替换先存新引用，仅确认未提交才回收新值，成功后清旧值；调用中断、结果未知时核对当前引用，未确认安全不删除候选或旧密钥；移除与删除清本实例授权。Web Access 控制面删全局连接与类型列表，更新版本并用新存储键区分开发期旧数据，不解析旧路由或旧密钥，不删除历史数据。开发期混合记录整体不读，不投影旧偏好，不恢复旧自动正文设置。新配置从空实例、抓取关闭开始；仍逐级检查现行原生授权及新策略，读取异常拒绝，当前祖先禁令不能被覆盖。

**路由。** `preferences.ts`、`policy.ts` 分别继承实例 ID 列表、策略、主备 ID；清空列表与恢复继承不同。默认空列表、仅主服务且无默认 ID。工具页从当前作用域可见实例选择，名称附作用域和短标识区分；工具描述列可用实例标识，显式 provider 参数仅接受单个已选实例 ID，不接受类型名或 URL。未指定则按仅主、失败回退、两家并查、必须指定处理；双服务要求不同 ID，即使类型相同也分别授权和执行。过期或不在列表的所需 ID 提示重新选择，不静默修复。抓取及缓存不解析实例。

`worker.ts` 和 `probe.ts` 的 Presence 通道用可信 session 查当前 Web Access、已选路径和实例；`server.ts` 经 Things.answerOf 按该 Agent 核对实例种类、use 和可用性，Worker 通过 v1/worker/harness 的 thingHarness 注册 Search Provider 种类的实际 part，以 HeldThings 核对实例持有及 ref 当前 use；模型通过原生 ModelProvider 接口的持有列表再验 use。仅返回本次绑定实例的配置和版本。测试由实例页发起，服务端核实发起者为本人且在实例归属处有 edit + use，逐个筛选本人可访问且持有该实例的活跃会话，跳过不合格者，只向首个合格者发起一次测试，发送后不跨会话重试，验证会话的 Web Access use、web_search 开关和必要模型权限。走仅服务端能调用的 Check，绑定请求、实例、本人及 Session，复核时只豁免已选列表与路由，不接受客户端传查询、端点或测试授权标志。无符合条件会话则明确失败。固定 IANA example domains、无正文、无回退、独立缓存；仅返回成功、耗时和安全原因。

**模型。** 实例页用 v1/web/providers 的 ModelPicker 与 useSessionModels 选 provider ID + model ID（项目或全局用 new，实际会话用 own；选择不保证执行授权）；不按展示名过滤。重做 `held-accounts.ts` 和 `accounts.ts`：正式调用和 Check 均由当前 Worker 直接从公开 v1/providers 的 SessionModels（可信 session、agents=own）读取 definition({provider,model})，核对当前可选列表及持有且有 use 的 ModelProvider 引用。按返回的普通 JSON 定义核实模型 ID、协议和地址，不使用展示名。用该实例 ref.authorize({}, ctx) 每次获取 RequestAuth，拒绝缺权、失效或不匹配。内置未自定义登录与 AxonHub 等支持无参数授权的实例可用。已配置内置实例若返回 needs-model 则映射为双语“不支持此模型配置，需可直接授权的提供商”，停止全批，不静默换密钥、换模型或回退。公开 definition 不含模型修订号，不用配置版本或私有 WorkerDefinitions。原生 Models 仅加载会话或对话曾选择的模型，故不依赖 api.models、后台任务或聊天切换；即使 B 已预热也走相同的直接路径。独立测试只用保存后的实例配置，不提交聊天消息。最终交互选择为直接 Check 试搜：只在设置页显示进行中和脱敏结果，不创建 Roam 后台任务，不留下任务记录；这取代为获取 Models 而讨论的早期后台任务方案。

**模型传输。** 由本次定义提供协议和 baseUrl，授权地址优先，合并模型头和授权头（后者优先，空值删除），Bearer 凭据仅限本实例，禁止 Host、代理及跳转覆盖，不应用环境设置。只接受 openai-responses 或 openai-codex-responses 与合法 HTTP(S) 根地址，保留第三方路径前缀和 /v1，仅追加一次 /responses，内置 Codex 沿用上游 /backend-api/codex/responses 和账号头语义。信任 Roam 当前授权地址而非另建白名单，绝不接收工具传入的地址。授权前后及每次发送前重核实例版本、持有、模型定义与授权目标；不一致中止，不向新地址转发旧认证。通过 `provider-host.mjs` 限本次绑定的精确目标、禁代理和重定向。在 `provider-search.mjs` 复用上游 Responses 查询构造与 SSE 解析，扩展 `build.mjs` 补丁以验证服务端 web_search_call 并提取来源和 url_citation，沿用摘要标记，缺少搜索证据或协议不支持明确失败，不传历史、不把普通聊天当搜索。认证值只留在本次受控请求，结果及错误中过滤密钥、认证头回显。所有服务在传输层识别 401/403 为授权失败，不让核心吞掉后回退。

**发送与拒绝。** `engine.ts` 在核心外按实例构造执行计划；`native-entry.mjs`、`provider-search.mjs` 用调用内的有序实例描述映射到底层服务商适配器，不能以类型为唯一键或让核心自行选择默认服务。双服务先并行准备全批授权，再并行发送并按实例合并。并查一方普通故障整体失败。自动回退只在主服务故障或空结果时检查备用的成员资格、存在性及授权，主服务成功不受备用失效影响。整批准备拒绝时两家均零查询；发送中撤权则停止余下请求并丢弃本次结果，不能撤回已发请求。分开统计宿主授权刷新、搜索查询、网页抓取，授权刷新不携带查询。授权、配置失效和不兼容错误走调用级终止信号，核心转成错误结果也不回退。模型响应须有实际 web_search_call 证据，检查流式完成事件，拒绝仅文本回复或明确不支持工具的响应。生成核心 OpenAI 路径仅接受本次准备好的授权与目标，禁止回落 CLI 或默认地址；同步 `build.mjs` 的 OpenAI 补丁与 `upstream.d.mts`。在 `provider-host.mjs` 每个实际发送点（含冷却重试）重验策略、实例、配置版本及底层权限，不复用已失效授权。其他服务仍走固定目的地，内部 SearXNG 仅查固定根下 /search，不读 CLI、环境密钥或任意自定义服务。

不把 fetch=true 直接交给不受限的核心。`native-entry.mjs` 将搜索请求限定为普通模式，保留自然附带内容；复用核心结果合并、分页及引用格式，在受控适配层处理正文：搜索补齐未覆盖 URL，来源核查取前五项，直接抓取使用同一入口。禁用原背景补抓、通用提取路由及隐式第三方回退。核心若在搜索内部触发额外抓取，必须关闭该选项或隔离该模式，不能依赖 allowRemoteHostedProviders=false。保留不了的非必需服务记录原因；四类必需路径不可降级为模拟成功。

### 4. 唯一目标网络出口

`safe-fetch.ts` 复用核心 `ssrf-protection.ts` 协议、主机、地址判定和重定向规则，接入受控 HTTP 传输，不直接调用含本地分支的 extract 总入口。所有 URL 包括结果链接先解析，拒绝非 HTTP(S)、受限名称和地址，逐一验证全部 A/AAAA 与规范化 IP。上游 0.49.0 的有限拒绝表不等价于公网判定：在地址校验点用维护中的 IP 分类库（ipaddr.js，锁定版本）补判特殊用途范围，对照 IANA 特殊用途表以固定前缀补齐缺项，拒绝非全球可路由单播、文档专用段和多播；IPv4 映射地址先还原再校验，不替换上游主机和跳转逻辑。每跳将本次通过校验的地址绑定到实际连接（专用 undici dispatcher 的 lookup 只返回已验证集合，保留原 Host 与 TLS 主机校验，禁用全局代理与跨跳复用），不再交给默认 DNS 二次解析。无法保证绑定则失败。手动处理有限跳转，每跳重新校验，拒绝后不重试其他提取器。目标请求不携带搜索认证信息。K8s 采用非标准公网地址段时部署层必须以出站策略拒绝相应 Service、Pod、元数据目标，部署文档注明前提并实测；不把内部搜索端点加入网页例外。

仅向无网络副作用的 HTML 正文解析和 PDF 字节解析传入已获取内容；不解析本地路径，不执行页面脚本或加载子资源，不让解析器再取 URL。GitHub、YouTube 不分派专用处理。对构建后的四工具、回退、探测及特殊输入做调用路径审计，覆盖外部进程、本地文件、代理和自定义服务，未闭合不得解除 Work。

### 5. 会话状态和展示

`upstream.mjs`、`native-entry.mjs` 为每个 Worker 会话实例注入独立有界内存存储，替换核心全局存取及删除入口；按可信会话隔离，不以 responseId 本身作为权限，禁止磁盘或全局未命中回查。测试引擎不共享对话结果。会话销毁释放，重启后旧标识可报告过期。账号、偏好和请求状态不通过进程级变量切换。

`settings.tsx` 保留工具页分组、策略摘要、已选数量、按路由显隐及单项继承，移除认证连接；新增 `provider-settings.tsx` 展示实例创建、认证、保存和测试；认证方式与模型引用使用独立本地草稿，显示未保存、取消恢复并清空密钥输入，保存后重读，不能跨层继承。`web.tsx` 及上游设置、卡片模块复用原生控件和 i18n，区分继承、关闭、策略禁止，展示查询发送至提供商、正文请求直达目标的说明。保留分页、来源与引用，凭据仅显示授权状态。同步工具描述、instructions、`plugins/web-access/README.md` 和根 `README.md`，列出兼容范围、限制与部署前提。

### 6. 通用运行产物声明

`package.json` 增加可选 `roamRuntimeArtifacts` 非空精确相对路径数组；Web Access 声明 `generated/core.cjs` 并同步 npm files。`scripts/release.mjs` 在 candidate 校验声明，声明者要求 package scripts.build，pack 前在对应包运行 `pnpm run build`，随后仍用 `npm pack --ignore-scripts`，不依赖 prepack，不在带发布权限的上传阶段执行构建。无声明不自动构建且沿用旧检查。禁止绝对路径、反斜线、空段、点段、通配、重复、隐藏目录、node_modules、测试或运行状态目录；仅允许普通源码命名段与运行代码后缀 js/mjs/cjs，不借声明放宽其他类型。构建后逐级检查无符号链接、实际路径在包内、终点为普通文件。声明包以 `git ls-files` 限定源文件基线，在构建前快照该插件受跟踪且满足原规则的顶层路径，按原后缀确定必需源码，不以构建后的目录重新生成许可集合。`checkFiles` 对归档逐项同时要求原规则和基线成员资格，额外仅允许且必须包含全部精确声明；构建新增或遗留未跟踪的 `debug.js` 即使被 npm files 包含也拒绝。无声明包保留原目录枚举方式；保留源码、许可证、解包发现及 Worker 验证。`scripts/release.test.mjs` 覆盖通用规则，`docs/automatic-publishing.md` 写明契约。不上调所有包的通用白名单，不改上传、标签或活动变更门禁。

## Risks / Trade-offs

- 上游补丁与 SDK 存在版本耦合：导入前核实实际接口；公开 API 若不能安全区分管理者或可靠执行实时授权，停止该路径并报告，不改宿主或放权。
- 只走直接 HTTP 可能降低动态页面提取率；明确报告不可提取，不调用远程抓取补救。SSRF 验证用隔离网络和可控 DNS，不接触生产内网。
- 真实账号、远程机器、隔离实例或授权不足时单列未验收项；不以单测代替。回退时禁用独立插件并撤销其服务授权，其他无声明插件不受影响。
