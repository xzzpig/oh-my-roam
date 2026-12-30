import assert from "node:assert/strict";
import { test } from "node:test";
import { Gate } from "../worker.ts";
import {
  BACKGROUND_CONTEXT as ctx,
  obj,
  str,
} from "@earendil-works/pi-roam/v1";
import { conversationId } from "@earendil-works/pi-roam/v1/harness";
import { ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing";
import {
  defineExtension,
  defineTool,
  createModels,
  createRegistry,
  Harness,
  MemoryStorage,
  fauxProvider,
  fauxAssistantMessage as message,
  fauxToolCall,
} from "@earendil-works/pi-roam/v1/worker";
import { forkSideChat } from "../fork.ts";
import { READING_TOOLS } from "../reading-tools.ts";
test(
  "side turns run beside a busy main, refuse mutations and freeze inherited history",
  { timeout: 30000 },
  async (t) => {
    const faux = fauxProvider(),
      models = createModels(),
      registry = createRegistry();
    models.setProvider(faux.provider);
    registry.install(Gate);
    registry.install(
      defineExtension({
        name: "fixture",
        tools: [
          defineTool({
            name: "write",
            description: "test",
            parameters: obj({ path: str(), content: str() }),
            execute: async () => assert.fail("unexpected write"),
          }),
        ],
      }),
    );
    const durable = await Harness.open(
      new MemoryStorage(),
      { models, registry, settings: { retry: { enabled: false } } },
      ctx,
    );
    t.after(() => durable.close(ctx));
    const { provider, id: modelId } = faux.getModel();
    const root = await durable.root(ctx, {
      agent: { model: { provider, modelId } },
    });
    async function send(
      key: typeof ROOT_CONVERSATION | undefined,
      text: string,
    ) {
      const c = key
        ? await durable.conversation(conversationId(key), ctx)
        : root;
      return c!.submit({ type: "input", content: text }, ctx);
    }
    faux.setResponses([message("inherited-codeword")]);
    await (await send(undefined, "remember")).wait(ctx);
    const started = Promise.withResolvers<void>(),
      finish = Promise.withResolvers<void>();
    const requests: string[] = [];
    faux.setResponses([
      async () => {
        started.resolve();
        await finish.promise;
        return message("later-main");
      },
      (req) => {
        requests.push(JSON.stringify(req.messages));
        return message(
          [fauxToolCall("write", { path: "forbidden", content: "x" })],
          { stopReason: "toolUse" },
        );
      },
      (req) => {
        requests.push(JSON.stringify(req.messages));
        return message("side-reply");
      },
    ]);
    const main = await send(undefined, "busy");
    await started.promise;
    const fork = (independent = false) =>
      durable.commit(
        (tx) => forkSideChat(tx, ROOT_CONVERSATION, "side", independent),
        ctx,
      );
    const side = await fork();
    try {
      assert.equal(
        (await (await send(side, "question")).wait(ctx)).status,
        "done",
      );
      assert.match(requests[0]!, /inherited-codeword/);
      assert.match(requests[1]!, /not available in a side chat/);
    } finally {
      finish.resolve();
    }
    await main.wait(ctx);
    const independent = await fork(true);
    const history = async (key: typeof side) =>
      JSON.stringify(
        (
          await (await durable.conversation(conversationId(key), ctx))!.entries(
            { order: "ascending" },
            100,
            undefined,
            ctx,
          )
        ).items,
      );
    assert.doesNotMatch(
      await history(independent),
      /inherited-codeword|later-main/,
    );
    assert.doesNotMatch(await history(side), /later-main/);
    assert.doesNotMatch(await history(ROOT_CONVERSATION), /side-reply/);
    for (const name of ["bash", "edit", "write", "other"])
      assert.ok(!READING_TOOLS.has(name));
    assert.ok(READING_TOOLS.has("read"));
  },
);
