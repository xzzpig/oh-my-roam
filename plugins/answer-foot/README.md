# Answer Foot

Answer Foot 让多个插件在回答下方共用一个操作栏。它保留原生的复制、引用和时间显示，将其他插件提供的快捷按钮排在引用按钮之后。

Answer Foot 默认关闭。启用后，它会替换 Roam 的 `AnswerFoot` 组件。若其他插件也替换该组件，Roam 只会采用其中一个替换；如果采用的是其他插件的实现，通过 Answer Foot 注册的按钮就不会显示。

## 安装

需要 Pi Roam 1.11.0 或兼容的 1.x 版本。运行以下命令安装：

```sh
pi-roam plugin install npm:@xzzpig/pi-roam-answer-foot@0.1.1
```

安装后在 Roam 插件页启用 Answer Foot。只有接入该协议的插件提供操作时，才会出现新按钮。

## 注册按钮（协议 v1）

将本包的 `contract.web.ts` 复制到接入插件中（保留协议名和版本，无需运行时导入本包）。在接入方 web facet 中调用：

```tsx
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { answerAction } from "./contract.web.ts";

export default defineFacet((_host, self) => {
  answerAction(self, {
    id: "demo.a",
    order: 10,
    component: ({ answer }) =>
      answer.markdown ? (
        <button
          type="button"
          onClick={() => navigator.clipboard.writeText(answer.markdown)}
        >
          Copy Markdown
        </button>
      ) : null,
  });
});
```

使用带插件命名空间的唯一 ID。按钮按 `order` 升序，同值按 ID 字典序排列；重复 ID 仅保留宿主插件顺序中的首项。组件接收原生 `AnswerFootProps`，可返回 `null`。停用接入插件会撤销贡献。没有启用 Answer Foot 时，注册不产生可见按钮，核心功能应保留独立入口。
