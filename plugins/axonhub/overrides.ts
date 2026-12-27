import { ConfigIssue } from "./messages.ts";
import {
  arr,
  bool,
  checkValue,
  int,
  map,
  ModelCostSchema,
  ModelInputLimitsSchema,
  ModelPromptCacheSchema,
  obj,
  oneOf,
  ProviderCompatSchema,
  str,
  ThinkingLevelMapSchema,
  num,
  unknown,
  unsafe,
  type Static,
} from "@earendil-works/pi-roam/v1";
import { THINKING_LEVELS } from "@earendil-works/pi-roam/v1/harness";
export const protocols = [
  "openai-completions",
  "openai-responses",
  "anthropic-messages",
  "google-generative-ai",
] as const;
export const levels = THINKING_LEVELS;
export const rates = ["input", "output", "cacheRead", "cacheWrite"] as const;
const params = map(num());
const positive = int({ min: 1 });
const partialCost = unsafe<Partial<Static<typeof ModelCostSchema>>>({
  ...ModelCostSchema,
  required: [],
});
const fields = {
  name: str({ min: 1 }),
  api: oneOf(...protocols),
  reasoning: bool(),
  input: arr(oneOf("text", "image")),
  contextWindow: positive,
  maxTokens: positive,
  cost: partialCost,
  thinkingLevelMap: ThinkingLevelMapSchema,
  inputLimits: ModelInputLimitsSchema,
  promptCache: ModelPromptCacheSchema,
  compat: ProviderCompatSchema,
  samplingParams: params,
  samplingParamsByThinkingLevel: map(params),
};
export const compatBranches = new Set([
  "compat.openRouterRouting",
  "compat.vercelGatewayRouting",
  "compat.chatTemplateKwargs",
  "compat.chatTemplateArgs",
]);
export const fieldNames = Object.keys(fields);
const full = obj(fields);
const schema = unsafe<Partial<Static<typeof full>>>({ ...full, required: [] });
export type Override = Static<typeof schema>;
// Chord 的方法参数必须闭合，开放 SDK 对象通过字典传输，在写入前执行完整校验。
export const Changes = unsafe<Override>(map(unknown()));
export function record(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}
const sensitiveKeys = new Set([
  "proto",
  "prototype",
  "constructor",
  "authorization",
  "apikey",
  "authheader",
  "auth",
  "token",
  "accesstoken",
  "privatekey",
  "authkey",
  "accesskey",
  "secretkey",
  "signingkey",
  "authtoken",
  "apitoken",
  "refreshtoken",
  "servicetoken",
  "bearertoken",
  "sessiontoken",
  "idtoken",
  "oauthtoken",
  "identitytoken",
  "jwttoken",
  "logintoken",
  "secrettoken",
  "securitytoken",
  "privatetoken",
  "personaltoken",
  "csrftoken",
  "clienttoken",
  "passwordtoken",
  "clientsecret",
  "customheaders",
  "secret",
  "password",
  "credential",
  "credentials",
  "cookie",
  "baseurl",
  "url",
  "endpoint",
  "headers",
  "extraheaders",
  "command",
  "oauth",
]);
function safeTree(v: unknown, path = "") {
  if (typeof v === "number" && !Number.isFinite(v))
    throw new ConfigIssue("finite", path);
  if (typeof v !== "object" || !v) return;
  for (const [key, item] of Object.entries(v)) {
    const k = key.replaceAll(/[-_]/g, "").toLowerCase();
    if (
      sensitiveKeys.has(k) ||
      (typeof item === "string" && /^Bearer\s+\S+/i.test(item))
    )
      throw new ConfigIssue("sensitive", path + "/" + key);
    safeTree(item, path + "/" + key);
  }
}
const sampling = new Set([
  "temperature",
  "top_p",
  "top_k",
  "min_p",
  "seed",
  "frequency_penalty",
  "presence_penalty",
  "repetition_penalty",
  "topP",
  "topK",
  "minP",
  "frequencyPenalty",
  "presencePenalty",
  "repetitionPenalty",
  "typical_p",
  "top_a",
]);
function checkParams(p: Record<string, unknown>, path: string) {
  for (const [k, v] of Object.entries(p))
    if (!sampling.has(k) || typeof v !== "number")
      throw new ConfigIssue("sample", `${path}/${k}`);
}
export function validate(value: unknown): asserts value is Override {
  safeTree(value);
  if (!record(value)) throw new ConfigIssue("object");
  for (const k of Object.keys(value))
    if (!fieldNames.includes(k)) throw new ConfigIssue("unknown", "/" + k);
  const issue = checkValue(schema, value);
  if (issue) throw new ConfigIssue("badConfig", String(issue).split(":")[0]);
  const o = value as Override;
  // 宿主的这些对象允许额外属性；整表写入与 Agent 使用相同的路径检查。
  function checkKeys(object: unknown, path: string[]) {
    if (!record(object)) return;
    for (const [key, item] of Object.entries(object)) {
      const parts = [...path, key];
      checkSchemaPath(parts);
      checkKeys(item, parts);
    }
  }
  checkKeys(o.inputLimits, ["inputLimits"]);
  checkKeys(o.promptCache, ["promptCache"]);
  for (const key of Object.keys(o.thinkingLevelMap ?? {}))
    if (!levels.some((level) => level === key))
      throw new ConfigIssue("badLevel", `/thinkingLevelMap/${key}`);
  for (const key of Object.keys(o.cost ?? {}))
    if (![...rates, "tiers"].includes(key))
      throw new ConfigIssue("badRate", `/cost/${key}`);
  if (
    o.input &&
    (!o.input.includes("text") || new Set(o.input).size !== o.input.length)
  )
    throw new ConfigIssue("modalities", "/input");
  if (o.samplingParams) checkParams(o.samplingParams, "/samplingParams");
  for (const [k, p] of Object.entries(o.samplingParamsByThinkingLevel ?? {})) {
    const path = "/samplingParamsByThinkingLevel/" + k;
    if (!levels.some((x) => x === k)) throw new ConfigIssue("badLevel", path);
    checkParams(p, path);
  }
  for (const [key, seconds] of Object.entries(o.promptCache ?? {}))
    if (!Number.isInteger(seconds))
      throw new ConfigIssue("seconds", "/promptCache/" + key);
  const cost = o.cost ?? {};
  for (const [i, entry] of [cost, ...(cost.tiers ?? [])].entries())
    for (const [k, x] of Object.entries(entry)) {
      if (
        i &&
        ![
          "inputTokensAbove",
          "input",
          "output",
          "cacheRead",
          "cacheWrite",
        ].includes(k)
      )
        throw new ConfigIssue("unknown", `/cost/tiers/${i - 1}/${k}`);
      if (typeof x === "number" && x < 0)
        throw new ConfigIssue(
          "negative",
          `/cost/${i ? `tiers/${i - 1}/` : ""}${k}`,
        );
    }
}

