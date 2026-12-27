# Tasks

第 1–9 组为既有实现基线，按现有证据核对并报告缺口，不因未勾选而重做。本次实施第 10 组，文件路径相对 `plugins/axonhub/`。

## 1. 插件契约

- [ ] 1.1 在 `plugins/axonhub/` 建立双清单（宿主 npm peer `@earendil-works/pi-roam: ^1.11.0` 与 `pi.providers` 插件依赖分别声明）、以一级标题和说明段落开头的 `README.md`、`plugin.ts`、顶层 server/worker/web 入口和独立 typecheck/test 脚本，根目录执行 `pnpm install` 核对锁文件，以 `pnpm check:plugins` 和 `pnpm dev:check` 验证身份、依赖、默认启用和插件说明。
- [ ] 1.2 在 `plugin.ts` 定义 ModelProvider kind、管理权限及设置契约，以包内类型检查验证使用锁定宿主公开 API。

## 2. 模型转换与目录

- [ ] 2.1 实现 `models.ts`，在 `test/models.test.ts` 验证只接受明确 chat、忽略工具标记和展示扩展、能力和限额映射、四项价格单位、零值、`modalities.input=[]` 配合 `vision=true` 时有效定义包含图片且来源为远端、缺项来源及逐字段覆盖和清除。
- [ ] 2.2 在 `models.ts` 派生四种协议定义，以表驱动测试核对默认协议、根路径前缀、各基址、常规原始 ID 和显示名独立性。
- [ ] 2.3 实现 `catalog.ts`，在 `test/catalog.test.ts` 用模拟时钟及 HTTP 服务验证扩展查询、首次加载、30 分钟边界、手动刷新、增删、合法空目录、重复 ID、同代并发只发一次、结构无效保留快照且不推进时间、换密钥后丢弃迟到结果。

## 3. 服务端提供商

- [ ] 3.1 在 `server.ts` 接入登录、不可变根地址、凭据替换和按请求授权；在 `test/provider.test.ts` 验证实例隔离、权限拒绝及上游回显密钥时配置、目录、日志和错误均脱敏。
- [ ] 3.2 在 `worker.ts` 以 thingHarness 和 ModelProviderCode 注册 kind，按 model.api 调用四个公开协议工厂并包装错误流；验证请求可分派且抛错、流错误及最终结果均脱敏。覆盖消费 text_end 前异常 finish_reason 已写入 rawStopReason 和 errorMessage 以及消费后才写入的情形，保留早期 partial 引用，终止后复查全部事件和最终结果无密钥，取消语义不变。
- [ ] 3.3 接入目录首次订阅、手动刷新、设置检查、覆盖持久化、ModelProvider 状态方法及 ModelDefinitions。用宿主测试服务在非列表引用保持、快照已过期时验证列表首次 attach 发出请求、多读者共享订阅、失败提示与保留、刷新后覆盖保留及新会话读取最新完整定义。旧会话换密钥后模拟新目录等待、失败及仅返回 B，验证等待和失败时暂停授权、成功后恢复授权，模拟列表同步期间上游拒绝 A；同步完成后移除的 A 不发请求且 B 可用。
- [ ] 3.4 在 `test/provider.test.ts` 用已登录模拟连接运行 `/v1/testing` 的 modelProviderCases，纳入包 test，验证沿用宿主 ModelChoice 选择契约、列表全量排序唯一、无效登录不改状态、提示缓存权限和部分更新。
- [ ] 3.5 在 `test/protocols.test.ts` 用本地模拟端点与宿主调用链验证四种协议最终路径、认证、请求体、回复、各协议原生支持的常规模型 ID和用量估价，包括只改协议后新会话使用新定义。模拟推理端异常和流式错误回显密钥，断言宿主错误、会话错误记录和日志均无密钥。

## 4. 设置与集成

