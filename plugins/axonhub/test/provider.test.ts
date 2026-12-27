import { normalizeContext } from "@earendil-works/pi-roam/v1/worker";
import { provider as requests } from "../worker.ts";
import type { Model, Api } from "@earendil-works/pi-roam/v1";
import { readFile } from "node:fs/promises";
import { changeBasic, sparse } from "../compose.ts";
import { backup } from "../transfer.ts";
import { normalizeRoot } from "../server.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { setup } from "./setup.ts";
import { createLanguage } from "@earendil-works/pi-roam/v1";
import { batch, AxonHub, messages } from "../plugin.ts";
test("服务端密钥与目录隔离", async (t) => {
  const {
    host,
    workspace,
    provider: thing,
    maker,
    connect,
    agent,
    server,
    reader,
    mock,
  } = await setup(t);
  const other = await connect("second-test-key");
  await host.root(
    async (ctx) => {
      for (const [id, key] of [
        [thing, "mock-private-key"],
        [other, "second-test-key"],
      ] as const) {
        const ref = await ctx.get(AxonHub.contract, { workspace, thing: id });
        assert.equal((await ref.authorize!({}, ctx)).auth.apiKey, key);
      }
    },
    context,
    { principal: agent },
  );
  await host.root(
    async (ctx) => {
      const ref = await ctx.get(AxonHub.contract, { workspace, thing });
      assert.equal(ref.authorize, undefined);
      assert.equal(ref.settings, undefined);
      assert.equal(ref.refreshModels, undefined);
      assert.equal(ref.setModelEnabled, undefined);
      assert.equal(ref.replaceOverrides, undefined);
      const hold = await ref.models.watch(ctx);
      const now = Date.now;
      const clock = t.mock.method(Date, "now", () => now() + 1800001);
      mock.status = 503;
      await ref.checkCatalog!({}, ctx);
      const failure = ref.problem!.value!;
      const show = (locale: string) =>
        messages
          .in(
            createLanguage(
              locale,
              { catalogs: new Map(), own: new Map(), locales: [] },
              () => {},
            ),
          )
          .render(failure);
      assert.match(show("en"), /request failed.*503/);
      assert.match(show("zh-Hans"), /请求失败.*503/);
      assert.equal(hold.value.rows.length, 2);
      clock.mock.restore();
      await hold.stop();
    },
    context,
    { principal: reader },
  );
  await host.root(
    async (ctx) => {
      const ref = await ctx.get(AxonHub.contract, { workspace, thing });
      assert.equal(ref.settings!.value.rows.length, 2);
      const at = ref.modelsRefreshedAt.value;
      mock.status = 200;
      for (const record of [
        { id: "mock-private-key", type: "chat" },
        { id: "safe", name: "Bearer " + "mock-private-key", type: "chat" },
      ]) {
        mock.data = [record];
        await assert.rejects(
          ref.refreshModels!({}, ctx),
          /Could not read the model catalog/,
        );
        assert.deepEqual(ref.modelsRefreshedAt.value, at);
        assert(ref.settings!.value.problem);
        const list = await ref.models.watch(ctx);
        assert.doesNotMatch(
          JSON.stringify([
            ref.settings!.value,
            ref.problem!.value,
            list.value,
            ref.info.value,
            server.world.errors,
          ]),
          /mock-private-key/,
        );
        await list.stop();
      }
      assert(!(await readFile(server.world.path)).includes("mock-private-key"));
      mock.status = 401;
      await assert.rejects(ref.refreshModels!({}, ctx), /401/);
      assert.deepEqual(ref.modelsRefreshedAt.value, at);
      assert.match(
        messages.in(undefined).render(ref.settings!.value.problem!),
        /401/,
      );
      assert.equal(ref.settings!.value.rows.length, 2);
      assert.doesNotMatch(
        JSON.stringify(server.world.errors),
        /mock-private-key/,
      );
      assert.doesNotMatch(
        JSON.stringify(ref.settings!.value),
        /mock-private-key/,
      );
    },
    context,
    { principal: maker },
  );
});
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { until } from "@earendil-works/pi-roam/v1";
import {
  ids,
  within,
  modelProviderCases,
} from "@earendil-works/pi-roam/v1/testing";
import { CredentialSignIns } from "@earendil-works/pi-roam/v1/server/auth";
import { flowOf } from "@earendil-works/pi-roam/v1/auth";
test("首次订阅与设置刷新共享目录，覆盖进入新会话定义", async (t) => {
  const {
    host,
    workspace,
    provider: thing,
    maker,
    mock,
    agent,
  } = await setup(t);
  await host.root(
    async (ctx) => {
      const ref = await ctx.get(AxonHub.contract, { workspace, thing });
      assert.equal(ref.info.value.status, "signedIn");
      const original = Date.now;
      const clock = t.mock.method(Date, "now", () => original() + 1800001);
      const before = mock.calls;
      const list = await ref.models.watch(ctx);
      assert.equal(mock.calls, before + 1);
      const second = await ref.models.watch(ctx);
      assert.equal(mock.calls, before + 1);
      await ref.checkCatalog!({}, ctx);
      assert.equal(mock.calls, before + 1);
      clock.mock.restore();
      const later = t.mock.method(Date, "now", () => original() + 3600005);
      await ref.checkCatalog!({}, ctx);
      assert.equal(mock.calls, before + 2);
      await ref.checkCatalog!({}, ctx);
      assert.equal(mock.calls, before + 2);
      later.mock.restore();
      await ref.replaceOverrides!(
        batch(ref.settings!.value, [
          { id: "a", overrides: { maxTokens: 444, api: "openai-responses" } },
        ]),
        ctx,
      );
      await ref.refreshModels!({}, ctx);
      assert.equal(
        ref.settings!.value.rows.find((r) => r.id === "a")?.overrides.maxTokens,
        444,
      );
      await second.stop();
      await list.stop();
    },
    context,
    { principal: maker },
  );
  await host.root(
    async (ctx) => {
      const session = await ctx.get(SessionModels, {
        workspace,
        agents: "own",
      });
      await until(session.complete, Boolean, within("模型加载", ctx));
      const model = await session.definition!(
        { provider: thing, model: ids.model("a") },
        ctx,
      );
      assert.partialDeepStrictEqual(model, {
        maxTokens: 444,
        api: "openai-responses",
      });
    },
    context,
    { principal: agent },
  );
});

