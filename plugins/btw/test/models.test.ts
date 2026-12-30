import assert from "node:assert/strict";
import { test } from "node:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import {
  conversationId,
  type ModelChoice,
} from "@earendil-works/pi-roam/v1/harness";
import { ROOT_CONVERSATION as main } from "@earendil-works/pi-roam/v1/testing";
import {
  createModels,
  createRegistry,
  Harness,
  MemoryStorage,
  fauxProvider,
  fauxAssistantMessage as message,
  AgentDoc,
  admitBySessionAccess,
} from "@earendil-works/pi-roam/v1/worker";
import { forkSideChat, SideChatsDoc } from "../fork.ts";
import { Gate } from "../worker.ts";
import { settingsFor } from "../settings.ts";
import { SideChats } from "../contract.ts";

test("Send does not grant Configure", () => {
  const admit = admitBySessionAccess(SideChats) as Function;
  const grant = admit(
    {},
    { kind: "person", person: "test" },
    {
      registry: () => ({ value: { session: "s" } }),
      get: () => ({ answer: {} }),
      derive: (_: unknown, fn: Function) => fn([{ ticks: ["read", "send"] }]),
    },
  );
  assert.deepEqual(grant.value.granted, ["read", "send"]);
});
for (const loaded of [false, true])
  test(
    `ownerless model selection: B loaded=${loaded}`,
    { timeout: 15000 },
    async (t) => {
      const faux = fauxProvider({
        models: loaded
          ? [{ id: "A" }, { id: "B", reasoning: true }]
          : [{ id: "A" }],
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
        agent: { model: { provider, modelId: "A" } },
      });
      const preview = await settingsFor(durable, main, "preview", ctx);
      assert.equal(preview.current?.model, "A");
      assert.equal(
        preview.available.some((m) => m.model === "B"),
        loaded,
      );
      assert.equal(
        (await durable.snapshot(SideChatsDoc, ctx))?.chats.length ?? 0,
        0,
      );
      const side = await durable.commit(
        (tx) => forkSideChat(tx, main, "session"),
        ctx,
      );
      const pick = { provider, model: "B", thinking: "high" } as ModelChoice;
      await assert.rejects(settingsFor(durable, main, pick, ctx));
      const start = await settingsFor(durable, side, undefined, ctx);
      assert.equal(start.current?.model, "A");
      assert.equal(
        start.available.some((row) => row.model === "B"),
        loaded,
      );
      if (!loaded) await assert.rejects(settingsFor(durable, side, pick, ctx));
      else {
        assert.deepEqual(
          (await settingsFor(durable, side, pick, ctx)).current,
          pick,
        );
        let observed: unknown;
        faux.setResponses([
          (_req, options, _state, model) => {
            observed = [model.id, options?.reasoning];
            return message("ok");
          },
        ]);
        const chat = await durable.conversation(conversationId(side), ctx);
        await (
          await chat!.submit({ type: "input", content: "ask" }, ctx)
        ).wait(ctx);
        assert.deepEqual(observed, ["B", "high"]);
      }
      assert.equal(
        (await durable.snapshot(AgentDoc, root.id, ctx))?.model?.modelId,
        "A",
      );
      await durable.commit(async (tx) => {
        (await tx.doc(SideChatsDoc)).chats[0]!.deleted = true;
      }, ctx);
      await assert.rejects(settingsFor(durable, side, pick, ctx));
    },
  );
