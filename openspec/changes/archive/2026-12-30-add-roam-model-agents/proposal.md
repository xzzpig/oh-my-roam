# Proposal

## Why

同一代理下的不同模型需要不同指令，项目和会话也有局部要求。把这些内容重复写入 AGENTS.md，无法让并行对话或换模后的请求只获得适用指令。

## What Changes

- 新增 Model Agents（模型指令）原生插件，默认关闭，由用户启用。用可继承的独立条目管理内联 Markdown，提供中英文设置界面。
- 按连接名和实际模型 ID 不区分大小写匹配单条通配表达式，按作用域、优先级和条目标识叠加全部命中规则。
- 通过正常生成的请求钩子向当次副本追加可信配置原文，不写入历史。切换模型后以完整 HTTP 请求验证旧指令消失。
- 优先使用原版 Roam 的公开任务检查点识别实际模型。同模型同配置保持文本稳定，换模不要求保留缓存。

## Capabilities

### New Capabilities

- `roam-model-agents`: 管理继承的模型指令，按对话实际模型在请求级隔离应用。

### Modified Capabilities

## Impact

新增 `plugins/model-agents/` 及工作区依赖锁定、测试和双语说明。使用公开 Roam SDK，不改变 AxonHub 的模型定义或 Fast Mode 的连接级规则。更新根 README 索引，本地验证未发布源码包，不加入发布准入表。宿主扩展的实现与发布不属于本变更。
