import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  BACKGROUND_CONTEXT as ctx,
  until,
  Workspace,
  type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import {
  kindServer,
  ids,
  within,
  Place,
} from "@earendil-works/pi-roam/v1/testing";
import server from "../server.ts";
import { RuleKind } from "../contract.ts";
import { modelAgentsPlugin } from "../plugin.ts";

test("native permissions, validated writes and concurrent field changes", async (t) => {
  const k = await kindServer(
    {
      name: modelAgentsPlugin.name,
      root: fileURLToPath(new URL("../", import.meta.url)),
      server,
    },
    RuleKind,
    ctx,
  );
  t.after(() => k.close());
  const session = ids.session("rules"),
    where = await k.workspace(session);
  const a = await k.person("Alice", where),
    b = await k.person("Bob", where);
  const thing = await k.thingIn(where, "Rule", { pattern: "*/a" });
  await k.holding(a, where, thing, async (ref, c) => {
    await k.holding(b, where, thing, async (other, d) => {
      await ref.update!({ enabled: false }, c);
      await other.update!({ text: "changed" }, d);
      await assert.rejects(other.update!({ pattern: "bad", enabled: true }, d));
      await until(ref.rule!, (v) => v.text === "changed", within("updated", c));
      assert.deepEqual(
        { ...ref.rule!.value },
        { pattern: "*/a", text: "changed", enabled: false, priority: 100 },
      );
    });
  });
  await k.role(where, thing, { kind: "person", person: a.person }, "viewer");
  await k.holding(a, where, thing, async (ref) => {
    assert.ok(ref.rule);
    assert.equal(ref.update, undefined);
  });
  const worker = { kind: "worker" as const, session };
  assert.ok(!(await k.granted(worker, where, thing)).includes("update"));
  await k.role(where, thing, { kind: "agent", session }, "admin");
  assert.ok((await k.granted(worker, where, thing)).includes("update"));
});

test("native workspace path, local switches, sibling isolation, move and removal", async (t) => {
  const k = await kindServer(
    {
      name: modelAgentsPlugin.name,
      root: fileURLToPath(new URL("../", import.meta.url)),
      server,
    },
    RuleKind,
    ctx,
  );
  t.after(() => k.close());
  const session = ids.session("agent");
  const parent = await k.workspace(session);
  const place = (workspace: typeof parent, name: string) =>
    k.things.makeWorkspace(
      {
        workspace,
        name,
        input: {},
        kind: Place.name,
        by: { kind: "plugin", plugin: ids.plugin("test.maker") },
      },
      ctx,
    );
  const child = await place(parent, "child"),
    sibling = await place(parent, "sibling"),
    leaf = await place(child, "session");
  const worker = { kind: "worker" as const, session };
  const items = await Promise.all(
    [k.pi, parent, child, leaf].map((w, i) =>
      k.thingIn(w, "Rule" + i, { text: "text" + i }),
    ),
  );
  const global = items[0]!,
    local = items[2]!;
  const read = (w: typeof parent, id: typeof local) =>
    k.holding(worker, w, id, async (ref) => ref.rule!.value.text);
  for (const [i, id] of items.entries())
    assert.equal(await read(leaf, id), "text" + i);
  await assert.rejects(read(sibling, local));
  for (const shown of [false, true]) {
    await k.things.setSwitch(
      { workspace: child, item: { kind: "thing", thing: global }, shown },
      ctx,
    );
    if (shown) assert.equal(await read(leaf, global), "text0");
    else await assert.rejects(read(leaf, global));
    assert.equal(await read(sibling, global), "text0");
  }
  await k.things.move({ from: child, workspace: sibling, thing: local }, ctx);
  await assert.rejects(read(leaf, local));
  assert.equal(await read(sibling, local), "text2");
  await k.things.remove({ workspace: sibling, thing: local }, ctx);
  await assert.rejects(read(sibling, local));
});

test("native make and captured methods enforce role changes on the server", async (t) => {
  const k = await kindServer(
    {
      name: modelAgentsPlugin.name,
      root: fileURLToPath(new URL("../", import.meta.url)),
      server,
    },
    RuleKind,
    ctx,
  );
  t.after(() => k.close());
  const session = ids.session("writer"),
    where = await k.workspace(session);
  const editor = await k.person("Human", where);
  const worker = { kind: "worker" as const, session };
  const make = (principal: PiRoamPrincipal) =>
    k.host.root(
      async (c) => {
        const place = await c.get(Workspace, { workspace: where });
        return place.makeThing!(
          { kind: RuleKind.name, name: "Direct", input: { text: "initial" } },
          c,
        );
      },
      ctx,
      { principal },
    );
  await assert.rejects(make(worker), { code: "forbidden" });
  for (const [principal, party, high, low] of [
    [editor, { kind: "person", person: editor.person }, "editor", "viewer"],
    [worker, { kind: "agent", session }, "admin", "editor"],
  ] as const) {
    await k.role(where, where, party, high);
    const { thing } = await make(principal);
    await k.holding(principal, where, thing, async (ref, c) => {
      const update = ref.update!;
      await update({ text: "allowed" }, c);
      await until(ref.rule!, (v) => v.text === "allowed", within("allowed", c));
      await k.role(where, thing, party, low);
      await k.role(where, where, party, low);
      assert.ok(
        !(await k.granted(principal, where, thing)).includes("update"),
        high,
      );
      await assert.rejects(update({ text: "denied" }, c), {
        code: "forbidden",
      });
    });
    await k.holding(principal, where, thing, async (ref) =>
      assert.equal(ref.rule!.value.text, "allowed"),
    );
    await k.role(where, where, party, high);
    await k.host.root(
      async (c) => {
        const place = await c.get(Workspace, { workspace: where });
        const create = place.makeThing!;
        await k.role(where, where, party, low);
        await assert.rejects(
          create({ kind: RuleKind.name, name: "Denied", input: {} }, c),
          { code: "forbidden" },
        );
      },
      ctx,
      { principal },
    );
  }
});
