---
name: roam-plugin-maintainer
description: 在 oh-my-roam 新建、修改或检查 Roam 插件、manifest、facet 与工作区依赖时使用。
---

# 开发 Roam 插件

1. 在仓库根目录进入 direnv 环境。对照 [开发指南](../../../docs/development.md#宿主版本与插件发现) 的 Roam 版本及发现规则；先检查 `subtrees/<目录名>.json`，若存在则同时执行 fork 差异流程。
2. 每个插件占用 `plugins/<目录名>/`。按[命名规范](../../../docs/naming.md)创建 `package.json`（`@xzzpig/pi-roam-<目录名>`）和 `plugin.json`（自研 ID `xzzpig.<目录名>`）。版本一致，自研从 `0.1.0` 起，填写 title、description，按启用后的实际行为选择 `default`（`on` 或 `off`）。检查依赖插件名及相同命名空间的冲突。
3. 按需在该目录顶层放置 server、worker、web 入口，同种只放一个。`plugin.ts` 中的名称须与 manifest 一致。不要将入口藏在 src/，不要用 Pi 扩展的 `pi.extensions` 字段注册。
4. 在插件 package.json 声明独立依赖及适用的 typecheck/test。使用宿主公开的 `@earendil-works/pi-roam/v1` API，不把宿主打入运行时依赖。新依赖从根目录执行 `pnpm install` 并核对锁文件。
5. 运行 `pnpm check:plugins` 和 `pnpm dev:check` 做离线检查。需要真实联调时，按[会话联调指南](../../../docs/development.md#pi-会话内联调roam_dev)调用 `roam_dev`：先 `start`，再用 `plugins` 核对插件 ID 和状态。未启用时不要把发现插件当成试用成功，也不要用未指定实例的 CLI 命令启用插件。
6. 修改源码后用 `logs` 核对热加载，必要时用 `apply` 手动应用，再验证实际行为。结束联调时用 `stop`。按[根目录约定](../../../AGENTS.md#工作与交付)运行全量验证，说明未验证项。不要提交运行数据或分享登录链接。
