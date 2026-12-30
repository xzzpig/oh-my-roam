# Web Access 上游适配与维护

本页是同步时的路径审核清单，不代表已通过运行验收。基线为 `subtrees/web-access.json` 指定的 `roam-web-search` 0.3.0 和根锁文件指定的 npm `pi-web-access` 0.49.0；后者不能用同版本 Git 主分支代替。下列核心路径均相对于 npm 包根。保留插件 LICENSE 的 MITNC-1.0 条款和作者署名；NOTICE 包含核心 MIT 全文。

## 授权入口

- `worker.ts` 的 `HeldThings`、`switchedTools` 提供发现和原生 use 检查。Roam 1.11.0 的 `toolSwitches` 给 agent viewer 以 use，edit 需要人类 editor 或 agent admin；edit 本身不是 Owner。宿主可在 execute 前拒绝已失效引用。
- `server.ts` 的 Presence 只接受 Worker 身份，以 `principal.session` 绑定会话。按 `/v1` 的 Locate、NOT_ASKED 获取该工作区完整 `ready.path`，包括不可见祖先。用 `/v1/server` 的 Things.answerOf 按会话 agent 身份核对当前 Thing 和 ticks。不能拿最近 Thing 或只含可见祖先的 `above` 推断策略。安全限制逐级取交集，普通偏好逐字段取最近值。无路径或状态未知时拒绝。
- edit 只允许对应层写入。全局策略和 SearXNG 根地址另需本人 `OwnerAccess.owner`。服务密钥绑定实例，只有归属处具备 edit 和 use 的本人能配置、测试。`Check` 仅接收服务端调用；限时内存票据绑定本人、活跃会话和实例，检查 `SessionAccess`、Web Access 授权、开关、实例和模型授权。独立试搜只豁免路由选择，发送固定查询，不创建任务或对话。
- 模型列表和会话当前已加载的模型不是同一集合。Roam 1.11.0 公开 `v1/providers` 的 `SessionModels` 在设置页以 `new` 表示未来会话，在 Worker 以自身 `workspace` 和 `agents: "own"` 持有。等待 `complete`，按 provider 实例 ID 和模型 ID 调 `definition`，另从 `v1/worker/harness` 的 `HeldThings` 核对有 use 的 `ModelProvider` 引用，逐次 `authorize({}, ctx)`。不依赖聊天曾经使用该模型。
- 独立 SDK 探针用真实测试 Worker、离线模型目录和虚构密钥，聊天只选 faux-1。两个未预加载的内置 OpenAI 实例均可读取 gpt-4.1 的 openai-responses 定义；无自定义配置实例能直接授权，设置了连接覆盖的实例拒绝并返回 `pi.providers.needs-model`。公开定义没有绑定修订号，后者不支持，不读取私有接口或改用其他账号。此验证不代表真实账号搜索通过。

## 搜索模型兼容矩阵

| 模型提供商                                 | 条件与请求路径                                                                                                       |
| ------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- |
| 内置 OpenAI                                | 公开定义为 `openai-responses`，可以直接授权；按模型根地址追加一次 `/responses`。                                     |
| Codex 登录                                 | `openai-codex-responses`，使用授权令牌和上游账号头，保留 `/backend-api/codex/responses`。                            |
| AxonHub 等第三方                           | 直接授权并支持 Responses 的 `web_search`。保留路径前缀，授权地址优先于模型定义，授权头覆盖同名模型头；不跟随重定向。 |
| 需绑定私有修订号、其他协议或仅返回普通回答 | 不支持。授权或协议不符时不发查询；实际回答缺少 `web_search_call` 时拒绝，不转发备用。                                |

兼容条件由隔离夹具核对，不代表对任何线上账号、模型或第三方网关的实测承诺。搜索引擎不读聊天历史或环境密钥；模型地址不授予网页抓取例外。

## 四条工具链

| 入口                 | 上游路径及适配边界                                                                                                                                                                                                                                |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `web_search`         | `engine.ts` 合并 `includeContent` 与 `fetchPages`。核心 `web-tool-core.ts` 会向搜索服务转发正文选项，并通过 `fetchUncoveredContent`、`fetchAllContent` 或后台补抓。先检查最终授权，实际搜索只发普通模式，缺失正文由受控入口补齐，不启动后台任务。 |
| `source_check`       | `fetchContent` 同样继承偏好；普通核查保留来源与片段，只有授权后才从前五个结果链接抓正文。禁止把生成的摘要标成页面原文。                                                                                                                           |
| `fetch_content`      | `engine.ts` 的单 URL 协议检查不能覆盖核心参数合并及特殊处理。只传明确的网页参数，目标走统一安全出口；禁用 auth profile、代理、克隆、视频、模型问答和自定义请求。                                                                                  |
| `get_search_content` | 上游引擎只用本会话 ID 集过滤，`storage.ts` 仍有模块级 Map、文件读写和磁盘回查。替换核心读、写、删除为会话实例专用有界内存，测试与正式会话不共享；仅 use 即可分页，不因缺失触发网络。                                                              |

同步上游时，单独对照 `openai-search.ts` 的 `parseOpenAIResponse`：`build.mjs` 将该调用替换为 `provider-host.mjs` 的 `parseResponses`，不会自动采用上游解析改动。核对完成事件、真实搜索项、错误码位置及终止语义；截断或授权拒绝不能交给备用服务。`accounts.ts` 合并定义与逐次授权头，支持仅由授权头提供 Bearer；同步时也要核对 Codex 账号提取和最终请求头。

