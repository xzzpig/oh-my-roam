import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

// Each marker must occur once, in the actual module traversed by esbuild.
const patches = {
  "duckduckgo.ts": [
    [
      "new DuckDuckGoRateLimit({ statePath: join(getWebSearchConfigDir(), STATE_FILE) })",
      "new DuckDuckGoRateLimit({})",
    ],
  ],
  "searxng.ts": [
    [
      "const configured = process.env.SEARXNG_BASE_URL;",
      "const configured = searxngRoot();",
    ],
    ["await fetchRemoteUrl(url, {", "await fetch(url, {"],
  ],
  "firecrawl.ts": [
    ["await fetchFirecrawlApi(requestUrl, {", "await fetch(requestUrl, {"],
    [
      "return normalizeBaseUrl(process.env.FIRECRAWL_BASE_URL) ?? normalizeBaseUrl(loadConfig().firecrawlBaseUrl);",
      'return "https://api.firecrawl.dev";',
    ],
  ],
  "openai-search.ts": [
    [
      "const isAzure = isAzureResponsesUrl(new URL(responsesUrl));",
      "const isAzure = false;",
    ],
    // modelAuth already merged these defaults; re-adding them with different
    // casing would create comma-joined headers and undo explicit removals.
    [
      '\t\t"Content-Type": "application/json",\n\t\t"OpenAI-Beta": "responses=experimental",',
      "",
    ],
    ["Authorization: `Bearer ${auth.apiKey}`,", ""],
    // Resolve the Codex account while preparing the batch, not after a peer sends.
    [
      "function extractAccountId(token: string)",
      "export function extractAccountId(token: string)",
    ],
    [
      '\tif (useCodexEndpoint) {\n\t\tconst accountId = extractAccountId(auth.apiKey);\n\t\tif (accountId) headers["chatgpt-account-id"] = accountId;\n\t\theaders.originator = "pi";\n\t}',
      "",
    ],
    [
      "const parsed = await parseOpenAIResponse(response);",
      "const parsed = await parseResponses(response);",
    ],
    [
      'if (!parsed.webSearchCallSeen) throw new Error("OpenAI web_search returned no web_search_call");',
      `if (!parsed.webSearchCallSeen) ctx.roam.deny('unsupported');`,
    ],
    [
      "export async function isOpenAISearchAvailable(ctx?: ExtensionContext): Promise<boolean> {",
      "export async function isOpenAISearchAvailable(ctx?: ExtensionContext): Promise<boolean> { return !!ctx?.roam?.authorize;",
    ],
    [
      "const auth = await resolveOpenAIAuth(ctx, options.signal, options.model);",
      "const auth = await ctx?.roam?.authorize?.(options.signal);",
    ],
    [
      "const useAlphaSearch = isAlphaSearchEnabled();",
      "const useAlphaSearch = false;",
    ],
  ],
  "exa.ts": [
    ["const searchType = getSearchType();", 'const searchType = "auto";'],
    [
      "const apiKey = await getApiKey(options.signal);",
      `const roam = options.extensionContext?.roam;
      const apiKey = roam?.exa === 'keyless' ? null : roam?.apiKey;
      if (roam?.exa === 'api' && !apiKey) throw new Error('Exa API key not configured.');`,
    ],
    [
      "const apiBaseUrl = getApiBaseUrl();",
      "const apiBaseUrl = EXA_API_BASE_URL;",
    ],
  ],
  "web-tool-core.ts": [
    ['from "./storage.ts";', 'from "roam:runtime";'],
    [
      'return parseConfigRoot(readFileSync(WEB_SEARCH_CONFIG_PATH, "utf-8")) as WebSearchConfig;',
      "return {};",
    ],
    ["if (!existsSync(WEB_SEARCH_CONFIG_PATH)) return {};", ""],
    [
      'const extractModule = await (extractModulePromise ??= import("./extract.ts"));',
      'const extractModule = await import("roam:runtime");',
    ],
    [
      "includeContent: params.includeContent,\n\t\t\t\t\t\tcategory:",
      "includeContent: false,\n\t\t\t\t\t\tcategory:",
    ],
  ],
  "source-check.ts": [['from "./storage.ts";', 'from "roam:runtime";']],
};

