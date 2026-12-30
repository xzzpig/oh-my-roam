import { searchWithExa } from "pi-web-access/exa.ts";
import { searchWithOpenAI } from "pi-web-access/openai-search.ts";
import { searchWithBrave } from "pi-web-access/brave.ts";
import { searchWithDuckDuckGo } from "pi-web-access/duckduckgo.ts";
import { searchWithTavily } from "pi-web-access/tavily.ts";
import { searchWithSearXNG } from "pi-web-access/searxng.ts";
import { searchWithOllama } from "pi-web-access/ollama.ts";
import { searchWithFirecrawl } from "pi-web-access/firecrawl.ts";
import { searchWithKagi } from "pi-web-access/kagi.ts";
import { searchWithJina } from "pi-web-access/jina-search.ts";
import { searchWithPerplexity } from "pi-web-access/perplexity.ts";
import { withProvider } from "./provider-host.mjs";
const providers = {
  exa: searchWithExa,
  openai: searchWithOpenAI,
  brave: searchWithBrave,
  duckduckgo: searchWithDuckDuckGo,
  tavily: searchWithTavily,
  searxng: searchWithSearXNG,
  ollama: searchWithOllama,
  firecrawl: searchWithFirecrawl,
  kagi: searchWithKagi,
  jina: searchWithJina,
  perplexity: searchWithPerplexity,
};
export function assertSearchProviderSelectionAllowed(selection) {
  const names = Array.isArray(selection) ? selection : [selection];
  if (
    !names.length ||
    names.length > 2 ||
    names.some(
      (name) => typeof name !== "string" || !Object.hasOwn(providers, name),
    )
  )
    throw new Error("Unsupported Web Access provider");
}
export function parseProviderArgument(value) {
  if (value !== undefined) assertSearchProviderSelectionAllowed(value);
  return value;
}
export { parseProviderArgument as normalizeSearchProviderSelection };
export function validateSearchModelOverride(_provider, model) {
  if (model !== undefined) throw new Error("Model overrides unavailable");
}
async function prepare(instance, query, opts) {
  const settings = opts.extensionContext.roam;
  const { provider, apiKey: key, endpoint, auth, exa } = instance;
  const apiKey = auth?.apiKey ?? key;
  const context = {
    roam: { authorize: async () => auth, exa, apiKey, deny: settings.deny },
  };
  const options = {
    numResults: opts.numResults,
    recencyFilter: opts.recencyFilter,
    domainFilter: opts.domainFilter,
    signal: opts.signal,
    includeContent: false,
    extensionContext: context,
  };
  return async () => {
    try {
      await settings?.check?.();
      const secrets = new Set([apiKey]);
      const result = await withProvider(
        {
          provider,
          apiKey,
          endpoint,
          check: settings.check,
          verifyHeld: settings.verifyHeld,
          deny: settings.deny,
          responsesUrl: auth?.responsesUrl,
          secrets,
        },
        () => providers[provider](query, options, context),
      );

      const clean = (value) => {
        if (typeof value !== "string") return "";
        if (
          Array.from(secrets).some(
            (secret) =>
              secret &&
              (value.includes(secret) ||
                value.includes(encodeURIComponent(secret))),
          )
        ) {
          if (auth) settings.deny("authorization");
          throw new Error("Credential echo");
        }
        return value;
      };
      // Filter before caching or planning page fetches, not just before rendering.
      const results = result.results.map((row) => ({
        url: clean(row.url),
        title: clean(row.title),
        snippet: clean(row.snippet),
        ...(row.snippetSource === "generated"
          ? { snippetSource: "generated" }
          : {}),
      }));
      return { answer: clean(result.answer), results, provider };
    } catch {
      opts.signal?.throwIfAborted();
      throw new Error("Web Access: provider search failed.");
    }
  };
}
export async function search(query, options) {
  const selection = options.provider;
  assertSearchProviderSelectionAllowed(selection);
  const names = Array.isArray(selection) ? selection : [selection];
  const instances = options.extensionContext?.roam?.instances;
  if (
    !instances?.length ||
    names.length !== instances.length ||
    names.some((name, i) => instances[i].provider !== name)
  )
    throw new Error("Missing authorized search instance");
  const ready = await Promise.all(
    instances.map((instance) => prepare(instance, query, options)),
  );
  const responses = await Promise.all(ready.map((send) => send()));
  if (responses.length === 1) return responses[0];
  return {
    answer: responses.map((r) => r.answer).join("\n"),
    results: responses.flatMap((r) => r.results),
    provider: responses[0].provider,
    providerResponses: responses,
  };
}