test("换密钥时旧会话暂停授权，失败后刷新恢复", async (t) => {
  const {
    host,
    workspace,
    provider: thing,
    maker,
    mock,
    agent,
    server,
  } = await setup(t);
  await server.role(
    workspace,
    thing,
    { kind: "agent", session: agent.session },
    "admin",
  );
  const attempt = await host.root(async (ctx) => {
    const login = await ctx.get(CredentialSignIns, { person: maker.person });
    const id = await login.start(
      { flow: flowOf(AxonHub), method: "api_key", thing },
      ctx,
    );
    const a = await until(
      login.attempt,
      (a) => a?.status === "working" && !!a.prompt,
      within("输入密钥", ctx),
    );
    assert(a?.status === "working" && a.prompt);
    await login.answer({ prompt: a.prompt.prompt, value: "new-key" }, ctx);
    await until(
      login.attempt,
      (a) => a?.status === "done",
      within("完成登录", ctx),
    );
    return id;
  }, context);
  await host.root(
    async (ctx) => {
      const ref = await ctx.get(AxonHub.contract, { workspace, thing });
      await host.root(
        async (worker) => {
          const old = await worker.get(AxonHub.contract, { workspace, thing });
          const session = await worker.get(SessionModels, {
            workspace,
            agents: "own",
          });
          await until(session.complete, Boolean, within("会话加载", worker));
          const get = async (id: string) =>
            (await session.definition!(
              { provider: thing, model: ids.model(id) },
              worker,
            )) as Model<Api>;
          const prior = await get("a");
          const send = async (model: Model<Api>) =>
            requests
              .streamSimple(
                model,
                normalizeContext({
                  messages: [
                    { role: "user", content: "hi", timestamp: Date.now() },
                  ],
                }),
                (await old.authorize!({}, worker)).auth,
              )
              .result();
          const started = Promise.withResolvers<void>(),
            release = Promise.withResolvers<void>();
          mock.status = 401;
          mock.wait = () => {
            started.resolve();
            return release.promise;
          };
          // 切换另一个 ID 后再取版本，确保旧批次只因换钥失效。
          const { revision, snapshot } = ref.settings!.value;
          await ref.setModelEnabled!(
            { id: "b", enabled: false, revision, snapshot },
            ctx,
          );
          const saved = { id: "a", overrides: { name: "saved" } };
          await ref.replaceOverrides!(batch(ref.settings!.value, [saved]), ctx);
          const checkPending = async () => {
            const state = ref.settings!.value;
            assert.deepEqual(state.removed, []);
            assert.deepEqual(backup(state).models, [saved]);
            await assert.rejects(
              ref.replaceOverrides!(
                batch(state, [{ id: "a", overrides: {} }]),
                ctx,
              ),
              { details: { message: messages.message("badModel") } },
            );
          };
          const stale = batch(ref.settings!.value, [
            { id: "a", overrides: { name: "old" } },
          ]);
          const pending = ref.signInAgain!({ attempt }, ctx);
          await Promise.race([started.promise, pending]);
          await checkPending();
          await assert.rejects(ref.replaceOverrides!(stale, ctx));
          await assert.rejects(
            old.agentUpdate!(
              {
                revision: stale.revision,
                snapshot: stale.snapshot,
                changes: [{ model: "a", set: { name: "old" } }],
              },
              worker,
            ),
            /Query again/,
          );
          await assert.rejects(old.authorize!({}, worker));
          release.resolve();
          await pending;
          await checkPending();
          assert.deepEqual(ref.settings!.value.disabledModels, ["b"]);

          await assert.rejects(old.authorize!({}, worker));
          mock.status = 200;
          mock.data = [{ id: "b", type: "chat" }];
          await ref.refreshModels!({}, ctx);
          assert.deepEqual(ref.settings!.value.disabledModels, ["b"]);
          await ref.setModelEnabled!(
            {
              id: "b",
              enabled: true,
              revision: ref.settings!.value.revision,
              snapshot: ref.settings!.value.snapshot,
            },
            ctx,
          );
          assert.equal(
            (await old.authorize!({}, worker)).auth.apiKey,
            "new-key",
          );
          // 模拟尚未收到列表变化的旧请求，再等待同一会话完成同步。
          assert.equal((await send(prior)).stopReason, "error");
          assert.deepEqual(mock.rejected, ["a"]);
          const list = await old.models.watch(worker);
          assert.deepEqual(
            list.value.rows.map((r) => r.model),
            ["b"],
          );
          await list.stop();

          const count = mock.requests;
          const retry = async (model: Model<Api>) => send(await get(model.id));
          await assert.rejects(retry(prior), {
            code: "pi.providers.not-offered",
          });
          assert.equal(mock.requests, count);
          assert.equal((await send(await get("b"))).stopReason, "stop");
        },
        context,
        { principal: agent },
      );
    },
    context,
    { principal: maker },
  );
});
modelProviderCases("AxonHub", setup);

