# Changelog

## [0.1.0]

- 首次以 `xzzpig.ask` 独立发布。可在会话和收件箱中跳题、添加整题和选项备注、补全工作区文件路径，复核后提交部分答案或请求先解释。
- 支持触控和独立键盘操作，无需 pi-vim。可在全局、项目和会话的原生 Agent 工具设置中管理提问和 Agent 自主管理权限。
- 适用于 Pi Roam 1.11.0 及兼容的 1.x 版本。插件默认关闭，不迁移原版在途问卷；切换前请完成待答请求并停用 `sudoish.ask`。

## 上游 sudoish.ask 0.1.0 原始记录

- The agent asks with `questions__ask`: pick one, pick several, yes or no, or a written answer, one question after
  another, its recommendation marked, and the answers its call's result.
- Works with pi-vim's keys for requests.
