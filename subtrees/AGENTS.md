# 上游记录

每个 fork 对应一个 `<name>.json`，从 [模板](template.json.example) 复制后替换占位值。示例不是有效记录。字段约束见 [Schema](../schemas/subtree-metadata.schema.json)，操作见[上游手册](../docs/upstream.md)。

- 文件名、name、`upstream-<name>`、`plugins/<name>` 或 `packages/<name>` 必须一致；不同目录共用一套唯一名称。
- 插件 fork 必须填写 `identity`，库必须删除它。按[命名规范](../docs/naming.md)选择 independent 或 replacement；upstreamPluginName 取原始提交的 plugin.json.name，pluginName 取本地 ID。记录的 version 是上游版本，不代替本地两个清单的版本。
- source 是已有或预期的 Git URL（本地测试可用绝对路径），ref 是同步目标，upstreamCommit 是原始提交，lastSyncedAt 为带时区时间。子目录导入填写 upstreamPath，整仓则省略。
- reapplyOnSync 记录必须保留的补丁，doNotReintroduce 记录不得恢复的行为，knownDebt 逐文件声明审核过的状态和理由。每次二开都要复核三者。
- `pnpm check:upstreams` 只读；`direnv reload` 会补齐缺失的 remote 和本地 ref 锁，不负责同步源码。不要通过删除本地锁绕过冲突。
