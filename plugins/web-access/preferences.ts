export const providers = {
  exa: "Exa",
  duckduckgo: "DuckDuckGo",
  brave: "Brave",
  tavily: "Tavily",
  openai: "OpenAI",
  ollama: "Ollama",
  searxng: "SearXNG",
  perplexity: "Perplexity",
  firecrawl: "Firecrawl",
  kagi: "Kagi",
  jina: "Jina",
};
export const strategies = {
  fast: "Fast · primary only",
  auto: "Auto · fallback on failure",
  deep: "Deep · both providers",
  manual: "Manual · require provider",
};
export type Preferences = {
  strategy: keyof typeof strategies;
  selected: string[];
  primary: string;
  fallback: string;
  count: number;
  fetchPages: boolean;
  timeout: number;
};
export const defaults: Preferences = {
  strategy: "fast",
  selected: [],
  primary: "",
  fallback: "",
  count: 5,
  fetchPages: false,
  timeout: 120,
};
export function requireSelected(p: Preferences, id: string) {
  if (!id || !p.selected.includes(id))
    throw Error(
      "Select an authorized search instance or reselect a missing primary or fallback in Web Access settings. 请在联网访问中重新选择已授权的主服务或备用搜索服务实例。",
    );
}
export function plan(p: Preferences, explicit?: string): (string | string[])[] {
  if (!p.selected.length)
    throw Error(
      "Create a Search Provider and grant Use. Select an authorized instance in Web Access settings. 请手动创建搜索服务实例、授予使用权限，并在联网访问中选择该实例。",
    );
  if (explicit !== undefined) {
    requireSelected(p, explicit);
    return [explicit];
  }
  if (p.strategy === "manual")
    throw Error("Specify a selected instance ID. 请指定已选的实例 ID。");
  requireSelected(p, p.primary);
  if (p.strategy === "fast") return [p.primary];
  // Auto validates the second ID only if the first search failed or was empty.
  if (p.strategy === "auto") return [p.primary, p.fallback];
  requireSelected(p, p.fallback);
  if (p.primary === p.fallback)
    throw Error("Choose two distinct instances. 请选两个不同的实例。");
  return [[p.primary, p.fallback]];
}
