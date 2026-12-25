# oh-my-roam

Pi Roam 插件集合与开发工作区。自研和 fork 的插件都放在 `plugins/<name>/`，共享库放在 `packages/<name>/`。目前集合为空，**尚不能作为有效插件源安装**。加入首个可用插件后，再用目标版本的 Roam 验证 Git 源安装和启用。

## 开始开发

需要启用 `nix-command` 和 `flakes` 的 Nix，以及已接入 shell 的 direnv。在仓库根目录操作：

```bash
# 仅限刚初始化、flake 文件尚未纳入 Git 的工作树，先让 Nix 看见这两个文件
git add -N flake.nix flake.lock
direnv allow
direnv exec . pnpm install --frozen-lockfile
direnv exec . pnpm verify
```

普通 clone 可跳过第一条。环境加载后可省略 `direnv exec .`。`flake.lock` 锁定 nixpkgs，开发 shell 提供 Node.js 26.15.1、pnpm 11.29.1、Git（含 subtree）、jq 和 jsonschema-cli。`pnpm install` 安装锁定的开发宿主，进入目录不会启动服务。 `nix develop` 可单独进入工具环境，但不会执行 .envrc 的上游配置步骤。

`pnpm verify` 顺序执行：

- `pnpm check:plugins`：集合路径、插件和共享库命名、版本、fork 身份、manifest 与顶层入口。
- `pnpm dev:check`：官方离线 `plugin check .`；空集合明确跳过。
- `pnpm check:upstreams`：只读检查上游记录和已有 remote。详见[上游操作手册](docs/upstream.md)。
- `pnpm audit:fork-divergence`：核对工作树与本地上游提交；新 clone 有 fork 时需先显式获取基线。
- `pnpm format:check`：Prettier 检查。导入 fork 时单独排除对应目录。
- `pnpm typecheck`、`pnpm test`：检查仓库脚本，运行隔离 Git 测试及 workspace 包已提供的同名脚本。无子包时 pnpm 提示未匹配项目属正常。

## 本地联调

在工作区运行 `pnpm dev`，用终端输出的本机链接访问服务（默认 `127.0.0.1:8800`）。登录链接仅供本人使用。另一个 worktree 可用 `pnpm dev --port 0` 分配空闲端口，或指定 `ROAM_DEV_PORT=8801 pnpm dev`。可用 `ROAM_DEV_BIN` 指向兼容的本地宿主可执行文件。

实例使用本仓库的 `.roam/` 保存配置、会话、缓存和日志。它与默认实例分开，但不是安全沙箱，只加载可信代码。官方宿主还会在旁边创建 `..roam.secrets-key-*/`，两者都已忽略。不要提交、分享或随意移走这些文件。

有插件时，脚本通过 `.roam/plugins/oh-my-roam -> ../..` 将仓库根作为本地集合交给 Chord，直接读取工作区源码。无需执行 `plugin install .`（源目录包含实例插件目录，安装器会拒绝）。零插件时不创建该链接，仍能启动。不要手动占用此链接。

- 默认监听 `plugins/` 和 `packages/`，变更合并后串行执行官方 `apply`。添加或删除插件也会重新检查集合链接。修改依赖后运行 `pnpm install`，按需重启。
- `pnpm dev --no-watch` 关闭监听；`pnpm dev:apply` 手动应用。应用失败时修复报错后重试。
- `pnpm dev:status`、`pnpm dev:plugins` 查看状态。可用 `pnpm roam plugin on <name>` 启用，`pnpm roam paths --json` 核对路径。实例命令自动绑定本仓库，拒绝额外的 `--pi` 或 `--dir`。
- Ctrl+C 或 `pnpm dev:stop` 停止。或用 `pnpm dev:restart` 由官方 CLI 在后台重启（不带文件监听）；要恢复监听，请停止后再运行 `pnpm dev`。
- `pnpm dev:reset --confirm` 先停止再删除整个 `.roam/`，包括会话和手工保存的配置，不删除源码和旁边的密钥目录。

## 添加插件

1. 按[命名与身份规范](docs/naming.md)选小写短名。在 `plugins/<name>/` 创建 `package.json`（`@xzzpig/pi-roam-<name>`）和 `plugin.json`（默认 ID `xzzpig.<name>`）。两者版本一致，自研从 `0.1.0` 开始。清单填写 title、description 和 `"default": "off"`；只有声明为 replacement 的 fork 可以沿用上游 ID。
2. 同级至少提供一个 `server`、`worker` 或 `web` 入口，扩展名可为 `.ts`、`.tsx`、`.js`、`.mjs`，同种入口不重复。若有 `plugin.ts`，其中声明的名称应与 manifest 一致。
3. 独立依赖、类型检查和测试可放在该插件的 package.json 中。TypeScript 包可继承 `../../tsconfig.base.json`。使用宿主公开 API，不在运行时依赖中打包宿主。更新依赖后执行 `pnpm install` 并审阅 lockfile。
4. 运行 `pnpm verify`。零插件时跳过官方检查。非空时包含官方离线检查，但仍需在 `pnpm dev` 中验证启用和运行效果。

### 发现规则依据

核对版本为 [@earendil-works/pi-roam 1.11.0](https://www.npmjs.com/package/@earendil-works/pi-roam/v/1.11.0)（`engines.node >=26.15.1`）及其 Chord 依赖：

- [repository-discovery.js](https://unpkg.com/@earendil-works/pi-roam@1.11.0/dist/src/repository-discovery.js) 将仓库交给 [Chord discover.js](https://unpkg.com/@earendil-works/chord@1.11.0/dist/node/plugins/discover.js)。根 package.json 的 `chord.plugins: ["plugins/*"]` 决定插件目录；pnpm workspace 本身不注册插件。列表匹配的目录必须直接包含 facet，集合为空时宿主会报告未发现插件。
- [plugin-manifest.js](https://unpkg.com/@earendil-works/pi-roam@1.11.0/dist/src/plugin-manifest.js) 与 [staging.js](https://unpkg.com/@earendil-works/pi-roam@1.11.0/dist/src/plugin-sources/staging.js) 定义清单和安装期限制。升级时复核，勿直接套用 Pi 扩展规范。

## 本体二开

`apps/pi-roam/` 仅为未来预留路径，不在当前 workspace、插件发现或 subtree 校验范围内。引入前先复核官方 pi monorepo 中 `apps/roam` 的共享依赖、构建方式及许可证，再决定导入范围；不假设单独切出目录即可构建。
