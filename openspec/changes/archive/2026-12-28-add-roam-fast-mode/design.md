# Design

## Context

锁定的 Roam 1.11.0 在宿主 `plugins/providers/worker.ts` 按 kind 选首个请求实现，但允许多个插件向 ModelProvider 接口贡献 Harness Part。其缓存预热已使用 GenerationTask 钩子。Durable 1.11.0 的 `dist/harness/generation.js` 把带对话上下文的 beforeProviderRequest 串到 onPayload，三种目标 pi-ai 协议都调用此回调。仓库 `plugins/axonhub/worker.ts` 将 options 交给底层 API。这些是静态依据，不等于第三方插件端到端验证。

## Goals / Non-Goals

**目标**：一个插件独立处理规则、授权、开关和普通对话生成的请求，保持原生连接与凭据边界。

**非目标**：不重注册提供商、不代理网络或替换宿主页面，不给缓存预热、压缩等非对话生成任务追加策略。不做多档、斜杠切换、项目覆盖、角色策略或实测加速承诺。不发布。

## Decisions

**原生设置入口**。锁定 Roam 1.11.0 的 PiSettings 仅覆盖全局所有者；改用与 Session defaults 相同的原生 Thing 机制，不替换设置视图。在 `plugins/fast-mode/plugin.ts` 定义入口 kind，seed 在全局创建固定条目，override 为 true 以使每地最多一个，make 为 people、atLeast editor（与本仓库 Provider 创建门槛一致），查看说明用 people 的 viewer 权限；实际可见、创建以宿主授权为准。不设 appliesOnlyBelow，入口不影响工作区默认值。输入为空，不持有规则。`server.ts` 用 thingServer 注册，`web.tsx` 用 thingPage 注册 configuration、make 与 settings，创建表单仅确认名称，不预填任何连接规则。条目隐藏、删除、移动仅影响入口，规则仍以连接为键。

从原生设置传入的 workspace 和 readOnly 判断查看上下文：继承入口整体只读，包括本地连接；需要管理本地连接时引导有创建权者用原生「在此覆盖」，无继承入口时用「在此新建」。若没有创建权，说明需要当地有权者创建。已有本地入口也不得在当地修改继承连接。列表与规则接口分离，保存同时校验当前可见的本地入口和连接归属，不以入口角色替代 manage。创建或撤销入口不重新计算推理许可。若公开接口不能满足上述路径或发送区位置，报告具体阻塞，不自行降级。

