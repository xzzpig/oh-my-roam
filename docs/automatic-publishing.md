# npm 发布手册

发布单位是一个 `plugins/<slug>` 源码包，不是根仓库、共享库或 Pi coding-agent 扩展。先按[版本规则](versioning.md)手动准备。默认处理 `versions.json` 的**全部条目**。本地可在 `publish:*` 命令后加 `--only <插件短名>` 限定一个已登记插件；不接受包名、路径或重复参数。仓库验证和 OpenSpec 门禁仍覆盖全仓。工作流不自动改版本或归档规格。

## 本地检查（不上传）

从根目录进入[开发环境](development.md)，使用仓库指定 Node、pnpm 和 OpenSpec CLI 2.2.0。准备完整 Git 历史及[上游基线](upstream.md)。所有发布操作前都要检查工作树和实际要推送的差异；工作区打包会读取未提交文件。

```sh
pnpm install --frozen-lockfile
pnpm verify
pnpm publish:pack
jq -r '.[].filename' artifacts/release/plan.json | while IFS= read -r file; do
  tar -tzf "artifacts/release/$file" || exit 1
done
pnpm publish:check
```

- `verify` 包括官方离线检查、上游记录和差异审计、格式、类型及测试。找不到上游对象时先恢复基线，不跳过审计。修改工作流时另运行 `actionlint .github/workflows/*.yml`。
- `publish:pack` 用 `npm pack --ignore-scripts` 生成真实 tgz，检查文件、解包清单、官方 `pi-roam plugin check` 和适用的 worker 发现与构建。以本次成功生成的 `artifacts/release/plan.json` 为准，不从目录中猜版本。记录每包 SHA-512，核对包中只有所需源码、清单、样式、说明和许可；禁止密钥、私有地址、测试数据和生成状态。文件名检查不能替代内容审阅。
- 当前支持扁平源码布局。发布包应声明 `files` 和 `publishConfig.access: public`，清单仓库指向 `git+https://github.com/xzzpig/oh-my-roam.git` 及 `plugins/<slug>`。宿主用 peer 和开发依赖，不内置 React、Elanor、Chord 等宿主包。独立运行依赖须已在 npm 可解析，不支持本地路径、私有工作区或打包依赖。新增布局先扩展归档检查与测试。
- 从 tgz 解包到独立临时目录，在不含工作区 `node_modules` 的插件根加载；可用 Roam 的 `workerScripts` 与 `kindServer` 测试工具验证发现和实际行为。真实实例测试使用独立 `--dir`，从本地目录安装，启用后核对状态、各 facet 构建、设置和模拟请求。不要操作默认实例。离线检查不等同于线上安装。
- `publish:check` 运行 `openspec validate --all --strict`，拒绝 `openspec/changes/` 下除 `archive/` 外的任何变更目录；之后只读查询官方 npm，仅对待发版本检查运行依赖和版本倒退，列出待发（`pending`）和已发（`published`）版本，不打包、不核对制品摘要。存在活动变更时仍可做日常 CI 和打包，不允许正式发布。尚未归档的变更应交由维护者审核和归档，不能为过门禁直接删除。

## 需要构建的运行文件

默认仍按扁平源码检查，不自动执行构建。需要附加运行代码的插件在 `package.json` 同时设置 `scripts.build`、`files` 和非空数组 `roamRuntimeArtifacts`，例如 `["generated/core.cjs"]`。每项是包内精确相对路径，只能使用英文字母开头、由字母、数字、下划线或短横线组成的路径段，文件以 `.js`、`.mjs` 或 `.cjs` 结束。禁止重复、绝对路径、反斜线、点段、隐藏目录、通配、测试、依赖或运行状态目录。

打包前确认新增源码、清单、许可与测试迁移已进入 Git 索引。声明包先用 `git ls-files` 快照受跟踪且符合原规则的顶层路径，再在包内运行 `pnpm run build`。产物必须位于包内、全路径无符号链接且为普通文件。之后仍用 `npm pack --ignore-scripts`，不依赖 `prepack`。归档只接受基线内的原许可路径和全部精确声明文件；即使 `files` 包含，构建新增或遗留的未跟踪 `debug.js` 也会导致失败。不要提交生成物，不在取得上传权限的阶段构建。

## 本地手动发布（真实上传）

仅在已获授权的可信工作区执行。先核对提交与工作树，按上节检查制品。首次发布前阅读下节账号与权限要求。下例将 `your-plugin` 换成 `versions.json` 中的插件短名：

```sh
npm login --registry=https://registry.npmjs.org/
npm whoami --registry=https://registry.npmjs.org/
pnpm publish:check --only your-plugin
pnpm publish:pack --only your-plugin
# 确认后才执行：
pnpm publish:all --only your-plugin
```

