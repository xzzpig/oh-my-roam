import {
  plugin,
  editor,
  viewer,
  SessionId,
  ThingId,
  opt,
  int,
  nul,
  union,
  WorkspaceId,
  Server,
  obj,
  arr,
  str,
  method,
  bool,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { ProviderId, ModelId } from "@earendil-works/pi-roam/v1/providers";
import { en, zh } from "./messages.ts";
export const fastMode = plugin("xzzpig.fast-mode");
export const messages = fastMode.messages({ en, "zh-Hans": zh });
export const SettingsKind = fastMode.thing("settings", {
  version: 1,
  override: true,
  seed: { name: "Fast Mode", input: {} },
  make: { atLeast: editor, for: "people" },
  input: obj({}),
  state: {},
  methods: {},
  ticks: {
    read: {
      label: messages.message("title"),
      atLeast: viewer,
      for: "people",
      gives: [],
    },
  },
});
export const Patterns = arr(str());
export const Rules = fastMode.remote("rules", {
  version: 2,
  params: { workspace: WorkspaceId, provider: ProviderId },
  hostAddress: () => Server(),
  admission: obj({ writable: bool() }),
  state: { patterns: Patterns },
  methods: { save: method(obj({ patterns: Patterns }), bool()) },
});
export const Target = { session: SessionId, conversation: ConversationKey };
export const Mode = fastMode.remote("mode", {
  version: 1,
  params: { ...Target, provider: ProviderId, model: ModelId },
  hostAddress: () => Server(),
  admission: obj({ agentThing: ThingId, configure: bool() }),
  state: { revision: int(), canChange: bool() },
  methods: {
    read: method(obj({}), union([bool(), nul()])),
    check: method(obj({ api: opt(str()) }), bool()),
    set: method(obj({ enabled: bool() }), bool()),
  },
});
