# AxonHub 更新记录

## [0.1.0]

- 在 Roam 中连接 AxonHub，自动发现聊天模型，支持 OpenAI Chat Completions、OpenAI Responses、Anthropic Messages 和 Gemini 原生协议。
- 逐模型设置思考等级、输入限制、价格和协议参数，预览最终配置；支持导入 Pi 配置、备份和恢复覆盖。
- 按连接逐个启用或禁用模型，禁用时保留参数。恢复含禁用列表的备份会整体替换该列表，空列表会取消全部禁用。
- 持有连接且具备 Admin 权限的 Agent 可查询、预览和批量修改模型覆盖和启用状态。
- 设置界面和用户提示跟随 Roam 的英语或简体中文设置。
