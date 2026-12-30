import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import {
  BACKGROUND_CONTEXT as context,
  until,
} from "@earendil-works/pi-roam/v1";
import { kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { kind } from "../contract.ts";
import { search } from "../plugin.ts";
import server from "../server.ts";
import { defaults } from "../preferences.ts";
test("settings follow edits, preserve switches and deny viewer edits", async () => {
  const k = await kindServer(
    {
      name: search.name,
      root: fileURLToPath(new URL("../", import.meta.url)),
      server,
    },
    kind,
    context,
  );
  try {
    const where = await k.workspace(crypto.randomUUID());
    const user = await k.person("Tester");
    const item = await k.thingIn(where, "Test", { disabled: ["source_check"] });
    for (const role of ["editor", "viewer"]) {
      await k.role(where, item, { kind: "person", person: user.person }, role);
      await k.holding(user, where, item, async (ref, ctx) => {
        if (role === "editor") {
          await ref.configure(
            {
              routing: { ...defaults, count: 12 },
            },
            ctx,
          );
        } else assert.equal(ref.configure, undefined);
        await until(
          ref.preferences,
          (p) => p.count === 12,
          within("count", ctx),
        );
        await until(
          ref.disabled,
          (a) => a.includes("source_check"),
          within("switches", ctx),
        );
      });
    }
  } finally {
    await k.close();
  }
});

import { service } from "../contract.ts";
import { replaceKey } from "../connections.ts";
import {
  Workspace,
  ThingsList,
  callerKeyOf,
  sessionOf,
} from "@earendil-works/pi-roam/v1";
import {
  testServer,
  ids,
  person,
  owner,
} from "@earendil-works/pi-roam/v1/testing";
import {
  OneThing,
  Things,
  makeThing,
  makeWorkspace,
} from "@earendil-works/pi-roam/v1/server";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { join, basename } from "node:path";
import { tmpdir } from "node:os";
test("project instances: separate secrets, roles and retirement", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "web-access-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const root = join(dir, "web-access");
  cpSync(new URL("../", import.meta.url), root, {
    recursive: true,
    filter: (path) =>
      !["node_modules", "test", ".git", "graph.json"].includes(basename(path)),
  });
  // Seed the retired storage key in the test copy only. Even an explicit
  // old auto-fetch setting must not be restored by the new controls.
  const facet = join(root, "server.ts");
  const legacy = {
    routing: {
      strategy: "auto",
      primary: "exa",
      fallback: "brave",
      fetchPages: true,
      timeout: 11,
      count: 9,
    },
    options: { exa: "keyless", account: "old" },
    explicit: ["fetchPages", "timeout", "primary"],
    policy: { use: "allow", fetch: "allow", providers: ["exa"] },
  };
  writeFileSync(
    facet,
    `import {search} from './plugin.ts';import {unknown} from '@earendil-works/pi-roam/v1';
  ${readFileSync(facet, "utf8")
    .replace(
      "export default defineFacet",
      `const old=search.thingValue(kind,'settings',{version:1,schema:unknown(),empty:null});export default defineFacet`,
    )
    .replace("values: [switches, settings]", "values: [switches,settings,old]")
    .replace(
      "const inherited = await readFlags",
      `await old.start(thing,${JSON.stringify(legacy)},ctx);const inherited = await readFlags`,
    )}`,
  );
  const file = join(root, "plugin.json");
  writeFileSync(
    file,
    JSON.stringify({
      ...JSON.parse(readFileSync(file, "utf8")),
      default: "on",
    }),
  );
  const server = await testServer({ plugins: [root], idleMs: 60000 }, context);
  t.after(() => server.close(context));
  const user = await owner(server, context);
  const by = { kind: "person", person: user.person };
  const { home, pi } = await server.host.root(async (ctx) => {
    const things = await ctx.get(Things, {}),
      pi = await things.pi({}, ctx);
    const { workspace: home } = await makeWorkspace(
      things,
      Project,
      { workspace: pi, name: "Test", input: { folder: ids.folder(dir) }, by },
      ctx,
    );
    return { pi, home };
  }, context);
  const editor = await person(
    server,
    { name: "Editor", in: [pi], role: "editor" },
    context,
  );
  const viewer = await person(
    server,
    { name: "Viewer", in: [home], role: "viewer" },
    context,
  );
  const as = async (who, fn) =>
    (await server.client(who, context)).root(fn, context);
  const run = (fn) => server.host.root(fn, context);
  await as(editor, async (ctx) => {
    const list = await (
      await ctx.get(ThingsList, {
        workspace: home,
        kind: service.name,
        from: "",
      })
    ).list.watch(ctx);
    assert.equal(list.value.rows.length, 0);
    await list.stop();
  });
  const make = async (who, input) =>
    run(
      async (ctx) =>
        (
          await makeThing(
            await ctx.get(Things, {}),
            service,
            {
              workspace: home,
              name: "Same",
              input,
              by: { kind: "person", person: who.person },
            },
            ctx,
          )
        ).thing,
    );
  await run(async (ctx) =>
    until(
      (await ctx.get(OneThing, { kind: "pi.secrets.file" })).thing,
      Boolean,
      within("file vault", ctx),
    ),
  );
  const a = await make(editor, { provider: "brave" }),
    b = await make(editor, { provider: "brave" });
  assert.notEqual(a, b);
  const use = (who, thing, fn) =>
    as(who, async (ctx) =>
      fn(await ctx.get(service.contract, { workspace: home, thing }), ctx),
    );
  const save = (thing, key, revision = 1) =>
    use(editor, thing, (ref, ctx) =>
      ref.save({ key: new TextEncoder().encode(key), revision }, ctx),
    );
  await save(a, "fixture-a");
  await save(b, "fixture-b");
  await assert.rejects(save(a, "stale"), /Changed/);
  await use(viewer, a, async (ref) => {
    assert.equal(ref.save, undefined);
    assert.equal(ref.configuration, undefined);
    assert.deepEqual(ref.info.value, {
      provider: "brave",
      configured: true,
      revision: 2,
    });
  });
  await save(a, "", 2);
  for (const id of [a, b])
    await use(editor, id, async (ref) => {
      assert.equal(ref.info.value.configured, id === b);
      assert.deepEqual(ref.configuration.value, {});
    });
  const internal = { provider: "searxng", endpoint: "http://127.0.0.1:9999" };
  await assert.rejects(make(editor, internal), /owner/i);
  const fixed = await make(user, internal);
  for (const endpoint of ["", internal.endpoint])
    await assert.rejects(
      use(editor, fixed, (ref, ctx) =>
        ref.save({ revision: 1, endpoint }, ctx),
      ),
      /owner/i,
    );
  const session = await run(async (ctx) =>
    sessionOf(
      (
        await makeWorkspace(
          await ctx.get(Things, {}),
          SessionWorkspace,
          { workspace: home, name: "Agent", input: { model: null }, by },
          ctx,
        )
      ).workspace,
    ),
  );
  const thing = await run(
    async (ctx) => (await ctx.get(OneThing, { kind: kind.name })).thing.value,
  );
  const config = (who, fn) =>
    as(who, async (ctx) =>
      fn(await ctx.get(kind.contract, { workspace: pi, thing }), ctx),
    );
  const allow = { use: "allow", fetch: "allow" },
    inherit = { use: "inherit", fetch: "inherit" };
  const restrict = (who, policy) =>
    config(who, (ref, ctx) => ref.restrict(policy, ctx));
  await assert.rejects(restrict(editor, allow), /owner/i);
  const initial = await config(user, (ref, ctx) => ref.effective({}, ctx));
  assert.equal(initial.use, true);
  assert.equal(initial.fetch, false);
  assert.deepEqual(initial.routing, defaults);
  await config(user, async (ref, ctx) => {
    assert.equal(ref.setConnection, undefined);
    await ref.configure(
      { routing: { ...defaults, selected: [a, b], primary: b } },
      ctx,
    );
  });
  await restrict(user, allow);
  const nested = await server.host.root(async (ctx) => {
    const things = await ctx.get(Things, {});
    const make = async (workspace, type, name, input) =>
      (await makeWorkspace(things, type, { workspace, name, input, by }, ctx))
        .workspace;
    const outer = await make(pi, Project, "Outer", {
      folder: ids.folder(dir),
    });
    const inner = await make(outer, Project, "Inner", {
      folder: ids.folder(dir),
    });
    return {
      outer,
      inner,
      leaf: await make(inner, SessionWorkspace, "Leaf", {}),
    };
  }, context);
  await as(user, async (ctx) => {
    const override = async (workspace) => {
      const made = await (
        await ctx.get(Workspace, { workspace })
      ).makeThing(
        { kind: kind.name, name: "Web Access", input: { disabled: [] } },
        ctx,
      );
      return made.thing;
    };
    const outerThing = await override(nested.outer);
    const parent = await ctx.get(kind.contract, {
      workspace: nested.outer,
      thing: outerThing,
    });
    const configure = (ref, count, explicit) =>
      ref.configure(
        {
          routing: { ...initial.routing, count },

          explicit,
        },
        ctx,
      );
    await configure(parent, 11, ["count"]);
    await parent.restrict({ ...inherit, fetch: "deny" }, ctx);
    const inherited = await ctx.get(kind.contract, {
      workspace: nested.leaf,
      thing: outerThing,
    });
    const read = (ref) => ref.effective({}, ctx);
    const result = await read(inherited);
    assert.equal(result.fetch, false);
    assert.equal(result.routing.count, 11);
    const inner = await ctx.get(kind.contract, {
      workspace: nested.inner,
      thing: await override(nested.inner),
    });
    await inner.configure(
      { routing: { ...defaults, timeout: 17 }, explicit: ["timeout"] },
      ctx,
    );
    const leaf = await ctx.get(kind.contract, {
      workspace: nested.leaf,
      thing: await override(nested.leaf),
    });
    const global = await ctx.get(kind.contract, { workspace: pi, thing });
    const flip = (ref, tool, on) => ref.switchTool({ tool, on }, ctx);
    const reset = (ref, tool) => ref.inheritTool({ tool }, ctx);
    const expectOff = async (...expected) => {
      await until(
        leaf.disabled,
        (off) => JSON.stringify(off) === JSON.stringify(expected),
        within("inherited switches", ctx),
      );
      assert.deepEqual((await read(leaf)).disabled, expected);
    };
    await flip(parent, "fetch_content", false);
    await flip(leaf, "source_check", false);
    await flip(global, "web_search", false);
    await expectOff("web_search", "fetch_content", "source_check");
    await flip(leaf, "web_search", true);
    await expectOff("fetch_content", "source_check");
    await reset(leaf, "web_search");
    await expectOff("web_search", "fetch_content", "source_check");
    await reset(parent, "fetch_content");
    await expectOff("web_search", "source_check");
    await reset(global, "web_search");
    await expectOff("source_check");
    await reset(leaf, "source_check");
    await expectOff();
    await assert.rejects(leaf.restrict(allow, ctx), /inherit/i);
    await leaf.restrict({ ...inherit }, ctx);
    await configure(leaf, 3, ["count"]);
    assert.equal((await read(leaf)).routing.count, 3);
    await configure(leaf, 3, []);
    const restored = await read(leaf);
    assert.equal(restored.routing.count, 11);
    assert.equal(restored.routing.timeout, 17);
    assert.equal(restored.fetch, false);
    assert.deepEqual(restored.routing.selected, [a, b]);
    await leaf.configure(
      { routing: initial.routing, explicit: ["selected"] },
      ctx,
    );
    assert.deepEqual((await read(leaf)).routing.selected, []);
    await configure(leaf, 3, []);
    assert.deepEqual((await read(leaf)).routing.selected, [a, b]);
    await parent.restrict({ ...inherit, use: "deny" }, ctx);
    assert.equal((await read(leaf)).use, false);
    await parent.restrict(inherit, ctx);
    assert.equal((await read(leaf)).fetch, true);
  });
  await restrict(user, inherit);
  const party = { kind: "agent", session };
  const grant = (thing) =>
    run(async (ctx) =>
      (await ctx.get(Things, {})).answerOf(
        { workspace: session, thing, callerKey: callerKeyOf(party) },
        ctx,
      ),
    );
  await as(user, async (ctx) => {
    const space = await ctx.get(Workspace, { workspace: session });
    for (const thing of [a, b])
      await space.setRole({ thing, party, role: "viewer" }, ctx);
    const { ticks } = await grant(a);
    assert.ok(ticks.includes("use") && !ticks.includes("edit"));
    await space.setRole({ thing: a, party, role: "none" }, ctx);
    assert.ok(!(await grant(a))?.ticks.includes("use"));
    assert.ok((await grant(b)).ticks.includes("use"));
  });
  await run(async (ctx) => {
    const secrets = await ctx.get(Secrets, {});
    const token = await secrets.put(
      { thing: b, value: new Uint8Array([42]) },
      ctx,
    );
    const read = (thing) => secrets.get({ thing, token }, ctx);
    await assert.rejects(read(a));
    assert.equal((await read(b))[0], 42);
    await as(user, async (c) =>
      (await c.get(Workspace, { workspace: home })).removeThing(
        { thing: b },
        c,
      ),
    );
    await assert.rejects(read(b));
  });
  const replacement = await make(editor, { provider: "brave" });
  assert.notEqual(replacement, b);
  const after = await config(user, (ref, ctx) => ref.effective({}, ctx));
  assert.equal(after.routing.primary, b);
  assert.ok(!after.routing.selected.includes(replacement));
});
test("secret replacement: known refusal vs lost commit reply", async () => {
  const removed = [];
  const state = {
    value: { value: { token: "old", revision: 2, provider: "brave" } },
    async update(fn) {
      this.value.value = fn(this.value.value);
      throw Error("lost reply");
    },
  };
  const attempt = (revision, name) =>
    replaceKey(
      state,
      revision,
      {},
      new Uint8Array([1]),
      async () => name,
      async (token) => removed.push(token),
      context,
    );
  await assert.rejects(attempt(1, "unused"), /Changed/);
  await assert.rejects(attempt(2, "selected"), /lost reply/);
  assert.deepEqual(removed, ["unused"]);
  assert.equal(state.value.value.token, "selected");
});
