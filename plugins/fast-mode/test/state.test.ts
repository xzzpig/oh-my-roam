import test from "node:test";
import assert from "node:assert/strict";
import {
  Workspace,
  BACKGROUND_CONTEXT as ctx,
  allow,
  constant,
  defineFacet,
  sessionOf,
  until,
  type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import {
  ids,
  ROOT_CONVERSATION,
  within,
} from "@earendil-works/pi-roam/v1/testing";
import {
  SessionAccess,
  callerOfPrincipal,
  callerKey,
  givesTo,
} from "@earendil-works/pi-roam/v1/server";
import { AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import {
  SessionModels,
  type ProviderId,
} from "@earendil-works/pi-roam/v1/providers";
import { Mode, Rules, SettingsKind } from "../plugin.ts";
import { fixture } from "./fixture.ts";
const api = "openai-completions";
const child = ids.conversation("2");
const unused = async () => {
  throw Error("unused");
};
test("权限、持久化和实时规则", async (t) => {
  let editor = "",
    reader = "";

  let protocol = api;
  let listed = true;
  const sessions = defineFacet((host) => {
    host.serve(SessionAccess, ({ callerKey: key }, _p, _s) => ({
      answer: constant(
        key === reader || key === editor || key.startsWith("worker:")
          ? {
              agentThing: ids.thing("agent"),
              ticks: key === editor ? ["configure", "read"] : ["read"],
            }
          : null,
      ),
    }));
    const empty = constant({ rows: [], moreAfter: false });
    host.serve(
      AgentKind.contract,
      () => ({
        name: constant("Agent"),
        conversations: constant({
          // 主对话尚未上报到列表时，仍能由 main 标识；子对话必须查列表。
          rows: [child].map((conversation) => ({
            conversation,
            name: "test",
            model: null,
            location: null,
            run: { kind: "idle" as const },
            lastActivityAt: ids.epochMs(1),
          })),
          moreAfter: false,
        }),
        main: constant(ROOT_CONVERSATION),
        location: constant(null),
        model: constant(null),
        settings: empty,
        subagents: empty,
        archivedSubagents: empty,
        setModel: unused,
        moveLocation: unused,
        setCompaction: unused,
        setMain: unused,
        addAgent: unused,
        setTools: unused,
        archiveAgent: unused,
      }),
      {
        admit: (_, p) =>
          constant(allow({ caller: callerOfPrincipal(p), granted: ["read"] })),
      },
    );
  });
  const providers = defineFacet((host) => {
    host.serve(
      SessionModels,
      ({ workspace }, _principal, _admitted, self) => ({
        complete: constant(true),
        providers: self.derive(
          [
            givesTo(self, workspace, {
              kind: "agent",
              session: sessionOf(workspace),
            }),
          ],
          ([answers]) =>
            Object.keys(answers).filter((id) =>
              answers[id]?.ticks.includes("use"),
            ) as ProviderId[],
        ),
        listed: constant({ rows: [], moreAfter: false }),
        definition: async () => (listed ? { api: protocol } : null),
        list: unused,
        typed: unused,
      }),
      { admit: () => constant(allow({ granted: ["worker"] })) },
    );
  });
  const {
    host,
    admin,
    viewer,
    provider,
    other: unavailable,
    a,
    b,
    role,
    things,
    pi,
  } = await fixture(t, [
    { name: "pi.sessions", facet: sessions },
    { name: "pi.providers", facet: providers },
  ]);
  editor = callerKey(admin);
  reader = callerKey(viewer);
  const session = sessionOf(a);
  const party = { kind: "agent" as const, session };
  await role(a, a, party, "editor");
  const worker = { kind: "worker" as const, session };
  const key = {
    session,
    conversation: ROOT_CONVERSATION,
    provider,
    model: ids.model("test"),
  };
  const check = (principal: PiRoamPrincipal) =>
    host.root(async (c) => (await c.get(Mode, key)).check({ api }, c), ctx, {
      principal,
    });
  await host.root(
    async (c) => {
      const rules = await c.get(Rules, { workspace: pi, provider });
      await rules.save({ patterns: ["^test$"] }, c);
      const mode = await c.get(Mode, key);
      await until(rules.patterns, (p) => p.length > 0, within("rules", c));
      assert.equal(await mode.read({}, c), false);
      const sub = await c.get(Mode, { ...key, conversation: child });
      assert.equal(await sub.check({}, c), true);
      assert.equal(await mode.set({ enabled: true }, c), true);
      const entry = await things.make(
        {
          kind: SettingsKind.name,
          name: "Fast Mode",
          workspace: a,
          input: {},
          by: { kind: "person", person: admin.person },
        },
        c,
      );
      await things.move({ from: a, workspace: b, thing: entry }, c);
      assert.equal(await mode.read({}, c), true);
      await things.remove({ workspace: b, thing: entry }, c);
      assert.equal(await mode.read({}, c), true);
      for (const other of [
        { ...key, session: sessionOf(b) },
        { ...key, conversation: child },
      ])
        assert.notEqual(await (await c.get(Mode, other)).read({}, c), true);
    },
    ctx,
    { principal: admin },
  );
  await host.root(
    async (c) => {
      const mode = await c.get(Mode, key);
      assert.equal(await mode.read({}, c), true);
      assert.equal(mode.canChange.value, false);
      assert.equal(await mode.set({ enabled: false }, c), false);
    },
    ctx,
    { principal: viewer },
  );
  assert.equal(await check(worker), true);
  protocol = "anthropic-messages";
  assert.equal(await check(admin), false);
  assert.equal(await check(worker), false);
  protocol = "openai-responses";
  assert.equal(await check(admin), true);
  assert.equal(await check(worker), false);
  protocol = api;
  listed = false;
  assert.equal(await check(worker), false);
  listed = true;
  assert.equal(await check(worker), true);
  await host.root(
    async (c) => {
      await role(pi, unavailable, party, "none");
      const another = await c.get(Rules, {
        workspace: pi,
        provider: unavailable,
      });
      await another.save({ patterns: [".*"] }, c);
      const forbidden = await c.get(Mode, { ...key, provider: unavailable });
      assert.equal(await forbidden.read({}, c), null);
      assert.equal(await forbidden.check({}, c), false);
      assert.equal(await forbidden.set({ enabled: false }, c), false);
      const unknown = await c.get(Mode, {
        ...key,
        conversation: ids.conversation("99"),
      });
      assert.equal(await unknown.read({}, c), null);
      assert.equal(await unknown.set({ enabled: true }, c), false);
    },
    ctx,
    { principal: admin },
  );
  await assert.rejects(check({ ...worker, session: sessionOf(b) }));
  // 页面保持原订阅；仅变更 Agent 在连接上的角色，不改选择与规则。
  await host.root(
    async (c) => {
      const mode = await c.get(Mode, key);
      const directory = await c.get(SessionModels, {
        workspace: a,
        agents: "own",
      });
      for (const [level, available] of [
        ["none", false],
        ["viewer", true],
      ] as const) {
        await role(pi, provider, party, level);
        await until(
          directory.providers,
          (ids) => ids.includes(provider) === available,
          within(level, c),
        );
        assert.equal(await mode.read({}, c), available ? true : null);
        assert.equal(await mode.check({}, c), available);
        assert.equal(await check(worker), available);
      }
    },
    ctx,
    { principal: admin },
  );
  await host.root(
    async (c) => {
      const mode = await c.get(Mode, key);
      const rules = await c.get(Rules, { workspace: pi, provider });
      await rules.save({ patterns: [] }, c);
      await until(rules.patterns, (p) => p.length === 0, within("clear", c));
      assert.equal(await mode.read({}, c), null);
      await rules.save({ patterns: ["^test$"] }, c);
      assert.equal(await mode.read({}, c), true);
      await rules.save({ patterns: [] }, c);
    },
    ctx,
    { principal: admin },
  );
  assert.equal(await check(worker), false);
});

test("连接只在所在地可写，移动或撤权后旧引用不能写入", async (t) => {
  const { host, pi, a, b, admin, viewer, provider, role, things } =
    await fixture(t);
  await host.root(
    async (c) => {
      const local = await c.get(Rules, { workspace: pi, provider });
      assert.equal(await local.save({ patterns: ["original"] }, c), true);
      const inherited = await c.get(Rules, { workspace: a, provider });
      assert.equal(await inherited.save({ patterns: ["override"] }, c), false);
      await things.move({ from: pi, workspace: a, thing: provider }, c);
      await assert.rejects(local.save({ patterns: ["stale"] }, c));
      await assert.rejects(c.get(Rules, { workspace: b, provider }));
    },
    ctx,
    { principal: admin },
  );
  await assert.rejects(
    host.root(
      async (c) => {
        await c.get(Rules, { workspace: a, provider });
      },
      ctx,
      { principal: viewer },
    ),
  );
  await host.root(
    async (c) => {
      const moved = await c.get(Rules, { workspace: a, provider });
      assert.deepEqual(moved.patterns.value, ["original"]);
      await role(pi, pi, { kind: "person", person: admin.person }, "editor");
      await assert.rejects(moved.save({ patterns: [] }, c));
    },
    ctx,
    { principal: admin },
  );
});

test("入口继承、创建权限和生命周期与连接授权独立", async (t) => {
  const { host, pi, a, b, admin, viewer, role, things, thingIn } =
    await fixture(t);
  const person = { kind: "person" as const, person: viewer.person };
  const make = (workspace: typeof a) =>
    host.root(
      async (c) => {
        const { makeThing } = await c.get(Workspace, { workspace });
        if (!makeThing) throw Error("无创建权限");
        return (
          await makeThing(
            { kind: SettingsKind.name, name: "Fast Mode", input: {} },
            c,
          )
        ).thing;
      },
      ctx,
      { principal: viewer },
    );
  const provider = await thingIn(a, "local", {});
  const save = (patterns: string[]) =>
    host.root(
      async (c) =>
        (await c.get(Rules, { workspace: a, provider })).save({ patterns }, c),
      ctx,
      { principal: admin },
    );
  await assert.rejects(make(pi));
  assert.equal(await save(["inherited"]), false);
  await role(a, a, person, "viewer");
  await assert.rejects(make(a));
  await role(a, a, person, "editor");
  const entry = await make(a);
  await assert.rejects(make(a));
  await assert.rejects(
    host.root(
      async (c) => {
        await c.get(Rules, { workspace: a, provider });
      },
      ctx,
      { principal: viewer },
    ),
  );
  assert.equal(await save(["original"]), true);
  await things.move({ from: a, workspace: b, thing: entry }, ctx);
  assert.equal(await save(["moved"]), false);
  await things.remove({ workspace: b, thing: entry }, ctx);
  assert.equal(await save(["removed"]), false);
  await things.setDefaults({ workspace: a, showsThings: false }, ctx);
  await make(a);
  await host.root(
    async (c) =>
      assert.deepEqual(
        (await c.get(Rules, { workspace: a, provider })).patterns.value,
        ["original"],
      ),
    ctx,
    { principal: admin },
  );
});

test("重复加载插件保留唯一全局固定入口", async (t) => {
  const { things, world, pi } = await fixture(t);
  async function globalEntry() {
    const entries = [];
    for (const place of await things.placesIn(pi, ctx)) {
      const thing = await things.thing(place.thing, ctx);
      if (thing?.kind === SettingsKind.name) entries.push(place.thing);
    }
    assert.equal(entries.length, 1);
    return entries[0]!;
  }
  const original = await globalEntry();
  await world.reload("xzzpig.fast-mode", ctx);
  assert.equal(await globalEntry(), original);
  await assert.rejects(things.remove({ workspace: pi, thing: original }, ctx));
});
