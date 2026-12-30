# oh-my-roam

这里收录我为 Pi Roam 开发的扩展、配套工具和使用指南。目前可以用 AxonHub 接入聊天模型，也可以用仓库自带的本地工作区试用和调试插件。

## 插件

| 插件                                           | 可以做什么                                                                                                                                           |
| ---------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| [AxonHub](plugins/axonhub/README.md)           | 自动发现可用模型，自定义模型参数，从 Pi 导入已有配置，或让 Agent 帮你补齐缺失设置。                                                                  |
| [Ask](plugins/ask/README.md)                   | 在会话或收件箱中回答结构化问卷，添加备注并请求解释。                                                                                                 |
| [BTW](plugins/btw/README.md)                   | 不打断主任务，打开只读侧聊，将回答、整段问答或摘要带回主聊草稿。                                                                                     |
| [Answer Foot](plugins/answer-foot/README.md)   | 在回答下整合多个插件的快捷按钮，保留原生操作。默认关闭。                                                                                             |
| [Continue](plugins/continue/README.md)         | 主会话中断后点击继续，无需额外发送一条消息。                                                                                                         |
| [Fast Mode](plugins/fast-mode/README.md)       | 默认启用。管理员配置模型规则后，可在对话中手动开启优先推理，可能额外计费。                                                                           |
| [Model Agents](plugins/model-agents/README.md) | 默认关闭。启用后按连接名和模型自动追加系统指令。                                                                                                     |
| [Public URL](plugins/public-url/README.md)     | 通过环境变量为 Roam 授权一个 HTTPS 域名。                                                                                                            |
| [Web Access](plugins/web-access/README.md)     | 默认关闭。手动创建并授权搜索服务实例，支持独立选用兼容 Responses 联网搜索的模型。会话 Worker 直连公网网页或 PDF，无需机器 Work；部署需限制内网出口。 |

## 开始使用

**部署 Pi Roam？** 请选择 [Kubernetes 与 Helm](docs/kubernetes.md) 或 [Docker](docs/docker.md)。

**已经能在 Roam 的插件页看到 AxonHub？** 它默认启用。直接打开模型提供商设置，添加 AxonHub，填写实例根地址和 API Key。详见[连接与使用指南](plugins/axonhub/README.md)。不再使用时可在插件页关闭。

**想从源码试用？** 按[本地运行指南](docs/development.md)安装依赖并启动独立的 Roam 1.11.0 实例。在终端输出的链接中打开插件页，按上面的步骤操作。这个实例与日常使用的 Roam 分开，不会把插件装进你的默认实例。

目前验证的是本地工作区加载方式，尚未验证从 Git 源直接安装本仓库。

## 参与开发

想添加插件、改进工具或修正文档？从[贡献指南](CONTRIBUTING.md)开始。
