---
name: roam-upstream-subtree
description: 使用 git subtree 导入、同步 Roam 插件或共享库、提取上游子目录、变更 ref 和处理冲突时使用。
---

# 上游维护

1. 阅读 [操作手册](../../../docs/upstream.md)。确认请求授权了本地 subtree 提交。工作区必须干净、有 HEAD；按[命名规范](../../../docs/naming.md)确定包名和身份。插件记录必须声明 identity，默认 independent，明确替代才选 replacement；同步时对照原始提交复核 ID。先确认许可证、来源、ref、目标和共享依赖，不能直接覆盖已有目录。
2. 确认 remote URL；显式 fetch，记录原始提交。独立仓库直接使用该提交，部分目录用 `git subtree split`。分别用 `add` 或 `merge`，均带 `--squash`。不要把 split 提交当成原始 SHA。
3. 同步前查看现有记录和上游差异，复核 reapplyOnSync 与 doNotReintroduce。冲突逐文件处理，必要时停止征询用户。ref 迁移须显式核对并更新本地锁，不能靠修改 JSON 后重载绕过。
4. 导入目录外维护记录、格式排除和锁文件。执行 [差异审计](../roam-fork-divergence/SKILL.md)、`direnv reload`、`pnpm verify`。汇报原始提交、实际同步范围及遗留差异；不要自行推送。
