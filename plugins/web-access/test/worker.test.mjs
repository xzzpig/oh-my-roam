import assert from "node:assert/strict";
import { test } from "node:test";
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, basename } from "node:path";
import { once } from "node:events";
import http from "node:http";
import {
  BACKGROUND_CONTEXT as context,
  ThingsList,
  Workspace,
  agentTool,
  callerKeyOf,
  idOf,
  sessionOf,
  until,
  uuidv7,
  withTicks,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import {
  makeWorkspace,
  Things,
  OneThing,
} from "@earendil-works/pi-roam/v1/server";
import {
  AgentConversation,
  AgentKind,
  SessionWorkspace,
} from "@earendil-works/pi-roam/v1/sessions";
import {
  callAnswer,
  ids,
  owner,
  person,
  TEST_MODEL_PROVIDER,
  testModelProvider,
  testServer,
  within,
} from "@earendil-works/pi-roam/v1/testing";
import { kind, service } from "../contract.ts";

async function listen(t, requests, beforeReply) {
  const server = http.createServer(async (req, res) => {
    requests.push(req.url);
    await beforeReply?.();
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        results: [
          {
            url: "https://example.org/",
            title: "Test page",
            content: "test evidence",
          },
        ],
      }),
    );
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return `http://127.0.0.1:${server.address().port}`;
}
async function main(session, ctx) {
  const list = await ctx.get(ThingsList, {
    workspace: session,
    kind: AgentKind.name,
    from: "",
  });
  const { rows } = await until(
    list.list,
    (v) => v.rows.length > 0,
    within("agent", ctx),
  );
  const agent = await ctx.get(AgentKind.contract, {
    workspace: session,
    thing: idOf(AgentKind, rows[0]),
  });
  const conversation = await until(
    agent.main,
    (v) => v !== null,
    within("conversation", ctx),
  );
  return ctx.get(AgentConversation, { session, conversation });
}

