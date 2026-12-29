# 开发环境与本地联调

## 安装依赖

需要启用 `nix-command` 和 `flakes` 的 Nix，以及已接入 shell 的 direnv。在仓库根目录操作：

```bash
direnv allow
direnv exec . pnpm install --frozen-lockfile
direnv exec . pnpm verify
```

环境加载后可省略 `direnv exec .`。`flake.lock` 锁定 nixpkgs，开发 shell 提供 Node.js 26.15.1、pnpm 11.29.1、Git（含 subtree）、jq 和 jsonschema-cli。`pnpm install` 安装锁定的开发宿主，进入目录不会启动服务。`nix develop` 可单独进入工具环境，但不会执行 .envrc 的上游配置步骤。

## 启动本地实例

以下命令用于手动联调。需要 Agent 在多轮对话间保持服务运行时，使用 [Pi 会话工具 `roam_dev`](#pi-会话内联调roam_dev)。

加载开发环境、安装依赖后，在仓库根目录启动共享开发实例：

```bash
pnpm dev
```

默认使用 Git 主工作树的 `node_modules/.bin/pi-roam`，无需另装宿主。在其他 worktree 开发时，主工作树和当前工作树都要安装依赖。若之前设置过临时路径，先在各终端执行 `unset ROAM_DEV_BIN`。只有测试其他宿主时才需要把 `ROAM_DEV_BIN` 设为可执行文件的绝对路径，并在相关终端保持一致。更换宿主前先停止旧实例。

在另一个终端进入仓库根目录，加载同一环境并检查插件状态：

```bash
pnpm dev:plugins
```

打开启动终端给出的链接，在插件页核对目标插件的实际状态。若未启用，可在页面开启，或用 `pnpm roam plugin on <插件 ID>`（ID 取自 `plugin.json` 的 `name`，不是目录名）。按 `plugins/<短名>/README.md` 完成配置和试用。

### 在 worktree 之间切换

在要测试的工作树根目录运行：

```bash
pnpm dev              # 共享实例已停止时，直接用当前源码启动
pnpm dev --switch     # 停止已有共享服务和监听，再用当前源码启动
pnpm dev --isolated   # 不打断共享实例，另起独立实例
```

默认共享 Git 主工作树的 `.roam/`，保留配置、会话、缓存和日志。`pnpm dev:status` 显示挂载的源码目录和服务状态。共享实例已占用时，普通启动不会抢占；`--switch` 会中断旧服务，等原监听退出后再切换。删除正在使用的 worktree 前请先切回主工作树。

共享实例默认监听 `127.0.0.1:8800`。**改端口不等于隔离数据**。`--isolated` 使用当前工作树自己的宿主和 `.roam/`（在主工作树则用 `artifacts/roam-isolated/`），不复制共享配置，默认由宿主分配空闲端口。可用 `--port 8801` 或 `ROAM_DEV_PORT=8801` 指定端口，命令行优先。登录链接仅供本人使用。

管理命令默认操作共享实例，即使当前目录不是正运行的源码目录。管理独立实例时，在对应工作树给每条命令加 `--isolated`，例如 `pnpm dev:status --isolated`、`pnpm roam plugin list --isolated`、`pnpm dev:stop --isolated`。离线 `pnpm dev:check` 始终检查当前工作树。

这些实例与日常实例分开，但不是安全沙箱。只切换到可信源码：它可以访问该实例的数据。不要提交、分享或随意移走实例目录及旁边的密钥目录（如 `..roam.secrets-key-*/`）。

### Pi 会话内联调：`roam_dev`

在已安装依赖、已允许 direnv 的工作树根目录启动 Pi，信任项目后自动发现 `.pi/extensions/roam-dev/`。已打开的会话用 `/reload` 加载。让 Agent 调用 `roam_dev`（例如 `{"action":"start"}`），无需手动设置环境变量。首次启动及切换宿主时，请核对授权框中的宿主和路径：**宿主、开发脚本、插件和后续热加载的代码以运行 Pi 的用户权限执行，不受 Bash 工具的沙箱限制**。拒绝或没有确认界面时不启动。

- 未运行时 `start` 默认使用 `official`。要联调 VibeGuard，先按下方步骤安装增强版，再调用 `{"action":"start","host":"enhanced"}`。工具忽略外部 `ROAM_DEV_BIN`，不自动构建或安装。增强宿主不可用时检查 `artifacts/roam-host/node_modules/.bin/pi-roam` 是否可执行，不会回退官方版。
- `start` 等待 HTTP 就绪，返回 `host` 和地址。运行期间重复 `start` 复用实例，`status`、`plugins`、`apply`、`restart` 沿用当前宿主。切换时先 `{"action":"stop"}`，再用 `start` 指定 `official` 或 `enhanced`。
- `{"action":"plugins"}` 列出本会话实例的用户插件和状态。官方模式不挂载增强专用插件；增强模式下看到 `xzzpig.vibeguard` 且状态为 `off` 表示已挂载但未启用，不代表脱敏已生效。
- `apply` 手动应用变更，`restart` 停止后重新启动前台监听，端口可能改变。`logs` 只返回本会话的启动、重载、停止等已知事件，不转发插件原始输出、登录链接或凭据；`lines` 默认 30，最多 100。
- `stop`、正常退出、切换会话和 `/reload` 都会停止本会话启动的进程，保留 `artifacts/roam-agent/` 数据。一个工作树同时只能有一个 Agent 实例，若已占用，请在原会话停止或换工作树，不要手动接管。

扩展通过 `direnv exec .` 调用下述独立模式，使用所选宿主和空闲端口。正常宿主环境沿用官方权限检查。沙箱内的 CLI 联调与后台重启仍需下面的 UID 适配。

#### 为会话工具安装增强宿主

在工作树根目录操作。先按增强宿主的安装手册核对可信归档的来源和摘要，将 `archive` 设为已核验归档的绝对路径。以下命令只用于首次安装；若目标目录已存在，先停止原实例并核对版本，不要覆盖。

```sh
dest="$PWD/artifacts/roam-host"
mkdir -m 700 "$dest" || exit 1
tar -xzf "$archive" -C "$dest" && (cd "$dest" && npm ci --ignore-scripts)
```

### Agent 沙箱中的独立联调

以下是手动操作 Agent 实例的 CLI 用法，和 `roam_dev` 共用数据目录，不要同时管理同一实例。短时 Bash 工具调用结束后，后台进程可能被回收。

在启动和管理实例的**每个终端**中设置 `ROAM_DEV_AGENT=1`，并为每条实例命令加 `--isolated`：

```bash
export ROAM_DEV_AGENT=1
pnpm dev --isolated
# 另一个终端，同一个 worktree
export ROAM_DEV_AGENT=1
pnpm dev:status --isolated
pnpm dev:plugins --isolated
pnpm dev:apply --isolated
pnpm dev:stop --isolated
```

两者同时指定才使用当前工作树的 `artifacts/roam-agent/`。停止后保留测试数据，`pnpm dev:restart --isolated` 可后台重启。不要放入真实凭据。省略 `--isolated` 仍然指向共享实例；未设置变量时 `--isolated` 指向个人独立实例。重置前先用 `dev:status` 核对 `agent source` 和数据目录。

在仓库根目录运行 `ROAM_DEV_AGENT=1 pnpm verify` 或 `ROAM_DEV_AGENT=1 pnpm test` 时，工作区子包的 Node 测试也会加载适配，仅作用于官方测试框架的 `pi-roam-test-*` 临时目录，不复用开发实例数据。直接在插件目录运行测试不经过这个入口。

当 Linux 沙箱内 `/` 的 UID 显示为 65534 时，`scripts/roam-agent.mjs` 仅在锁定宿主的 Agent 进程中调整配置路径检查：遍历测试目录的上级和 `/etc` 时允许映射成 65534 的目录。仍检查写权限、符号链接、测试目录和配置文件本身的归属，不跳过系统策略。不会修改 `node_modules`。自定义 `ROAM_DEV_BIN` 不加载此适配；升级宿主时需复核 CLI 和测试模块的内容及摘要。

### 插件挂载

脚本把当前工作树中每个含 `plugin.json` 的 `plugins/<短名>/` 单独挂载到实例的 `plugins/` 下。链接目标为指向源码的相对路径（主工作树默认是 `../../plugins/<短名>`）。这样 Chord 直接读取插件源码，而宿主位于插件目录之外。没有插件也能启动；无需运行 `plugin install .`。

从旧版切换时，先停止旧的监听进程，再运行 `pnpm dev`。脚本自动移除目标恰为 `../..` 的旧链接 `.roam/plugins/oh-my-roam`，不需要重置实例。`.roam/.oh-my-roam-links.json` 记录脚本创建的链接，清理时还会核对目标。不要手动编辑记录；已有的同目标链接可复用，但不会被脚本接管。

### 链接同步中断时

在对应实例目录的上级操作。先停止监听和开发实例，备份归属记录。以下以 `.roam/` 为例。用 `ls -la .roam/plugins` 和 `readlink .roam/plugins/<短名>` 对照 `plugins/` 中的清单。记录通过同目录临时文件原子替换，但链接变更和记录写入不是同一笔操作。

- 如果记录损坏，优先恢复已核实的备份；没有可靠备份时，把损坏记录移出 `.roam/` 留存。已有链接不会因此自动成为脚本管理的链接。
- 若新增链接未记入记录，或改名后仍有旧链接，仅在确认是脚本创建且目标仍指向当时工作树的 `plugins/<短名>` 时，才用 `unlink .roam/plugins/<短名>` 移除链接本身，再运行 `pnpm dev` 重新同步。保留人工链接、来源不明的条目和目标已变的链接；如有冲突，先与创建者核对。无需重置实例。

## 热加载与实例管理

- 默认监听启动工作树的 `plugins/` 和 `packages/`，变更合并后串行执行官方 `apply`。自动或手动应用前都会同步插件链接，支持新增、删除和重命名。修改依赖后运行 `pnpm install`，按需重启。
- `pnpm dev --no-watch` 关闭监听；`pnpm dev:apply` 手动应用。应用失败时修复报错后重试。
- `pnpm dev:status`、`pnpm dev:plugins` 查看状态。可用 `pnpm roam plugin on <name>` 启用，`pnpm roam paths --json` 核对路径。实例命令自动绑定目标目录，拒绝额外的 `--pi` 或 `--dir`。`pnpm roam` 请先写命令再写宿主选项（如 `pnpm roam restart --wait 5`），不要加入 `--` 分隔符。
- Ctrl+C 或 `pnpm dev:stop` 停止。或用 `pnpm dev:restart` 由官方 CLI 在后台重启（不带文件监听）；要恢复监听，运行 `pnpm dev --switch`。手动应用、启动后台服务或重启必须在已挂载的工作树执行。
- `pnpm dev:reset --confirm` 仅允许从主工作树且挂载其自身源码时重置共享实例；`pnpm dev:reset --isolated --confirm` 只重置当前工作树的独立实例。重置会先停止服务再删除整个目标数据目录，包括会话和手工保存的配置，不删除源码和旁边的密钥目录。

## 验证与排错

`pnpm verify` 顺序执行：

- `pnpm check:plugins`：集合路径、插件和共享库命名、版本、fork 身份、manifest 与顶层入口。
- `pnpm dev:check`：官方离线 `plugin check .`；空集合明确跳过。
- `pnpm check:upstreams`：只读检查上游记录和已有 remote。详见[上游操作手册](upstream.md)。
- `pnpm audit:fork-divergence`：核对工作树与本地上游提交；新 clone 有 fork 时需先显式获取基线。
- `pnpm format:check`：Prettier 检查。导入 fork 时单独排除对应目录。
- `pnpm typecheck`、`pnpm test`：检查仓库脚本，运行隔离 Git 测试及 workspace 包已提供的同名脚本。无子包时 pnpm 提示未匹配项目属正常。

### 常见问题

- **异常退出后无法启动**：若报错指向 `.oh-my-roam-lock`（命令锁目录）或 `.oh-my-roam-server`（前台进程 PID 文件），先用 `pnpm dev:status` 和系统进程列表确认对应服务、监听和管理命令均已退出，确认是残留后才移除对应的空锁目录或标记文件。不要仅凭 PID 结束进程。
- **提示 `Refusing to replace`**：检查报错路径。同名文件、目录或指向其他目标的链接不会被覆盖。确认归属后自行移走冲突项，再启动或运行 `pnpm dev:apply`。不要用重置命令处理链接冲突。
- **离线检查通过，但启用后构建失败**：检查 `.roam/plugins/` 中的相对链接和实际构建日志，确认没有把整个仓库挂载为插件。若提示依赖解析到 `node_modules` 之外，核对运行依赖的安装位置；逐插件挂载不能解决所有工作区共享库的路径限制。
- **改完依赖仍提示需要安装**：热加载不会自动安装依赖。回到仓库根目录运行 `pnpm install`，停止并重新启动实例。

## 宿主版本与插件发现

核对版本为 [@earendil-works/pi-roam 1.11.0](https://www.npmjs.com/package/@earendil-works/pi-roam/v/1.11.0)（`engines.node >=26.15.1`）及其 Chord 依赖：

- [repository-discovery.js](https://unpkg.com/@earendil-works/pi-roam@1.11.0/dist/src/repository-discovery.js) 将仓库交给 [Chord discover.js](https://unpkg.com/@earendil-works/chord@1.11.0/dist/node/plugins/discover.js)。开发实例逐插件发现；仓库级离线检查则由根 `package.json` 的 `chord.plugins: ["plugins/*"]` 决定插件目录；pnpm workspace 本身不注册插件。列表匹配的目录必须直接包含 facet，集合为空时宿主会报告未发现插件。
- [plugin-manifest.js](https://unpkg.com/@earendil-works/pi-roam@1.11.0/dist/src/plugin-manifest.js) 与 [staging.js](https://unpkg.com/@earendil-works/pi-roam@1.11.0/dist/src/plugin-sources/staging.js) 定义清单和安装期限制。升级时复核，勿直接套用 Pi 扩展规范。