- [ ] 4.1 在 `web.tsx` 接入创建、换密钥、模型列表及手动刷新。通过隔离实例验证每次打开设置均检查时效、换实例需新建、原生选择器共享目录和失败可见。
- [ ] 4.2 实现覆盖编辑和来源标记，在界面逐项验证显示名、协议、窗口、输出、推理、图片和四项价格设置、清除和刷新；确认无工具标记或厂商详情。
- [ ] 4.3 在 `plugins/axonhub/README.md` 补充说明启用、根地址、刷新、覆盖、新会话边界、常规 ID 支持范围和默认值，按文档在 `.roam/` 实例使用模拟连接复核首次发现与选择调用。
- [ ] 4.4 执行插件 typecheck/test、`pnpm dev:check` 和 `pnpm verify`，确认工作区检查通过且无密钥或生成状态进入变更。

## 5. Pi 覆盖与目录合成

以下任务以 1–4 已实现的插件为基础，不重建首版。路径相对 `plugins/axonhub/`。

- [ ] 5.1 在 `overrides.ts`、`plugin.ts` 定义 Pi 形状覆盖及公开 Schema 校验，在 `test/overrides.test.ts` 验证四协议、七档映射、合法跨协议键原样保留且不提示协议适用性、清除 api 后保留 supportsAdditionalTools、敏感及保留字段拒绝、非法值的字段路径。直接使用新结构，不做旧插件数据迁移。
- [ ] 5.2 在 `models.ts`、`compose.ts` 合成完整模型及来源；`test/compose.test.ts` 核对每种合并粒度、零、false、null、嵌套清除、阶梯价格估算、目录刷新及推理开关切换时保留七档全 null。
- [ ] 5.3 `server.ts` 更新存储、摘要、定义及 configure 权限和批量事务；`test/provider.test.ts` 验证新会话与预览一致、下架查看删除和回归、普通登录者不可读逐模型配置与来源或提交导入但可见宿主缓存档位和秒数（无模型 ID）、换钥与并发预览失效、非法批次零写入。

## 6. 编辑与配置交换

- [ ] 6.1 `web.tsx`、`editor.tsx`、`thinking-editor.tsx`、`json-editor.tsx`、`config-preview.tsx` 实现搜索筛选、下架管理、七档表单、JSON 校验格式化复制和最终来源预览；验证切换视图、无效文本、取消、保存和恢复不丢其他字段。
- [ ] 6.2 `transfer.ts`、`test/transfer.test.ts` 实现全文件、单提供商、单模型本地转换、按 ID 预览与两种冲突策略。验证默认协议与 compat 继承、modelOverrides、重复或未匹配、不同地址、非法输入与敏感字段不传出。
- [ ] 6.3 同模块实现两种导出与备份恢复。用脱敏夹具验证含下架覆盖的往返、版本拒绝、Pi 快照的四协议基址及无密钥、头或内部状态。
- [ ] 6.4 `transfer-dialog.tsx` 接入文件与粘贴、提供商选择、模式、字段与模型勾选、差异确认及原子提交；验证冲突重试、取消及未选项保持。

## 7. 兼容性验收

- [ ] 7.1 仅本地只读对照 `~/.pi/agent/models.json` 的 11 个模型，检查 6 项独立协议、10 份等级、9 份兼容性、4 份输入限制、5 份阶梯价和完整模式基础字段，逐项报告实际差异，不输出凭据。仓库测试仅用脱敏夹具，默认测试不依赖用户目录。
- [ ] 7.2 扩充 `test/protocols.test.ts`，用四个模拟端点检查会话实际发送的等级、历史推理与工具、采样及缓存字段，区分 SDK 版本或协议不使用的字段与插件丢失；复查 `worker.ts` 脱敏和取消，不发计费请求。
- [ ] 7.3 更新 `README.md`，说明新结构不兼容旧存储、原生等级菜单限制、两种导入导出和认证边界。在隔离 `.roam/` 用新连接完成导入、编辑、刷新、新会话调用、备份恢复和快照对照，检查网络未上传原文件；脱敏证据留 `artifacts/`，重新运行 `pnpm verify`。

