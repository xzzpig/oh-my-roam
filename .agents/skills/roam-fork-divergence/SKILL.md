---
name: roam-fork-divergence
description: 改动上游派生代码、复核二开补丁或排查 audit:fork-divergence 失败时使用。
---

# 控制二开差异

1. 读取 `subtrees/<name>.json`，按 [操作手册](../../../docs/upstream.md) 确保精确上游提交在本地。改动前运行 `pnpm audit:fork-divergence`，区分既有问题与本次差异。
2. 将本地逻辑和测试放入独立文件，仅在上游代码留下必要的调用点。不要批量重排 import、换行、缩进或改动许可证。更新同步时必须保留和禁止恢复的事项。
3. 再次审计。对照原始提交中的路径逐项审阅新增、修改、删除和权限变化。能撤销的噪声应撤销；确需保留时才将输出的 path、state 和具体 reason 写入 knownDebt。禁止自动照单接受。删除过期条目。
4. 执行受影响包的测试和 `pnpm verify`。审计看工作树而非仅暂存区，提交前另行核对 `git diff --cached`。
