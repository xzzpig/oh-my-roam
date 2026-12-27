import { continuePlugin } from "./plugin.ts";
export const en = {
  title: "Continue",
  description:
    "Continue an interrupted main conversation without adding a prompt.",
  resume: "Continue",
  failed: "Could not continue. Check the conversation and try again.",
};
export const zh = {
  title: "继续对话",
  description: "从主会话中断处继续，不追加提示词。",
  resume: "继续",
  failed: "未能继续，请检查当前会话后重试。",
};
export const messages = continuePlugin.messages({ en, "zh-Hans": zh });
