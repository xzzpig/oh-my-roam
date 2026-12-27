import { agentPart } from "./agent-tools.ts";
import {
  defineFacet,
  type Provider,
  type Api,
  type Model,
} from "@earendil-works/pi-roam/v1";
import {
  lazyStream,
  type AssistantMessageEvent,
  openAICompletionsApi,
  openAIResponsesApi,
  anthropicMessagesApi,
  googleGenerativeAIApi,
} from "@earendil-works/pi-roam/v1/worker";
import { thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
import { AxonHub, protocols } from "./plugin.ts";

const apis = {
  "openai-completions": openAICompletionsApi(),
  "openai-responses": openAIResponsesApi(),
  "anthropic-messages": anthropicMessagesApi(),
  "google-generative-ai": googleGenerativeAIApi(),
};

// SDK 会在终止时改写早先发出的 partial。仅隔离消息外层，内容仍逐片传递。
async function* clean(
  start: () => AsyncIterable<AssistantMessageEvent>,
): AsyncGenerator<AssistantMessageEvent> {
  try {
    for await (const event of start()) {
      if (event.type === "error") {
        const { role, model, provider, api, usage, timestamp } = event.error;
        yield {
          type: "error",
          reason: event.reason,
          error: {
            role,
            model,
            provider,
            api,
            usage,
            timestamp,
            stopReason: event.reason,
            content: [],
            errorMessage:
              event.reason === "aborted"
                ? "Request cancelled"
                : "AxonHub request failed",
          },
        };
        return;
      }
      if ("partial" in event) {
        const partial = { ...event.partial };
        delete partial.rawStopReason;
        delete partial.errorMessage;
        yield { ...event, partial };
      } else yield event;
    }
  } catch {
    throw Error("AxonHub request failed");
  }
}
export function guarded(
  model: Model<Api>,
  start: () => AsyncIterable<AssistantMessageEvent>,
  signal?: AbortSignal,
) {
  return lazyStream(model, async () => clean(start), undefined, signal);
}
export const provider: Provider = {
  id: "xzzpig.axonhub",
  name: "AxonHub",
  chatApis: protocols,
  auth: { apiKey: { name: "API Key", resolve: async () => undefined } },
  getModels: () => [],
  stream: (model, context, options) =>
    guarded(
      model,
      () =>
        apis[model.api as keyof typeof apis].stream(model, context, options),
      options?.signal,
    ),
  streamSimple: (model, context, options) =>
    guarded(
      model,
      () =>
        apis[model.api as keyof typeof apis].streamSimple(
          model,
          context,
          options,
        ),
      options?.signal,
    ),
};
export default defineFacet((_host, self) => {
  thingHarness(self, AxonHub, agentPart());
  self.contribute(ModelProviderCode, [
    { kind: AxonHub.name, load: async () => provider },
  ]);
});
