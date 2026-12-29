import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { once } from "node:events";
import { BACKGROUND_CONTEXT as ctx, obj } from "@earendil-works/pi-roam/v1";
import {
  configure,
  createModels,
  createRegistry,
  defineExtension,
  defineTool,
  fauxProvider,
  GenerationTask,
  Harness,
  hook,
  MemoryStorage,
  openAICompletionsApi,
  type Conversation,
} from "@earendil-works/pi-roam/v1/worker";
import { beforeRequest } from "../worker.ts";
import { defaults } from "../rules.ts";

const ids = ["gpt-terra", "gpt-sol", "claude", "gemini"];
const model = (modelId: string, provider = "work") => ({ provider, modelId });
const tag = (s: string) => `MODEL_AGENT_${s}_SENTINEL`;
test(
  "real Durable generation → OpenAI HTTP, immutable history and model changes",
  { timeout: 60000 },
  async (t) => {
    const requests: string[] = [];
    let tool = false,
      retry = false;
    const server = createServer(async (req, res) => {
      let body = "";
      for await (const chunk of req) body += chunk;
      requests.push(body);
      if (retry) {
        retry = false;
        res.writeHead(503, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: { message: "Service unavailable" } }));
        return;
      }
      const delta = tool
        ? {
            role: "assistant",
            tool_calls: [
              {
                index: 0,
                id: "call_" + requests.length,
                type: "function",
                function: { name: "delegate", arguments: "{}" },
              },
            ],
          }
        : { role: "assistant", content: "ok" };
      const choices = [
        { index: 0, delta, finish_reason: tool ? "tool_calls" : "stop" },
      ];
      tool = false;
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end(
        `data: ${JSON.stringify({ id: "chat" + requests.length, object: "chat.completion.chunk", created: 1, model: JSON.parse(body).model, choices })}\n\ndata: [DONE]\n\n`,
      );
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    t.after(() => {
      server.closeAllConnections();
      server.close();
    });
    const address = server.address();
    assert.ok(address && typeof address !== "string");
    const models = createModels();
    for (const provider of ["work", "home"]) {
      const faux = fauxProvider({
        provider,
        models: ids.map((id) => ({ id })),
      });
      models.setProvider({
        ...faux.provider,
        chatApis: ["openai-completions"],
        getModels: () =>
          faux.models.map((m) => ({
            ...m,
            api: "openai-completions",
            baseUrl: `http://127.0.0.1:${address.port}/v1`,
          })),
        streamSimple: (m, c, o) =>
          openAICompletionsApi().streamSimple(m, c, { ...o, apiKey: "mock" }),
      });
    }
    const registry = createRegistry();
    const storage = new MemoryStorage();
    // Keep the in-memory backing store alive across Harness.close.
    storage.close = async () => {};
    let harness: Harness;
    let work = "Work";
    const rows = [
      "*/*",
      "*/gpt-*",
      "*/gpt-terra",
      "*/claude",
      "work/*",
      "home/*",
    ].map((pattern, i) => ({
      ...defaults,
      pattern,
      id: String(i),
      depth: 0,
      text: tag(["GLOBAL", "GPT", "TERRA", "CLAUDE", "WORK", "HOME"][i]!),
    }));
    const extension = defineExtension({
      name: "model-agents",
      hooks: [
        hook(GenerationTask, {
          beforeRequest: beforeRequest(
            () => harness,
            (id) => (id === "work" ? work : "Home"),
            () => rows,
          ),
        }),
      ],
    });
    const native = defineExtension({
      name: "native",
      sections: [{ key: "native", render: () => "NATIVE_SENTINEL" }],
      tools: [
        defineTool({
          name: "delegate",
          description: "test child",
          parameters: obj({}),
          replay: "safe",
          execute: async (_args, api, context) => {
            const id = await api.commit(async (tx) => {
              const child = await tx.createConversation({
                ownership: { kind: "task", taskId: api.taskId },
              });
              await configure(tx, child.id, { model: model("claude") });
              await configure(tx, api.conversationId, {
                model: model("gpt-terra", "home"),
              });
              return child.id;
            }, context);
            const child = await api.conversation(id, context);
            assert.ok(child);
            const answer = await (
              await child.submit({ type: "input", content: "child" }, context)
            ).wait(context);
            return { output: [{ type: "text", text: answer.status }] };
          },
        }),
      ],
    });
    registry.install(native);
    registry.install(extension);
    const open = () =>
      Harness.open(
        storage,
        { models, registry, settings: { compaction: { keepRecentTokens: 1 } } },
        ctx,
      );
    harness = await open();
    t.after(() => harness.close(ctx));
    let root = await harness.root(ctx, {
      agent: { model: model("gpt-terra") },
    });
    async function ask(c: Conversation) {
      const result = await (
        await c.submit({ type: "input", content: "question" }, ctx)
      ).wait(ctx);
      assert.equal(result.status, "done", JSON.stringify(result));
      assert.ok(result.status === "done" && result.type === "input");
      assert.doesNotMatch(
        JSON.stringify((await c.context(ctx)).entries),
        /MODEL_AGENT_/,
      );
      return result.answer;
    }
    function check(body: string, expected: string) {
      assert.match(body, /NATIVE_SENTINEL/);
      assert.deepEqual(
        body.match(/MODEL_AGENT_\w+?_SENTINEL/g) ?? [],
        expected ? expected.split(" ").map(tag) : [],
      );
    }
    const terra = "GLOBAL GPT TERRA WORK";
    const first = await ask(root);
    check(requests[0]!, terra);
    const fork = await root.fork(
      first,
      { ownership: { kind: "ownerless" }, agent: { model: model("gemini") } },
      ctx,
    );
    const other = await harness.createConversation(
      { ownership: { kind: "ownerless" }, agent: { model: model("claude") } },
      ctx,
    );
    await root.configure({ model: model("gpt-sol") }, ctx);
    await Promise.all([ask(root), ask(other), ask(fork)]);
    assert.equal(requests.length, 4);
    for (const [id, expected] of Object.entries({
      "gpt-sol": "GLOBAL GPT WORK",
      claude: "GLOBAL CLAUDE WORK",
      gemini: "GLOBAL WORK",
    }))
      check(requests.find((body) => JSON.parse(body).model === id)!, expected);
    await root.configure({ model: model("gpt-terra") }, ctx);
    await ask(root);
    check(requests[4]!, terra);
    tool = true;
    await ask(root);
    assert.equal(requests.length, 8);
    check(requests[5]!, terra);
    check(requests[6]!, "GLOBAL CLAUDE WORK");
    check(requests[7]!, "GLOBAL GPT TERRA HOME");
    registry.uninstall(extension);
    await ask(root);
    check(requests[8]!, "");
    registry.install(extension);
    await harness.close(ctx);
    harness = await open();
    root = await harness.root(ctx);
    await ask(root);
    check(requests[9]!, "GLOBAL GPT TERRA HOME");
    work = "Other";
    await root.configure({ model: model("gemini") }, ctx);
    retry = true;
    await ask(root);
    assert.equal(requests.length, 12);
    for (const body of requests.slice(10)) check(body, "GLOBAL");
    rows[0]!.enabled = false;
    await ask(root);
    check(requests[12]!, "");
    rows[0]!.enabled = true;
    const compact = await root.compact("summary", ctx);
    await harness.waitForTask(compact, ctx);
    assert.ok(requests.length > 13);
    for (const body of requests.slice(13))
      assert.doesNotMatch(body, /MODEL_AGENT_/);
  },
);
