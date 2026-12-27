# session-continuation Specification

## Purpose

让用户在 Roam 主会话因模型类最终失败或 Roam Stop 而中断时，能从当前上下文继续工作，无须另发提示，也不影响尚未发送的草稿。

## Requirements

### Requirement: 按中断原因显示入口

插件 MUST 仅在可写主会话因Durable 最终 model_error 或 Roam Stop 而停下时在发送键旁提供 Continue，不自动恢复。

#### Scenario: 模型失败

- **WHEN** 模型不可重试、自动重试耗尽或必要压缩失败（包括压缩任务重启超限）导致整轮以 model_error 结束
- **THEN** 显示 Continue，等待用户点击

#### Scenario: 正规停止

- **WHEN** 用户或其他 Agent 经 Roam Stop 停止正在运行的主会话
- **THEN** 停止完成前不显示 Continue，因该次停止结束后显示，未点击不恢复

#### Scenario: 非目标状态

- **WHEN** 发生无对应 Stop 记录的普通 abort，或会话运行中、自动重试中、正常结束、缺少模型、被重置，或仅单次工具失败，或当前对象是子任务
- **THEN** 插件不提供继续入口

### Requirement: 入口跟随当前中断

插件 MUST 以主会话的当前中断为准，不允许历史入口启动新一轮。

#### Scenario: 重新访问

- **WHEN** 刷新页面、切换模型或换设备打开仍在同一中断状态的主会话
- **THEN** 仍可点击 Continue

#### Scenario: 其他端已推进

- **WHEN** 任一端已经继续或启动新一轮，即使新一轮再次中断
- **THEN** 原入口失效，延迟到达的旧点击不能恢复新一轮；各端同步后只按当前状态显示

#### Scenario: 保留了过期的失败记录

- **WHEN** 中断后空闲重置，或排队输入在失败的同一提交启动后继运行并正常回答，即使原失败记录仍在
- **THEN** 当前页与重新进入的页面均不显示原入口，旧点击被拒绝

#### Scenario: 中断证据不足

- **WHEN** 旧会话或特殊运行缺少必要记录，无法确认中断仍然有效
- **THEN** 隐藏 Continue 并拒绝旧点击

### Requirement: 无新增提示地继续

用户点击有效入口时，插件 MUST 通过 Durable 原生 Continue 继续同一主会话，保留原生队列行为。

#### Scenario: 输入框有草稿

- **WHEN** 用户保留未发送草稿并点击 Continue
- **THEN** 同一会话开始继续，插件不新增用户消息、不注入隐藏提示，也不发送或清空草稿

#### Scenario: 保留的排队消息

- **WHEN** 失败前已有 Durable 保留的排队消息，用户点击 Continue
- **THEN** 这些消息按原生语义参与恢复，插件不拦截、重发或清除它们