`preferences.ts` 不提供默认实例。`deep` 先按实例准备整批授权，`auto` 仅在普通失败或空结果时检查备用；未授权、HTTP 401/403 或不兼容不得回退。`native-entry.mjs` 从有序实例生成核心服务参数，`provider-host.mjs` 在实际请求前复查，含冷却重试。禁止透传 `...args` 打开额外参数。`native-entry.mjs` 的 loadConfig、核心 `utils.ts` 的代理包装和 `credential-source.ts` 的文件、环境和进程凭据来源不属于 Roam 授权，必须隔离。

## 搜索服务逐项核对

仅开放 `preferences.ts` 列举的搜索模式，不继承 `gemini-search.ts` 的任意动态服务、CLI 配置、代理或自动发现。下表是保留普通模式的条件。搜索自然附带的片段可直接展示，不代表授权获取正文。

| 核心模块           | 保留与禁止                                                                                                |
| ------------------ | --------------------------------------------------------------------------------------------------------- |
| `exa.ts`           | 免 Key 使用固定 `mcp.exa.ai` 远程搜索接口，不启动本地 MCP。Key 模式只到官方搜索端点；不启用额外正文选项。 |
| `duckduckgo.ts`    | 只取官方 HTML 搜索结果，解析出的目标链接不是继续请求的指令。                                              |
| `brave.ts`         | 仅官方 web search，密钥来自 Secrets，不读取 BRAVE_BASE_URL 或环境密钥。                                   |
| `tavily.ts`        | 普通 search 固定 `include_raw_content=false`，禁止环境选择密钥槽。                                        |
| `openai-search.ts` | 使用所选模型授权的 Responses 搜索；禁止工具改写地址、Alpha、CLI 或其他模型凭据回退。                      |
| `ollama.ts`        | 仅 `web_search`，禁止 `web_fetch`。                                                                       |
| `searxng.ts`       | 仅管理员配置的固定服务根加 `/search`，查询按参数编码；不读取环境地址或沿重定向扩大信任。                  |
| `perplexity.ts`    | 仅普通搜索接口，不将网页交给聊天接口另行处理。                                                            |
| `firecrawl.ts`     | 仅固定搜索端点，无 `scrapeOptions`；禁止 scrape 或自定义抓取。                                            |
| `kagi.ts`          | 仅 search，禁止 extract。                                                                                 |
| `jina-search.ts`   | 仅搜索并指定 `X-Respond-With: no-content`，禁止 Reader 补抓。                                             |

## 目标与本地处理

不要调用 `extract.ts` 通用分派。除 HTTP 外，Firecrawl、Crawl4AI 并不因关闭远程托管选项而全部消失；Jina、TinyFish、Querit、Kagi、Ollama、Parallel、Bright Data、Gemini 和 `custom-fetch.ts` 也不得作为后备。`github-extract.ts`、`github-issue-pr.ts`、`github-api.ts` 可走专用 API 或命令，`youtube-extract.ts`、`video-extract.ts`、`chrome-cookies.ts` 涉及视频、进程或浏览器；两类站点只当普通网页。拒绝 `extract.ts` 本地 PDF 分支、`pdf-extract.ts` 的外部服务及从文件加载内容，仅解析已下载的字节。

复用 `ssrf-protection.ts` 时补足非公网地址分类，逐跳检查全部 DNS 答案并固定实际连接，保留 TLS 名称验证。不能仅验证一次后交由默认 fetch 重新解析。目标请求不带服务凭据，不读取代理，不因配置内部搜索端点而允许内网页面。同步后检查生成模块图、实际请求和拒绝场景；工作会话不要求机器 Work。

## 构建与同步

在根目录按开发指南安装冻结依赖，执行 `pnpm --filter @xzzpig/pi-roam-web-access build` 后再从源码目录启用。产物是忽略的 `generated/core.cjs`，`generated/graph.json` 仅供审计。发布走 `pnpm publish:pack --only web-access`，会自行重建。`upstream.mjs` 仅加载包内核心；不在运行时解析开发依赖。

按 [上游手册](upstream.md) 同步插件并核实 `subtrees/web-access.json`，不要把 `pi-web-access` 的 Git HEAD 当作 npm 版本。升级核心时一起审查 `package.json`、根锁文件、`build.mjs` 的版本和补丁命中、`upstream.d.mts` 及本页的四条调用链。构建缺模块、补丁零命中或多命中必须失败。复核 esbuild 图及最终代码：当前 undici 的 `node:worker_threads` 用于 `markAsUncloneable`，`node:fs/promises` 引用来自未启用的模拟请求记录器，不得在工具路径启用。更新 NOTICE 中实际打包依赖的署名和许可，保留原 LICENSE、核心 MIT 和上游出处。

运行插件测试，复查受控 DNS 和 HTTP/TLS 请求、代理陷阱、凭据回显、真实 Worker 注册入口、旧引用撤权、会话隔离和连接测试。不要将这些本地测试等同于 SSH、OpenRadius、真实账号和网络验收。部署方须阻止 Worker 到元数据及集群内部地址的连接，特别是非标准公网编号的 Service/Pod 段；内部 SearXNG 应限于管理员指定服务，不向普通 URL 开放。升级不能恢复 CLI 密钥、外部命令、浏览器、本地提取、第三方抓取或机器 Work 依赖。
