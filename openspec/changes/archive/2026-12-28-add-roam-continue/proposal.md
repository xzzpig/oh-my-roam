# Proposal

## Why

主会话在模型最终失败或用户停止后，用户只能另发一句话要求继续。这改变了模型输入，也打断了操作流程。

## What Changes

- 新增 Roam 插件，在 Durable 最终 model_error（含必要压缩失败）或 Roam Stop（含其他 Agent 发起）中断且证据有效的主会话发送键旁按需显示 Continue，点击后使用 Durable 原生继续能力。
- 入口随当前中断状态跨设备更新，不提交草稿、不构造提示，保留原生排队行为。
- 不自动恢复，不处理子任务或正常结束后的主动续跑。

## Capabilities

### New Capabilities

- `session-continuation`: 主会话中断的识别、恢复入口与无新增提示的继续行为。

### Modified Capabilities

## Impact

新增 `plugins/continue/`，更新根 `README.md` 索引和工作区锁文件；依赖 Roam 公开的 Web、Worker 会话与 Durable 接口，不修改宿主或现有模型提供商。
