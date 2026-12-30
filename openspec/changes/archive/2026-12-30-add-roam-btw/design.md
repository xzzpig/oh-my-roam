# Design

## Context

Roam 1.11.0 的 `Components` 对同一 token 只采用按插件名排序的首个替换。`AnswerFootProps` 提供 `BuiltIn` 和 `quoteButton` 而非按钮插槽；`ComposerButtonProps` 则公开 `where/insert/focus`。上游 `composer-wrap.tsx` 兼做发送拦截与输入框登记，`answer-foot.tsx` 兼做两方向引用，删除时必须分别转移这些职责。

## Goals / Non-Goals

**目标：** 两包各自可装；以公开 v1 API、会话权限和原生控件实现 `roam-btw` 与 `answer-foot`，把快捷操作与面板能力分开。

**非目标：** 不引入宿主源码、跨插件硬依赖、旧身份数据迁移、第三方替换仲裁、按钮管理设置或主聊发送代理。

## Decisions

### 来源与边界

按 `docs/upstream.md` 取得 jan-bures/pi-roam-plugins 的 main 精确提交，检查根 LICENSE、署名、子目录清单和 v1 兼容性。只 split `side-chat/plugin` 到 `plugins/btw`，保留根许可证副本；兄弟 `side-chat/test` 不在导入树内，按本地契约编写测试。`subtrees/btw.json` 记录 upstreamPath、原始提交和 independent 身份、补丁与禁止恢复项。subtree 会产生本地提交，实施前单独取得授权。两包清单与 plugin.ts 对齐 proposal 身份（`xzzpig.btw`、`xzzpig.answer-foot`），npm 名分别为 `@xzzpig/pi-roam-btw`、`@xzzpig/pi-roam-answer-foot`；Roam 用 peer 与开发依赖。Answer Foot 替换组件默认关闭；BTW 主动调用，默认开启。

### 公开操作栏协议

`plugins/answer-foot/contract.web.ts` 定义 `plugin("xzzpig.answer-foot").registry("actions", {version: 1})`，通过 collect 提交数组。条目包含命名空间唯一字符串 id、数字 order、接收原生 AnswerFootProps 的 React 组件（可返回 null）。`web.tsx` 由 web facet 调用 host.serve(actions, {compose}) 发布组合值，只替换 AnswerFoot，组件订阅注册表，按 order、id 码元序排列，按 id 去重，保留原 quoteButton 后拼接按钮并交还 BuiltIn；没有贡献时原样透传。由 facet 生命周期撤销注册。README 给出可复制契约和示例。仿上游 details-contract.ts，在 `plugins/btw/answer-foot-contract.web.ts` 保留同名同版本契约副本，测试跨副本互通；不用跨目录运行时 import。缺少消费者时注册无可见效果。

`plugins/btw/answer-foot.tsx` 只贡献按钮。沿用侧聊上下文区分主聊、侧聊和历史区；主聊操作限可引用且有侧栏的回答，按该回答内有效选区或全文预填新的普通话题，不复用上次话题。侧聊按钮与面板选择器共享新增回答集合和回填函数，不靠操作栏检测决定是否展示面板功能。

### 话题与权限

`plugins/btw/web.tsx` 删除 wrapComposer、slashList 注册及对应命令处理文件；以 composerPart 的 controls 和 `new-command.ts` 共用打开逻辑。`side-chat-pane.tsx` 保留桌面标签、手机路由及历史操作。按会话和来源 conversation 保存最近访问话题 ID 到浏览器本地，仅存标识；对照当前有权查看的列表，失效则取同来源最近可用项，否则显示起始页。显式新建跳过恢复，按来源和模式区分草稿，首次发送才创建话题。

