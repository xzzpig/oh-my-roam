# Model Agents

按当前对话的连接名和模型 ID 追加系统指令。默认关闭。

## 安装

需要 Pi Roam 1.11.0 或兼容的 1.x 版本。npm 版本发布后，运行：

```sh
pi-roam plugin install npm:@xzzpig/pi-roam-model-agents@0.1.0
```

## 使用

在插件页启用后，在全局、项目或会话的「设置 → 条目」新建「模型指令」，填写名称、匹配表达式、优先级和 Markdown 正文，打开启用开关并保存。编辑已有条目后点击保存。

| 匹配 / Pattern          | 优先级 / Priority | 正文示例 / Example                        |
| ----------------------- | ----------------- | ----------------------------------------- |
| `*/*`                   | 100               | 先核实需求。 / Verify requirements first. |
| `*/gpt-*`               | 200               | 优先小改动。 / Prefer small changes.      |
| `AxonHub/gpt-6.3-astra` | 300               | 完成后运行测试。 / Run tests when done.   |

按第一个 `/` 分隔，模型 ID 可以含 `/`，连接名含 `/` 时不能精确指定。两侧全串匹配，不区分大小写，`*` 表示任意长度，`?` 表示单个字符。连接名为空时使用提供商显示名，同名连接都会匹配，改名后下一次生成按新名称匹配。

所有命中项按全局、父项目、子项目、会话叠加，层内按优先级升序（默认 100），再按条目 ID。可在下级禁用单条继承指令或恢复继承。关闭插件可停止全部追加。正文会原样发给命中的模型，请勿填写秘密。仅作用于正常生成（含工具续轮与独立子对话），不写入历史，不主动处理压缩或标题请求。

## English

After publication, use the install command above with Pi Roam 1.11.0 or a compatible 1.x release. Model Agents is off by default. Enable the plugin, then add a Model Agents item under Settings → Things at global, project or session scope. Give it a name, enable it, enter a pattern, priority and Markdown instructions, and save. See the examples above.

The first slash separates the connection name from the actual model ID. IDs can contain slashes; connection names containing slashes cannot be specified exactly. Both sides match the entire string ignoring case. `*` matches any sequence and `?` one character. Unnamed connections use the provider display name. Identically named connections match together; renaming takes effect on the next generation.

All matches apply from global through parent and child projects to session, then by ascending priority (default 100) and item ID within each scope. Disable or restore an inherited item locally, or turn off the plugin to stop all additions. Instructions are sent verbatim to matching models; do not include secrets. Only normal generation, including tool continuations and independent sub-conversations, receives them. They are not written to history or separately added to compaction or title requests.
