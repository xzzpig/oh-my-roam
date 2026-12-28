# Tasks

## 1. 独立插件与链路验证

- [x] 1.1 创建 `plugins/fast-mode/{package.json,plugin.json,plugin.ts,tsconfig.json,worker.ts}`，先提供最小有效 worker facet，配置检查脚本和公开宿主依赖，同步 `pnpm-lock.yaml`，以 `pnpm check:plugins` 和包类型检查确认身份及依赖。
- [x] 1.2 在 `plugins/fast-mode/worker.ts` 接入通用 GenerationTask 钩子，用 `plugins/fast-mode/test/requests.test.ts` 的隔离宿主和本地模拟端点核对三种协议的回调与序列化请求、同名连接的 Thing ID、会话和子对话身份及授权重绑前后 HookApi.models 与服务端协议可复核性；单独验证未改动 AxonHub 的两种目标协议。通用链路无法接入 AxonHub 时停止并报告。
- [x] 1.3 复核锁定宿主新建页公开接口，在 `plugins/fast-mode/README.md` 记录模型识别、唯一交接、授权及首发等待点的结论；任一缺失选用隐藏回退，不替换输入框。

## 2. 规则、状态与实际请求

- [x] 2.1 在 `plugins/fast-mode/{policy,plugin,server}.ts` 实现规则表、管理接口和统一判定，用 `test/policy.test.ts`（相对插件目录，下同）覆盖空列表、多条正则、无效输入、别名、同名隔离、跨项目复用、无能力标记和不支持协议。
- [x] 2.2 在 `plugins/fast-mode/{plugin,server}.ts` 实现对话持久表、状态订阅及按实际模型查询的远程接口，用 `test/state.test.ts` 验证原生 Admin、Use、Configure 边界、越权拒绝、继承处拒写、所在地有权可写、伪造层级及移动或撤权后拒绝、非管理员无法读取规则、跨会话与父子隔离、重开恢复和规则变更。
- [x] 2.3 将 `plugins/fast-mode/worker.ts` 接入实时判定，扩展 `test/requests.test.ts` 核对三协议并发开关、切换连接、已有档位、身份不明、规则失效及关闭时原样透传，开启时仅修改目标字段。Chat 正向样例使用普通文本块数组；在 openai-responses 前序钩子将 input 换成字符串，断言开启后真实出站体相对替换结果仅改变 service_tier。只验证可观察的协议变化，不测试同一请求中各检查点均未发现的协议回切。模拟同连接同 ID 在捕获后授权重绑到 Anthropic 及定义缺失、报文冲突，断言实际出站体不被修改。

- [x] 2.4 在 `plugins/fast-mode/{plugin,server}.ts` 注册原生入口和可见性授权，在 `test/state.test.ts` 验证全局只初始化一次、下级继承只读、无权创建拒绝、有权本地覆盖或新建、同地不可重复，以及没有可见本地入口时拒写。创建不提权，删除或移动入口不改变规则及已有对话状态。在插件 README 说明创建、查看和管理权限的区别。

## 3. 交互与交付

Agent 在启动和管理实例的每个终端先 `export ROAM_DEV_AGENT=1`，所有实例命令均带 `--isolated`。

- [x] 3.1 在 `plugins/fast-mode/{web.tsx,messages.ts}` 移除配置命令，接入各层级原生设置条目；在全局、项目及其他支持层级验证全局自动创建、下级继承、原生覆盖和不能继承时在此新建，无需打开聊天，条目可见但无管理权仍见说明，不泄露隐藏资源，继承来源只读与授权跳转、本地管理保存。已有对话改用 controls，验证发送按钮旁仅一个闪电图标、底栏无残留，开关均无文字且开启高亮，悬浮提示、无障碍名称与按下状态正确，不干预其他插件顺序，切换成功及拒绝回退后忽略迟到结果；在隔离实例确认无匹配时仍能管理规则、无权限不可写、不支持时无插件按钮或占位、点击及换模型恢复和跨页面同步。验证纯触屏键盘弹出时适用按钮仍可见、有 Configure 可触摸切换且保持焦点，无 Configure 只读；不适用及新建页回退时无可见控件。在已打开对话仅变更同 ID 的协议，双向检查切回页面、换模型和操作复查后按当前目录显示，原选择保留且无定时轮询。验证 AxonHub 旧 worker 协议未同步时允许显示目录选择但不注入，核对新开对话提示及协议一致后开启可注入；同页保持选择和规则不变，分别禁用、下架、撤 Use 和恢复，验证自动隐藏、不改写与原选择恢复。
- [x] 3.2 按 1.3 结论处理 `plugins/fast-mode/web.tsx` 新建页：不满足则验证隐藏且首条不变；满足则用两个同时打开的新建页验证仅显式开启页首条带 Priority 且对应对话保留选择。在 `plugins/fast-mode/{worker.ts,web.tsx,messages.ts,test/requests.test.ts}` 覆盖交接中抢先开启、重试与已有空主对话显式开启：可区分则按开关，无法区分时验证提示可见、首发原样、后续选择保留，并检查历史读取取消传播。模拟一次可重试失败，计数确认 Durable 写入失败助手记录后重建请求体并再次运行钩子（仅 SDK 复用请求体不算），断言受保护首发与该次重试均不注入，下一条独立发送按保留选择生效。
- [x] 3.3 在根 `README.md` 添加索引、默认状态及启用影响，完成 `plugins/fast-mode/README.md` 的原生设置路径、发送区单图标、计费、权限和误配限制说明；将 `test/messages.test.ts` 纳入包 test，断言键集一致、文案非空、动态参数完整和英语回退；运行 `pnpm --filter @xzzpig/pi-roam-fast-mode typecheck`、`pnpm --filter @xzzpig/pi-roam-fast-mode test`，用 `pnpm dev --isolated` 验证不依赖 AxonHub 的运行、加载 AxonHub 后的请求、插件禁用、窄屏、键盘和明暗主题，切换英语、简体中文及未覆盖语言检查插件介绍、按钮和辅助标签、面板、权限与共享错误及草稿不变，恢复语言；最后运行 `pnpm verify`，报告失败及未验证项。

- [x] 3.4 后续交互验收：精简悬浮与设置说明，逐行增删规则并就地校验；隔离浏览器验证非法规则阻止保存、保存及删除恢复、未保存时预览从一个模型变为两个再恢复；策略测试验证多规则去重、目录顺序和原始 ID 匹配。
