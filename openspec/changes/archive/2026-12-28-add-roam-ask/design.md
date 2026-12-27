# Design

## Context

上游 contract.ts 要求答案数组与问卷等长且每题有效，worker.ts 在请求结束后输出文字。直接放松长度约束会使跳题后的答案错位。上游没有题目 ID，因此保留问卷快照与原始顺序。参见 proposal.md 和 specs/roam-ask/spec.md。

## Goals / Non-Goals

**目标**：用同一份请求快照驱动页面、服务端校验与 Agent 结果，保留 Roam 1.11.0 的等待和权限模型。

**非目标**：不改宿主或复制终端 UI，不实现预览、题型切换、自动提交、独立设置面板、自定义键位、提取、重放、持久化草稿、解释后自动恢复或额外通知。无需 pi-vim，不承诺其兼容。无需兼容原插件的在途数据。

## Decisions

### 来源与身份

按 docs/upstream.md 从 https://github.com/sudoish/pi-ask 整仓导入 0.1.0 基线 df7b75b25696d376001a31bb57ddb9b8febf5996，使用 upstream-ask 和 squash subtree。实施时先确认工作树干净、有显式本地提交授权，缺一则停止导入。保留 MIT、署名和来源，subtrees/ask.json 记录原始提交及 independent 身份。plugins/ask/ 下 package.json 使用 @xzzpig/pi-roam-ask，plugin.json 与 plugin.ts 对齐 xzzpig.ask，独立初版 0.1.0；启用改变模型提问流程，默认 off。保持上游工具别名和主 Agent 范围，README 指明关闭原版再启用，避免双重提示。按工作区规范适配 pnpm-lock.yaml、格式排除与审计记录，避免无关重排。只使用公开 v1 接口，新增文案走 messages.ts 的中英文资源。

### 契约与结果（以下路径相对 plugins/ask/）

contract.ts 保留输入、participant、notice:false 和 server.ts 注册。新身份从请求版本 1 起。答复使用 mode=submit|elaborate 和与原题等长的 rows；每行含可空选项索引列表、可选 text、note 与按选项索引定位的 optionNotes。统一零基索引，confirm 默认两项按显示顺序映射；不以标签作为键。空行表示未答。questions.ts 保留原题型校验；新增 ask-result.ts 以共享纯函数检查长度、索引范围和唯一性、题型互斥与文本限制（备注沿用回答 10000 字符上限，空白作无），不因备注推断已答。服务端拒绝非法行，不能只靠界面过滤。

web.tsx 与 questions-form.tsx 在发送前按模式投影，服务端和 worker.ts 以相同规则复核。普通提交只保留已选项备注和整题备注，复核明确标示未选备注仅随解释发送。worker.ts 沿用文本工具出口，附可解析的 JSON 和逐题摘要：mode、按原序题号关联的实际答案、每题状态、整题与选项备注；空题摘要标未答，只有备注不造选项。解释模式另外输出全部备注及原题选项上下文、选中情况；有备注优先标 needs_clarification，保留其实际回答但不列入已定集合；否则按有无回答标 answered 或 unanswered。仅前者需要澄清，已定集合只含 answered；无备注时澄清列表为空。工具说明和结果要求先解释，再按需仅对澄清列表发新问卷。取消沿用 decline 与原有撤回、过期处理，不把取消映射为空提交。

### 工具答复完整性

worker.ts 在公开 defineTool 声明中设置该工具专属的 `outputLimits: { maxBytes: 16777216, maxLines: 2000 }`，不改全局配置。两种发送均返回一个紧凑单行 JSON 文本块，换行由 JSON 转义；摘要只列题号和状态，答案、原题上下文、备注各存一次，澄清和已定集合用索引引用，不重复展开。上限是截断保护而非预分配：10 题每题至多 12 条选项备注、1 条整题备注和 1 条自填各 10000 字符，共 140 万字符；加题干、详情、选项和标题后少于 153 万字符，按每字符最坏 6 字节转义仍不足 10 MB，余量覆盖固定结构和提示。以全量极值序列化测试约束此估算，不依赖截断后再补发。此处保证工具结果完整，不承诺任意模型的上下文容量。

### 交互与路径

questions-form.tsx 用请求 ID 隔离内存草稿，ask-state.ts 维护当前标签、焦点、逐题答案、备注、编辑文本与确认状态。切换标签同步编辑内容，复核使用同一状态；有输入时第一次放弃仅提示，确认才 decline，继续编辑撤销确认；发送成功或结束清理，失败保留输入。仅问卷聚焦且不在输入、组合输入或候选操作时拦截快捷键：左右切题、上下移动、1–9 选项、空格切换、回车继续到复核、n/Shift+N 打开备注。复核按钮显式发送。questions.module.css 用可滚动标签、换行文本、独立触控按钮与可滚动编辑区，焦点输入滚入可视区域，不依赖悬浮。

