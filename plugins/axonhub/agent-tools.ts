import {
  agentTool,
  forbidden,
  obj,
  str,
  withTicks,
} from "@earendil-works/pi-roam/v1";
import {
  answered,
  defineTool,
  type HeldThing,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { fieldNames } from "./overrides.ts";
import { AgentResult, AxonHub, queryFields, updateFields } from "./plugin.ts";

// 每个 session worker 一份。旧工具也必须读取最新 holding 和实时授权。
export function agentPart() {
  type Held = Pick<HeldThing<typeof AxonHub>, "thing" | "granted" | "ref">;
  let current: readonly Held[] = [];
  function access(id: string) {
    const held = current.find((h) => h.thing === id);
    const ref =
      held?.granted.has("agentConfigure") &&
      held.ref.state.value.kind === "live"
        ? withTicks(held.ref, "agentConfigure")
        : undefined;
    if (!ref)
      throw forbidden("Hold this AxonHub connection with Admin access.");
    return ref;
  }
  const provider = str({ min: 1 });
  const source =
    "Use the AxonHub connection ID from pi__providers__model_provider__models as provider. Requires Admin access on that connection.";
  const tools = [
    defineTool({
      name: agentTool(AxonHub.name, "config"),
      description:
        source +
        " List all catalog chat models including disabled ones and their enabled status or pass the original model ID as model to inspect enabled status, defaults, overrides, effective values and sources. The automatic summary uses image (boolean) and input (price); use effective for Pi field shapes. Returns revision and snapshot.",
      parameters: obj({ provider, ...queryFields }),
      structuredOutputSchema: AgentResult,
      replay: "safe",
      execute: async ({ provider, ...args }, _api, ctx) =>
        answered(await access(provider).agentConfig(args, ctx)),
    }),
    defineTool({
      name: agentTool(AxonHub.name, "configure"),
      description:
        source +
        " Use revision and snapshot from config. Saves shared model availability and overrides immediately for new sessions unless preview:true. Each change takes the original model ID as model. Use enabled (boolean) to change availability in either mode, alone or alongside a partial Pi override in set. Omit enabled to leave it unchanged; /enabled in reports is not an override path. Default fill preserves existing overrides and remote values including 0 and false. " +
        `Use the field shapes in effective, not the automatic summary. Writable set keys: ${fieldNames.join(", ")}. ` +
        'Example set for image input and USD per million input tokens: {"input":["text","image"],"cost":{"input":2}}. ' +
        'Use mode: "patch" to replace fields or remove overrides with unset, an array of JSON Pointers such as ["/maxTokens"] (~ escapes as ~0 and / as ~1). Replace arrays as a whole. A null thinking level disables it; it does not remove the override. ' +
        "See result.reports for changes and skip reasons ({} means absent). Stale batches fail atomically. Query again and review before retrying.",
      parameters: obj({ provider, ...updateFields }),
      structuredOutputSchema: AgentResult,
      execute: async ({ provider, ...args }, _api, ctx) =>
        answered(await access(provider).agentUpdate(args, ctx)),
    }),
  ];
  return (things: readonly Held[]) => {
    current = things;
    if (!things.some((h) => h.granted.has("agentConfigure"))) return {};
    return {
      description:
        "Manage model availability and overrides for held AxonHub connections (Admin).",
      tools,
    };
  };
}