test("根地址保留路径前缀，拒绝空查询与片段", () => {
  for (const suffix of ["?", "#", "?abc", "#abc"])
    assert.throws(() => normalizeRoot("https://example.org/path" + suffix));
  assert.equal(
    normalizeRoot("https://example.org/path/"),
    "https://example.org/path",
  );
});
import { ModelProviderPromptCache } from "@earendil-works/pi-roam/v1/providers";
import { preview } from "../compose.ts";
test("原子覆盖、目录及配置修订、下架与缓存档位权限", async (t) => {
  const {
    host,
    workspace,
    provider: thing,
    reader,
    maker,
    agent,
    mock,
  } = await setup(t);
  const a = {
    id: "a",
    overrides: {
      compat: { supportsAdditionalTools: true },
      promptCache: { short: 300 },
    },
  };
  const expected = await host.root(
    async (ctx) => {
      const ref = await ctx.get(AxonHub.contract, { workspace, thing });
      const state = () => ref.settings!.value;
      const submit = ref.replaceOverrides!;
      const first = batch(state(), [a], "import");
      await assert.rejects(
        submit(
          batch(state(), [a, { id: "b", overrides: { maxTokens: 0 } }]),
          ctx,
        ),
        { details: { message: messages.message("badConfig") } },
      );
      assert.deepEqual(state().rows.find((r) => r.id === "a")!.overrides, {});
      for (const mode of ["edit", "import", "restore"] as const) {
        for (const bad of [
          { promptCache: { unexpected: 4 } },
          { compat: { chatTemplateKwargs: { "API-Key": "demo" } } },
          { inputLimits: { images: { bad: 1 } } },
        ]) {
          await assert.rejects(
            submit(
              batch(
                state(),
                [a, { id: "b", overrides: JSON.parse(JSON.stringify(bad)) }],
                mode,
              ),
              ctx,
            ),
            { details: { message: messages.message("badConfig") } },
          );
          assert.equal(state().revision, first.revision);
        }
      }
      await submit(first, ctx);
      await assert.rejects(submit(first, ctx), {
        message: /Preview again/,
        details: { message: messages.message("stale") },
      });
      const stale = batch(state(), [a]);
      mock.data = [];
      await ref.refreshModels!({}, ctx);
      assert.deepEqual(state().removed, [a]);
      mock.status = 503;
      await assert.rejects(ref.refreshModels!({}, ctx));
      assert.deepEqual(state().removed, [a]);
      mock.status = 200;
      mock.data = [{ id: "b", type: "chat" }];
      await ref.refreshModels!({}, ctx);
      await assert.rejects(submit(stale, ctx));
      assert.deepEqual(state().removed, [a]);
      await submit(batch(state(), [{ id: "a", overrides: {} }]), ctx);
      assert.deepEqual(state().removed, []);
      await assert.rejects(submit(batch(state(), [a], "import"), ctx));
      await submit(batch(state(), [a], "restore"), ctx);
      assert.equal(state().rows.length, 1);
      mock.data.push({ id: "a", type: "chat" });
      await ref.refreshModels!({}, ctx);
      assert.equal(state().removed.length, 0);
      return preview(state().root, state().rows.find((r) => r.id === "a")!)
        .model;
    },
    context,
    { principal: maker },
  );
  await host.root(
    async (ctx) => {
      const ref = await ctx.get(AxonHub.contract, { workspace, thing });
      assert.equal(ref.settings, undefined);
      assert.equal(ref.replaceOverrides, undefined);
      const cache = await ctx.get(ModelProviderPromptCache, {
        provider: thing,
      });
      assert.deepEqual(
        await until(cache.tiers, (x) => x.length > 0, within("缓存档位", ctx)),
        [{ retention: "short", seconds: 300 }],
      );
    },
    context,
    { principal: reader },
  );
  await host.root(
    async (ctx) => {
      const session = await ctx.get(SessionModels, {
        workspace,
        agents: "own",
      });
      await until(session.complete, Boolean, within("定义", ctx));
      assert.deepEqual(
        await session.definition!(
          { provider: thing, model: ids.model("a") },
          ctx,
        ),
        expected,
      );
    },
    context,
    { principal: agent },
  );
});