## 8. Agent 管理模型覆盖（依赖 5.1–5.3 和现有 worker，路径相对 plugins/axonhub/）

- [ ] 8.1 新增 `agent-overrides.ts`，复用 `compose.ts`、`models.ts` 与 `overrides.ts` 实现 fill、patch、unset 和差异。`test/agent-overrides.test.ts` 验证已有 false、0、null 与远端等于默认值时均受保护，缺失默认可补，图片与价格映射正确，嵌套兄弟保留、数组整体处理、恢复清空、路径转义及冲突、非法和敏感字段拒绝。
- [ ] 8.2 在 `plugin.ts` 升级 kind 契约并声明独立 Agent Admin tick 和方法，`server.ts` 接入按连接查询、预览与事务。`test/provider.test.ts` 覆盖原生角色、跨连接和撤权拒绝、普通推理权限不变、无登录与整表写入口、查询及错误脱敏、预览零写、无变化版本稳定、提交只增一次、刷新和换钥及并发编辑过期、重复和下架及非法第二项导致整批零写。 增加父子工作区夹具：连接位于上级，Agent 仅在下级会话拥有 Admin 且有模型使用权时可推理但不可查询高级配置、预览或提交；直接授予连接 Admin 后可配置，撤回该授权后再次拒绝配置且仍可推理。
- [ ] 8.3 在 `agent-tools.ts` 和 `worker.ts` 注册并绑定 `config`、`configure`，以 `test/agent-tools.test.ts` 验证宿主实际工具名、参数和结构化响应、未持有及持有撤回后旧工具拒绝、授权后无需预览直接保存、预览与提交一致及原推理注册仍可用。`README.md` 写明原生 Admin 授权范围、查询与批量示例、跳过原因、显式恢复和重新查询流程，按示例验证。
- [ ] 8.4 在隔离 `.roam/` 使用模拟连接与受控 Agent 对照 Admin、普通角色及撤权，核对工具结果、设置页与新会话定义一致，Web 并发编辑后旧请求不覆盖。仅用模拟端点，清理测试连接，脱敏记录留 `artifacts/`，运行 `pnpm verify` 和 `openspec validate add-axonhub-provider --strict`。

## 9. 前后端多语言与自研插件规范（接续现有实现，代码路径相对 plugins/axonhub/）

