import {
  toolSwitches,
  switchSchemas,
} from "@earendil-works/pi-roam/v1/harness";
import { search } from "./plugin.ts";
export const names = [
  "web_search",
  "fetch_content",
  "get_search_content",
  "source_check",
] as const;
import {
  arr,
  viewer,
  editor,
  bytes,
  bool,
  int,
  method,
  obj,
  oneOf,
  str,
  opt,
} from "@earendil-works/pi-roam/v1";
import { providers, strategies } from "./preferences.ts";
function choices<K extends string>(options: Record<K, string>) {
  return oneOf(...(Object.keys(options) as [K, ...K[]]));
}
export const providerName = choices(providers);
export const prefs = obj({
  strategy: choices(strategies),
  selected: arr(str({ min: 1, max: 80 })),
  primary: str({ max: 80 }),
  fallback: str({ max: 80 }),
  count: int({ min: 1, max: 20 }),
  fetchPages: bool(),
  timeout: int({ min: 5, max: 180 }),
});
export const fields = oneOf(
  "strategy",
  "primary",
  "fallback",
  "count",
  "fetchPages",
  "timeout",
  "selected",
);
const decision = oneOf("inherit", "deny", "allow");
export const policy = obj({
  use: decision,
  fetch: decision,
});
export const layer = obj({
  routing: prefs,
  explicit: arr(fields),
  policy,
});
export const resolved = obj({
  routing: prefs,
  use: bool(),
  fetch: bool(),
  disabled: arr(str()),
});
export const { Tool, Disabled } = switchSchemas(names);
export const flagLayer = obj({ on: Disabled, off: Disabled });
const base = toolSwitches(names, "Web Search");
export const kind = search.thing("tools", {
  ...base,
  version: 5,
  state: {
    ...base.state,
    overridden: Disabled,
    localSettings: layer,
    preferences: prefs,
    globalScope: bool(),
    owner: bool(),
  },
  methods: {
    ...base.methods,
    inheritTool: method(obj({ tool: Tool })),
    restrict: method(policy),
    effective: method(obj({}), resolved),
    configure: method(
      obj({
        routing: prefs,
        explicit: opt(arr(fields)),
      }),
      prefs,
    ),
  },
  ticks: {
    ...base.ticks,
    read: {
      ...base.ticks.read,
      gives: [
        "disabled",
        "overridden",
        "preferences",
        "globalScope",
        "owner",
        "localSettings",
        "effective",
      ],
    },
    edit: {
      ...base.ticks.edit,
      gives: ["read", "switchTool", "inheritTool", "configure", "restrict"],
    },
  },
});
export const messages = search.messages({
  en: {
    title: "Web Access",
    serviceTitle: "Search Provider",
    serviceUse: "Use search provider",
    serviceEdit: "Configure search provider",
    searched: "Web search",
    readPage: "Read page",
    checked: "Source check",
    saved: "Saved result",
    note: "Search sends queries to selected providers. Fetch contacts public URLs directly. Provider fees may apply. Switches do not grant Use or Fetch.",
    hidden: "Web search is disabled here and below.",
    web_search: "Search the web",
    fetch_content: "Read web pages",
    get_search_content: "Read saved results",
    source_check: "Check claims against sources",
  },
  "zh-Hans": {
    title: "联网访问",
    serviceTitle: "搜索服务",
    serviceUse: "使用搜索服务",
    serviceEdit: "配置搜索服务",
    searched: "网页搜索",
    readPage: "读取网页",
    checked: "来源核查",
    saved: "已保存的结果",
    note: "查询会发送给所选搜索服务，抓取会直接访问公网目标网址。服务商可能收费。工具开关不能授予使用或抓取权限。",
    hidden: "当前及下级范围已停用联网访问。",
    web_search: "搜索网页",
    fetch_content: "读取网页或 PDF",
    get_search_content: "读取本会话结果",
    source_check: "核查来源",
  },
});

export const modelChoice = obj({
  provider: str({ min: 1, max: 120 }),
  model: str({ min: 1, max: 300 }),
});
export const serviceConfig = {
  endpoint: opt(str({ max: 2000 })),
  model: opt(modelChoice),
  exa: opt(oneOf("keyless", "api")),
};
export const probeResult = obj({
  success: bool(),
  ms: int(),
  reason: opt(str()),
});
export const service = search.thing("provider", {
  version: 1,
  make: { atLeast: editor, for: "people" },
  input: obj({ provider: providerName, ...serviceConfig }),
  state: {
    info: obj({
      provider: providerName,
      configured: bool(),
      revision: int(),
      exa: serviceConfig.exa,
    }),
    configuration: obj({
      endpoint: serviceConfig.endpoint,
      model: serviceConfig.model,
    }),
    owner: bool(),
  },
  methods: {
    probe: method(obj({}), probeResult),
    save: method(
      obj({
        ...serviceConfig,
        revision: int(),
        key: opt(bytes({ max: 8192 })),
      }),
    ),
  },
  ticks: {
    use: {
      label: messages.message("serviceUse"),
      atLeast: viewer,
      gives: ["info"],
    },
    edit: {
      label: messages.message("serviceEdit"),
      for: "people",
      atLeast: editor,
      gives: ["use", "probe", "save", "configuration", "owner"],
    },
  },
});