test("Agent 下级 Admin、连接授权及撤销互不混淆", async (t) => {
  const { server, agent, maker, workspace, connect } = await setup(t);
  const party = { kind: "agent" as const, session: agent.session };
  await server.role(
    server.pi,
    server.pi,
    { kind: "person", person: maker.person },
    "editor",
  );
  const parent = await connect("upper-test", server.pi),
    other = await connect("other-test", server.pi);
  await server.role(workspace, workspace, party, "admin");
  async function check(id: typeof parent, allowed: boolean) {
    await server.holding(agent, workspace, id, async (ref, ctx) => {
      assert.ok(await ref.authorize!({}, ctx));
      assert.equal(!!ref.agentConfig, allowed);
      assert.equal(!!ref.agentUpdate, allowed);
      assert(
        !ref.settings &&
          !ref.replaceOverrides &&
          !ref.startReplacement &&
          !ref.signInAgain,
      );
      if (allowed) {
        const { revision, snapshot } = await ref.agentConfig!({}, ctx);
        await ref.agentUpdate!(
          {
            revision,
            snapshot,
            changes: [{ model: "a", set: { maxTokens: 77 } }],
          },
          ctx,
        );
      }
    });
  }
  await check(parent, false);
  await server.role(server.pi, parent, party, "admin");
  await check(parent, true);
  await check(other, false);
  await server.role(server.pi, parent, party, undefined);
  await check(parent, false);
});