- [ ] 9.1 在 `messages.ts`、`plugin.ts` 建立 `en`、`zh-Hans` 消息目录，修正权限与登录标签，在 `plugin.json`、`web.tsx` 提供默认英文与中文插件展示信息，注册消息。新增 `test/messages.test.ts` 比较两语言实际键集、非空内容和动态参数，验证宿主双语渲染与无匹配时英语回退；后续新增键纳入同一测试。
- [ ] 9.2 在 `catalog.ts`、`plugin.ts`、`server.ts` 和 `web.tsx` 同步更新共享问题状态、刷新结果、认证、权限与服务端拒绝。核对变更的宿主契约版本，保持持久化结构不变。用 `test/catalog.test.ts`、`test/provider.test.ts` 验证同一失败消息在两种语言下的呈现、HTTP 状态、安全诊断、非法输入与过期拒绝、换钥清理和刷新失败保留目录。
- [ ] 9.3 更新 `models.ts`、`overrides.ts`、`compose.ts`、`transfer.ts` 的校验、来源和预览语义，完成 `web.tsx`、`editor.tsx`、`json-editor.tsx`、`thinking-editor.tsx`、`config-preview.tsx`、`transfer-dialog.tsx` 的可见及辅助文案翻译。在 `test/` 同名模块测试与 `test/messages.test.ts` 中验证语法位置、字段路径、数量、差异及跳过原因双语显示，配置合成与两种导出数据一致，敏感样例不回显。
- [ ] 9.4 在 `agent-tools.ts`、`agent-overrides.ts`、`server.ts`、`worker.ts` 核对工具、日志与纯文本边界，改为安全英文。用 `test/agent-tools.test.ts`、`test/agent-overrides.test.ts`、`test/provider.test.ts`、`test/worker.test.ts`、`test/protocols.test.ts` 检查工具名和结构、权限、来源和跳过原因、请求及取消和错误脱敏不随界面语言变化。
- [ ] 9.5 更新仓库根 `CONTRIBUTING.md`、`plugins/AGENTS.md` 和 `.agents/skills/roam-plugin-maintainer/SKILL.md`。逐份核对自研插件至少英简双语、原生回退与后端消息、英文诊断和工具、目录测试及实际切换要求，不强制改造上游。检查文档链接和执行入口。
- [ ] 9.6 在隔离 Roam 实例用模拟连接实际切换英语、简体中文及一种未提供翻译的语言，核对英文默认清单、启用加载后的本插件翻译（不考核宿主自带控件）、授权和创建、配置编辑、来源、导入预览和导出。在同一挂载周期或组件测试中验证筛选、JSON 草稿、导入勾选和待提交内容不依赖译文，切换不触发写入。先成功加载，在 30 分钟内手动刷新制造一次失败；两种阅读语言查看后核对模拟请求计数未增、旧目录仍在，仍显示的错误无重复或旧译文；验证过期提交、权限与新会话调用不变。清理测试数据并恢复语言，脱敏记录留 `artifacts/`。运行 `pnpm verify` 与 `openspec validate add-axonhub-provider --strict`，不发真实计费请求。

## 10. 按连接管理模型启用状态

- [ ] 10.1 在 `plugin.ts`、`server.ts` 定义完整管理目录、禁用记录、单项切换和版本化契约，按决策 20–23 一次定义相关批次字段，按新连接验证，不迁移旧存储。通过 `test/provider.test.ts` 核验人类权限、连接隔离、默认启用、开关不改变参数、重复切换、刷新失败与成功、换钥、下架回归、全禁用仍已连接、选择列表和新会话定义同步排除及恢复，旧预览失效。
- [ ] 10.2 在 `web.tsx`、`messages.ts` 使用完整管理行、逐模型开关、未筛选计数和组合筛选。扩展 `test/messages.test.ts`，在隔离界面验证英简双语、主题和辅助标签、禁用后仍可编辑并恢复参数、全部禁用可重新开启、筛选无匹配与空目录及失败提示不同、只读者无开关，无批量操作。
- [ ] 10.3 更新 `agent-tools.ts`、`agent-overrides.ts`、`server.ts` 的查询、局部计算及事务。用 `test/agent-tools.test.ts`、`test/agent-overrides.test.ts`、`test/provider.test.ts` 核验授权与撤销、摘要和详情、单独及混合批量操作、两种模式的显式布尔值与省略、预览不写、幂等、单次修订、并发切换及非法或下架项整批拒绝。
- [ ] 10.4 更新 `transfer.ts`、`transfer-dialog.tsx`、`messages.ts` 和 `server.ts` 恢复事务。用 `test/transfer.test.ts`、`test/provider.test.ts` 和界面验证禁用列表独立双向差异、无参数也可整表替换、空列表清空、旧备份保持、下架与无覆盖 ID 往返、非法列表及过期零写入，Pi 导入不切换、快照含禁用在架模型且无状态和凭据。
- [ ] 10.5 更新 `README.md` 的使用、Agent、备份和旧会话边界。在隔离 Roam 使用新建模拟连接，从设置和 Agent 双向切换，对照原生选择器、新会话和备份恢复，验证全禁用与重新启用。不发真实计费请求；运行根目录 `pnpm verify` 与 `openspec validate add-axonhub-provider --strict`，报告未验证项。
