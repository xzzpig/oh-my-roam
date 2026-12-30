import { plugin, editor, obj } from "@earendil-works/pi-roam/v1";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
export const fixture = plugin("fixture.responses");
export const Kind = fixture.thing("model", {
  implements: ModelProvider,
  version: 1,
  ticks: {},
  make: { for: "people", atLeast: editor },
  input: obj({}),
});
