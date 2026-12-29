import { modelAgentsPlugin } from "./plugin.ts";
export const en = {
  title: "Model Agents",
  description: "Append instructions for the active connection and model.",
  read: "Read instructions",
  edit: "Edit instructions",
  pattern: "Connection / model pattern",
  enabled: "Enabled",
  priority: "Priority",
  text: "Instructions",
  example:
    "Examples: axonhub/gpt-*, */org/model, */*. Case insensitive. * matches any sequence, ? one character.",
  invalid:
    "Enter a connection and model separated by /, and a finite priority.",
  save: "Save",
  saved: "Saved",
  failed: "Could not save instructions.",
};
export const zh: typeof en = {
  title: "模型指令",
  description: "按当前连接和模型追加指令。",
  read: "查看指令",
  edit: "编辑指令",
  pattern: "连接名 / 模型匹配表达式",
  enabled: "启用",
  priority: "优先级",
  text: "指令内容",
  example:
    "例如 axonhub/gpt-*、*/org/model、*/*。忽略大小写；* 匹配任意长度，? 匹配单个字符。",
  invalid: "请用 / 分隔非空的连接名和模型，并输入有限数值优先级。",
  save: "保存",
  saved: "已保存",
  failed: "无法保存指令。",
};
export const messages = modelAgentsPlugin.messages({ en, "zh-Hans": zh });
