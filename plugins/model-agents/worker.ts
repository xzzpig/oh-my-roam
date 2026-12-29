import { contribute, defineFacet, withTicks } from "@earendil-works/pi-roam/v1";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import {
  GenerationTask,
  hook,
  type GenerationHooks,
  type Message,
  type Harness,
} from "@earendil-works/pi-roam/v1/worker";
import {
  SessionHarness,
  thingHarness,
  type InterfaceHeld,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { modelAgentsPlugin } from "./plugin.ts";
import { RuleKind } from "./contract.ts";
import { renderer, type HeldRule } from "./rules.ts";

function append(messages: readonly Message[], text: string): Message[] {
  const first = messages[0];
  if (first?.role !== "system")
    return [{ role: "system", timestamp: 0, content: text }, ...messages];
  const base = modelAgentsPlugin.name;
  let key: string = base;
  for (
    let n = 1;
    messages.some(
      (m) =>
        m.role === "system" && m.sections && Object.hasOwn(m.sections, key),
    );
    n++
  )
    key = `${base}-${n}`;
  return [
    { ...first, sections: { ...first.sections, [key]: text } },
    ...messages.slice(1),
  ];
}
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
export function beforeRequest(
  harness: () => Pick<Harness, "getTask"> | undefined,
  connection: (id: string) => string | undefined,
  rules: () => HeldRule[],
): GenerationHooks["beforeRequest"] {
  const render = renderer();
  return async ({ messages }, api, ctx) => {
    // The phase's agent can already have changed since prepare committed this model.
    const task = await harness()?.getTask(api.taskId, ctx);
    if (
      !task ||
      task.kind !== GenerationTask.definition.name ||
      task.conversationId !== api.conversationId ||
      task.state.status !== "running"
    )
      return;
    const cp = task.state.checkpoint;
    if (!record(cp) || cp.phase !== "request" || !record(cp.model)) return;
    const { provider, modelId } = cp.model;
    if (
      typeof provider !== "string" ||
      !provider ||
      typeof modelId !== "string" ||
      !modelId
    )
      return;
    const name = connection(provider);
    if (name === undefined) return;
    const text = render(rules(), name, modelId);
    if (text) return { messages: append(messages, text) };
  };
}
export function providerName(
  providers: readonly InterfaceHeld<typeof ModelProvider>[],
  id: string,
) {
  const held = providers.find((p) => p.thing === id && p.granted.has("use"));
  if (!held) return;
  const name = held.ref.name.value;
  return name === "" ? held.ref.info.value.providerName : name;
}
export default defineFacet((host) => {
  contribute(host, modelAgentsPlugin.id("worker"), (self) => {
    const session = self.registry(SessionHarness);
    let providers: readonly InterfaceHeld<typeof ModelProvider>[] = [];
    thingHarness(self, ModelProvider, (things) => {
      providers = things;
      return {};
    });
    thingHarness(self, RuleKind, (things) => {
      if (!things.length) return {};
      const current = beforeRequest(
        () =>
          session.value?.closing === false ? session.value.durable : undefined,
        (id) => providerName(providers, id),
        () =>
          things.flatMap(({ thing, depth, ref }) => {
            const value = withTicks(ref, "read")?.rule.value;
            return value ? [{ ...value, id: thing, depth }] : [];
          }),
      );
      return { hooks: [hook(GenerationTask, { beforeRequest: current })] };
    });
  });
});
