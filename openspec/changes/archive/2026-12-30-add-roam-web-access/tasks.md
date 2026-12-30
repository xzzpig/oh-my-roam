# Tasks

## 1. 实例契约与权限

- [x] 1.1 复核现有 subtree 01612fa、subtrees/web-access.json、两层上游许可及锁定 SDK；不重复导入。先用独立 SDK 探针（不依赖新实例契约、插件工具或 Check）在 Roam 1.11.0 测试 Worker 验证聊天只用 A 时对未预加载 B 读取公开 SessionModels.definition 与所持引用 authorize({})，区分可直接授权和 needs-model；核对 SDK 路径写入 docs/web-access.md；必要路径不通立即停止报告，不缩小支持范围。
- [x] 1.2 在 plugins/web-access/contract.ts、server.ts、connections.ts 注册统一 Search Provider 与实例 Secrets；test/settings.test.mjs 验证项目创建、同商同名隔离、真实 Viewer/Editor/Agent 角色与单实例撤权、无初始实例、编辑与使用分离、编辑者不能改内部端点、密钥明确写入失败与删除回收、提交后中断不得误删当前密钥。插件 README 写明手建和不迁移。
- [x] 1.3 在 preferences.ts、policy.ts、server.ts 移除全局连接、按类型授权及隐式默认；以实例 ID 管理选择和路由。验证开发期混合记录不读取、不恢复旧自动正文，默认空列表和禁止抓取，现行祖先禁令仍生效、全局和嵌套项目与会话的逐项覆盖、空列表、恢复继承、删除重建、工具开关和上级安全限制。

## 2. 模型与受控搜索

- [x] 2.1 更新 accounts.ts、held-accounts.ts、build.mjs、upstream.d.mts 和提供商适配；test/build.test.mjs、test/providers.test.mjs 覆盖生成核心补丁失配失败、内置 OAuth/API、Codex、AxonHub 兼容定义与授权、模型撤销及地址变化、不支持 web_search 和仅文本响应失败；更新 docs/web-access.md 兼容矩阵。
- [x] 2.2 在 engine.ts、native-entry.mjs、provider-search.mjs、provider-host.mjs 绑定实例、双服务预授权和每跳检查；test/test.mjs、test/providers.test.mjs 验证两个搜索工具显式实例、同商不同凭据、回退、主返回 401/403 不回退与 5xx、空结果对照，模型与普通服务混合并查及双模型全批预授权，主成功备用失效、并查一方故障整体失败、延迟拒绝零查询、发送中撤权停止后续并丢弃结果、429 撤权不重试及保留服务的离线请求、凭据不进入输出、卡片、日志或缓存。
- [x] 2.3 在 worker.ts、server.ts、probe.ts 接通正式与单独测试路径；通过 thingHarness 实际 part 核验持有与撤权，验证直接试搜只在设置页显示进度和结果，不创建 Roam 后台任务或任务记录、不写对话、不持久化敏感数据、超时中止。test/worker.test.mjs 用真实 Worker 验证未选入的实例允许本人 edit+use 测试，缺任一权限、Agent、无合格会话和模型撤权均零请求；项目 new 可选而会话 own 不可用时拒绝，多会话仅合格者一次测试；含探测、普通注册和 Code Mode 旧引用、四工具授权矩阵、默认与显式正文、无实例抓取和分页、跨会话拒绝。
- [x] 2.4 接线完成后在 test/worker.test.mjs 中用真实 Worker、保存的 OpenAI 搜索实例与隔离服务重验：会话及所有对话只用 A，冷启动与重启后 web_search、source_check 和独立 Check 都只向 B 发搜索，A 选择不变，核对真实请求与来源。覆盖可直接授权的内置与第三方夹具；需私有修订号的内置配置即使已预热，各入口也明确拒绝、零查询零回退。不得只用 1.1 探针或 Exa 重启结果替代。
- [x] 2.5 在 test/network.test.mjs 等用生成核心、隔离 HTTP(S)、受控 DNS 及代理陷阱验证受信模型与 SearXNG 地址不能转作抓取例外、越权参数零请求、重定向及凭据隔离；复测公网页面、PDF、双栈绑定、混合解析、受限地址、特殊 URL 和授权前零请求；分开计数授权刷新、搜索和目标请求；非标准公网编号集群网段另用隔离出口策略实测零连接，缺环境注明未验证；核对构建图与 docs/web-access.md 路径清单，无本地文件、进程、委托抓取及 Work 入口。

## 3. 原生设置与文档

- [x] 3.1 在 web.tsx、provider-settings.tsx 接入实例创建、按类型配置、原生 ModelPicker、保存和单独测试。浏览器验证已有实例修改 Exa 认证方式、OpenAI 模型引用时未保存提示、取消恢复、保存后重载、同名区分、只读权限及密钥不回显。
- [x] 3.2 更新 settings.tsx、search.module.css、工具说明、根与插件 README；验证原生分组、选择清单、路由显隐、单项继承、取消与保存、不可用引用、外发说明、中英文和明暗主题、390px 无横向滚动及键盘操作。按 docs/upstream.md 逐项复核并更新 fork 差异，运行 pnpm audit:fork-divergence。

## 4. 打包与维护

- [x] 4.1 复核已有 scripts/release.mjs 与 docs/automatic-publishing.md 的精确声明和 Git 基线契约；运行 node --test scripts/release.test.mjs，覆盖无声明包、越界、额外 debug.js、符号链接、缺失、构建失败和原有检查。
- [x] 4.2 Web Access 登记 `generated/core.cjs`，核对 npm files、版本记录、更新日志及许可证；首次打包前先核对 Git 文件基线：新增源码、NOTICE、清单及测试迁移和删除均已反映到索引，若未就绪需先取得明确暂存授权再准备基线，未获授权停在打包前，不自行提交。基线就绪后从无生成物状态走仓库 pack 路径，检查真实归档无测试、LICENSE 和 NOTICE 完整、包含核心、解包发现和 Worker 加载，不发布。

## 5. 最终集成

- [x] 5.1 将 4.2 最终 tgz 解包至工作区外独立目录，在获准干净 Roam 实例从该目录安装，不加载工作树、不手动构建。验证默认关闭、启用、空实例提示、手建授权选择、无 Work 时 Bash 不可用而真实 Worker 可搜索，撤权及受限目标无新增请求。
- [x] 5.2 在最终包实网验证免密钥 Exa 与公网网页、回退、有效超时、分页、并发隔离、重启后搜索、Code Mode、原生卡片与引用。SSH、OpenRadius、真实 API Key、真实 ChatGPT、真实内部 SearXNG 仅已有获准资源时验证，否则逐项报告风险，非阻塞且不计通过，不用模拟冒充实测。
- [x] 5.3 运行插件类型检查和测试、pnpm dev:check 及 pnpm verify（受限环境 ROAM_DEV_AGENT=1），核验归档清单、摘要与实际安装来源，记录失败及未验证项。
