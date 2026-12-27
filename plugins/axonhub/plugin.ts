import { catalogs } from "./messages.ts";
import { Changes, protocols } from "./overrides.ts";
import {
  MessageSchema,
  union,
  arr,
  admin,
  opt,
  map,
  unknown,
  bool,
  editor,
  viewer,
  int,
  method,
  nul,
  num,
  obj,
  oneOf,
  plugin,
  str,
  type Static,
  unsafe,
  type JsonValue,
} from "@earendil-works/pi-roam/v1";
import { AttemptId } from "@earendil-works/pi-roam/v1/auth";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
export const axonhubPlugin = plugin("xzzpig.axonhub");
export const messages = axonhubPlugin.messages(catalogs);
export { protocols };
export const CatalogProblem = union([MessageSchema, nul()]);
const fields = {
  name: str({ min: 1 }),
  api: oneOf(...protocols),
  contextWindow: int({ min: 1 }),
  maxTokens: int({ min: 1 }),
  reasoning: bool(),
  image: bool(),
  input: num({ min: 0 }),
  output: num({ min: 0 }),
  cacheRead: num({ min: 0 }),
  cacheWrite: num({ min: 0 }),
};
const Values = obj(fields);
export type Values = Static<typeof Values>;
export const keys = Object.keys(fields) as (keyof Values)[];
export const Change = obj({ id: str({ min: 1 }), overrides: Changes });
export const Batch = obj({
  revision: int(),
  snapshot: str(),
  mode: oneOf("edit", "import", "restore"),
  changes: arr(Change),
  disabledModels: opt(arr(str())),
});
export type Batch = Static<typeof Batch>;
export function batch(
  settings: Settings,
  changes: Batch["changes"],
  mode: Batch["mode"] = "edit",
): Batch {
  return {
    revision: settings.revision,
    snapshot: settings.snapshot,
    mode,
    changes,
  };
}
export const Settings = obj({
  revision: int(),
  snapshot: str(),
  removed: arr(Change),
  pendingCatalog: opt(arr(Change)),
  disabledModels: arr(str()),
  root: str(),
  problem: CatalogProblem,
  rows: arr(
    obj({
      id: str(),
      automatic: Values,
      defaults: arr(str()),
      overrides: Changes,
    }),
  ),
});
export type Settings = Static<typeof Settings>;
export const queryFields = { model: opt(str({ min: 1 })) };
export const updateFields = {
  revision: int(),
  snapshot: str(),
  mode: opt(oneOf("fill", "patch")),
  preview: opt(bool()),
  changes: arr(
    obj({
      model: str({ min: 1 }),
      enabled: opt(bool()),
      set: opt(Changes),
      unset: opt(arr(str())),
    }),
  ),
};
export const AgentUpdate = obj(updateFields);
export type AgentUpdate = Static<typeof AgentUpdate>;
export const AgentResult = obj({
  revision: int(),
  snapshot: str(),
  result: map(unsafe<JsonValue>(unknown())),
});
export type AgentResult = Static<typeof AgentResult>;
export const AxonHub = axonhubPlugin.thing("models", {
  implements: ModelProvider,
  version: 5,
  make: { atLeast: editor, for: "people" },
  input: obj({ root: str({ min: 1, max: 2000 }), attempt: AttemptId }),
  state: { settings: Settings, problem: CatalogProblem },
  methods: {
    agentConfig: method(obj(queryFields), AgentResult),
    agentUpdate: method(AgentUpdate, AgentResult),
    startReplacement: method(obj({}), AttemptId),
    checkCatalog: method(obj({}), nul()),
    setModelEnabled: method(
      obj({
        id: str({ min: 1 }),
        enabled: bool(),
        revision: int(),
        snapshot: str(),
      }),
      nul(),
    ),
    replaceOverrides: method(Batch, nul()),
  },
  ticks: {
    agentConfigure: {
      label: messages.message("configure"),
      for: "agents",
      atLeast: admin,
      gives: ["agentConfig", "agentUpdate"],
    },
    inspect: {
      label: messages.message("inspect"),
      for: "people",
      atLeast: viewer,
      gives: ["checkCatalog", "problem"],
    },
    configure: {
      label: messages.message("configure"),
      for: "people",
      gives: [
        "settings",
        "startReplacement",
        "replaceOverrides",
        "setModelEnabled",
      ],
    },
  },
});

export function rootUrl(value: string) {
  const url = URL.parse(value);
  return url &&
    ["http:", "https:"].includes(url.protocol) &&
    !url.username &&
    !url.password &&
    !url.href.includes("?") &&
    !url.href.includes("#")
    ? url
    : null;
}
