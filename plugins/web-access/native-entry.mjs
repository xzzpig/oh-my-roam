export { extractAccountId } from "pi-web-access/openai-search.ts";
import { fetchRemoteUrl } from "pi-web-access/ssrf-protection.ts";
import { readPage } from "./safe-fetch.ts";
import pLimit from "p-limit";

const queue = pLimit(3);
function fetchPages(urls, signal, check) {
  return Promise.all(
    urls.map((url) =>
      queue(async () => {
        await check?.();
        return readPage(fetchRemoteUrl, url, signal, check);
      }),
    ),
  );
}
import {
  createWebToolCore,
  DEFAULT_TOOL_NAMES,
  getMaxInlineContentChars,
  isToolEnabled,
  loadConfig,
  markToolError,
  resolveFetchModeConfig,
} from "pi-web-access/web-tool-core.ts";
import { getRetrievalOnlyPolicy } from "pi-web-access/retrieval-only.ts";
import { storeResult, withCall } from "./runtime.mjs";
const filters = ["provider", "numResults", "recencyFilter", "domainFilter"];
const fields = {
  webSearch: [...filters, "query", "includeContent"],
  sourceCheck: [...filters, "claim", "fetchContent"],
  fetchContent: ["url"],
  getSearchContent: [
    "responseId",
    "queryIndex",
    "urlIndex",
    "offset",
    "limit",
    "findText",
  ],
};
export function createNativeCore() {
  const config = loadConfig();
  getRetrievalOnlyPolicy(config);
  const names = Object.keys(DEFAULT_TOOL_NAMES);
  const enabledTools = Object.fromEntries(
    names.map((n) => [n, isToolEnabled(config, n)]),
  );
  const results = new Map();
  const settings = {
    toolNames: { ...DEFAULT_TOOL_NAMES },
    enabledTools,
    maxInlineContentChars: getMaxInlineContentChars(config),
    fetchModes: resolveFetchModeConfig(config),
  };
  const core = createWebToolCore({
    settings,
    storeFetchedContent(id, data) {
      storeResult(id, data);
    },
    extractOptions: {
      rejectDirectImages: "Direct image fetching is unavailable in Web Search.",
    },
  });
  const host = {
    clear: () => results.clear(),
    enabledToolNames: names
      .filter((n) => enabledTools[n])
      .map((n) => DEFAULT_TOOL_NAMES[n]),
  };
  for (const name of names)
    host[name] = async (args, signal, options) => {
      if (!enabledTools[name])
        throw new Error("Tool disabled in Pi Web Access");
      if (Object.keys(args).some((key) => !fields[name].includes(key)))
        throw new Error("Unsupported Web Access parameter");
      const wantsPages =
        name === "fetchContent" ||
        args.includeContent === true ||
        args.fetchContent === true;
      if (wantsPages && options?.allowFetch !== true)
        throw new Error("Web Access requires Fetch permission.");
      if (name === "webSearch" || name === "sourceCheck") {
        const instances = options?.instances;
        if (!instances?.length)
          throw new Error("Select a search instance. 请选择搜索服务实例。");
        // Derive the core selection from the ordered grants, never from tool input.
        const types = instances.map((instance) => instance.provider);
        args = { ...args, provider: types.length === 1 ? types[0] : types };
      }
      // Other providers can ask if the CLI has a login. This host does not
      // expose Pi Roam credentials through the general-purpose CLI registry.
      const extensionContext = options
        ? {
            roam: options,
            modelRegistry: { getAll: () => [], find: () => undefined },
          }
        : undefined;
      const call = { awaitContent: true, extensionContext };
      return withCall(
        {
          results,
          fetchPages: wantsPages
            ? (urls, signal) => fetchPages(urls, signal, options.check)
            : undefined,
        },
        async () => markToolError(await core[name](args, signal, call)),
      );
    };
  return host;
}
