import {
  contribute,
  defineFacet,
  type Context,
  type SessionId,
} from "@earendil-works/pi-roam/v1";
import {
  INPUT_ENTRY,
  conversationKey,
  type ConversationKey,
} from "@earendil-works/pi-roam/v1/harness";
import {
  ModelProvider,
  type ModelId,
  type ProviderId,
} from "@earendil-works/pi-roam/v1/providers";
import {
  ROOT_CONVERSATION_ID,
  type HookApi,
  type Cursor,
  chord,
  GenerationTask,
  hook,
  WorkerRuntime,
} from "@earendil-works/pi-roam/v1/worker";
import { thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { protocols } from "./policy.ts";
import { Mode, fastMode } from "./plugin.ts";

export type RequestKey = {
  session: SessionId;
  conversation: ConversationKey;
  provider: string;
  model: string;
  api: string;
};
// Chat 的多段内容和工具定义与 Anthropic 不通用；普通文本块两者共有。
const chatParts = new Set([
  "text",
  "image_url",
  "input_audio",
  "file",
  "refusal",
]);
// Chat 的 auto/none 是字符串；Anthropic 把它们及 any/tool 包在对象中。
function chatToolChoice(choice: unknown) {
  if (choice == null || typeof choice === "string") return true;
  return (
    typeof choice === "object" &&
    "type" in choice &&
    (choice.type === "function" ||
      choice.type === "custom" ||
      choice.type === "allowed_tools")
  );
}
// 这里只排除和已知协议冲突的报文，不从形状推断协议。
function compatible(
  payload: unknown,
  id: string,
  protocol: string,
): payload is Record<string, unknown> {
  if (
    !protocols.includes(protocol) ||
    !payload ||
    typeof payload !== "object" ||
    !("model" in payload) ||
    payload.model !== id ||
    !("stream" in payload) ||
    payload.stream !== true
  )
    return false;
  if (protocol !== "openai-completions")
    return (
      "input" in payload &&
      (Array.isArray(payload.input) ||
        (protocol === "openai-responses" &&
          typeof payload.input === "string")) &&
      !("messages" in payload)
    );
  if (
    !("messages" in payload) ||
    !Array.isArray(payload.messages) ||
    "input" in payload ||
    "system" in payload ||
    ("tool_choice" in payload && !chatToolChoice(payload.tool_choice)) ||
    "anthropic_version" in payload ||
    "anthropic_beta" in payload ||
    "betas" in payload ||
    "fallbacks" in payload ||
    "output_config" in payload ||
    "stop_sequences" in payload ||
    ("thinking" in payload &&
      payload.thinking &&
      typeof payload.thinking === "object" &&
      ("budget_tokens" in payload.thinking ||
        "block_binding" in payload.thinking ||
        ("type" in payload.thinking && payload.thinking.type === "adaptive")))
  )
    return false;
  if (
    "tools" in payload &&
    (!Array.isArray(payload.tools) ||
      payload.tools.some(
        (tool) =>
          !tool ||
          typeof tool !== "object" ||
          "input_schema" in tool ||
          !["function", "custom"].includes(tool.type),
      ))
  )
    return false;
  return payload.messages.every(
    (message) =>
      !Array.isArray(message?.content) ||
      message.content.every(
        (part: { type?: string }) =>
          typeof part?.type === "string" && chatParts.has(part.type),
      ),
  );
}

async function permitted(
  { provider, model, api, ...target }: RequestKey,
  context: Context,
) {
  return chord(async (ctx) => {
    const mode = await ctx.get(Mode, {
      ...target,
      provider: provider as ProviderId,
      model: model as ModelId,
    });
    return mode.check({ api }, ctx);
  }, context);
}
// 新建页交接时主对话可能比首次推理先显示。只依赖已提交的记录，不猜测交接时长。
async function firstRequest(api: HookApi, ctx: Context) {
  if (api.conversationId !== ROOT_CONVERSATION_ID) return false;
  let cursor: Cursor | undefined;
  let inputs = 0;
  do {
    const page = await api.entries({ order: "ascending" }, 8, cursor, ctx);
    ctx.abortSignal?.throwIfAborted();
    for (const entry of page.items) {
      // Durable 在重试前写入同一生成任务的失败记录，不能据此结束首发保护。
      if (entry.kind === "pi.assistant") {
        const message = entry.model?.[0];
        if (
          entry.byTaskId !== api.taskId ||
          (message?.role === "assistant" &&
            message.stopReason !== "error" &&
            message.stopReason !== "aborted")
        )
          return false;
      }
      if (
        (entry.kind === INPUT_ENTRY || entry.kind === "pi.user") &&
        ++inputs > 1
      )
        return false;
    }
    cursor = page.next;
  } while (cursor);
  return true;
}
export function fastHook(
  session: SessionId,
  allowed: (key: RequestKey, ctx: Context) => Promise<boolean>,
) {
  return hook(GenerationTask, {
    async beforeProviderRequest({ model, payload }, api, ctx) {
      const { provider, id, api: protocol } = model;
      const current = () => api.models.getModel(provider, id)?.api === protocol;
      if (!provider || !id || !current() || !compatible(payload, id, protocol))
        return;
      const key = {
        session,
        conversation: conversationKey(api.conversationId),
        provider,
        model: id,
        api: protocol,
      };
      const enabled = await allowed(key, ctx).catch(() => false);
      ctx.abortSignal?.throwIfAborted();
      if (!enabled) return;
      const first = await firstRequest(api, ctx).catch(() => true);
      ctx.abortSignal?.throwIfAborted();
      if (!first && current())
        return { payload: { ...payload, service_tier: "priority" } };
      return undefined;
    },
  });
}
export default defineFacet((host) => {
  contribute(host, fastMode.id("worker"), (self) => {
    const { session } = self.registry(WorkerRuntime).value;
    thingHarness(self, ModelProvider, (connections) => ({
      hooks: [
        fastHook(
          session,
          async (key, ctx) =>
            connections.some(
              (c) => c.thing === key.provider && c.granted.has("use"),
            ) && permitted(key, ctx),
        ),
      ],
    }));
  });
});
