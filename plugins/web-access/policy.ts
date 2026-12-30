import {
  callerKeyOf,
  forbidden,
  Locate,
  NOT_ASKED,
  ThingsList,
  ThingPlace,
  type Caller,
  type Ctx,
  type PiRoamPrincipal,
  type IdOf,
  type WorkspaceId,
  type SessionId,
  type FacetHost,
  method,
  obj,
  str,
} from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";

import { kind, layer, names, flagLayer } from "./contract.ts";
import { search } from "./plugin.ts";
import { seed } from "./connections.ts";
import { defaults, type Preferences } from "./preferences.ts";
type Context = Ctx<PiRoamPrincipal>;
type Id = IdOf<typeof kind>;
type Choice = "allow" | "deny" | "inherit";
export type Layer = {
  routing: Preferences;
  explicit: (keyof Preferences)[];
  policy: { use: Choice; fetch: Choice };
};
export const empty: Layer = {
  routing: defaults,
  explicit: [],
  policy: { use: "inherit", fetch: "inherit" },
};
export const settings = search.thingValue(kind, "instance-routing", {
  version: 1,
  schema: layer,
  empty,
});
import type {
  Static,
  Host,
  Context as CallContext,
  FollowObserver,
} from "@earendil-works/pi-roam/v1";
export const tools = [...names, "manage"] as const;
type Flags = Static<typeof flagLayer>;
export const switches = search.thingValue(kind, "tool-overrides", {
  version: 1,
  schema: flagLayer,
  empty: { on: [], off: [] },
});
function combine(layers: Flags[]) {
  const off = new Set<string>();
  for (const layer of layers) {
    for (const name of layer.on) off.delete(name);
    for (const name of layer.off) off.add(name);
  }
  return tools.filter((name) => off.has(name));
}
const Snapshot = search.local("snapshot", {
  version: 2,
  params: { thing: str<Id>() },
  members: {
    read: method(obj({}), layer),
    flags: flagLayer,
  },
});
export function servePolicy(host: FacetHost<PiRoamPrincipal>) {
  host.serve(Snapshot, ({ thing }, self) => {
    const state = settings.at(self, thing);
    const flags = switches.at(self, thing);
    return {
      read: async () => state.value.value,
      flags: flags.value,
    };
  });
}
export function mergeLayers(layers: Layer[]) {
  if (!layers.length) throw forbidden("Web Access policy unavailable.");
  const routing = { ...defaults };
  let use = true,
    fetch = layers[0]!.policy.fetch === "allow";
  for (const { policy, explicit, routing: values } of layers) {
    use &&= policy.use !== "deny";
    fetch &&= policy.fetch !== "deny";
    for (const key of explicit) Object.assign(routing, { [key]: values[key] });
  }
  return { routing, use, fetch: use && fetch };
}
// Native Edit at an inherited reference must not confer edit at its home.
export async function homeOf(thing: Id, caller: Caller, ctx: Context) {
  const workspace = (await ctx.get(ThingPlace, { thing })).workspace.value;
  const things = await ctx.get(Things, {});
  const answer = await things.answerOf(
    { workspace, thing, callerKey: callerKeyOf(caller) },
    ctx,
  );
  if (
    !workspace ||
    answer?.kind !== kind.name ||
    !answer.ticks.includes("edit")
  )
    throw forbidden("Edit Web Access at its home workspace.");
  return workspace === (await things.pi({}, ctx));
}
export async function resolvePolicy(workspace: WorkspaceId, ctx: Context) {
  const located = (await ctx.get(Locate, { workspace, ...NOT_ASKED })).located
    .value;
  if (located.kind !== "ready" || located.path.at(-1)?.workspace !== workspace)
    throw forbidden("Web Access scope unavailable.");
  const global = await seed(ctx);
  const ids: Id[] = [global];
  for (const row of located.path) {
    if (
      row.kind !== Project.name &&
      !(row.workspace === workspace && row.kind === SessionWorkspace.name)
    )
      continue;
    const list = await (
      await ctx.get(ThingsList, {
        workspace: row.workspace,
        kind: kind.name,
        from: "",
      })
    ).list.watch(ctx);
    const page = list.value;
    await list.stop();
    const local = page.rows.filter((r) => r.from === null);
    if (local.length > 1 || page.moreAfter)
      throw forbidden("Ambiguous Web Access policy.");
    if (local[0]) ids.push(local[0].thing as Id);
  }
  const layers = await Promise.all(
    ids.map(async (thing) =>
      (await ctx.get(Snapshot, { thing })).read({}, ctx),
    ),
  );
  return {
    ...mergeLayers(layers),
    session: located.path.at(-1)?.kind === SessionWorkspace.name,
  };
}
export async function authorize(session: SessionId, thing: Id, ctx: Context) {
  const answer = await (
    await ctx.get(Things, {})
  ).answerOf(
    {
      workspace: session,
      thing,
      callerKey: callerKeyOf({ kind: "agent", session }),
    },
    ctx,
  );
  if (answer?.kind !== kind.name || !answer.ticks.includes("use"))
    throw forbidden(
      "Web Access requires Use. Contact an administrator. 请联系管理员检查联网权限。",
    );
  const result = await resolvePolicy(session, ctx);
  if (!result.session) throw forbidden("Web Access requires a session.");
  const disabled = await readFlags(session, ctx);
  return {
    routing: result.routing,
    use: result.use,
    fetch: result.fetch,
    disabled,
  };
}