**省略 `--only` 会发布全部候选中的待发版本。** `publish:all` 通过正式门禁后按 npm 包名和版本筛选。已发布版本不再打包、比较摘要或上传。没有待发版本时写入空计划并退出；否则运行 `pnpm verify`，只打包待发插件，整批复核版本、标签与制品摘要后用本机 npm 登录身份公开上传，按终端提示完成 2FA。上传后重新核对 npm 完整性。检查结果以本次生成的 `plan.json` 为准。不要给 `publish:all` 传 `--dry-run`，只检查用 `publish:check`。

本地命令不改版本、不写 Git、不生成 Actions provenance。已发布版本缺少本地标签时仅警告，不自动补建。

## 首次配置（维护者操作）

1. 核对 GitHub 仓库 `xzzpig/oh-my-roam`、受保护的 `main`、npm 的 `@xzzpig` 公开包发布权限、双因素认证、每包许可和源代码公开范围。工作流只使用 GitHub 托管 runner；确认 Actions 可申请 OIDC、写入对应标签，标签规则允许普通创建。保持仓库变量 `NPM_AUTO_PUBLISH` 未设置，先在 main 手动运行 `publish.yml`，保留 `dry_run=true`，检查构建和候选。
2. 在 npm 每个包的 Settings → Trusted publishing 选择 GitHub Actions，填写 owner `xzzpig`、repository `oh-my-roam`、workflow `publish.yml`（只填文件名，不是 `ci.yml`），不设 environment，允许直接发布。仓库 URL 必须匹配。使用 Node ≥22.14、npm ≥11.5.1 的 OIDC 支持，本仓库用 Node 26.15.1。遵循 [npm 最新要求](https://docs.npmjs.com/trusted-publishers/)；新配置须在两天内完成首次成功发布，否则删除过期配置并重建。
3. **从未发布的包**如果没有可配置的包设置页，不能假定 OIDC 能自动取得包名。先满足全部发布门禁，另获首次上传授权，由有权限的维护者在可信环境按上节用 `pnpm publish:all --only <插件短名>` 对已审核的工作树做交互式首次发布。随后核对 npm 的 `dist.integrity`、配置 Trusted Publisher；下一次真正用 OIDC 发布之前再确认配置是否仍有效。手工首发不能补造 Actions provenance。无需给 CI 存 npm token，禁止提交认证配置。
4. 经明确授权后设置 GitHub Actions 仓库变量 `NPM_AUTO_PUBLISH=true`。这会让以后每次推送 main 都有可能发布全部候选；准备好前不要开。手动正式发布须选 main 且取消 `dry_run`。停止自动发布先关闭变量，并检查已启动的运行。

## 执行与恢复

[CI](../.github/workflows/ci.yml) 在 PR 和 main 推送时只读验证和打包。[发布流程](../.github/workflows/publish.yml) 串行执行，复用只读检查，正式模式在打包前检查门禁，仅打包和传递待发版本。发布任务单独取得 `id-token: write`，校验摘要后用 OIDC 上传并请求 provenance；写标签任务只有 `contents: write`，对本次上传按发布任务回传的摘要核对制品后打标签，跳过项不写标签。两个特权任务均不安装工作区依赖。手动演练不上传 npm、不写标签、不检查正式门禁。

- 逐项核对本次 `plan.json`。用 `npm view <name>@<version> version dist.integrity` 检查版本和完整性摘要，核对 npm 来源证明以及仓库注释标签 `pi-roam-<slug>@<version>` 指向的提交和摘要。
- 在新的隔离实例执行 `pi-roam plugin install npm:<name>@<version> --dir <隔离目录>`，其中 `name` 为计划中的完整 npm 包名。核对初始状态与 `plugin.json` 的 `default` 一致，再测试手动切换和插件 README 中的基本用法。
- npm 提示正在处理时，上传已受理，但版本可能尚未公开。本地和 CI 以 `npm publish` 成功为上传受理依据，随后只查询一次。版本尚不可见或查询失败时提示 `registry confirmation pending` 并继续，不轮询、不重复上传；若已可见但摘要不符则立即停止。**不要在处理中重新上传或升版**。稍后运行 `npm view <name>@<version> dist.integrity --registry=https://registry.npmjs.org/`，与本次 `plan.json` 中的 `integrity` 比对。若持续不可见，先查看 npm 账号通知和包状态。
- npm 查询失败、部分上传或标签推送失败时，先核对已有结果。若没有更新的稳定版，可在同一提交重跑失败任务；若已有新版，不要直接重跑旧上传，请核对版本表并从准备阶段重新运行完整流程。上传前会根据最新 npm 状态复核整个计划，未发布的候选版本如不高于已发布的最高稳定版，全批停止上传。若准备期间目标版本已发布，上传时直接跳过。批次中途失败不会回滚已上传的包，整个发布任务成功后才进入标签阶段。若制品过期，重新运行完整流程。
- 若缺少历史标签，先核实原始发布提交与 npm 制品，另行授权后手动恢复。待发包同名标签来源或摘要冲突、无 npm 版本却有标签时立即停止。核实提交、打包环境和 npm 归属，修复版本表或用新版本发布，禁止覆盖、强推或删除他人标签。若 main 已变化，不要未经核对就把旧版标签补到新提交。
