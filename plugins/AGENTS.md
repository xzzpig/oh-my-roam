# Roam 插件维护约定

开始前阅读[插件开发技能](../.agents/skills/roam-plugin-maintainer/SKILL.md)，按[命名与身份规范](../docs/naming.md)核对包、清单与来源。

- 一个目录一个插件。自研 ID 默认 `xzzpig.<短名>`，仅显式 replacement 可保留上游 ID。版本与清单一致，按插件启用后的实际行为显式选择 `default`，见[命名与身份规范](../docs/naming.md)。在插件目录顶层按需提供 `server`、`worker`、`web` facet，不注册 Pi coding-agent 扩展。
- 只使用 `@earendil-works/pi-roam/v1` 公开接口及其公开子路径。在插件包中声明自己的依赖和检查脚本。Roam 作为 peer 和开发依赖，React、Elanor 等宿主提供的库不要打入运行时依赖。更新依赖后核对根锁文件。
- 使用宿主的身份、持有关系和权限契约。服务端校验写入和授权，不以界面隐藏代替权限检查。不要向页面、工具返回值、错误或日志暴露凭据。
- 优先复用 Roam 设置行、面板和 Elanor 控件；局部布局用 CSS Module 和语义主题变量，不依赖宿主私有样式或硬编码主题颜色。界面改动验证明暗主题、窄屏和键盘操作。
- 涉及用户文案时，参照[插件多语言规范](../CONTRIBUTING.md#插件多语言)。
- 用户操作写入插件 README；运行时 Agent 所需信息写入工具描述和参数契约，不能假定它会读取本文件。
- 先跑受影响包的类型检查和测试，再按[会话联调指南](../docs/development.md#pi-会话内联调roam_dev)用 `roam_dev` 的 `plugins` 核对目标插件状态，实际试用变更涉及的功能。离线检查通过或插件已发现不等于已启用。最后按[根目录约定](../AGENTS.md#工作与交付)完成全量验证。
