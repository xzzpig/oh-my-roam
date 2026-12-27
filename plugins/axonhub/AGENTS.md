# AxonHub 插件维护约定

- `plugin.ts` 定义契约，`server.ts` 管理连接、授权和原子写入，`worker.ts` 分派推理并注册工具。保持连接隔离，根地址固定，密钥留在服务端。换密钥清空旧目录，新目录成功前暂停授权；同一密钥刷新失败则保留上次成功目录。
- `catalog.ts` 和 `models.ts` 仅接纳明确标为 `chat` 的模型。保持原始 ID，不用显示名构造请求，不按名字猜协议或思考等级，不根据 `tool_call` 筛选。覆盖不能发布目录外模型。
- 通过 `overrides.ts` 校验，复用 `compose.ts` 合成预览、导出和推理定义。按字段采用手动覆盖、有效远端值、宿主默认值的优先顺序。区分缺失、`false`、`0` 和思考等级 `null`；数组整体替换。保留合法 `compat`，不维护分协议键表或判断适用性。
- `transfer.ts` 在浏览器解析原文件，按原始 ID 匹配；不得执行命令或导入凭据、请求头、自定义地址。下架项恢复和在架模型编辑分开处理。
- `agent-tools.ts` 的 `config`、`configure` 要求当前持有连接且对它有 Admin 权限。保留独立的 `agentConfigure` 授权，不开放连接管理。`agent-overrides.ts` 的 `fill` 跳过显式覆盖和有效远端值，`patch` 才可覆盖或 `unset`。预览不写入；提交须核对连接凭据、配置版本和目录快照，过期整批拒绝。
- `test/` 下按模块运行对应测试。权限或并发变更覆盖 `provider`、`agent-tools` 和 `agent-overrides`；推理变更用本地模拟端点检查 `protocols` 实际请求和 `worker` 流式错误隔离，不用真实密钥或默认发起计费调用。
