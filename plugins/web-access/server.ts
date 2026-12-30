import {
  allow,
  callerKeyOf,
  deny,
  constant,
  untilAborted,
  type SessionId,
  type Caller,
  type IdOf,
  uuidv7,
} from "@earendil-works/pi-roam/v1";
import { Check, Presence } from "./probe.ts";
import {
  checkEditor,
  readConnection,
  serveInstances,
  requireOwner,
  seed,
} from "./connections.ts";
import { defineFacet, forbidden } from "@earendil-works/pi-roam/v1";

import {
  thingServer,
  SessionAccess,
  ServerRuntime,
  OwnerAccess,
  OneThing,
} from "@earendil-works/pi-roam/v1/server";
import { kind, names, service } from "./contract.ts";
import {
  settings,
  servePolicy,
  authorize,
  switches,
  tools,
  readFlags,
  observeFlags,
  homeOf,
  resolvePolicy,
  empty,
  type Layer,
} from "./policy.ts";
// Retain the original switches value and add an independent settings value.

const order = (off: readonly string[]) =>
  [...names, "manage" as const].filter((name) => off.includes(name));
export default defineFacet((host) => {
  servePolicy(host);
  const active = new Map<SessionId, symbol>();
  const tickets = new Map<
    string,
    { session: SessionId; provider: IdOf<typeof service>; caller: Caller }
  >();
  serveInstances(host, async (provider, caller, ctx, runtime) => {
    await checkEditor(provider, caller, ctx);
    const started = Date.now();
    let reason =
      "Open a session with Web Access and provider access. 请打开有联网及服务使用权的会话。";
    for (const session of [...active.keys()]) {
      const ticket = uuidv7();
      try {
        const result = await runtime.root(async (root) => {
          const access = await root.get(SessionAccess, {
            session,
            callerKey: callerKeyOf(caller),
          });
          if (!access.answer.value) return;
          const worker = await root.get(Check, { session });
          tickets.set(ticket, { session, provider, caller });
          return worker.probe({ provider, ticket }, root);
        }, ctx);
        if (!result) continue;
        const { eligible, ...answer } = result;
        if (eligible) return answer;
        if (answer.reason) reason = answer.reason;
      } catch {
        return {
          success: false,
          ms: Date.now() - started,
          reason: "Provider check failed. 请检查会话与服务权限。",
        };
      } finally {
        tickets.delete(ticket);
      }
    }
    return { success: false, ms: Date.now() - started, reason };
  });
  host.serve(
    Presence,
    (_params, _caller, { session }, self) => {
      const runtime = self.registry(ServerRuntime);
      self.onLive(async (ctx) => {
        const token = Symbol();
        active.set(session, token);
        try {
          await untilAborted(ctx);
        } finally {
          if (active.get(session) === token) active.delete(session);
        }
      });
      return {
        access: ({ thing }, ctx) =>
          runtime.value.host.root(
            (root) => authorize(session, thing, root),
            ctx,
          ),
        connection: ({ thing, provider, ticket }, ctx) =>
          runtime.value.host.root(async (root) => {
            const policy = await authorize(session, thing, root);
            if (ticket !== undefined) {
              const pending = tickets.get(ticket);
              if (
                !pending ||
                pending.session !== session ||
                pending.provider !== provider ||
                policy.disabled.includes("web_search")
              )
                throw forbidden("Invalid check");
              await checkEditor(pending.provider, pending.caller, root);
              const access = await root.get(SessionAccess, {
                session,
                callerKey: callerKeyOf(pending.caller),
              });
              if (!access.answer.value)
                throw forbidden("Session access required");
            }
            if (
              !policy.use ||
              (ticket === undefined &&
                !policy.routing.selected.includes(provider))
            )
              throw forbidden(
                "Web Access provider denied. Contact an administrator. 请联系管理员检查联网权限。",
              );
            return readConnection(session, provider, root);
          }, ctx),
      };
    },
    {
      admit: (_, principal) =>
        constant(
          principal.kind === "worker"
            ? allow({ session: principal.session })
            : deny("Session worker only"),
        ),
    },
  );

  thingServer(host, kind, {
    values: [switches, settings],
    implement: ({ thing, self, caller, workspace }) => {
      const runtime = self.registry(ServerRuntime);
      const home = (ctx: Parameters<typeof homeOf>[2]) =>
        homeOf(thing, caller, ctx);
      const flags = switches.at(self, thing),
        routing = settings.at(self, thing);
      return {
        globalScope: () =>
          self.derive(
            [self.get(OneThing, { kind: kind.name }).thing],
            ([id]) => id === thing,
          ),
        owner: () =>
          caller.kind === "person"
            ? self.get(OwnerAccess, { callerKey: callerKeyOf(caller) }).owner
            : constant(false),
        disabled: () =>
          self.follow((observer, ctx) =>
            observeFlags(runtime.value.host, workspace, observer, ctx),
          ),
        overridden: () =>
          self.derive([flags.value], ([value]) =>
            order([...value.on, ...value.off]),
          ),
        inheritTool: async ({ tool }, ctx) => {
          await home(ctx);
          await flags.update(
            ({ on, off }) => ({
              on: on.filter((n) => n !== tool),
              off: off.filter((n) => n !== tool),
            }),
            ctx,
          );
          return null;
        },
        localSettings: () => routing.value,
        preferences: () => self.derive([routing.value], ([v]) => v.routing),
        effective: async (_, ctx) =>
          runtime.value.host.root(async (root) => {
            const { routing, use, fetch } = await resolvePolicy(
              workspace,
              root,
            );
            return {
              routing,
              use,
              fetch,
              disabled: await readFlags(workspace, root),
            };
          }, ctx),
        restrict: async (policy, ctx) => {
          if (
            (await home(ctx)) ||
            thing === (await ctx.get(OneThing, { kind: kind.name })).thing.value
          ) {
            await requireOwner(caller, ctx);
            if (thing !== (await seed(ctx)))
              throw forbidden("Use global Web Access settings.");
          } else if (policy.fetch === "allow" || policy.use === "allow")
            throw forbidden("Only inherit or deny in this scope.");
          await routing.update((value) => ({ ...value, policy }), ctx);
          return null;
        },
        switchTool: async ({ tool, on }, ctx) => {
          await home(ctx);
          await flags.update(
            (value) => ({
              on: tools.filter((n) => (n === tool ? on : value.on.includes(n))),
              off: tools.filter((n) =>
                n === tool ? !on : value.off.includes(n),
              ),
            }),
            ctx,
          );
          return runtime.value.host.root(
            (root) => readFlags(workspace, root),
            ctx,
          );
        },
        configure: async (change, ctx) => {
          await home(ctx);
          const explicit =
            change.explicit ??
            (Object.keys(empty.routing) as Layer["explicit"]);
          await routing.update(
            ({ policy }) => ({ ...change, explicit, policy }),
            ctx,
          );
          return change.routing;
        },
      };
    },
    making: async ({ thing, workspace, input }, ctx) => {
      const inherited = await readFlags(workspace, ctx);
      await switches.start(
        thing,
        {
          on: inherited.filter((n) => !input.disabled.includes(n)),
          off: input.disabled.filter((n) => !inherited.includes(n)),
        },
        ctx,
      );
    },
  });
});
