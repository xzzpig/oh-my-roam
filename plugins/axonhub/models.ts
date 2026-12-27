import { checkValue } from "@earendil-works/pi-roam/v1";
import { MODEL_CHOICE_FIELDS } from "@earendil-works/pi-roam/v1/harness";
import { keys, type Settings } from "./plugin.ts";
export type Row = Settings["rows"][number];
export function validDisabledModels(ids: unknown): ids is string[] {
  return (
    Array.isArray(ids) &&
    new Set(ids).size === ids.length &&
    ids.every(
      (id) =>
        typeof id === "string" &&
        id.trim() &&
        checkValue(MODEL_CHOICE_FIELDS.model, id) === undefined,
    )
  );
}
function record(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : {};
}
function positive(v: unknown) {
  return typeof v === "number" && Number.isSafeInteger(v) && v > 0
    ? v
    : undefined;
}
function price(v: unknown) {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined;
}
function automatic(id: string, m: Record<string, unknown>): Row {
  const caps = record(m.capabilities),
    inputs = record(m.modalities).input,
    p = record(m.pricing);
  const costs = p.currency === "USD" && p.unit === "per_1m_tokens" ? p : {};
  const remote = {
    name: typeof m.name === "string" && m.name ? m.name : undefined,
    api: undefined,
    contextWindow: positive(m.context_length),
    maxTokens: positive(m.max_output_tokens),
    reasoning: typeof caps.reasoning === "boolean" ? caps.reasoning : undefined,
    image:
      Array.isArray(inputs) && inputs.length
        ? inputs.includes("image")
        : typeof caps.vision === "boolean"
          ? caps.vision
          : undefined,
    input: price(costs.input),
    output: price(costs.output),
    cacheRead: price(costs.cache_read),
    cacheWrite: price(costs.cache_write),
  };
  return {
    id,
    defaults: keys.filter((k) => remote[k] === undefined),
    overrides: {},
    automatic: {
      name: remote.name ?? id,
      api: "openai-completions",
      contextWindow: remote.contextWindow ?? 128000,
      maxTokens: remote.maxTokens ?? 16384,
      reasoning: remote.reasoning ?? false,
      image: remote.image ?? false,
      input: remote.input ?? 0,
      output: remote.output ?? 0,
      cacheRead: remote.cacheRead ?? 0,
      cacheWrite: remote.cacheWrite ?? 0,
    },
  };
}
export function parseCatalog(body: unknown) {
  const { data } = record(body);
  if (!Array.isArray(data)) throw Error("Invalid catalog structure");
  const rows = new Map<string, Row>();
  let valid = false;
  for (const item of data) {
    const m = record(item),
      id = m.id;
    if (typeof id !== "string" || !id.trim()) continue;
    valid = true;
    if (
      m.type === "chat" &&
      !rows.has(id) &&
      checkValue(MODEL_CHOICE_FIELDS.model, id) === undefined
    )
      rows.set(id, automatic(id, m));
  }
  if (data.length && !valid) throw Error("Missing catalog model ID");
  return rows;
}
export { definition, effective } from "./compose.ts";