path-completion.tsx 复用 @earendil-works/pi-roam/v1/files 的 Files.search，在当前用户及请求所属会话的工作区范围内，使用宿主授权的工作区目录作 folder，光标前 @ 片段作 query，仅展示文件。选中替换该片段为 @ 路径，保留周边文字，不读取正文、不创建附件。切换字段或请求丢弃旧结果；无权限、无目录或搜索失败保留手填，不退到全机扫描。会话与收件箱共用该组件，不取浏览器当前另一个会话的目录。

### 原生 Agent 工具设置（路径相对 plugins/ask/）

当前 worker.ts 通过 HarnessPlugins 固定提供提问工具，只有插件级启停。本次在现有派生树上增量修改，不重复导入或重做已完成的问卷功能。使用锁定的 Roam 1.11.0 公开子路径，不依赖宿主内部文件或新包。

- 新建 tool-settings.ts，用 `@earendil-works/pi-roam/v1/harness` 的 `toolSwitches(["ask"], "Ask")` 配合 `askPlugin.thing("tools", …)` 声明 `xzzpig.ask.tools`。业务名列表仅含 `ask`，宿主自动增加 `manage`、AgentTools 分类和全局种子（初始禁用列表为空）。plugin.json 的插件默认关闭不变。两个开关随同一个原生条目覆盖，创建时以当前上级值预填，之后不自行逐字段合并；删除本级覆盖恢复继承，不重写上级值。
- server.ts 保留请求注册，用 `askPlugin.thingValue` 和 `switchesValue` 定义每条目的 `switches`，从 `v1/server/harness` 调用 `serveToolSwitches`。由宿主处理持久化、单开关原子更新和授权（人需 Editor、Agent 需 Admin 才能创建或编辑；使用需 Use）。不在浏览器保存平行状态。
- web.tsx 通过 `v1/web/harness` 的 `switchesPage` 注册设置和本级覆盖表单，提供图标、标题、说明、隐藏说明和 `ask` 行；管理行由宿主添加，不重复注册。messages.ts 提供中英文，说明关闭可能使等待答复的调用失败，建议先完成当前问卷。README.md 区分插件启停、两开关、覆盖与恢复、权限和关闭风险。
- worker.ts 移除固定工具注册。用 `v1/worker/harness` 的 `thingHarness` 返回包含原 direct 工具和原 questions 提示段的部分；不使用只接受 CodeModeTool 的 `switchedTools` 包装直接工具。取宿主给出的最近条目（列表末项），按发布的 granted 判断 Read/Use，缺失或无 Use 时不提供提问。能读取时用 `againWhen` 监听 disabled 中 ask、manage 两位变化；宿主在持有列表或授权变化时重新计算。仅 ask 开启且有 Use 时提供 `questions__ask`，提示仍须检查实际 agent.tools；保留主会话限定、仅模型调用、输出预算、重放和取消语义，不更改宿主自带工具。执行前复核当前生效条目、实时授权、引用状态及开关，旧调用失效时不得新建请求。
- 独立调用 `switchesTools`（names 仅 ask，seed 为 Ask，scope 为 main，描述管理用途），在同一条目部分返回 `managedPart(disabled)`，不因 ask 关闭而提前跳过管理判定。沿用宿主 make/config/switch、管理关闭时的执行复核及目标作用域权限，不另加管理通道。manage 只约束调用会话的管理入口，不给其他会话加目标写锁；写入另查目标权限。无持有条目时不提供提问，保留宿主在授权范围内创建首条设置的行为。

### 全新检出的审计准备

新增 scripts/prepare-upstreams.mjs，复用 env/subtree-metadata.mjs 的 records() 遍历全部记录。用 git cat-file -e 检查完整 40 位十六进制 SHA 对应的提交，缺失时只允许无凭据的 https://github.com/所有者/仓库 地址，参数数组执行 git -c protocol.file.allow=never fetch --no-tags --no-write-fetch-head <source> <SHA>，再检查该提交。无记录或已存在无需取回。任意失败退出非零，不写 remote、不合并、不改 ref 或回退到 HEAD。

.github/workflows/ci.yml 在 pnpm verify 前调用，覆盖发布流程复用的 CI；scripts/release.mjs 在本地 publish 模式的 verify 前调用同一入口。不放在 verify、审计脚本或 direnv 内，不改变只消费已验证制品的上传和打标签步骤。docs/upstream.md 区分自动准备与本地手动准备。

## Risks / Trade-offs

- 等待中的调用恢复时宿主会重新查找工具，关闭后可能得到 `tool_unavailable` → 遵循原生生命周期，提供双语说明；不冻结轮次、不计数、不保留隐藏工具、不主动撤回或补发，验收不要求在途交付。

- 上游不可用且无本地对象 → 明确报告缺失提交并停止，不能降低审计要求。

- 上游同步覆盖契约 → 将核心逻辑与测试留在独立文件，记录必要接入点与禁止恢复的全答限制，逐项审计。
- 模型未遵循提示 → 验收工具实际返回的范围和提示，不把模型自主决定当作协议保证。
- 手机键盘和宿主焦点冲突 → 以真实开发实例验证窄屏、输入法和触控，不能只依赖离线构建。
- 独立身份不迁移待答请求 → 切换前先结束原版请求；回退时结束新版请求后关闭新版、重新启用原版。
