import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BACKGROUND_CONTEXT as ctx,
  defineFacet,
  Translations,
} from "@earendil-works/pi-roam/v1";
import { pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";

import { type ModelPickerProps } from "@earendil-works/pi-roam/v1/web/providers";
import { TopicPicker } from "../picker.tsx";
import { messages } from "../messages.ts";
import {
  conversationId,
  type ModelChoice,
} from "@earendil-works/pi-roam/v1/harness";
import { ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing";
import {
  createModels,
  createRegistry,
  Harness,
  MemoryStorage,
  fauxProvider,
  fauxAssistantMessage,
  AgentDoc,
} from "@earendil-works/pi-roam/v1/worker";
import { Gate } from "../worker.ts";
import { forkSideChat } from "../fork.ts";
import { settingsFor } from "../settings.ts";
test("picker switches B/high to A/off before submitting to a real ownerless conversation", async (t) => {
  const faux = fauxProvider({
    models: [{ id: "A" }, { id: "B", reasoning: true }],
  });
  const models = createModels(),
    registry = createRegistry();
  models.setProvider(faux.provider);
  registry.install(Gate);
  const durable = await Harness.open(
    new MemoryStorage(),
    { models, registry },
    ctx,
  );
  t.after(() => durable.close(ctx));
  const provider = faux.getModel("A")!.provider;
  const root = await durable.root(ctx, {
    agent: { model: { provider, modelId: "B" }, thinkingLevel: "high" },
  });
  const config = await settingsFor(durable, ROOT_CONVERSATION, "preview", ctx);
  assert.equal(config.current?.thinking, "high");
  const page = await pageStandIns(
    {
      facets: [
        {
          name: "xzzpig.btw",
          facet: defineFacet((_, self) =>
            self.contribute(Translations, messages.translations),
          ),
        },
      ],
      builtIns: ["mentions", "providers"],
    },
    ctx,
  );
  t.after(() => page.close(ctx));
  const rows = [
    {
      provider,
      name: "mock",
      providerName: "mock",
      models: ["A", "B"].map((id) => ({
        model: id,
        name: id,
        reasoning: id === "B",
        contextWindow: 10000,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
      })),
    },
  ] as unknown as NonNullable<ModelPickerProps["models"]>;
  let picked: ModelChoice | undefined;
  page.render(
    <TopicPicker
      models={rows}
      config={config}
      pending={false}
      change={(v) => {
        picked = v;
      }}
    />,
  );
  const select = await page.screen.findByLabelText("Thinking");
  assert.deepEqual(
    Array.from((select as HTMLSelectElement).options, (o) => o.value),
    config.available.find((m) => m.model === "B")!.levels,
  );
  page.screen.getByRole("combobox", { name: "Model" }).focus();
  await page.user.keyboard("{Enter}");
  await page.user.click(await page.screen.findByRole("option", { name: /^A/ }));
  assert.deepEqual(picked, { provider, model: "A", thinking: "off" });
  const side = await durable.commit(
    (tx) => forkSideChat(tx, ROOT_CONVERSATION, "test"),
    ctx,
  );
  await settingsFor(durable, side, picked, ctx);
  let used = "";
  faux.setResponses([
    (_req, _opts, _state, m) => {
      used = m.id;
      return fauxAssistantMessage("ok");
    },
  ]);
  const chat = await durable.conversation(conversationId(side), ctx);
  await (await chat!.submit({ type: "input", content: "test" }, ctx)).wait(ctx);
  assert.equal(used, "A");
  const main = await durable.snapshot(AgentDoc, root.id, ctx);
  assert.equal(main?.model?.modelId, "B");
  assert.equal(main?.thinkingLevel, "high");
});
