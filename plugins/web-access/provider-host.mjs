// Build-only bindings for the pinned CLI modules. No file, command, proxy or
// environment-backed configuration is exposed to the core.
import { AsyncLocalStorage } from "node:async_hooks";
import { Agent } from "undici";
const requests = new AsyncLocalStorage();
export function withProvider(state, run) {
  return requests.run(state, run);
}
export const existsSync = () => false;
function unavailable() {
  throw new Error("Unavailable in Web Access");
}
export {
  unavailable as readFileSync,
  unavailable as statSync,
  unavailable as writeFileSync,
  unavailable as mkdirSync,
  unavailable as renameSync,
};
export const getWebSearchConfigPath = () => "";
export const getWebSearchConfigDir = () => "";
export const isRecord = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);
export const resolveProviderApiUrl = (_provider, url) => url;
export const resolveApiBaseUrl = ({ defaultValue }) => defaultValue;
export const isLoopbackHostname = () => false;
export const BROWSER_USER_AGENT = "Mozilla/5.0 (compatible; Web Access)";
export const hasScopedProxyDecision = () => false;
export const isProxyBypassedUrl = () => true;
export const getActiveProxy = () => undefined;
export const loadConfiguredProxy = () => null;
export const normalizeProxyUrl = unavailable;
export function runWithProxy(proxy, run) {
  if (proxy !== undefined) unavailable();
  return run();
}
export const activityMonitor = {
  logStart() {},
  logComplete() {},
  logError() {},
  updateRateLimit() {},
};
export const resolveCredential = () => requests.getStore()?.apiKey ?? null;
export const hasCredentialSource = () => !!resolveCredential();
export const redactCredential = () => "Provider request failed";
export const searxngRoot = () => requests.getStore()?.endpoint;
const destinations = {
  exa: ["https://mcp.exa.ai/mcp", "https://api.exa.ai/search"],
  brave: ["https://api.search.brave.com/res/v1/web/search"],
  tavily: ["https://api.tavily.com/search"],
  duckduckgo: ["https://html.duckduckgo.com/html/"],
  ollama: ["https://ollama.com/api/web_search"],
  perplexity: ["https://api.perplexity.ai/search"],
  firecrawl: ["https://api.firecrawl.dev/v2/search"],
  kagi: ["https://kagi.com/api/v1/search"],
};
const direct = new Agent();
export async function providerFetch(input, init) {
  const { provider, endpoint, check, verifyHeld, deny, responsesUrl, secrets } =
    requests.getStore();
  const url = new URL(input);
  const target = url.origin + url.pathname;
  const allowed =
    provider === "openai"
      ? url.href === responsesUrl
      : provider === "searxng"
        ? !!endpoint && target === endpoint + "/search"
        : provider === "jina"
          ? url.origin === "https://s.jina.ai" && /^\/[^/]+$/.test(url.pathname)
          : destinations[provider]?.includes(target);
  if (
    !allowed ||
    url.username ||
    url.password ||
    !["http:", "https:"].includes(url.protocol)
  )
    unavailable();
  // Providers may queue or retry after the initial authorization.
  await check?.();
  init?.signal?.throwIfAborted();
  // Observe the actual headers after the upstream Codex account binding.
  // Unknown custom fields are private unless known to be protocol metadata.
  if (provider === "openai") {
    for (const [name, value] of new Headers(init.headers)) {
      if (name === "authorization") secrets.add(value.slice(7));
      if (
        !/^(originator|x-client-version|user-agent|content-type|content-language|content-encoding|accept|accept-language|accept-encoding|accept-charset|cache-control|pragma|openai-beta|openai-version|x-api-version|x-stainless-(lang|os|arch|runtime|package-version|runtime-version))$/i.test(
          name,
        )
      )
        secrets.add(value);
    }
  }
  verifyHeld?.();
  const response = await globalThis.fetch(url, {
    ...init,
    dispatcher: direct,
    redirect: "error",
    credentials: "omit",
  });
  if (
    response.status === 401 ||
    response.status === 403 ||
    (provider === "openai" &&
      [400, 404, 405, 422, 501].includes(response.status))
  ) {
    void response.body?.cancel().catch(() => {});
    deny(
      response.status === 401 || response.status === 403
        ? "authorization"
        : "unsupported",
    );
  }
  return response;
}
export { providerFetch as fetchWithCredentialRedirects };

// HTTP 200 can still carry a terminal Responses error. Classify it before
// upstream turns provider failures into retryable, redacted search errors.
export async function parseResponses(response) {
  const { deny } = requests.getStore();
  const fail = (event) => {
    // An outer code and a string error often coexist. Inspect all envelopes
    // before looking at prose, without passing provider details to the caller.
    const parts = [
      event,
      event.error,
      event.response,
      event.response?.error,
    ].filter(Boolean);
    const codes = parts
      .flatMap((part) => [part.code, part.type, part.status, part.status_code])
      .filter((value) => value != null)
      .map((value) =>
        typeof value === "string" || typeof value === "number"
          ? String(value).toLowerCase()
          : "unknown",
      );
    if (
      codes.some((code) =>
        /^(401|403|unauthorized|forbidden|unauthenticated)$|(?:^|_)(?:auth(?:entication|orization)?|api_key|permissions?|access_denied|credentials?|invalid_token|token_expired|expired_token)(?:_|$)/.test(
          code,
        ),
      )
    )
      deny("authorization");
    // Only positively identified operational errors permit another provider
    // to see the query. An unknown terminal error may be a refusal in any language.
    const reasons = codes.filter(
      (code) => !["error", "response.failed", "failed"].includes(code),
    );
    if (
      reasons.length &&
      reasons.every((code) =>
        [
          "server_error",
          "rate_limit_error",
          "rate_limit_exceeded",
          "service_unavailable",
          "overloaded_error",
          "timeout",
          "request_timeout",
          "429",
          "500",
          "502",
          "503",
          "504",
        ].includes(code),
      )
    )
      throw new Error("Responses service failed");
    deny("unsupported");
  };
  function decode(data) {
    try {
      const item = JSON.parse(data);
      if (item && typeof item === "object" && !Array.isArray(item)) return item;
    } catch {
      /* Never expose raw provider errors. */
    }
    deny("unsupported");
  }
  const text = (await response.text()).trim();
  let payload;
  const items = [];
  if (text.startsWith("{")) payload = decode(text);
  else
    for (const line of text.split("\n")) {
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (!data || data === "[DONE]") continue;
      const event = decode(data);
      if (
        event.type === "error" ||
        event.type === "response.failed" ||
        event.error ||
        event.response?.error
      )
        fail(event);
      if (
        event.type === "response.incomplete" ||
        event.type === "response.web_search_call.failed"
      )
        deny("unsupported");
      if (event.type === "response.output_item.done" && event.item)
        items.push(event.item);
      if (event.type === "response.completed" || event.type === "response.done")
        payload = event.response;
    }
  if (payload?.error || payload?.type === "error") fail(payload);
  if (
    !payload ||
    (payload.status !== undefined && payload.status !== "completed")
  )
    deny("unsupported");
  const output =
    Array.isArray(payload.output) && payload.output.length
      ? payload.output
      : items;
  const searches = output.filter((item) => item?.type === "web_search_call");
  const webSearchCallSeen =
    searches.length > 0 &&
    searches.every(
      (item) =>
        item.status === "completed" ||
        (item.status === undefined && item.action?.type === "search"),
    );
  return { payload: { output }, webSearchCallSeen };
}
