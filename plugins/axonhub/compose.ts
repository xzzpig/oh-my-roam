import { ConfigIssue } from "./messages.ts";
import {
  checkValue,
  ModelCostSchema,
  type JsonValue,
} from "@earendil-works/pi-roam/v1";
import { compatBranches, record, rates, type Override } from "./overrides.ts";
import type { Row } from "./models.ts";
import type { Values } from "./plugin.ts";
const paths = {
  "openai-completions": "/v1",
  "openai-responses": "/v1",
  "anthropic-messages": "/anthropic",
  "google-generative-ai": "/v1beta",
};
// Only these objects merge; arrays and opaque extension values are atomic.
const branches = new Set([
  "",
  "cost",
  "thinkingLevelMap",
  "inputLimits",
  "inputLimits.images",
  "inputLimits.images.resize",
  "compat",
  ...compatBranches,
  "promptCache",
  "samplingParams",
  "samplingParamsByThinkingLevel",
]);
export function mergedBranch(path: string) {
  return (
    branches.has(path) || /^samplingParamsByThinkingLevel\.[^.]+$/.test(path)
  );
}
function combine(
  a: JsonValue | undefined,
  b: JsonValue,
  path: string,
): JsonValue {
  if (!record(b) || !mergedBranch(path)) return b;
  const out: Record<string, JsonValue> = record(a) ? { ...a } : {};
  for (const [k, v] of Object.entries(b)) {
    const child = path ? path + "." + k : k;
    const value = combine(out[k], v, child);
    if (mergedBranch(child) && record(value) && !Object.keys(value).length)
      delete out[k];
    else out[k] = value;
  }
  return out;
}
export function merge(base: Override, patch: Override) {
  return combine(base, patch, "") as Override;
}
export function sparse(o: Override) {
  return merge({}, o);
}
export function basic(o: Override): Partial<Values> {
  const view: Partial<Values> = {};
  for (const key of [
    "name",
    "api",
    "contextWindow",
    "maxTokens",
    "reasoning",
  ] as const)
    if (o[key] !== undefined) Object.assign(view, { [key]: o[key] });
  if (o.input) view.image = o.input.includes("image");
  for (const k of rates) if (o.cost?.[k] !== undefined) view[k] = o.cost[k];
  return view;
}
export function effective(row: Row): Values {
  return { ...row.automatic, ...basic(row.overrides) };
}
export function definition(root: string, row: Row) {
  row = { ...row, overrides: sparse(row.overrides) };
  const { image, input, output, cacheRead, cacheWrite, ...base } =
    effective(row);
  const cost = { input, output, cacheRead, cacheWrite, ...row.overrides.cost };
  const issue = checkValue(ModelCostSchema, cost);
  if (issue)
    throw new ConfigIssue("badConfig", "/cost" + String(issue).split(":")[0]);
  const modalities: ("text" | "image")[] = image ? ["text", "image"] : ["text"];
  return {
    ...row.overrides,
    ...base,
    input: row.overrides.input ?? modalities,
    cost,
    id: row.id,
    provider: "xzzpig.axonhub",
    baseUrl: root + paths[base.api],
  };
}
export function preview(root: string, row: Row) {
  const model = definition(root, row);
  const sources: Record<
    string,
    "overridden" | "derived" | "default" | "remote" | "sdk"
  > = {};
  function visit(
    obj: Record<string, unknown>,
    override: Override | Record<string, unknown>,
    prefix = "",
  ) {
    for (const [key, value] of Object.entries(obj)) {
      const path = prefix + key,
        patch: unknown = (override as Record<string, unknown>)[key];
      if (record(value)) visit(value, record(patch) ? patch : {}, path + ".");
      else
        sources[path] =
          patch !== undefined
            ? "overridden"
            : ["baseUrl", "provider"].includes(key)
              ? "derived"
              : row.defaults.includes(
                    path === "input" ? "image" : path.replace(/^cost\./, ""),
                  )
                ? "default"
                : "remote";
    }
  }
  visit(model, row.overrides);
  for (const name of [
    "compat",
    "inputLimits",
    "promptCache",
    "thinkingLevelMap",
    "samplingParams",
    "samplingParamsByThinkingLevel",
  ])
    if (!Object.hasOwn(model, name)) sources[name] = "sdk";
  return { model, sources };
}

export function changeBasic(
  o: Override,
  key: keyof Values,
  value?: Values[keyof Values],
): Override {
  const next = { ...o };
  if (key === "image") {
    if (value === undefined) delete next.input;
    else next.input = value ? ["text", "image"] : ["text"];
  } else if (
    key === "input" ||
    key === "output" ||
    key === "cacheRead" ||
    key === "cacheWrite"
  ) {
    const cost = { ...o.cost };
    if (value === undefined) delete cost[key];
    else
      cost[key] =
        typeof value === "string" && !value.trim() ? Number.NaN : Number(value);
    if (Object.keys(cost).length) next.cost = cost;
    else delete next.cost;
  } else if (value === undefined) delete next[key];
  else Object.assign(next, { [key]: value });
  return next;
}
