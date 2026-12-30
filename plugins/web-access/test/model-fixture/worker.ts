import { defineFacet } from "@earendil-works/pi-roam/v1";
import { thingHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import { ModelProviderCode } from "@earendil-works/pi-roam/v1/worker/providers";
import { Kind } from "./contract.ts";
export default defineFacet((_, self) => {
  thingHarness(self, Kind);
  self.contribute(ModelProviderCode, [
    {
      kind: Kind.name,
      load: async () => {
        throw Error("Search must not load the chat adapter");
      },
    },
  ]);
});