test(
  "real Worker search and standalone Editor probe reach only configured SearXNG",
  { timeout: 210000 },
  async (t) => {
    const requests = [],
      trap = [];
    let gate;
    const endpoint = await listen(t, requests, () => gate?.()),
      alternate = await listen(t, trap);
    for (const key of [
      "HTTP_PROXY",
      "HTTPS_PROXY",
      "ALL_PROXY",
      "SEARXNG_BASE_URL",
    ]) {
      const old = process.env[key];
      process.env[key] = alternate;
      t.after(() => {
        if (old === undefined) delete process.env[key];
        else process.env[key] = old;
      });
    }
    const dir = mkdtempSync(join(tmpdir(), "web-access-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const root = join(dir, "web-access");
    cpSync(new URL("../", import.meta.url), root, {
      recursive: true,
      filter: (path) =>
        !["node_modules", "test", ".git", "graph.json"].includes(
          basename(path),
        ),
    });
    const file = join(root, "plugin.json");
    writeFileSync(
      file,
      JSON.stringify({
        ...JSON.parse(readFileSync(file, "utf8")),
        default: "on",
      }),
    );
    const server = await testServer(
      { plugins: [root, TEST_MODEL_PROVIDER], idleMs: 180000 },
      context,
    );
    t.after(() => server.close(context));
    const user = await owner(server, context);
    const by = { kind: "person", person: user.person };
    const { pi, home, thing } = await server.host.root(async (ctx) => {
      const things = await ctx.get(Things, {}),
        pi = await things.pi({}, ctx);
      const { workspace: home } = await makeWorkspace(
        things,
        Project,
        { workspace: pi, name: "Test", input: { folder: ids.folder(dir) }, by },
        ctx,
      );
      const thing = await until(
        (await ctx.get(OneThing, { kind: kind.name })).thing,
        (v) => !!v,
        within("seed", ctx),
      );
      return { pi, home, thing };
    }, context);
    const as = async (who, fn) =>
      (await server.client(who, context)).root(fn, context);
    const config = (who, fn) =>
      as(who, async (ctx) =>
        fn(await ctx.get(kind.contract, { workspace: pi, thing }), ctx),
      );
    const instance = await as(
      user,
      async (ctx) =>
        (
          await (
            await ctx.get(Workspace, { workspace: home })
          ).makeThing(
            {
              kind: service.name,
              name: "Search instance",
              input: { provider: "searxng", endpoint },
            },
            ctx,
          )
        ).thing,
    );
    const withInstance = (who, fn) =>
      as(who, async (ctx) =>
        fn(
          await ctx.get(service.contract, { workspace: home, thing: instance }),
          ctx,
        ),
      );
    const probe = (who) => withInstance(who, (ref, ctx) => ref.probe({}, ctx));
    const editor = await person(
      server,
      { name: "Editor", in: [pi], role: "editor" },
      context,
    );
    const viewer = await person(
      server,
      { name: "Viewer", in: [pi], role: "viewer" },
      context,
    );
    await withInstance(viewer, async (ref) =>
      assert.equal(ref.probe, undefined),
    );
    assert.equal((await probe(editor)).success, false);
    assert.equal(requests.length, 0);
    const initial = await config(user, (ref, ctx) => ref.effective({}, ctx));
    const inherit = { use: "inherit", fetch: "inherit" };
    const restrict = (who, policy) =>
      config(who, (ref, ctx) => ref.restrict(policy, ctx));
    const route = (selected, timeout = 120, fetchPages = false) =>
      config(user, (ref, ctx) =>
        ref.configure(
          {
            routing: {
              ...initial.routing,
              selected,
              fetchPages,
              primary: instance,
              timeout,
            },
          },
          ctx,
        ),
      );
    await route([instance]);
    const script = [
      callAnswer("codemode", {
        code: `return await tools.${agentTool(kind.name, "web_search")}({query:'fixture',provider:'${instance}'})`,
      }),
      "Done.",
    ];
    const provider = await testModelProvider(
      server,
      { workspace: home, by: user, script },
      context,
    );
    const model = { provider, model: ids.model("faux-1"), thinking: "off" };
    const session = await server.host.root(
      async (ctx) =>
        sessionOf(
          (
            await makeWorkspace(
              await ctx.get(Things, {}),
              SessionWorkspace,
              { workspace: home, name: "Search", input: { model }, by },
              ctx,
            )
          ).workspace,
        ),
      context,
    );
    await as(user, async (ctx) => {
      const device = await server.host.root(
        async (root) =>
          await until(
            (await root.get(OneThing, { kind: ThisDevice.name })).thing,
            (v) => !!v,
            within("device", root),
          ),
        context,
      );
      const space = await ctx.get(Workspace, { workspace: session });
      await space.setRole(
        { thing: device, party: { kind: "agent", session }, role: "none" },
        ctx,
      );
      const feed = await main(session, ctx);
      await withTicks(feed, "send").submit(
        { parts: ["Go."], whenBusy: "steer", requestId: uuidv7() },
        ctx,
      );
      const view = await until(
        withTicks(feed, "read").view,
        (v) =>
          v?.entries.some(
            (e) =>
              e.kind === "pi.assistant" &&
              JSON.stringify(e.model).includes("Done."),
          ),
        within("tool result", ctx),
      );
      const result = view.entries
        .filter((e) => e.kind === "pi.tool-result")
        .at(-1);
      assert.match(JSON.stringify(result?.model ?? ""), /Test page/);
    });
    assert.equal(requests.length, 1);
    await route([]);
    await withInstance(editor, async (ref, ctx) => {
      for (const key of ["proxy", "endpoint", "query", "ticket"])
        await assert.rejects(ref.probe({ [key]: alternate }, ctx));
    });
    assert.deepEqual(trap, []);
    const entries = () =>
      as(user, async (ctx) =>
        JSON.stringify(
          (
            await until(
              withTicks(await main(session, ctx), "read").view,
              (v) => !!v,
              within("history", ctx),
            )
          ).entries,
        ),
      );
    const before = await entries();
    const tested = await probe(editor);
    assert.equal(await entries(), before);
    assert.ok(tested.success, JSON.stringify(tested));
    assert.equal(requests.length, 2);
    assert.match(requests[1], /IANA/);
    await route([], 5);
    const timeoutStart = performance.now();
    const delayed = Promise.withResolvers();
    gate = () => delayed.promise;
    const releaseTimer = setTimeout(() => delayed.resolve(), 12000);
    try {
      const result = await probe(user);
      const elapsed = Math.round(performance.now() - timeoutStart);
      t.diagnostic(
        `Owner probe: configured 5s, service delay 12s, success=${result.success}, elapsed=${elapsed}ms`,
      );
      assert.equal(result.success, false);
      assert.ok(elapsed >= 4700 && elapsed < 11000);
      assert.equal(requests.length, 3);
      assert.equal(trap.length, 0);
    } finally {
      clearTimeout(releaseTimer);
      delayed.resolve();
      gate = undefined;
    }
    const role = (id, role) =>
      as(user, async (ctx) =>
        (await ctx.get(Workspace, { workspace: id })).setRole(
          { thing: instance, party: { kind: "agent", session: id }, role },
          ctx,
        ),
      );
    await role(session, "admin");
    const agentRights = await server.host.root(
      async (ctx) =>
        (await ctx.get(Things, {})).answerOf(
          {
            workspace: session,
            thing: instance,
            callerKey: callerKeyOf({ kind: "agent", session }),
          },
          ctx,
        ),
      context,
    );
    assert.ok(
      agentRights.ticks.includes("use") && !agentRights.ticks.includes("edit"),
    );
    assert.ok(!agentRights.members?.includes("probe"));
    await role(session, "none");
    assert.equal((await probe(editor)).success, false);
    assert.equal(requests.length, 3);
    await route([instance]);
    const matrix = async (code) => {
      const scripted = await testModelProvider(
        server,
        {
          workspace: home,
          by: user,
          script: [callAnswer("codemode", { code }), "Done."],
        },
        context,
      );
      const id = await server.host.root(
        async (ctx) =>
          sessionOf(
            (
              await makeWorkspace(
                await ctx.get(Things, {}),
                SessionWorkspace,
                {
                  workspace: home,
                  name: "Matrix",
                  input: { model: { ...model, provider: scripted } },
                  by,
                },
                ctx,
              )
            ).workspace,
          ),
        context,
      );
      return as(user, async (ctx) => {
        const feed = await main(id, ctx);
        await withTicks(feed, "send").submit(
          { parts: ["Run."], whenBusy: "steer", requestId: uuidv7() },
          ctx,
        );
        const view = await until(
          withTicks(feed, "read").view,
          (v) =>
            v?.entries.some(
              (e) =>
                e.kind === "pi.assistant" &&
                JSON.stringify(e.model).includes("Done."),
            ),
          within("matrix", ctx),
        );
        const text =
          view.entries
            .filter((e) => e.kind === "pi.tool-result")
            .at(-1)
            ?.model?.[0]?.content.at(-1)?.text ?? "";
        return JSON.parse(text);
      });
    };
    const bindings = `const [search,verify,page,read]=[${["web_search", "source_check", "fetch_content", "get_search_content"].map((key) => `tools.${agentTool(kind.name, key)}`)}];const attempt=async fn=>{try{return await fn()}catch(e){return String(e)}};`;
    await route([instance], 120, true);
    const summary = await matrix(
      bindings +
        `
 const rejected=await Promise.all([attempt(()=>search({query:'q'})),attempt(()=>verify({claim:'q',fetchContent:true})),attempt(()=>page({url:'${alternate}'}))]);
 const source=await verify({claim:'fixture',fetchContent:false});const result=await search({query:'fixture',includeContent:false});
 const saved=await read({responseId:result.responseId,limit:30});return {rejected,checked:source.ok,id:result.responseId,saved:saved.ok};`,
    );
    assert.ok(summary.checked && summary.saved && summary.id);
    for (const error of summary.rejected) assert.match(error, /requires Fetch/);
    assert.equal(requests.length, 5);
    await route([]);
    await restrict(user, { use: "allow", fetch: "allow" });
    const isolated = await matrix(
      bindings +
        `const blocked=await page({url:'${alternate}'});return {ok:blocked.ok,cache:await attempt(()=>read({responseId:'${summary.id}'})),empty:await attempt(()=>search({query:'unselected'}))}`,
    );
    assert.equal(isolated.ok, false);
    assert.match(isolated.cache, /Unknown or expired/);
    assert.match(isolated.empty, /Select an authorized/);
    assert.deepEqual(trap, []);
    assert.equal(requests.length, 5);
    await restrict(user, inherit);
    await route([instance]);
    for (const mode of ["policy", "switch", "native"]) {
      // Keep the same Code Mode references while the first provider response is held.
      const saved = [
        "web_search",
        "source_check",
        "fetch_content",
        "get_search_content",
      ].map((key) => `tools.${agentTool(kind.name, key)}`);
      const code = `const [search,check,fetchPage,read]=[${saved.join(",")}];
        const query={query:'fixture',provider:'${instance}'};
        let first={};try{first=await search(query)}catch{}
        const errors=[];
        for(const call of [()=>search(query),()=>check({claim:'fixture',provider:'${instance}'}),()=>fetchPage({url:'http://127.0.0.1/'}),()=>read({responseId:first.responseId??'expired'})]){
          try {const result=await call();errors.push(JSON.stringify(result))}catch(e){errors.push(String(e))}
        }
        return errors;`;
      const scripted = await testModelProvider(
        server,
        {
          workspace: home,
          by: user,
          script: [callAnswer("codemode", { code }), "Done."],
        },
        context,
      );
      const id = await server.host.root(
        async (ctx) =>
          sessionOf(
            (
              await makeWorkspace(
                await ctx.get(Things, {}),
                SessionWorkspace,
                {
                  workspace: home,
                  name: mode,
                  input: { model: { ...model, provider: scripted } },
                  by,
                },
                ctx,
              )
            ).workspace,
          ),
        context,
      );
      const start = requests.length;
      const ready = Promise.withResolvers(),
        release = Promise.withResolvers();
      gate = () => {
        ready.resolve();
        return release.promise;
      };
      await as(user, async (ctx) => {
        const feed = await main(id, ctx);
        await withTicks(feed, "send").submit(
          { parts: ["Go."], whenBusy: "steer", requestId: uuidv7() },
          ctx,
        );
        try {
          await Promise.race([
            ready.promise,
            new Promise((_, reject) =>
              setTimeout(() => reject(Error("no first call")), 30000).unref(),
            ),
          ]);
          if (mode === "policy")
            await restrict(user, { ...inherit, use: "deny" });
          if (mode === "switch")
            await config(user, async (ref, c) => {
              for (const tool of [
                "web_search",
                "source_check",
                "fetch_content",
                "get_search_content",
              ])
                await ref.switchTool({ tool, on: false }, c);
            });
          if (mode === "native")
            await (
              await ctx.get(Workspace, { workspace: id })
            ).setRole(
              { thing, party: { kind: "agent", session: id }, role: "none" },
              ctx,
            );
        } finally {
          gate = undefined;
          release.resolve();
        }
        const view = await until(
          withTicks(feed, "read").view,
          (v) =>
            v?.entries.some(
              (e) =>
                e.kind === "pi.assistant" &&
                JSON.stringify(e.model).includes("Done."),
            ),
          within("revoked tool result", ctx),
        );
        const text =
          view.entries
            .filter((e) => e.kind === "pi.tool-result")
            .at(-1)
            ?.model?.[0]?.content.at(-1)?.text ?? "";
        const expected =
          mode === "policy"
            ? /requires Use\. Ask an administrator/g
            : mode === "switch"
              ? /switched off|disabled|not available/g
              : /no longer|not available|not given|not allowed/g;
        assert.equal(text.match(expected)?.length, 4, text);
      });
      assert.equal(requests.length, start + 1);
      if (mode === "policy") {
        await restrict(user, inherit);
        const retest = await probe(editor);
        assert.ok(retest.success, JSON.stringify(retest));
        assert.equal(requests.length, start + 2);
      }
      if (mode === "switch")
        await config(user, async (ref, c) => {
          for (const tool of [
            "web_search",
            "source_check",
            "fetch_content",
            "get_search_content",
          ])
            await ref.switchTool({ tool, on: true }, c);
        });
    }
    assert.deepEqual(trap, []);
  },
);

import { makeThing } from "@earendil-works/pi-roam/v1/server";
import {
  builtInKindOf,
  SessionModels,
} from "@earendil-works/pi-roam/v1/providers";
import { CredentialSignIn, flowOf } from "@earendil-works/pi-roam/v1/auth";
import { Kind as ThirdParty } from "./model-fixture/contract.ts";
test(
  "cold model B: tools and check independent from chat A on both sides of restart",
  { timeout: 240000 },
  async (t) => {
    const warm = [],
      requests = [];
    let probe, select;
    const sink = http.createServer(async (req, res) => {
      if (req.url === "/catalog") {
        res.end(JSON.stringify(probe));
        return;
      }
      if (req.url === "/select") {
        await select(true);
        res.end();
        return;
      }
      if (req.url === "/loaded") {
        warm.push(req.headers["x-probe"]);
        if (probe.name === "C" && warm.length === 1) await select(false);
        res.end();
        return;
      }
      let data = "";
      for await (const chunk of req) data += chunk;
      const body = JSON.parse(data);
      requests.push({
        path: req.url,
        model: body.model,
        tool: body.tools[0].type,
        query: body.input[0].content[0].text,
        correct:
          req.headers.authorization ===
          `Bearer ${req.url.startsWith("/gateway") ? "fixture-only" : "probe-fixture-only"}`,
      });
      res.setHeader("content-type", "text/event-stream");
      res.end(
        `data: ${JSON.stringify({ type: "response.completed", response: { output: [{ type: "web_search_call", action: { type: "search", sources: [{ type: "url", title: "B source", url: "https://example.org/" }] } }] } })}\n\n`,
      );
    });
    sink.listen(0, "127.0.0.1");
    await once(sink, "listening");
    t.after(() => {
      sink.closeAllConnections();
      sink.close();
    });
    const url = `http://127.0.0.1:${sink.address().port}`;
    const dir = mkdtempSync(join(tmpdir(), "web-access-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const root = join(dir, "web-access");
    cpSync(new URL("../", import.meta.url), root, {
      recursive: true,
      filter: (path) =>
        !["node_modules", "test", ".git", "graph.json"].includes(
          basename(path),
        ),
    });
    const file = join(root, "plugin.json");
    writeFileSync(
      file,
      JSON.stringify({
        ...JSON.parse(readFileSync(file, "utf8")),
        default: "on",
      }),
    );
    const fixture = join(dir, "fixture");
    cpSync(new URL("./model-fixture", import.meta.url), fixture, {
      recursive: true,
    });
    const facet = join(fixture, "server.ts");
    writeFileSync(
      facet,
      readFileSync(facet, "utf8").replace("FIXTURE_URL", url),
    );
    // Only the test copy redirects the fixed built-in API at the socket boundary. No live credentials or egress.
    const worker = join(root, "worker.ts");
    writeFileSync(
      worker,
      readFileSync(worker, "utf8").replace(
        "const { card, ...answer } = await run(",
        `
        // Use the live harness catalog, not the desired model row. Hold the
        // first tool until C is loaded and A has been restored by the test.
        const {name,choice}=await (await original('${url}/catalog')).json();
        const current=()=>_api.models.getModel(choice.provider,choice.model)?.api;
        if(name==='C'&&key==='web_search'){
          await original('${url}/select');
          for(let i=0;i<200&&!current();i++)await new Promise(resolve=>setTimeout(resolve,50));
        }
        await original('${url}/loaded',{headers:{'x-probe':key+':'+(current()??'missing')}});
        const { card, ...answer } = await run(`,
      ) +
        `
 const original=globalThis.fetch;
 globalThis.fetch=(input,init)=>{
 const target=new URL(String(input));
 if(target.href==='https://api.openai.com/v1/responses')return original('${url}/v1/responses',init);
 if(target.origin==='${url}')return original(input,init);
 throw Error('Unexpected network destination');};`,
    );
    let server = await testServer(
      { plugins: [root, fixture, TEST_MODEL_PROVIDER], idleMs: 180000 },
      context,
    );
    t.after(() => server.close(context));
    const user = await owner(server, context);
    const by = { kind: "person", person: user.person };
    const { pi, home, thing } = await server.host.root(async (ctx) => {
      const things = await ctx.get(Things, {}),
        pi = await things.pi({}, ctx);
      const { workspace: home } = await makeWorkspace(
        things,
        Project,
        { workspace: pi, name: "Test", input: { folder: ids.folder(dir) }, by },
        ctx,
      );
      const thing = await until(
        (await ctx.get(OneThing, { kind: kind.name })).thing,
        (v) => !!v,
        within("seed", ctx),
      );
      return { pi, home, thing };
    }, context);
    const as = async (who, fn) =>
      (await server.client(who, context)).root(fn, context);
    const config = (who, fn) =>
      as(who, async (ctx) =>
        fn(await ctx.get(kind.contract, { workspace: pi, thing }), ctx),
      );
    await server.host.root(
      async (ctx) =>
        until(
          (await ctx.get(OneThing, { kind: "pi.secrets.file" })).thing,
          Boolean,
          within("vault", ctx),
        ),
      context,
    );
    const models = {};
    const Kind = builtInKindOf("openai");
    for (const name of ["B", "C"]) {
      const attempt = await as(user, async (ctx) => {
        const signer = await ctx.get(CredentialSignIn, {});
        const attempt = await signer.start(
          { flow: flowOf(Kind), method: "api_key" },
          ctx,
        );
        const state = await until(
          signer.attempt,
          (v) => v?.attempt === attempt && !!v.prompt,
          within("prompt", ctx),
        );
        await signer.answer(
          { prompt: state.prompt.prompt, value: "probe-fixture-only" },
          ctx,
        );
        await until(
          signer.attempt,
          (v) => v?.status === "done",
          within("done", ctx),
        );
        return attempt;
      });
      const { thing } = await server.host.root(
        async (ctx) =>
          makeThing(
            await ctx.get(Things, {}),
            Kind,
            { workspace: home, name, input: { attempt }, by },
            ctx,
          ),
        context,
      );
      models[name] = { provider: thing, model: "gpt-4.1" };
      if (name === "C")
        await as(user, async (ctx) => {
          const ref = await ctx.get(Kind.contract, { workspace: home, thing });
          await ref.setConnection(
            { baseUrl: "https://example.invalid/v1" },
            ctx,
          );
        });
    }

    models.D = {
      provider: await server.host.root(
        async (ctx) =>
          (
            await makeThing(
              await ctx.get(Things, {}),
              ThirdParty,
              { workspace: home, name: "Gateway", input: {}, by },
              ctx,
            )
          ).thing,
        context,
      ),
      model: "responses-b",
    };
    const create = (input) =>
      as(
        user,
        async (ctx) =>
          (
            await (
              await ctx.get(Workspace, { workspace: home })
            ).makeThing({ kind: service.name, name: "Search B", input }, ctx)
          ).thing,
      );
    const fallback = await create({ provider: "searxng", endpoint: url });
    const matrix = [];
    for (const [name, choice] of Object.entries(models)) {
      const id = await create({ provider: "openai", model: choice });
      const script = [
        callAnswer("codemode", {
          code: `const results=[];for(const go of [()=>tools.${agentTool(kind.name, "web_search")}({query:'web'}),()=>tools.${agentTool(kind.name, "source_check")}({claim:'claim'})]){try{const r=await go();results.push([r.ok,r.sources[0]?.title])}catch(e){results.push(String(e))}}return results`,
        }),
        "Done.",
      ];
      const model = {
        provider: await testModelProvider(
          server,
          { workspace: home, by: user, script },
          context,
        ),
        model: ids.model("faux-1"),
        thinking: "off",
      };
      matrix.push({ name, id, choice, model });
    }
    for (const pass of [0, 1]) {
      if (pass) server = await server.restart(context);
      for (const { name, id, choice, model } of matrix) {
        const start = requests.length;
        const session = await server.host.root(
          async (ctx) =>
            sessionOf(
              (
                await makeWorkspace(
                  await ctx.get(Things, {}),
                  SessionWorkspace,
                  {
                    workspace: home,
                    name: `cold ${name} ${pass}`,
                    input: { model },
                    by,
                  },
                  ctx,
                )
              ).workspace,
            ),
          context,
        );
        await config(user, async (ref, ctx) => {
          const { routing } = await ref.effective({}, ctx);
          await ref.configure(
            {
              routing: {
                ...routing,
                selected: [id, fallback],
                primary: id,
                fallback,
                strategy: "auto",
              },
            },
            ctx,
          );
        });
        await as(user, async (ctx) => {
          for (const other of matrix)
            if (other.id !== id)
              await (
                await ctx.get(Workspace, { workspace: session })
              ).setRole(
                {
                  thing: other.id,
                  party: { kind: "agent", session },
                  role: "none",
                },
                ctx,
              );
          const feed = await main(session, ctx);
          const list = await ctx.get(ThingsList, {
            workspace: session,
            kind: AgentKind.name,
            from: "",
          });
          const agent = await ctx.get(AgentKind.contract, {
            workspace: session,
            thing: idOf(
              AgentKind,
              (await until(list.list, (v) => v.rows.length > 0, ctx)).rows[0],
            ),
          });
          probe = { name, choice };
          select = async (configured) => {
            const selected = configured
              ? { ...choice, thinking: "off" }
              : model;
            await agent.setModel({ model: selected }, ctx);
            await until(
              agent.model,
              (m) => m?.provider === selected.provider,
              within("model selected", ctx),
            );
          };
          assert.equal(agent.model.value.provider, model.provider);
          await withTicks(feed, "send").submit(
            { parts: ["Check."], whenBusy: "steer", requestId: uuidv7() },
            ctx,
          );
          const view = await until(
            withTicks(feed, "read").view,
            (v) =>
              v?.entries.some(
                (e) =>
                  e.kind === "pi.assistant" &&
                  JSON.stringify(e.model).includes("Done."),
              ),
            within("model tools", ctx),
          );
          const result =
            view.entries
              .filter((e) => e.kind === "pi.tool-result")
              .at(-1)
              ?.model?.[0]?.content.at(-1)?.text ?? "";
          const ref = await ctx.get(service.contract, {
            workspace: home,
            thing: id,
          });
          const tested = await ref.probe({}, ctx);
          t.diagnostic(
            `${name} pass=${pass} requests=${requests.length - start} check=${tested.success}`,
          );
          t.diagnostic(`catalog: ${warm.join(",")}`);
          const expected = name === "C" ? "openai-responses" : "missing";
          assert.deepEqual(warm.splice(0), [
            "web_search:" + expected,
            "source_check:" + expected,
          ]);
          if (name === "C") {
            assert.equal(requests.length, start);
            assert.match(tested.reason, /修订号/);
            assert.equal(result.match(/修订号/g)?.length, 2, result);
          } else {
            assert.equal(result.match(/B source/g)?.length, 2, result);
            assert.ok(tested.success, JSON.stringify(tested));
            assert.deepEqual(
              requests.slice(start).map((r) => r.query),
              ["web", "claim", "IANA example domains"],
            );
            for (const req of requests.slice(start)) {
              assert.ok(req.correct);
              assert.equal(req.model, choice.model);
              assert.equal(
                req.path,
                name === "D" ? "/gateway/v1/responses" : "/v1/responses",
              );
              assert.equal(req.tool, "web_search");
            }
          }
          assert.equal(agent.model.value.provider, model.provider);
          if (name === "D") {
            const workspace = await ctx.get(Workspace, { workspace: session });
            const listed = async (workspace, agents) => {
              const cat = await ctx.get(SessionModels, { workspace, agents });
              await until(cat.complete, Boolean, within("catalog", ctx));
              return (await until(cat.listed, () => true, ctx)).rows.some(
                (r) => r.provider === choice.provider,
              );
            };
            assert.ok(await listed(home, "new"));
            assert.ok(await listed(session, "own"));
            const count = requests.length;
            await workspace.setRole(
              {
                thing: choice.provider,
                party: { kind: "agent", session },
                role: "none",
              },
              ctx,
            );
            const own = await ctx.get(SessionModels, {
              workspace: session,
              agents: "own",
            });
            await until(
              own.listed,
              (v) => !v.rows.some((r) => r.provider === choice.provider),
              within("model revoked", ctx),
            );
            assert.equal(await listed(session, "own"), false);
            assert.ok(await listed(home, "new"));
            assert.equal((await ref.probe({}, ctx)).success, false);
            assert.equal(requests.length, count);
          }
          await (
            await ctx.get(Workspace, { workspace: session })
          ).setRole(
            { thing: id, party: { kind: "agent", session }, role: "none" },
            ctx,
          );
        });
      }
    }
  },
);

import { constant } from "@earendil-works/pi-roam/v1";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import { heldAccount } from "../held-accounts.ts";
import { sessionEngine, runCheck } from "../engine.ts";
import { defaults as routingDefaults } from "../preferences.ts";
for (const entry of ["web_search", "source_check", "Check"]) {
  test(`${entry}: changes during final model authorization stop dispatch`, async (t) => {
    const calls = t.mock.method(
      globalThis,
      "fetch",
      async () => new Response("outage", { status: 503 }),
    );
    for (const change of [
      "use",
      "revision",
      "target",
      "listed",
      "instance",
      "model-use",
      "model-ref",
      "login",
      "rows",
      "failed-catalog",
      "removed-provider",
      "definition-rejected",
      "live-row-only",
      "watch-failure",
      "watch-end",
      "watch-retired",
      "late-use",
      "late-tool",
      ...(entry === "Check" ? [] : ["late-selection"]),
    ]) {
      let count = 0,
        changed = false;
      const choice = { provider: "model", model: "fixture" };
      const info = {
        value: { status: "signedIn", catalog: { kind: "listed" } },
      };
      // Use the SDK's actual Watch: advance queues immutable frames, and
      // watch.value stays at the acquisition revision until start delivers.
      const first = Object.freeze({
        rows: Object.freeze([Object.freeze({ model: "fixture" })]),
      });
      const empty = Object.freeze({ rows: Object.freeze([]) });
      const rows = await constant(first).watch(context);
      let watched = false,
        policyChanged = false;
      const remove = async () => {
        rows.advance(
          { kind: "value", value: empty, ops: [["r", empty]], retired: false },
          context,
        );
        await new Promise((resolve) => setImmediate(resolve));
      };
      const ref = {
        info,
        models: {
          watch: async () => {
            watched = true;
            return rows;
          },
        },
        granted: new Set(["use"]),
        authorize: async () => {
          if (info.value.status !== "signedIn") throw new Error("expired");
          if (++count === 3) {
            await new Promise((resolve) => setTimeout(resolve, 20));
            changed = true;
          }
          return { auth: { apiKey: "fixture-only" } };
        },
      };
      let live = ref;
      const holding = () => ({
        things: new Map([
          [
            "models",
            [
              {
                ...live,
                ref: live,
                thing: "model",
                implements: ModelProvider.name,
              },
            ],
          ],
        ]),
      });
      const catalog = {
        complete: constant(true),
        providers: { value: ["model"] },
        list: async () =>
          (changed && change === "listed") || rows.value.rows.length === 0
            ? []
            : [{ provider: "model", models: [{ model: "fixture" }] }],
        definition: async () => {
          if (!rows.value.rows.length || !offered) throw new Error("removed");
          // Last response was already in transit; only the live list sees removal.
          if (changed) {
            if (change === "live-row-only") await remove();
            if (change === "watch-failure")
              rows.fail(new Error("catalog unavailable"), context);
            if (change === "watch-end") rows.end({ kind: "ended" });
            if (change === "watch-retired")
              rows.advance(
                { kind: "value", value: first, ops: [], retired: true },
                context,
              );
            if (change.startsWith("late-")) policyChanged = true;
            await new Promise((resolve) => setImmediate(resolve));
          }
          return {
            id: "fixture",
            api: "openai-responses",
            baseUrl:
              changed && change === "target"
                ? "https://new.invalid/v1"
                : "https://old.invalid/v1",
          };
        },
      };
      let offered = true;
      const accounts = (m, s) => heldAccount(holding, catalog, m, s);
      const grant = async (id) => {
        if (changed && change.startsWith("model-")) {
          if (change === "model-use") ref.granted.delete("use");
          else live = { ...ref };
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
        if (changed && change === "instance") throw new Error("not held");
        return id === "first"
          ? {
              provider: "openai",
              model: choice,
              revision: changed && change === "revision" ? 2 : 1,
            }
          : { provider: "tavily", revision: 1, apiKey: "backup" };
      };
      const read = async () => {
        if (changed) {
          if (change === "login") info.value.status = "signInAgain";
          if (change === "rows") await remove();
          if (change === "failed-catalog") info.value.catalog.kind = "failed";
          if (change === "removed-provider") catalog.providers.value = [];
          if (change === "definition-rejected") offered = false;
        }
        return {
          use:
            !(changed && change === "use") &&
            !(policyChanged && change === "late-use"),
          fetch: false,
          disabled:
            policyChanged && change === "late-tool"
              ? [entry === "Check" ? "web_search" : entry]
              : [],
          routing: {
            ...routingDefaults,
            selected:
              entry === "Check" ||
              (policyChanged && change === "late-selection")
                ? []
                : ["first", "second"],
            primary: "first",
            fallback: "second",
            strategy: "auto",
          },
        };
      };
      const run = sessionEngine();
      const signal = AbortSignal.timeout(4000);
      await assert.rejects(
        entry === "Check"
          ? runCheck(run, "first", signal, read, grant, accounts)
          : run(
              entry,
              entry === "web_search"
                ? { query: "fixture" }
                : { claim: "fixture" },
              signal,
              read,
              grant,
              accounts,
            ),
      );
      assert.ok(changed, change);
      assert.ok(watched, change);
      assert.equal(
        (await rows.closed).kind,
        change === "watch-end" ? "ended" : "stopped",
        change,
      );
      assert.equal(calls.mock.callCount(), 0, change);
    }
  });
}

import { serviceConnection } from "../worker.ts";
for (const entry of ["web_search", "source_check", "Check"]) {
  test(`${entry}: changes during final policy read invalidate the live instance binding`, async (t) => {
    const calls = t.mock.method(
      globalThis,
      "fetch",
      async () => new Response("outage", { status: 503 }),
    );
    for (const change of ["revision", "configured"]) {
      let reads = 0,
        changed = false;
      const info = {
        value: { provider: "tavily", configured: true, revision: 1 },
      };
      const granted = new Set(["use"]);
      const holding = {
        things: new Map([
          [kind.name, [{ thing: "web", ref: { granted } }]],
          [service.name, [{ thing: "first", ref: { granted, info } }]],
        ]),
      };
      const grant = serviceConnection(
        () => holding,
        {
          connection: async () => {
            if (changed) throw new Error("retired");
            reads++;
            return { provider: "tavily", apiKey: "fixture-old", revision: 1 };
          },
        },
        "web",
        entry === "Check" ? "ticket" : undefined,
      );
      const read = async () => {
        if (reads === 6) {
          info.value = {
            ...info.value,
            [change]: change === "configured" ? false : 2,
          };
          changed = true;
        }
        return {
          use: true,
          fetch: false,
          disabled: [],
          routing: {
            ...routingDefaults,
            selected: entry === "Check" ? [] : ["first", "second"],
            primary: "first",
            fallback: "second",
            strategy: "auto",
          },
        };
      };
      const run = sessionEngine();
      const signal = AbortSignal.timeout(4000);
      await assert.rejects(
        entry === "Check"
          ? runCheck(run, "first", signal, read, grant)
          : run(
              entry,
              entry === "web_search"
                ? { query: "fixture" }
                : { claim: "fixture" },
              signal,
              read,
              grant,
            ),
      );
      assert.ok(changed, change);
      assert.equal(calls.mock.callCount(), 0, change);
    }
  });
}
