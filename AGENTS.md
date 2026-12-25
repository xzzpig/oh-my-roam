# oh-my-roam 维护约定

从仓库根目录按 [README](README.md) 启动环境。开发前按任务阅读对应技能：

- [插件开发](.agents/skills/roam-plugin-maintainer/SKILL.md)：使用 Roam manifest 与 facet，不注册 Pi coding-agent 扩展。
- [上游导入与同步](.agents/skills/roam-upstream-subtree/SKILL.md)：按[上游操作手册](docs/upstream.md)执行，记录留在 subtree 外。
- [二开差异](.agents/skills/roam-fork-divergence/SKILL.md)：保留上游许可证与来源，最小化上游文件改动，逐项审核差异。

`plugins/*` 是插件，`packages/*` 是库。创建或更新包前阅读[命名与身份规范](docs/naming.md)，插件默认 `xzzpig.<name>`，只有显式 replacement 才保留上游 ID。以 `subtrees/*.json` 判断上游来源。不要添加虚假上游记录、凭据、生成状态或未经请求的宿主源码。不要擅自提交、推送或发布，尤其注意 subtree add/merge 会产生本地提交。

交付前运行 `pnpm verify` 并说明未验证项。长期文档放 `docs/`，临时证据放忽略的 `artifacts/`；不要将一次性日志写入仓库文档。