test("Agent 预览、原子提交、Web 并发与目录失效", async (t) => {
  const { server, workspace, provider, agent, maker, mock } = await setup(t);
  const party = { kind: "agent" as const, session: agent.session };
  await server.role(workspace, provider, party, "admin");
  await server.holding(agent, workspace, provider, async (ref, ctx) => {
    const query = () => ref.agentConfig!({ model: "a" }, ctx);
    const { revision, snapshot } = await query();
    const first = { model: "a", enabled: false, set: { maxTokens: 123 } };
    const args = {
      revision,
      snapshot,
      changes: [first, { model: "b", set: { reasoning: true } }],
    };
    const update = (b: import("../plugin.ts").AgentUpdate) =>
      ref.agentUpdate!(b, ctx);
    for (const bad of [
      first,
      { model: "x", set: { name: "test" } },
      { model: "b", set: { maxTokens: 0 } },
      {
        model: "b",
        set: { compat: { supportsStore: true, apiKey: "SENSITIVE" } },
      },
    ])
      await assert.rejects(
        update({ ...args, changes: [first, bad] }),
        (e) => !String(e).includes("SENSITIVE"),
      );
    const initial = await query();
    assert.equal(initial.result.enabled, true);
    for (const set of [
      { inputLimits: { bad: 10 } },
      { promptCache: { unexpected: 4 } },
      { compat: { chatTemplateKwargs: { "API-Key": "demo" } } },
    ]) {
      for (const preview of [true, false]) {
        await assert.rejects(
          update({
            ...args,
            preview,
            changes: [
              first,
              { model: "b", set: set as import("../overrides.ts").Override },
            ],
          }),
          /Item 2/,
        );
        assert.deepEqual(await query(), initial);
      }
    }
    const preview = await update({ ...args, preview: true });
    assert.equal((await query()).revision, revision);
    const saved = await update(args);
    assert.deepEqual(saved.result.reports, preview.result.reports);
    assert.equal(saved.revision, revision + 1);
    const now = { ...args, revision: saved.revision };
    assert.equal((await update(now)).revision, saved.revision);
    const view = await query();
    assert.deepEqual(view.result.overrides, { maxTokens: 123 });
    assert.equal(view.result.enabled, false);
    assert(!JSON.stringify(view).includes("mock-private-key"));
    await server.holding(maker, workspace, provider, async (web, c) => {
      await web.setModelEnabled!(
        { id: "a", enabled: true, revision: saved.revision, snapshot },
        c,
      );
      await assert.rejects(update(now), /Query again/);
      assert.equal((await query()).result.enabled, true);
      await web.replaceOverrides!(
        batch(web.settings!.value, [{ id: "a", overrides: { name: "Web" } }]),
        c,
      );
      await assert.rejects(update(now), /Query again/);
      const fresh = { ...now, revision: (await query()).revision };
      mock.data = [{ id: "a", type: "chat" }];
      await web.refreshModels!({}, c);
      await assert.rejects(update({ ...fresh, preview: true }), /Query again/);
      await assert.rejects(
        update({ ...fresh, snapshot: (await query()).snapshot }),
        /unavailable/,
      );
      await assert.rejects(ref.agentConfig!({ model: "b" }, ctx));
      assert.deepEqual((await query()).result.overrides, { name: "Web" });
    });
  });
});

test("连接独立禁用、全关、下架与恢复后新会话解析", async (t) => {
  const {
    host,
    workspace,
    provider: thing,
    agent,
    maker,
    connect,
    mock,
  } = await setup(t);
  const other = await connect("other-key");
  const resolveA = () =>
    host.root(
      async (ctx) => {
        const session = await ctx.get(SessionModels, {
          workspace,
          agents: "own",
        });
        await until(session.complete, Boolean, within("加载模型", ctx));
        return session.definition!(
          { provider: thing, model: ids.model("a") },
          ctx,
        );
      },
      context,
      { principal: agent },
    );
  await host.root(
    async (ctx) => {
      const ref = await ctx.get(AxonHub.contract, { workspace, thing });
      const state = () => ref.settings!.value;
      const toggle = (id: string, enabled: boolean) =>
        ref.setModelEnabled!(
          {
            id,
            enabled,
            revision: state().revision,
            snapshot: state().snapshot,
          },
          ctx,
        );
      const list = await ref.models.watch(ctx);
      assert.equal(list.value.rows.length, 2);
      const stale = batch(state(), [{ id: "a", overrides: { name: "Test" } }]);
      await toggle("a", false);
      const rev = state().revision;
      await toggle("a", false);
      assert.equal(state().revision, rev);
      await assert.rejects(ref.replaceOverrides!(stale, ctx));
      await assert.rejects(toggle("missing", false));
      await toggle("b", false);
      assert.equal(ref.models.value.rows.length, 0);
      assert.equal(ref.info.value.status, "signedIn");
      assert.equal(state().rows.length, 2);
      assert.deepEqual(
        (await ctx.get(AxonHub.contract, { workspace, thing: other })).settings!
          .value.disabledModels,
        [],
      );
      await assert.rejects(resolveA(), /offers no model/);
      await ref.replaceOverrides!(batch(state(), stale.changes, "import"), ctx);
      mock.status = 503;
      await assert.rejects(ref.refreshModels!({}, ctx));
      assert.equal(ref.models.value.rows.length, 0);
      mock.status = 200;
      mock.data = [{ id: "new", type: "chat" }];
      await ref.refreshModels!({}, ctx);
      assert.deepEqual(
        ref.models.value.rows.map((r) => r.model),
        ["new"],
      );
      await assert.rejects(toggle("a", true));
      mock.data.push({ id: "a", type: "chat" });
      await ref.refreshModels!({}, ctx);
      assert.equal(ref.models.value.rows.length, 1);
      await toggle("a", true);
      assert.partialDeepStrictEqual(await resolveA(), { name: "Test" });
      await list.stop();
    },
    context,
    { principal: maker },
  );
});