// V8 对截断输入和非法字面量不一定给出 position。只返回位置，不转发可能包含原文的异常。
export function syntaxIssue(text: string, error: SyntaxError) {
  const offset = error.message.match(
    /(?:in JSON |JSON )at position (\d+)/,
  )?.[1];
  let index = offset === undefined ? text.length : Number(offset);
  if (offset === undefined) {
    const token =
      /\s+|[{}\[\],:]|true|false|null|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|"(?:[^"\\\x00-\x1f]|\\(?:["\\/bfnrt]|u[\da-fA-F]{4}))*"/y;
    while (token.lastIndex < text.length) {
      const start = token.lastIndex;
      if (!token.test(text)) {
        index = start;
        break;
      }
    }
  }
  const lines = text.slice(0, index).split("\n");
  return new ConfigIssue("badConfig", "", [
    lines.length,
    lines.at(-1)!.length + 1,
  ]);
}

// SDK 校验允许部分对象带额外字段；Agent 写入和删除必须使用同一套路径。
export function checkOverridePath(parts: string[]) {
  safeTree(parts.reduceRight<object>((value, key) => ({ [key]: value }), {}));
  checkSchemaPath(parts);
}
function checkSchemaPath(parts: string[]) {
  let node: unknown = schema;
  for (const [index, key] of parts.entries()) {
    if (!key || !record(node))
      throw new ConfigIssue("unknown", "/" + parts.join("/"));
    const parent = parts.slice(0, index).join(".");
    if (
      parent === "samplingParams" ||
      parent.startsWith("samplingParamsByThinkingLevel.")
    ) {
      if (!sampling.has(key)) throw Error("Unknown sampling parameter");
    }
    if (
      parent === "thinkingLevelMap" ||
      parent === "samplingParamsByThinkingLevel"
    ) {
      if (!levels.some((l) => l === key)) throw Error("Unknown level");
    }
    if (parent === "cost" && ![...rates, "tiers"].includes(key))
      throw Error("Unknown rate");
    if (record(node.properties) && Object.hasOwn(node.properties, key))
      node = node.properties[key];
    else if (record(node.patternProperties))
      node = Object.values(node.patternProperties)[0];
    // SDK 的路由对象未声明 additionalProperties，但允许扩展；只开放逐键合并的这一层。
    else if (
      node.additionalProperties === true ||
      (index === 2 &&
        compatBranches.has(parent) &&
        node.additionalProperties === undefined)
    )
      node = undefined;
    else throw new ConfigIssue("unknown", "/" + parts.join("/"));
  }
}