const output = "generated/core.cjs";
await rm(output, { force: true });
const core = dirname(
  fileURLToPath(import.meta.resolve("pi-web-access/package.json")),
);
const manifest = JSON.parse(
  await readFile(resolve(core, "package.json"), "utf8"),
);
if (manifest.name !== "pi-web-access" || manifest.version !== "0.49.0")
  throw new Error("Review pi-web-access version");
const pending = new Set(Object.keys(patches));
const result = await build({
  entryPoints: ["native-entry.mjs"],
  tsconfigRaw: {},
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  supported: { "dynamic-import": false },
  write: false,
  metafile: true,
  outfile: output,
  legalComments: "eof",
  define: {
    __dirname: '"/web-search"',
    __filename: '"/web-search/core.cjs"',
    "import.meta.url": '"file:///web-search/core.cjs"',
  },
  plugins: [
    {
      name: "roam-host",
      setup(ctx) {
        ctx.onResolve(
          {
            filter:
              /^(node:fs|\.\/(utils|credential-source|activity|gemini-search)\.ts)$/,
          },
          ({ path, importer }) => {
            if (dirname(importer) !== core) return;
            return {
              path: resolve(
                path === "./gemini-search.ts"
                  ? "provider-search.mjs"
                  : "provider-host.mjs",
              ),
            };
          },
        );
        ctx.onResolve({ filter: /^roam:runtime$/ }, () => ({
          path: resolve("runtime.mjs"),
        }));
        ctx.onLoad(
          { filter: /pi-web-access[\\/][^\\/]+\.ts$/ },
          async ({ path }) => {
            const name = basename(path);
            if (dirname(path) !== core) return;
            if (Object.hasOwn(patches, name) && !pending.delete(name))
              throw new Error(`Unexpected module: ${path}`);
            let contents = await readFile(path, "utf8");
            for (const [needle, replacement] of patches[name] ?? []) {
              if (contents.split(needle).length !== 2)
                throw new Error(
                  `Review ${name}: expected exactly one ${needle}`,
                );
              contents = contents.replace(needle, () => replacement);
            }
            contents =
              `import {providerFetch as fetch,searxngRoot,parseResponses} from "${resolve("provider-host.mjs").replaceAll("\\", "/")}";
const process = {env:{}};
` + contents;
            return { contents, loader: "ts" };
          },
        );
        ctx.onResolve(
          { filter: /^(@earendil-works\/pi-coding-agent|canvas)$/ },
          (args) => ({ path: args.path, namespace: "optional" }),
        );
        ctx.onLoad({ filter: /.*/, namespace: "optional" }, (args) => ({
          contents: `throw new Error(${JSON.stringify(args.path + " is unavailable in Web Access")})`,
        }));
      },
    },
  ],
});
if (pending.size)
  throw new Error(`Missing core modules: ${[...pending].join(", ")}`);
const forbidden = new Set([
  "storage.ts",
  "extract.ts",
  "credential-source.ts",
  "utils.ts",
  "activity.ts",
  "gemini-search.ts",
  "custom-fetch.ts",
  "custom-search.ts",
  "github-extract.ts",
  "chrome-cookies.ts",
  "youtube-extract.ts",
  "video-extract.ts",
]);
for (const path of Object.keys(result.metafile.inputs)) {
  if (dirname(resolve(path)) === core && forbidden.has(basename(path)))
    throw new Error(`Forbidden core dependency: ${path}`);
}
await mkdir("generated", { recursive: true });
await writeFile("generated/graph.json", JSON.stringify(result.metafile));
await writeFile(output + ".tmp", result.outputFiles[0].contents);
await rename(output + ".tmp", output);
