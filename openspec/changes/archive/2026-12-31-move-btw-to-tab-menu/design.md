# Design

## Context

`plugins/btw/web.tsx` 目前关闭标签栏菜单，`open.tsx` 的发送区按钮兼做编辑器登记。Roam 1.11.0 的 `coding/area-moves.ts` 在「＋」添加视图时不传话题，`tabs: "each"` 下通常得到空路径。现有 `side-chat-pane.tsx` 恰把空路径当作显式新建，只有 `resume` 触发恢复。只打开菜单会绕过历史，直接删除输入框组件则会使自动追加失效。

## Goals / Non-Goals

**Goals:** 将普通打开、显式新建、历史选取分清；将界面入口与编辑器连接分开；只本地化面向用户的名称。

**Non-Goals:** 不替换宿主组件，不修改宿主源码或私有草稿存储，不直接向主 Agent 发送结果。不改变只读权限、模型、摘要、Answer Foot 协议、发布身份或数据格式。

## Decisions

### 1. 普通入口使用空路径，显式新建使用独立路径

`plugins/btw/web.tsx` 将现有 `sidePart` 设为 `opens: "menu"`，保留 `tabs: "each"` 和命令注册。使用宿主桌面添加视图菜单和手机标签栏菜单，不接入输入框附件，也不依赖普通 Coding 界面没有的嵌入式标题栏。

`plugins/btw/contract.web.ts` 和 `side-chat-pane.tsx` 统一路径语义：空路径和旧 `resume` 路径均表示恢复，`new` 表示起始页，具体会话键仍直达话题。命令面板和「＋」均以无参数打开。解析与格式化覆盖这些路径，不让 `new` 落入会话键检查。`answer-foot.tsx` 的引用、`details-section.tsx` 的新建及面板「历史 · 新话题」均显式传 `new`；历史列表仍传具体键。沿用起始输入框的引用登记与普通模式切换，避免将引用写入独立话题。

恢复页等 `SideChats` 就绪后才按 `history.ts` 的来源键与可用列表决定目标，失效时回退到同来源最近可用话题，否则进入 `new`。仅做一次目标导航，恢复页不先渲染第二份聊天或编辑器。沿用先切换再清理临时标签的机制，分别识别空路径、旧 `resume` 和 `new`，不能把新建页当作恢复页清理。目标已有标签时复用；只有从起始页成功进入具体话题才关闭对应起始标签。保留显式选择记忆和关闭后自动显露邻居不改写记忆的规则。

### 2. `below` 仅登记当前来源的编辑器

`web.tsx` 不再贡献 `controls`，改为 `composerPart` 的 `below`。`open.tsx` 保留 `InsideBTW` 和有效会话、来源检查，移除按钮与打开逻辑；在 `Composer.Root` 内用 `Composer.useActions()` 及布局效果调用 `composers.ts` 的 `registerEditor`，按实例撤销，渲染 `null`。旁聊起始页与主聊可以具有相同 `where`，因此不能仅比较键而去掉 `InsideBTW`。

锁定宿主 `transcript/composer-buttons.tsx` 只折叠非 `below` 槽位，`composer.module.css` 会隐藏内容全空的下方行。留在 `controls` 或 `footer` 即使返回空也可能挤掉手机按钮；不靠注入 CSS 或模拟输入解决。保留 `delivery.tsx` 和 `composers.ts` 发起时捕获来源、末尾追加与失败即时复制的现有逻辑。手机隐藏但仍挂载的输入框不等于未挂载，以唯一可写实例为准。

### 3. 中文名称与内容分离

只改现有简体中文翻译，不新增 `zh-Hant` 词条或修改宿主回退链，繁体界面仍显示英文 BTW。在 `plugins/btw/messages.ts` 的 `zh-Hans` 文案及 `web.tsx` 的 `PluginTexts` 简体条目中使用「旁聊」，让 `new-command.ts`、标签默认名、起始标记、历史、删除提示、输入占位与回答操作共用本地化文案。检查 `README.md`、`plugins/{btw,answer-foot}/{README.md,CHANGELOG.md}` 的中文称呼和入口说明。不全局替换字符串：保留英文名、技术路径、斜杠命令示例、已有话题标题及 `format.ts` 生成的角色标签；不改历史归档。

## Risks / Trade-offs

- 空路径含义变化 → 老的空标签重开时按普通入口恢复；历史键和 `draftKey` 不变，原有新话题草稿仍可从显式新建进入。验证恢复、引用和重开不会留下多余标签。
- 宿主布局差异 → 用真实桌面、手机视图检查菜单、其他按钮折叠及空行，分别验证有编辑器与没有编辑器时的带回，不把模拟组件渲染当作宿主布局证明。
- 派生代码漂移 → 对照 `subtrees/btw.json` 的原始提交逐项核对本次变更，更新同步注意事项和差异记录，不批量接受无关差异。

## Migration Plan

插件更新后使用标签栏菜单或既有命令面板，不迁移数据。回退时恢复同一批前端、文案和差异记录；旧版不认识 `new` 路径时关闭该标签并从旧入口重新打开，话题与草稿键不变。
