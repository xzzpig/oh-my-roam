import { extractAccountId } from "./upstream.mjs";
import type { Static } from "@earendil-works/pi-roam/v1";
import type { grant } from "./probe.ts";
export type Instance = Static<typeof grant> & { stillHeld?: () => boolean };
export type Choice = NonNullable<Instance["model"]>;
export type Connection = (id: string, signal: AbortSignal) => Promise<Instance>;
export type AccountSource = (
  choice: Choice,
  signal: AbortSignal,
) => Promise<ModelAuth>;
export type ModelAuth = ReturnType<typeof modelAuth> & {
  verifyDefinition?: () => Promise<void>;
  watchSelection?: () => Promise<() => Promise<void>>;
  stillHeld?: () => boolean;
};
export type Prepared = Instance & { auth?: ModelAuth };
export class AccessError extends Error {}
export const unsupported =
  "Unsupported Responses model or authorization. Choose a directly authorized web_search model. 请改选可直接授权并支持联网搜索的 Responses 模型。";
function reject(): never {
  throw new AccessError(unsupported);
}
function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
// Check before the whole route can dispatch. Headers silently trim edge
// whitespace; allowing that would also defeat raw credential echo checks.
export function validKey(value: unknown): value is string {
  return typeof value === "string" && /^[!-~]+$/.test(value);
}
export function modelAuth(
  choice: Choice,
  definition: unknown,
  auth: {
    apiKey?: string;
    baseUrl?: string;
    headers?: Record<string, string | null>;
  },
) {
  if (
    !record(definition) ||
    definition.id !== choice.model ||
    (auth.apiKey !== undefined && !validKey(auth.apiKey))
  )
    return reject();
  const codex = definition.api === "openai-codex-responses";
  if (!codex && definition.api !== "openai-responses") return reject();
  const base = auth.baseUrl ?? definition.baseUrl;
  if (typeof base !== "string" || !URL.canParse(base)) return reject();
  const url = new URL(base);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    /[?#]/.test(base)
  )
    return reject();
  let path = url.pathname.replace(/\/+$/, "");
  if (codex && !path.endsWith("/codex") && !path.endsWith("/codex/responses"))
    path += "/codex";
  if (!path.endsWith("/responses")) path += "/responses";
  url.pathname = path;
  // One case-insensitive merge: defaults, model definition, then request auth.
  const headers = new Headers({
    "content-type": "application/json",
    "openai-beta": "responses=experimental",
  });
  if (auth.apiKey) headers.set("authorization", `Bearer ${auth.apiKey}`);
  if (codex) headers.set("originator", "pi");
  let explicitBearer = false;
  let accountSpecified = false;
  for (const source of [definition.headers, auth.headers]) {
    if (source === undefined) continue;
    if (!record(source)) return reject();
    for (const [name, value] of Object.entries(source)) {
      if (
        /^(host|connection|transfer-encoding|content-length|proxy.*|forwarded|x-forwarded-.*|x-original-url|x-rewrite-url|upgrade|te|trailer)$/i.test(
          name,
        )
      )
        return reject();
      if (!/^[a-z0-9!#$%&'*+.^_`|~-]+$/i.test(name)) return reject();
      if (
        value !== null &&
        (typeof value !== "string" ||
          /[^ -~]/.test(value) ||
          value.trim() !== value)
      )
        return reject();
      if (source === auth.headers && name.toLowerCase() === "authorization")
        explicitBearer = value !== null;
      if (name.toLowerCase() === "chatgpt-account-id") accountSpecified = true;
      if (value === null) headers.delete(name);
      else if (typeof value === "string") headers.set(name, value);
      else return reject();
    }
  }
  const authorization = headers.get("authorization");
  if (authorization !== null && !/^Bearer [!-~]+$/i.test(authorization))
    return reject();
  // Only RequestAuth may provide credentials. A catalog header alone is not a grant.
  const apiKey =
    auth.apiKey ?? (explicitBearer ? authorization?.slice(7) : undefined);
  if (!validKey(apiKey)) return reject();
  if (codex && authorization && !accountSpecified) {
    const account = extractAccountId(authorization.slice(7));
    if (account !== undefined) {
      if (!validKey(account)) return reject();
      headers.set("chatgpt-account-id", account);
    }
  }
  return {
    provider: codex ? "openai-codex" : "openai",
    apiKey,
    model: choice.model,
    headers: Object.fromEntries(headers),
    useCodexEndpoint: codex,
    useProviderBaseUrl: true,
    responsesUrl: url.href,
  };
}