`contract.ts`、`worker.ts`、`fork.ts` 延用会话级 SideChatsDoc、ownerless、admitBySessionAccess、删除停跑与只读 Gate。写操作校验权限、所属会话和目标；删除保留限制记录。普通模式按 steadyPoint 避开悬空工具调用，独立模式直接 createConversation，不复制历史；两者写 StartEntry 边界。创建时沿用上游 configure。ownerless 不经 sessions 上报，不走主聊 setModel。ModelPicker 和思考控件只作受控展示，contract.ts、worker.ts 在 SideChats 增加侧聊配置读取与修改操作，读 AgentDoc 展示有效值；写入校验 Configure 权限、同会话未删除话题成员身份、模型可用性与思考级别，事务内复核目标并对侧聊 ID 调用公开 configure，回读生效值。拒绝主聊、外部或已删除目标，不建全局偏好库。Roam 1.11.0 的 models-in-use 由 SessionSettings 驱动，configure 不保证加载。先以冷启动验证是否有公开的独立加载入口，不能把目录当作已加载清单。当前按受限路径设计：由 worker 在侧聊内通过 HarnessPlugins 注册的只读探测任务从运行时 models.getModel 解析授权目录候选（不发推理请求），仅返回解析成功、仍有权限的模型标识与支持的思考级别，提交时复查，失效则刷新而非写入。仅在证实有公开独立加载路径时才扩展至可独立加载并经解析确认的模型，不写主聊或伪造子代理登记。

### 带回和摘要

`plugins/btw/handoff.ts` 按话题内 StartEntry 之后的顺序提取用户正文和已完成助手回答，以条目标识关联回答，排除规则、工具、思考和继承部分，不按时间猜边界。面板按条目 ID 提供单条选择和带角色的整段。快捷按钮不能把 answer.key 当作条目 ID：在侧聊上下文内从 worker 获取含继承段在内的完整已完成回答索引，用原生时间戳和回答 Markdown 查找候选，只有唯一且位于边界后才展示，索引未就绪或无法确认时不显示，点击按候选条目 ID 带回。面板不依赖该匹配。

Roam 1.11.0 的按钮 insert 返回 void，失焦后仍可能替换记忆选区，无法确认无损。不使用这个包装函数。`composers.ts` 由 controls 内的原生贡献组件通过共享 Elanor `Composer.useActions()` 登记当前编辑器，卸载按实例撤销。所有入口和异步结果共用一次性交付函数，发起时固定来源页面、session、主 conversation 与唯一匹配的编辑器实例；发起时未挂载或不明确则永久选择本次仅复制。结果就绪时仅对仍为原实例且唯一匹配且已挂载、可写的来源 editor 读取 getValue()，用 insert(带分隔文本, {at: 'end'}) 避开记忆选区，检查布尔结果与读回值（原文及芯片完整，追加内容相符）。仅确认成功才显示已追加；不自动发送或重试。未挂载、目标不唯一、不具备无损接口时不写入，当场提供只读可选内容和复制按钮；返回失败或读回异常不重放，提示核对原草稿、保留可复制结果，不宣称成功。切走时仅在来源话题保留可取的复制结果，不记录待写操作。手机不排队，复制失败仍可手选。起始页保留自己的引用句柄。

摘要不能创建 ownerless 副本（可被搜索重开）。首选在现有话题内运行独立 Durable 任务。worker.ts 通过 HarnessPlugins 注册 defineTask，显式点击后检查发送权限、来源和有效话题，在该 conversationId 上用 Tx.createTask 创建任务，不走 AgentConversation 发送。通过 TaskRuntime.agent() 取得有效配置、models.getModel 解析当前模型，用 completeSimple 发起仅含摘要指令和过滤后问答的无工具请求，不提供原始上下文，不追加消息、不建立会话或唤醒主聊。通过任务结果将文本返回请求者并走相同带回路径；失败不改草稿，任务设置 abandonOnRestart，不自动重试付费请求。先在锁定版本用受权测试模型跑通此路径并核对会话与搜索结果，通过即交付摘要；只有验证发现公开路径存在具体不可满足的阻碍并记录证据才暂缓，不展示失效入口。

## Risks / Trade-offs

- 第三方 AnswerFoot 优先 → 保留面板全流程，不尝试抢回组件。
- 手动粘贴多一步 → 明示来源与复制状态，避免在移动端自动改写错误草稿。
- 上游漂移 → 锁定原始 SHA，检查差异和来源许可；不修改宿主私有实现。

## Migration Plan

独立安装 BTW，按需启用 Answer Foot；旧插件不自动迁移。停用 Answer Foot 即恢复无快捷按钮路径，停用 BTW 移除其贡献，不改主聊历史。
