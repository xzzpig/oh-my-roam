# oh-my-roam 仓库维护约定

此处适用于整个 Pi Roam 工作区。先检查工作树，只修改当前任务所需文件，保留已有暂存和未暂存改动。

## 按任务定位

- 插件发布准备、npm 发布和标签恢复：[发布技能](.agents/skills/roam-publish/SKILL.md)。
- `plugins/`：Roam 插件，相关流程见[插件开发技能](.agents/skills/roam-plugin-maintainer/SKILL.md)。
- `packages/`：共享库。创建或更新任何工作区包前阅读[命名与身份规范](docs/naming.md)。
- `scripts/` 和 `env/`：仓库检查、开发实例及环境初始化。`openspec/` 存放功能规格和变更计划。
- 以 `subtrees/*.json` 判断上游来源。导入和同步前阅读[上游技能](.agents/skills/roam-upstream-subtree/SKILL.md)及[操作手册](docs/upstream.md)；修改派生代码或排查差异时阅读[二开技能](.agents/skills/roam-fork-divergence/SKILL.md)。保留来源、许可证与署名，不虚构记录。

## 工作与交付

从根目录按[开发环境指南](docs/development.md)进入环境。按需运行 `direnv exec . pnpm install --frozen-lockfile`。

- Pi 会话联调优先用项目工具 [`roam_dev`](docs/development.md#pi-会话内联调roam_dev)。首次启动须经用户授权；拒绝或无法确认时不要另行启动。`pnpm dev` 默认指向共享实例。不要接管其他会话的服务或操作日常默认实例。
- 先验证改动涉及的行为，交付前运行 `pnpm verify`；在 UID 映射受限的 Agent 沙箱中用 `ROAM_DEV_AGENT=1 pnpm verify`。报告失败和未验证项。

未经明确授权不提交、推送、发布或引入宿主源码。注意 `git subtree add/merge` 会产生本地提交。不要纳入凭据、登录链接、运行数据或生成状态。

## 文档归属

README 面向人类用户，贡献入口在 [CONTRIBUTING.md](CONTRIBUTING.md)。长期操作说明写入 `docs/`，维护指令放在适用目录的 `AGENTS.md`，专项流程留在技能文件中。临时验证材料脱敏后放在被忽略的 `artifacts/`，不要把一次性日志写进长期文档。