// ThingsList.level counts from Pi. Only differences from the inherited make form are local.
type Page = {
  rows: { thing: string; level: number; hidden: boolean }[];
  moreAfter: boolean;
};
function ordered(page: Page) {
  if (page.moreAfter) throw forbidden("Incomplete Web Access tool list.");
  return page.rows
    .filter((row) => !row.hidden)
    .sort((a, b) => a.level - b.level)
    .map((row) => row.thing as Id);
}
const listAt = (workspace: WorkspaceId) => ({
  workspace,
  kind: kind.name,
  from: "" as const,
});
export async function readFlags(workspace: WorkspaceId, ctx: Context) {
  const list = await (
    await ctx.get(ThingsList, listAt(workspace))
  ).list.watch(ctx);
  try {
    const ids = ordered(list.value);
    return combine(
      await Promise.all(
        ids.map(
          async (thing) => (await ctx.get(Snapshot, { thing })).flags.value,
        ),
      ),
    );
  } finally {
    await list.stop();
  }
}
// Keep native switchedTools discovery live when an ancestor changes or disappears.
export async function observeFlags(
  host: Host<PiRoamPrincipal>,
  workspace: WorkspaceId,
  observer: FollowObserver<unknown>,
  ctx: CallContext,
) {
  const list = await host.get(ThingsList, listAt(workspace), ctx);
  const watch = await list.list.watch(ctx);
  let detached = false,
    generation = 0;
  const release = new Set<() => void>();
  const clear = () => {
    generation++;
    for (const stop of release) stop();
    release.clear();
  };
  const detach = () => {
    detached = true;
    clear();
    void watch.stop();
    list.release();
  };
  const publish = (value: string[]) =>
    observer.advance(
      { kind: "value", value, ops: [["r", value]], retired: false },
      ctx,
    );
  async function bind(page: Page) {
    clear();
    const current = generation;
    const layers: Flags[] = [];
    let ready = false;
    for (const thing of ordered(page)) {
      const ref = await host.get(Snapshot, { thing }, ctx);
      if (detached) {
        ref.release();
        break;
      }
      release.add(() => ref.release());
      const handle = await ref.flags.watch(ctx);
      if (detached) {
        void handle.stop();
        break;
      }
      release.add(() => void handle.stop());
      const index = layers.push(handle.value) - 1;
      handle.start(async (call) => {
        if (current !== generation) return;
        if (call.kind === "failed") return observer.advance(call, ctx);
        layers[index] = call.value;
        if (ready) publish(combine(layers));
      });
    }
    ready = true;
    return combine(layers);
  }
  try {
    const value = await bind(watch.value);
    watch.start(async (call) => {
      if (call.kind === "failed") return observer.advance(call, ctx);
      try {
        const next = await bind(call.value);
        if (!detached) publish(next);
      } catch (error) {
        if (!detached) observer.advance({ kind: "failed", error }, ctx);
      }
    });
    return { value, detach };
  } catch (error) {
    detach();
    throw error;
  }
}
