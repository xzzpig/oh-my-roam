import { type Context, invalid } from "@earendil-works/pi-roam/v1";
import {
  conversationId,
  type ConversationKey,
  type ModelChoice,
} from "@earendil-works/pi-roam/v1/harness";
import {
  AgentDoc,
  configure,
  defineTask,
  getSupportedThinkingLevels,
  type Harness,
  type Tx,
} from "@earendil-works/pi-roam/v1/worker";
import type { Configuration } from "./contract.ts";
import { SideChatsDoc } from "./fork.ts";
import { sideChatPlugin } from "./plugin.ts";

export async function requireChat(tx: Tx, key: ConversationKey) {
  const chat = (await tx.doc(SideChatsDoc)).chats.find(
    (c) => c.conversation === key && !c.deleted,
  );
  if (!chat) throw invalid("args", "Expected an active BTW conversation");
  return conversationId(key);
}
// The public catalog can include providers the session runtime hasn't loaded.
export const Probe = defineTask<
  ModelChoice | "preview" | null,
  { phase: "probe" },
  Configuration | null
>({
  name: sideChatPlugin.id("models"),
  version: 1,
  initial: () => ({ phase: "probe" }),
  phases: {
    probe: async (task, runtime, ctx) => {
      const preview = task.input === "preview";
      const choice = task.input === "preview" ? null : task.input;
      await runtime.commit(async (tx) => {
        const id = runtime.conversationId;
        const active = (await tx.doc(SideChatsDoc)).chats.some(
          (c) => !c.deleted && conversationId(c.conversation) === id,
        );
        const available = runtime.models
          .getModels()
          .filter((m) => runtime.models.getModel(m.provider, m.id))
          .map((m) => ({
            provider: m.provider,
            model: m.id,
            levels: getSupportedThinkingLevels(m),
          }));
        if (
          (!active && !preview) ||
          (choice &&
            !available.some(
              (m) =>
                m.provider === choice.provider &&
                m.model === choice.model &&
                m.levels.includes(choice.thinking),
            ))
        )
          return {
            status: "terminal",
            outcome: { status: "completed", result: null },
          };
        if (choice)
          await configure(tx, id, {
            model: { provider: choice.provider, modelId: choice.model },
            thinkingLevel: choice.thinking,
          });
        const { model, thinkingLevel } = await tx.doc(AgentDoc, id);
        const result: Configuration = { available };
        if (model)
          result.current = {
            provider: model.provider as ModelChoice["provider"],
            model: model.modelId as ModelChoice["model"],
            thinking: thinkingLevel ?? "off",
          };
        return { status: "terminal", outcome: { status: "completed", result } };
      }, ctx);
    },
  },
  abort: (_, runtime, ctx) =>
    runtime.commit(
      () => ({ status: "terminal", outcome: { status: "aborted" } }),
      ctx,
    ),
});
export async function settingsFor(
  durable: Harness,
  key: ConversationKey,
  choice: ModelChoice | "preview" | undefined,
  ctx: Context,
) {
  const task = await durable.commit(
    async (tx) =>
      tx.createTask(Probe, choice ?? null, {
        conversationId:
          choice === "preview"
            ? conversationId(key)
            : await requireChat(tx, key),
        ownership: { kind: "conversation" },
        abandonOnRestart: true,
        background: true,
      }),
    ctx,
  );
  const { outcome } = (await durable.waitForTask(task, ctx)).state;
  if (outcome.status !== "completed" || !outcome.result)
    throw invalid("args", "Unavailable BTW model or conversation");
  return outcome.result;
}
