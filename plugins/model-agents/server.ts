import {
  defineFacet,
  invalid,
  keyed,
  method,
  obj,
  ThingId,
} from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { modelAgentsPlugin } from "./plugin.ts";
import { messages } from "./messages.ts";
import { Value, Patch, RuleKind } from "./contract.ts";
import { compile, defaults } from "./rules.ts";
const Rules = modelAgentsPlugin.document("rules", {
  schema: Value,
  version: 1,
  keyed: true,
  persist: true,
  initial: () => ({ ...defaults }),
  checkpointWhen: () => true,
});
const Store = modelAgentsPlugin.local("store", {
  version: 1,
  params: {},
  members: {
    rules: keyed(Value),
    write: method(obj({ thing: ThingId, patch: Patch })),
    clear: method(obj({ thing: ThingId })),
  },
});
export default defineFacet((host) => {
  host.serve(Store, (_params, self) => {
    const rules = self.document(Rules);
    return {
      rules,
      write: async ({ thing, patch }, ctx) => {
        await rules.change(
          thing,
          (draft) => {
            const next = { ...draft, ...patch };
            if (!compile(next.pattern) || !Number.isFinite(next.priority))
              throw invalid("args", "invalid model rule", {
                message: messages.message("invalid"),
              });
            Object.assign(draft, patch);
          },
          ctx,
        );
        return null;
      },
      clear: async ({ thing }, ctx) => {
        await rules.retire(thing, ctx);
        return null;
      },
    };
  });
  thingServer(host, RuleKind, {
    implement: ({ thing, self }) => {
      const store = self.get(Store, {});
      const rule = store.rules.at(thing);
      return {
        rule: () => rule,
        update: (patch, ctx) => store.write({ thing, patch }, ctx),
      };
    },
    making: async ({ thing, input }, ctx) => {
      await (await ctx.get(Store, {})).write({ thing, patch: input }, ctx);
    },
    deleted: async (thing, ctx) => {
      await (await ctx.get(Store, {})).clear({ thing }, ctx);
    },
  });
});