test("禁用列表随备份整表替换，过期和非法批次原子拒绝", async (t) => {
  const { host, workspace, provider: thing, maker } = await setup(t);
  await host.root(
    async (ctx) => {
      const ref = await ctx.get(AxonHub.contract, { workspace, thing });
      const state = () => ref.settings!.value;
      const restore = (disabledModels: string[]) => ({
        ...batch(state(), [], "restore"),
        disabledModels,
      });
      const stale = restore([]);
      const save = ref.replaceOverrides!;
      await save(restore(["a"]), ctx);
      assert.deepEqual(state().disabledModels, ["a"]);
      await assert.rejects(save(stale, ctx));
      const changes = [{ id: "a", overrides: { name: "new" } }];
      for (const disabledModels of [[" "], ["x".repeat(201)], ["a", "a"]])
        await assert.rejects(
          save({ ...restore(disabledModels), changes }, ctx),
        );
      await assert.rejects(
        save({ ...batch(state(), changes, "import"), disabledModels: [] }, ctx),
      );
      await assert.rejects(
        save(
          {
            ...restore([]),
            changes: [{ id: "a", overrides: { maxTokens: 0 } }],
          },
          ctx,
        ),
      );
      assert.equal(state().revision, stale.revision + 1);
      assert.deepEqual(state().disabledModels, ["a"]);
      await save(batch(state(), changes, "import"), ctx);
      await save(batch(state(), changes, "restore"), ctx);
      assert.deepEqual(state().disabledModels, ["a"]);
      await save({ ...restore(["b", "gone"]), changes }, ctx);
      assert.deepEqual(state().disabledModels, ["b", "gone"]);
      assert.equal(state().rows.length, 2);
      await save(restore([]), ctx);
      assert.deepEqual(state().disabledModels, []);
      assert.equal(
        state().rows.find((r) => r.id === "a")!.overrides.name,
        "new",
      );
    },
    context,
    { principal: maker },
  );
});

test("同值异序的表单和 JSON 保存不改变修订，数组顺序改变仍写入", async (t) => {
  const { host, workspace, provider: thing, maker } = await setup(t);
  await host.root(
    async (ctx) => {
      const ref = await ctx.get(AxonHub.contract, { workspace, thing });
      const state = () => ref.settings!.value;
      const original = {
        name: "First",
        maxTokens: 128,
        input: ["text", "image"] as ("text" | "image")[],
      };
      const save = (overrides: import("../overrides.ts").Override) =>
        ref.replaceOverrides!(batch(state(), [{ id: "a", overrides }]), ctx);
      await save(original);
      const revision = state().revision;
      const restored = sparse(
        changeBasic(changeBasic(original, "name"), "name", "First"),
      );
      assert.notEqual(JSON.stringify(restored), JSON.stringify(original));
      await save(restored);
      await save({ input: ["text", "image"], maxTokens: 128, name: "First" });
      assert.equal(state().revision, revision);
      await save({ ...original, input: ["image", "text"] });
      assert.equal(state().revision, revision + 1);
    },
    context,
    { principal: maker },
  );
});
