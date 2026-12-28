import {
  BACKGROUND_CONTEXT as context,
  plugin,
  editor,
  obj,
  defineFacet,
} from "@earendil-works/pi-roam/v1";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { kindServer, ids } from "@earendil-works/pi-roam/v1/testing";
import type { TestContext } from "node:test";
import server from "../server.ts";
const Provider = plugin("fixture.provider").thing("connection", {
  implements: ModelProvider,
  version: 1,
  make: { atLeast: editor, for: "people" },
  input: obj({}),
  state: {},
  methods: {},
  ticks: {},
});
export async function fixture(
  t: TestContext,
  beside: NonNullable<Parameters<typeof kindServer>[3]> = [],
) {
  const s = await kindServer(
    {
      name: "fixture.provider",
      root: new URL("../", import.meta.url).pathname,
      server: defineFacet((host) => {
        thingServer(host, Provider, {
          implement: () => {
            throw Error("connection not opened");
          },
        });
      }),
    },
    Provider,
    context,
    [{ name: "xzzpig.fast-mode", facet: server }, ...beside],
  );
  t.after(() => s.close());
  const admin = await s.person("Admin");
  const viewer = await s.person("Viewer");
  const provider = await s.thingIn(s.pi, "same", {});
  const other = await s.thingIn(s.pi, "same", {});
  await s.role(s.pi, s.pi, { kind: "person", person: admin.person }, "admin");
  const a = await s.workspace(ids.session("a")),
    b = await s.workspace(ids.session("b"));
  return { ...s, admin, viewer, provider, other, a, b };
}
