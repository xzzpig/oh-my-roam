import { zstdDecompressSync } from "node:zlib";
import test from "node:test";
import assert from "node:assert/strict";
import {
  BACKGROUND_CONTEXT as ctx,
  until,
  type Api,
  type Model,
} from "@earendil-works/pi-roam/v1";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import {
  anthropicMessagesApi,
  hook,
  GenerationTask,
  ROOT_CONVERSATION_ID,
  type GenerationHooks,
  type HookApi,
  openAICompletionsApi,
  Harness,
  createRegistry,
  MemoryStorage,
  createModels,
  loadProvider,
  defineExtension,
} from "@earendil-works/pi-roam/v1/worker";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { eligible } from "../policy.ts";
import { fastHook, type RequestKey } from "../worker.ts";
import { setup } from "../../axonhub/test/setup.ts";
import { batch, AxonHub } from "../../axonhub/plugin.ts";
import { provider as axon } from "../../axonhub/worker.ts";

for (const protocol of [
  "openai-completions",
  "openai-responses",
  "openai-codex-responses",
] as const) {
  test(protocol, async (t) => {
    const {
      host,
      workspace,
      agent,
      maker,
      provider: first,
      connect,
      mock,
      root,
    } = await setup(t);
    const second = await connect("other-test-key");
    const codex = protocol === "openai-codex-responses";
    const retryFirst = protocol === "openai-responses";
    let retryPending = retryFirst;
    let failureSeen = false;
    const routes: string[] = [];
    const bodies: Record<string, unknown>[] = [];
    mock.inference = async (req, res) => {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(chunk);
      const raw = Buffer.concat(chunks);
      const body = (
        req.headers["content-encoding"] === "zstd"
          ? zstdDecompressSync(raw)
          : raw
      ).toString();
      routes.push(req.url!);
      bodies.push(JSON.parse(body));
      res.writeHead(400, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          error: {
            message:
              retryPending && routes.length === 1
                ? "please retry your request"
                : "test end",
          },
        }),
      );
    };
    const models = createModels();
    const implementation = await loadProvider(
      codex ? "openai-codex" : "openai",
    );
    assert.ok(implementation);
    const testAccount = Buffer.from(
      JSON.stringify({
        "https://api.openai.com/auth": { chatgpt_account_id: "fixture" },
      }),
    ).toString("base64");
    const fixtureAuth = {
      apiKey: { name: "fixture", resolve: async () => ({ auth: {} }) },
    };
    const third = "standard";
    const model = {
      ...implementation.getModels()[0]!,
      provider: third,
      id: "a",
      api: protocol,
      baseUrl: root + "/v1",
    };
    const choices = new Map<string, { choice: unknown; priority: boolean }>([
      ["anthropic-any", { choice: { type: "any" }, priority: false }],
      [
        "anthropic-tool",
        { choice: { type: "tool", name: "demo" }, priority: false },
      ],
      ["anthropic-auto", { choice: { type: "auto" }, priority: false }],
      ["anthropic-none", { choice: { type: "none" }, priority: false }],
      ["chat-auto", { choice: "auto", priority: true }],
      ["chat-none", { choice: "none", priority: true }],
      ["chat-required", { choice: "required", priority: true }],
      [
        "chat-function",
        {
          choice: { type: "function", function: { name: "demo" } },
          priority: true,
        },
      ],
      [
        "chat-custom",
        {
          choice: { type: "custom", custom: { name: "demo" } },
          priority: true,
        },
      ],
      [
        "chat-allowed",
        {
          choice: {
            type: "allowed_tools",
            allowed_tools: {
              mode: "auto",
              tools: [{ type: "function", function: { name: "demo" } }],
            },
          },
          priority: true,
        },
      ],
    ]);
    let fault = "";
    let dispatched = false;
    const standard: typeof implementation = {
      ...implementation,
      auth: fixtureAuth,
      id: third,
      getModels: () =>
        !dispatched
          ? [model]
          : fault === "missing"
            ? []
            : fault === "rebind"
              ? [{ ...model, api: "anthropic-messages" }]
              : [model],
      streamSimple: (m, c, o) => {
        dispatched = true;
        if (fault === "rebind")
          return anthropicMessagesApi().streamSimple(
            { ...m, api: "anthropic-messages", baseUrl: root },
            c,
            { ...o, apiKey: "test" },
          );
        return protocol === "openai-completions"
          ? openAICompletionsApi().streamSimple(m, c, { ...o, apiKey: "test" })
          : implementation.streamSimple(
              { ...m, provider: implementation.id },
              c,
              {
                ...o,
                transport: "sse",
                apiKey: codex ? `test.${testAccount}.test` : "test",
              },
            );
      },
    };
    models.setProvider(standard);
    if (!codex)
      for (const thing of [first, second]) {
        await host.root(
          async (c) => {
            const ref = await c.get(AxonHub.contract, { workspace, thing });
            await ref.replaceOverrides!(
              batch(ref.settings!.value, [
                { id: "a", overrides: { api: protocol } },
              ]),
              c,
            );
          },
          ctx,
          { principal: maker },
        );
        await host.root(
          async (c) => {
            const directory = await c.get(SessionModels, {
              workspace,
              agents: "own",
            });
            await until(directory.complete, Boolean, within("models", c));
            const current = (await directory.definition!(
              { provider: thing, model: ids.model("a") },
              c,
            )) as Model<Api>;
            assert.equal(current.api, protocol);
            assert.equal(current.provider, axon.id);
            const ref = await c.get(AxonHub.contract, { workspace, thing });
            const { auth } = await ref.authorize!({}, c);
            models.setProvider({
              ...axon,
              auth: fixtureAuth,
              id: thing,
              getModels: () => [{ ...current, provider: thing }],
              streamSimple: (m, c, o) =>
                axon.streamSimple({ ...m, provider: axon.id }, c, {
                  ...o,
                  ...auth,
                }),
            });
          },
          ctx,
          { principal: agent },
        );
      }
    let concurrent = false;
    const enabled = new Set<string>();
    const rules = new Map<string, string[]>(
      [third, first, second].map((id) => [id, ["^a$"]]),
    );
    const originals: Record<string, unknown>[] = [];
    const snapshots: string[] = [];
    function compare(priority: boolean, index = -1) {
      const before = originals.at(index);
      assert.ok(before);
      assert.deepEqual(
        bodies.at(index),
        priority ? { ...before, service_tier: "priority" } : before,
      );
    }
    const seen: RequestKey[] = [];
    const registry = createRegistry();
    registry.install(
      defineExtension({
        name: "fast",
        hooks: [
          hook(GenerationTask, {
            async beforeProviderRequest(
              { payload, model: captured },
              api,
              context,
            ) {
              if (retryPending && originals.length === 1) {
                const entries = await api.entries(
                  { order: "ascending" },
                  10,
                  undefined,
                  context,
                );
                failureSeen = entries.items.some(
                  (e) =>
                    e.kind === "pi.assistant" &&
                    e.byTaskId === api.taskId &&
                    e.model?.some(
                      (m) => m.role === "assistant" && m.stopReason === "error",
                    ),
                );
              }
              // Anthropic 的 beta 头可被覆盖，fallbacks 独立出现在报文中。
              const body =
                fault === "fallbacks"
                  ? {
                      model: "a",
                      stream: true,
                      max_tokens: 1,
                      messages: [{ role: "user", content: "hello" }],
                      fallbacks: [{ model: "b" }],
                    }
                  : { ...Object(payload) };
              if (fault === "string-input") body.input = "hello";
              const choice = choices.get(fault);
              if (choice) {
                body.tool_choice = choice.choice;
                body.messages = [
                  { role: "user", content: [{ type: "text", text: "hello" }] },
                ];
              }
              if (fault === "conflict") body.model = "unexpected";
              if (fault === "image" || fault === "image_url")
                body.messages = [
                  {
                    role: "user",
                    content: [
                      fault === "image"
                        ? {
                            type: "image",
                            source: {
                              type: "base64",
                              media_type: "image/png",
                              data: "test",
                            },
                          }
                        : {
                            type: "image_url",
                            image_url: { url: "data:image/png;base64,test" },
                          },
                    ],
                  },
                ];
              if (fault === "tool_addition" || fault === "tool_removal")
                body.messages = [
                  {
                    role: "system",
                    content: [
                      {
                        type: fault,
                        tool:
                          fault === "tool_addition"
                            ? {
                                type: "tool_definition",
                                definition: {
                                  name: "sample",
                                  input_schema: { type: "object" },
                                },
                              }
                            : { type: "tool_reference", name: "sample" },
                      },
                    ],
                  },
                ];
              if (fault === "schema" || fault === "function") {
                const parameters = { type: "object", properties: {} };
                body.tools =
                  fault === "schema"
                    ? [{ name: "sample", input_schema: parameters }]
                    : [
                        {
                          type: "function",
                          function: { name: "sample", parameters },
                        },
                      ];
                body.messages = [
                  { role: "user", content: [{ type: "text", text: "hello" }] },
                ];
                if (fault === "function")
                  body.messages.push(
                    {
                      role: "assistant",
                      tool_calls: [
                        {
                          id: "call",
                          type: "function",
                          function: { name: "sample", arguments: "{}" },
                        },
                      ],
                    },
                    { role: "tool", tool_call_id: "call", content: "ok" },
                  );
              }
              if (fault === "redacted")
                body.messages = [
                  {
                    role: "assistant",
                    content: [{ type: "redacted_thinking", data: "test" }],
                  },
                ];
              if (concurrent && !fault) body.service_tier = "flex";
              originals.push(JSON.parse(JSON.stringify(body)));
              const live = api.models.getModel(captured.provider, captured.id);
              snapshots.push(`${captured.api}/${live?.api}`);
              return { payload: body };
            },
          }),
          fastHook(agent.session, async (key) => {
            seen.push(key);
            if (
              !enabled.has(key.conversation) ||
              !eligible(rules.get(key.provider) ?? [], key.model, key.api)
            )
              return false;
            if (fault === "failed") throw Error("offline");
            if (key.provider === third) return true;
            return host.root(
              async (c) => {
                const directory = await c.get(SessionModels, {
                  workspace,
                  agents: "own",
                });
                await until(directory.complete, Boolean, within("models", c));
                const current = (await directory.definition!(
                  {
                    provider: key.provider === first ? first : second,
                    model: ids.model("a"),
                  },
                  c,
                )) as Model<Api>;
                return current.api === key.api;
              },
              ctx,
              { principal: agent },
            );
          }),
        ],
      }),
    );
    const harness = await Harness.open(
      new MemoryStorage(),
      {
        models,
        registry,
        settings: {
          retry: { enabled: retryFirst, maxRetries: 1, baseDelayMs: 1 },
        },
      },
      ctx,
    );
    t.after(() => harness.close(ctx));
    const initial = await harness.root(ctx, {
      agent: { model: { provider: third, modelId: "a" } },
    });
    // 即使请求回调时已开启，首发也必须原样传递。
    enabled.add(String(initial.id));
    await (
      await initial.submit({ type: "input", content: "first" }, ctx)
    ).wait(ctx);
    retryPending = false;
    const attempts = retryFirst ? 2 : 1;
    assert.equal(bodies.length, attempts);
    assert.equal(seen.length, attempts);
    assert.equal(originals.length, attempts);
    assert.equal(failureSeen, retryFirst);
    for (let i = 0; i < attempts; i++) compare(false, i);
    originals.length = 0;
    bodies.length = routes.length = seen.length = 0;
    for (const provider of codex ? [third] : [third, first, second]) {
      const agentConfig = { model: { provider, modelId: "a" } };
      const conversation =
        provider === third
          ? await harness.root(ctx, { agent: agentConfig })
          : await harness.createConversation(
              { ownership: { kind: "ownerless" }, agent: agentConfig },
              ctx,
            );
      enabled.add(String(conversation.id));
      const result = await (
        await conversation.submit(
          { type: "input", content: [{ type: "text", text: "hello" }] },
          ctx,
        )
      ).wait(ctx);
      compare(true);
      assert.equal(seen.at(-1)?.provider, provider, JSON.stringify(result));
      assert.equal(seen.at(-1)?.session, agent.session);
      assert.equal(seen.at(-1)?.conversation, String(result.conversationId));
      assert.equal(
        bodies.at(-1)?.service_tier,
        "priority",
        JSON.stringify(result),
      );
    }
    assert.equal(new Set(seen.map((x) => x.conversation)).size, codex ? 1 : 3);
    assert.deepEqual(
      routes,
      Array(codex ? 1 : 3).fill(
        codex
          ? "/v1/codex/responses"
          : protocol === "openai-completions"
            ? "/v1/chat/completions"
            : "/v1/responses",
      ),
    );
    // 新出现的连接没有任何确认规则，不能沿用相同模型 ID 的允许结果。
    const unknown = "unconfigured";
    models.setProvider({
      ...standard,
      id: unknown,
      getModels: () => [{ ...model, provider: unknown }],
    });
    await initial.configure(
      { model: { provider: unknown, modelId: "a" } },
      ctx,
    );
    const previous = bodies.length;
    // 即使请求回调时已开启，首发也必须原样传递。
    enabled.add(String(initial.id));
    await (
      await initial.submit({ type: "input", content: "unknown" }, ctx)
    ).wait(ctx);
    assert.equal(seen.at(-1)?.provider, unknown);
    assert.equal(bodies.length, previous + 1);
    compare(false);
    await initial.configure({ model: { provider: third, modelId: "a" } }, ctx);
    if (!codex) {
      // 同一对话依次使用两条连接，第二条关闭规则后不得沿用第一条的资格。
      const switchTo = async (provider: string, priority: boolean) => {
        await initial.configure({ model: { provider, modelId: "a" } }, ctx);
        const count = bodies.length;
        await (
          await initial.submit({ type: "input", content: "switch" }, ctx)
        ).wait(ctx);
        assert.equal(bodies.length, count + 1);
        compare(priority);
        assert.equal(seen.at(-1)?.conversation, String(initial.id));
      };
      if (protocol === "openai-responses") {
        fault = "string-input";
        await switchTo(first, true);
        assert.equal(bodies.at(-1)?.input, "hello");
        fault = "";
      }
      rules.set(second, []);
      await switchTo(first, true);
      await switchTo(second, false);
      rules.set(second, ["^a$"]);
      await switchTo(second, true);
      enabled.delete(String(initial.id));
      await switchTo(second, false);
      enabled.add(String(initial.id));
      await switchTo(third, true);
      const catalogApi = () =>
        host.root(
          async (c) => {
            const directory = await c.get(SessionModels, {
              workspace,
              agents: "own",
            });
            await until(directory.complete, Boolean, within("catalog", c));
            return (
              (await directory.definition!(
                { provider: first, model: ids.model("a") },
                c,
              )) as Model<Api>
            ).api;
          },
          ctx,
          { principal: agent },
        );
      assert.equal(await catalogApi(), protocol);
      // 已加载的 worker 仍使用旧定义，服务端已切换。
      await host.root(
        async (c) => {
          const ref = await c.get(AxonHub.contract, {
            workspace,
            thing: first,
          });
          await ref.replaceOverrides!(
            batch(ref.settings!.value, [
              { id: "a", overrides: { api: "anthropic-messages" } },
            ]),
            c,
          );
        },
        ctx,
        { principal: maker },
      );
      assert.equal(await catalogApi(), "anthropic-messages");
      const beforeStale = bodies.length;
      const stale = await harness.createConversation(
        {
          ownership: { kind: "ownerless" },
          agent: { model: { provider: first, modelId: "a" } },
        },
        ctx,
      );
      enabled.add(String(stale.id));
      await (
        await stale.submit({ type: "input", content: "stale" }, ctx)
      ).wait(ctx);
      assert.equal(bodies.length, beforeStale + 1);
      compare(false);
      assert.equal(snapshots.at(-1), `${protocol}/${protocol}`);
      // 同一个已加载连接授权时重取服务端定义，Durable 捕获值仍是旧协议。
      const loaded = models.getModel(first, "a")!;
      let rebound = loaded;
      const now = await catalogApi();
      models.setProvider({
        ...axon,
        id: first,
        auth: fixtureAuth,
        getModels: () => [rebound],
        streamSimple: (m, c, o) => {
          rebound = { ...m, api: now, baseUrl: root };
          return anthropicMessagesApi().streamSimple(
            { ...rebound, api: "anthropic-messages" },
            c,
            { ...o, apiKey: "test" },
          );
        },
      });
      await (
        await stale.submit({ type: "input", content: "rebind" }, ctx)
      ).wait(ctx);
      assert.equal(bodies.length, beforeStale + 2);
      assert.match(routes.at(-1)!, /messages/);
      assert.equal(snapshots.at(-1), `${protocol}/${now}`);
      assert.equal(await catalogApi(), now);
      compare(false);
      assert.equal(bodies.at(-1)?.service_tier, undefined);
    }
    concurrent = true;
    const main = await harness.root(ctx);
    const other = await harness.createConversation(
      {
        ownership: { kind: "ownerless" },
        agent: { model: { provider: third, modelId: "a" } },
      },
      ctx,
    );
    await Promise.all(
      [main, other].map(async (conversation, index) => {
        await (
          await conversation.submit(
            { type: "input", content: `parallel-${index}` },
            ctx,
          )
        ).wait(ctx);
      }),
    );
    for (const body of bodies.slice(-2)) {
      const on = JSON.stringify(body).includes("parallel-0");
      const before = originals
        .slice(-2)
        .find((b) =>
          JSON.stringify(b).includes(on ? "parallel-0" : "parallel-1"),
        );
      assert.ok(before);
      assert.deepEqual(
        body,
        on ? { ...before, service_tier: "priority" } : before,
      );
    }
    const requests = bodies
      .slice(-2)
      .sort((a) => (JSON.stringify(a).includes("parallel-0") ? -1 : 1));
    assert.match(JSON.stringify(requests[0]), /parallel-0/);
    assert.match(JSON.stringify(requests[1]), /parallel-1/);
    assert.equal(requests[0]?.service_tier, "priority");
    assert.equal(requests[1]?.service_tier, "flex");
    if (protocol === "openai-completions")
      for (const scenario of [
        "missing",
        "rebind",
        "conflict",
        ...choices.keys(),
        "fallbacks",
        "schema",
        "tool_addition",
        "tool_removal",
        "function",
        "redacted",
        "image",
        "image_url",
        "failed",
      ]) {
        dispatched = false;
        fault = scenario;
        const count = bodies.length;
        await (
          await main.submit({ type: "input", content: scenario }, ctx)
        ).wait(ctx);
        assert.equal(bodies.length, count + 1, scenario);
        compare(
          choices.get(scenario)?.priority ??
            (scenario === "image_url" || scenario === "function"),
        );
        if (scenario === "missing")
          assert.equal(snapshots.at(-1), `${protocol}/undefined`);
        if (scenario === "rebind") {
          assert.match(routes.at(-1)!, /messages/);
          assert.equal(snapshots.at(-1), `${protocol}/anthropic-messages`);
        }
        if (scenario === "conflict")
          assert.equal(bodies.at(-1)?.model, "unexpected");
      }
  });
}

test("首发历史查询失败不改写，取消时无论查询抛错还是返回都传播宿主信号", async () => {
  const { handlers } = fastHook(ids.session("cancel"), async () => true);
  const before = (handlers as GenerationHooks).beforeProviderRequest;
  const model = {
    provider: "test",
    id: "a",
    api: "openai-completions",
  } as Model<Api>;
  const payload = { model: "a", stream: true, messages: [] };
  for (const outcome of ["error", "abort-throw", "abort-return"]) {
    const controller = new AbortController();
    const api = {
      conversationId: ROOT_CONVERSATION_ID,
      models: { getModel: () => model },
      entries: async () => {
        if (outcome === "error") throw Error("unavailable");
        controller.abort();
        if (outcome === "abort-throw") controller.signal.throwIfAborted();
        return { items: [{ kind: "pi.assistant" }] };
      },
    } as unknown as HookApi;
    const run = async () =>
      before({ model, payload }, api, {
        ...ctx,
        abortSignal: controller.signal,
      });
    if (outcome === "error") assert.equal(await run(), undefined);
    else await assert.rejects(run, (err) => err === controller.signal.reason);
  }
});
