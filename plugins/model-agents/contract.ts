import {
  admin,
  bool,
  editor,
  method,
  num,
  obj,
  opt,
  str,
  viewer,
} from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { modelAgentsPlugin } from "./plugin.ts";
export const Value = obj({
  pattern: str(),
  priority: num(),
  enabled: bool(),
  text: str(),
});
export const Patch = obj({
  pattern: opt(str()),
  priority: opt(num()),
  enabled: opt(bool()),
  text: opt(str()),
});
const writers = { people: editor, agents: admin } as const;
export const RuleKind = modelAgentsPlugin.thing("rule", {
  version: 1,
  make: { atLeast: writers },
  input: Patch,
  state: { rule: Value },
  methods: { update: method(Patch) },
  ticks: {
    read: { label: messages.message("read"), gives: ["rule"], atLeast: viewer },
    edit: {
      label: messages.message("edit"),
      gives: ["read", "update"],
      atLeast: writers,
    },
  },
});
