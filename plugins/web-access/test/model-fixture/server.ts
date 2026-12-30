import { constant, defineFacet, invalid } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { DEFAULT_PROMPT_CACHE } from "@earendil-works/pi-roam/v1/providers";
import {
  ModelDefinitions,
  modelRows,
  ModelRows,
} from "@earendil-works/pi-roam/v1/server/providers";
import { fixture, Kind } from "./contract.ts";
const model = {
  id: "responses-b",
  name: "Fixture B",
  api: "openai-responses",
  provider: "fixture",
  baseUrl: "FIXTURE_URL/gateway/v1",
  input: ["text"],
  contextWindow: 64000,
  maxTokens: 4096,
  reasoning: false,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
};
const catalog = fixture.local("catalog", {
  version: 1,
  params: {},
  members: { rows: ModelRows },
});
const unsupported = async () => {
  throw invalid("args", "Not implemented in fixture");
};
export default defineFacet((host, self) => {
  host.serve(catalog, (_, part) => ({
    rows: modelRows(
      part,
      constant([
        {
          model: model.id,
          name: model.name,
          contextWindow: model.contextWindow,
          cost: model.cost,
          reasoning: false,
        },
      ]),
    ),
  }));
  self.contribute(ModelDefinitions, [
    {
      kind: Kind.name,
      definition: async (_, id) => (id === model.id ? model : undefined),
    },
  ]);
  thingServer(host, Kind, {
    implement: ({ self: part }) => ({
      info: constant({
        providerType: "fixture",
        providerName: "Compatible",
        method: "api_key",
        status: "signedIn",
        catalog: { kind: "listed" },
      }),
      models: part.list("models", part.get(catalog, {}).rows).value,
      authorize: async () => ({ auth: { apiKey: "fixture-only" } }),
      signInAgain: unsupported,
      refreshModels: unsupported,
      setPromptCache: unsupported,
      promptCache: constant(DEFAULT_PROMPT_CACHE),
      modelsRefreshedAt: constant({ kind: "none" }),
    }),
  });
});