1. **包和扩展点**。在 `plugins/fast-mode/` 创建 `@xzzpig/pi-roam-fast-mode`，清单与包同为 0.1.0，ID 为 `xzzpig.fast-mode`；空配置无行为，按命名规范 default on。只用宿主 v1 公开子路径，Roam 作为 peer 和开发依赖。根 `pnpm-lock.yaml` 同步，不引入宿主源码。下文路径均相对此插件。
2. **先验证通用链路**。`worker.ts` 通过 thingHarness 在 ModelProvider 接口贡献单个 hooks 集合，不按连接重复注册；使用 hook(GenerationTask, …) 的 beforeProviderRequest。身份取钩子收到的 Durable model.provider（连接 Thing ID）、id、api 和当前 worker 的 session 加 conversationKey(api.conversationId)，不用传输层被替换的 provider.id、显示名称或全局最近会话。先以两个同名连接核对这些值与页面选择一致。对比 AxonHub 的实际出站体；不能可靠关联或该插件未传到 onPayload 时停止并报告，不写特例。
3. **数据与权限**。`plugin.ts` 定义插件表及远程契约，`server.ts` 用宿主持久表按 Provider Thing ID 保存规则数组，按 (session, conversationKey) 保存布尔值，缺失为关闭。使用 session 身份避免不同会话相同序号冲突。移除 command/useCommand 和聊天配置面板。设置页用当前 workspace 的宿主可见清单展示本地与继承的连接、可见来源及权限说明，不用 manage 过滤整个入口。来源不可访问时不提供跳转，不返回隐藏名称。服务端对 Rules 按本人在目标连接的 manage 校验读取；保存还要以宿主权威归属核对请求层级为连接所在地，重新校验访问权和 manage，拒绝伪造、撤权或移动后的旧请求。继承处只读，允许访问时引导至来源设置。保持原表键，不迁移规则；对本地合法写入，编译整组表达式成功才替换，清空即取消匹配。非管理员只拿适用结果。读取开关需原生会话访问和目标对话存在；写入另验该会话 Agent 对应的 Configure，写明确目标值，成功后才显示为已切换。按会话限制 worker 查询，仅允许本会话实际可 Use 的连接；不向页面返回模型完整定义或认证资料。
4. **统一判定**。`policy.ts` 按无附加标志的 JavaScript 正则逐条 test 原始 ID，不自动添加锚点；限制表达式长度和数量，拒绝空表达式，明确提示非法规则。只接受三种协议。已知不兼容则排除；无 Hook 标记时管理员保存规则视为对标准链路的确认，设置中说明误配限制。无品牌表。服务端用 SessionModels.definition 解析选中模型协议（浏览器无此权限），以当前规则和模型生成适用结果。worker 每次钩子向服务端读取当前对话和实际模型的有效判断，不依赖页面缓存。Durable 捕获的 api 早于 held-provider.ts 的授权重绑，不单独作为出站依据。按同一实例与 ID 比较服务端 SessionModels.definition、钩子捕获值与 HookApi.models.getModel 的当前协议；请求判定异步调用前后均检查 worker 定义，缺失、变化或不一致即不改写。再核对实际 payload 的 model、stream:true 及协议结构（Chat 为 messages 数组，排除 Anthropic 特有字段或内容块，不将两种协议共有的文本块数组视为冲突；openai-responses 的 input 可为字符串或数组，openai-codex-responses 保持 input 数组，两者均无 messages）。形状只用于排除，不据此猜测协议；可观察的协议不一致则放弃该次改写。不追踪定义历史或对象身份，不处理同一请求内协议切换后又恢复且检查均未发现变化的竞态。仅肯定且请求体为对象时浅拷贝当前链上的 payload 并设置 service_tier 为 priority，其他情况不返回替换值。查询失败不新增 Priority，不重发或降级重试，不记录原请求体。
5. **已有对话**。`web.tsx` 用 composerPart 的 controls 插槽替代 footer（宿主 plugins/transcript/composer.tsx:372 在 SendOrStop 前渲染），不调整其他插件顺序。只绘制一个可随主题着色的闪电图标，移除开启后的文字，按下态高亮，保留 aria-pressed、可访问名称及悬浮说明，首发限制提示与错误不作为按钮文字。按会话与对话身份订阅 ConversationChoice，沿用原生选择器的有效模型回退，同时订阅 useSessionModels(session, "own")，可用列表移除目标时立即隐藏并废弃在途结果，恢复时重查。按钮只表示当前可用目录允许的选择，不以旧 worker 热更新为前提；提示和 README 说明旧会话协议未同步时不注入，可能需要新开对话；切换时丢弃旧订阅结果。服务端订阅规则和开关变化。SessionModels.definition 是一次性查询，不依赖可见模型行来发现协议变化。挂载、页面重新可见或窗口恢复焦点、选择变化、按钮点击和规则保存后主动调用服务端复查，丢弃旧结果；点击时先复查，不适用则不提交，不做定时轮询。无可见事件时仅协议变化允许显示暂时过期，不影响逐请求判定。未知或不适用返回 null，不渲染任何插件占位；不修改宿主样式或替换组件，适用时按钮显示按下状态，无 Configure 只读。刷新与共享从同一表恢复。关闭开关不删除规则，规则失效不删除开关。与连接设置共用 `messages.ts` 中英文文案。用 plugin.messages（en 在先、zh-Hans 同键）、Translations、useMessages 和 PluginTexts，服务端错误返回 messages.message 键与安全参数。
6. **新建页判定**。宿主 `plugins/transcript/contract.web.ts` 的 ComposerButtonProps 只有 where、insert、focus；`plugins/coding/start-composer.tsx` 创建工作区后立即 handOver，普通按钮不能等待写入。实施先复核锁定版公开扩展是否同时提供当前选择、单次草稿与目标会话的唯一交接、Configure 校验和首发前可等待的写入点。当前证据指向回退：无 session 时不渲染，不改首条。仅全部满足才将选择保存在该草稿组件，默认关，交接时对确切新主对话完成授权写入再放行首发，取消即丢弃，不以用户、Place 或时间猜测，不替换 StartComposer。已有空主对话若有公开的可靠来源信号则区分首发；否则 worker.ts 在交接可能尚未结束时保守跳过首发（含重试），不得仅凭经过时间放行。web.tsx 在可能受限时随已开启按钮显示可见说明「首次发送可能不请求优先推理，后续保留选择」，不只依赖悬浮提示。普通历史读取失败保持原请求，异步读取结束后传播取消，不改变子对话判定。

### 设置页交互补充

`web.tsx` 通过 `useSessionModels(workspace, "new")` 获取可用目录，按 Provider 实例筛选。`policy.ts` 复用正则编译逻辑，在页面合并未保存规则的匹配结果，不根据名称或目录摘要猜测协议。有限预览默认展示五项，展开后显示全部。编辑和保存为两个独立动作，保持服务端权限和请求复核不变。

## Risks / Trade-offs

- 额外计费与误判 → 设置说明开关跨匹配连接保留，显示的是请求意图，不是上游确认；不以延迟判断结果。
- 每次生成多一次判定 → 换取规则及时生效和并发隔离；仅传身份与模型元数据，不共享可变请求选项。不得吞掉宿主取消信号。
- 第三方跳过回调 → 无能力声明时采用管理员确认，不主动发付费探测请求。已知不兼容则隐藏。禁用插件后不再贡献开关或钩子，已有 Provider 无需迁移。
