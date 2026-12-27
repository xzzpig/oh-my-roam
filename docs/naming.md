# 包名、插件 ID 与版本

先选目录短名，再推导技术标识。短名以小写英文字母开头，只用小写字母、数字和单个连字符分隔的非空片段，例如 `session-manager`。不加 scope 或重复的 `pi-roam-` 前缀。

| 用途               | 规则                                            | 示例                                                        |
| ------------------ | ----------------------------------------------- | ----------------------------------------------------------- |
| 插件目录           | `plugins/<name>`                                | `plugins/session-manager`                                   |
| npm 包             | `@xzzpig/pi-roam-<name>`                        | `@xzzpig/pi-roam-session-manager`                           |
| Roam ID            | `xzzpig.<name>`                                 | `xzzpig.session-manager`                                    |
| 展示名             | 简明自然语言，英文推荐 Title Case               | `Session Manager`                                           |
| maker 变量         | 推荐 camelCase 加 `Plugin`                      | `sessionManagerPlugin`                                      |
| 共享库             | `packages/<name>`，`@xzzpig/pi-roam-lib-<name>` | `packages/ui`，`@xzzpig/pi-roam-lib-ui`                     |
| fork 记录与 remote | `subtrees/<name>.json`，`upstream-<name>`       | `subtrees/session-manager.json`，`upstream-session-manager` |

根包 `oh-my-roam` 保持私有。共享库当前要求 `private: true`，确需发布时再调整。npm 名称在工作区内唯一，例如插件 `lib-ui` 会与共享库 `ui` 冲突。不同 fork 也不能共用记录短名。不要使用 `pi`、`earendil`、`mcp` 作为自定义 ID 的首段，Roam ID 最长 128 个字符。

## 自研插件

每个插件都要有 `package.json` 和 `plugin.json`，示例如下。各包独立使用 SemVer，自研插件首版从 `0.1.0` 开始，不跟随宿主版本。每次更新同时改两个清单，版本字符串必须完全一致，包括预发布标识和构建元数据。建议描述也保持一致。若填写 `repository.directory`，它必须指向仓库内的实际目录。

```json
{
  "name": "@xzzpig/pi-roam-session-manager",
  "version": "0.1.0",
  "type": "module",
  "description": "Manage Pi Roam sessions."
}
```

```json
{
  "name": "xzzpig.session-manager",
  "version": "0.1.0",
  "title": "Session Manager",
  "description": "Manage Pi Roam sessions.",
  "default": "off"
}
```

**按插件启用后的实际行为选择默认状态**，在 `plugin.json` 中显式填写 `default`。上面的 `off` 只是示例。自研和上游派生插件都按此判断：

- `"on"`：启用后只是提供可选能力，由用户主动配置或调用。例如，模型提供商插件只注册连接入口，用户添加连接后才访问外部服务。
- `"off"`：启用本身就会改变现有工作流、替换其他能力、启动后台任务或产生费用时，优先让用户主动开启。

在插件 README 中说明默认状态及启用后的影响。仓库检查和发布检查只校验 `on` / `off` 取值，不按插件名称推断。

至少提供一个顶层 facet，见[开发指南](../CONTRIBUTING.md#添加插件)。若有 `plugin.ts`，用一个顶层变量直接调用 `plugin()`，参数为与 `plugin.json.name` 一致的字符串字面值。不要从 npm 包名或展示名动态计算 ID。

```ts
import { plugin } from "@earendil-works/pi-roam/v1";

export const sessionManagerPlugin = plugin("xzzpig.session-manager");
```

## Fork 身份

npm 包名一律按本地短名推导。保留上游来源、许可证和署名，在 [subtree 记录](../subtrees/AGENTS.md) 的 `version` 保存上游版本，独立维护本地版本。每个插件 fork 必须显式填写 `identity`，共享库不填。

```json
{
  "identity": {
    "upstreamPluginName": "acme.sessions",
    "pluginName": "xzzpig.session-manager",
    "strategy": "independent"
  }
}
```

- `independent`（默认选择）：新 ID 按自研规则生成，且不同于原 ID。检查 `requires`、资源名、导出的契约以及持久化数据是否需要迁移。
- `replacement`（明确替代上游时）：把上述 `strategy` 改为 `replacement`，`pluginName`、本地清单及 maker 都使用 `acme.sessions`。不要同时启用原版；保留 ID 不代表数据结构兼容。

`pnpm check:plugins` 检查本地命名、版本、默认启用状态、入口和身份一致性。`pnpm check:upstreams` 校验记录；`pnpm audit:fork-divergence` 从原始提交（含可选 `upstreamPath`）读取 `plugin.json` 核实上游名称。完整检查运行 `pnpm verify`，含官方离线检查。缺少上游提交时按[同步手册](upstream.md)获取基线。
