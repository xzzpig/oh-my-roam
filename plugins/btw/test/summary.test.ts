import { test } from "node:test";
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import {
  inputDraft,
  conversationId,
  type ModelChoice,
} from "@earendil-works/pi-roam/v1/harness";
import { ROOT_CONVERSATION, ids } from "@earendil-works/pi-roam/v1/testing";
import {
  createModels,
  createRegistry,
  Harness,
  MemoryStorage,
  fauxProvider,
  fauxAssistantMessage as message,
} from "@earendil-works/pi-roam/v1/worker";
import { forkSideChat } from "../fork.ts";
import { Gate } from "../worker.ts";
import { settingsFor } from "../settings.ts";
import { summarize } from "../summary.ts";

test(
  "summary runs only on demand in current topic; no transcript, no wake, no replay",
  { timeout: 15000 },
  async (t) => {
    const faux = fauxProvider({
      models: [{ id: "A" }, { id: "B", reasoning: true }],
    });
    const models = createModels(),
      registry = createRegistry();
    models.setProvider(faux.provider);
    registry.install(Gate);
    class PersistentFixture extends MemoryStorage {
      override async close() {}
    }
    const storage = new PersistentFixture();
    const open = () => Harness.open(storage, { models, registry }, ctx);
    let durable = await open();
    t.after(() => durable.close(ctx));
    const provider = faux.getModel("A")!.provider;
    const root = await durable.root(ctx, {
      agent: { model: { provider, modelId: "A" } },
    });
    faux.setResponses([message("inherited"), message("answer")]);
    await (
      await root.submit({ type: "input", content: "main" }, ctx)
    ).wait(ctx);
    const key = await durable.commit(
      (tx) => forkSideChat(tx, ROOT_CONVERSATION, "topic"),
      ctx,
    );
    const chat = (await durable.conversation(conversationId(key), ctx))!;
    await settingsFor(
      durable,
      key,
      { provider, model: "B", thinking: "high" } as ModelChoice,
      ctx,
    );
    await (
      await chat.submit(
        inputDraft(
          { kind: "person", person: ids.person("reader"), name: "test" },
          "question",
          [],
        ),
        ctx,
      )
    ).wait(ctx);
    const snapshot = () =>
      Promise.all([
        storage.scanConversations({}, 20, undefined, ctx),
        root.entries({}, 100, undefined, ctx),
        chat.entries({}, 100, undefined, ctx),
      ]);
    const before = await snapshot();
    let calls = 0;
    let capture: unknown;
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    faux.setResponses([
      (req, _options, _state, model) => {
        calls++;
        capture = [
          req.messages.filter((m) => m.role !== "system").map((m) => m.content),
          Reflect.get(req, "tools"),
          model.id,
        ];
        return message("brief");
      },
      () => {
        calls++;
        return message("", { stopReason: "error", errorMessage: "test" });
      },
      async () => {
        calls++;
        started.resolve();
        await release.promise;
        return message("interrupted");
      },
      () => {
        calls++;
        return message("replay");
      },
    ]);
    assert.equal(calls, 0);
    assert.equal(await summarize(durable, key, ctx), "brief");
    assert.deepEqual(capture, [
      ["User: question\n\nBTW: answer"],
      undefined,
      "B",
    ]);
    await assert.rejects(summarize(durable, key, ctx));
    assert.deepEqual(await snapshot(), before);
    const interrupted = summarize(durable, key, ctx).catch(() => null);
    await started.promise;
    const closing = durable.close(ctx);
    release.resolve();
    await closing;
    assert.equal(await interrupted, null);
    durable = await open();
    await durable.waitForIdle(ctx);
    assert.equal(calls, 3);
  },
);
