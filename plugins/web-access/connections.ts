import {
  callerKeyOf,
  ThingPlace,
  forbidden,
  method,
  obj,
  opt,
  str,
  type Caller,
  type Ctx,
  type IdOf,
  type PiRoamPrincipal,
  type FacetHost,
} from "@earendil-works/pi-roam/v1";
import {
  OneThing,
  OwnerAccess,
  Things,
} from "@earendil-works/pi-roam/v1/server";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { kind, providerName } from "./contract.ts";
import { search } from "./plugin.ts";

type Id = IdOf<typeof kind>;
type Context = Ctx<PiRoamPrincipal>;
export async function seed(ctx: Context) {
  const thing = (await ctx.get(OneThing, { kind: kind.name })).thing.value;
  if (!thing) throw forbidden("Web Access unavailable.");
  return thing as Id;
}
export async function requireOwner(caller: Caller, ctx: Context) {
  if (
    caller.kind !== "person" ||
    !(await ctx.get(OwnerAccess, { callerKey: callerKeyOf(caller) })).owner
      .value
  )
    throw forbidden(
      "Only a Pi owner may change this setting. 该设置仅限所有者。",
    );
}
import { grant } from "./probe.ts";
const Vault = search.local("instance-vault", {
  version: 1,
  params: { thing: str<IdOf<typeof service>>() },
  members: { read: method(obj({}), grant) },
});
export async function readConnection(
  session: Extract<Caller, { kind: "agent" }>["session"],
  id: string,
  ctx: Context,
) {
  const thing = id as IdOf<typeof service>;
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
  if (answer?.kind !== service.name || !answer.ticks.includes("use"))
    throw forbidden(
      "Search instance unavailable. 请检查服务授权或重新选择实例。",
    );
  return (await ctx.get(Vault, { thing })).read({}, ctx);
}
export function endpointOf(value: string) {
  if (!value) return "";
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw forbidden("Invalid search endpoint.");
  }
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw forbidden("Invalid search endpoint.");
  return url.href.replace(/\/+$/, "");
}

import { service, serviceConfig, probeResult } from "./contract.ts";
import { int, constant, type Static } from "@earendil-works/pi-roam/v1";
import { thingServer, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
const stored = obj({
  provider: providerName,
  ...serviceConfig,
  revision: int(),
  token: opt(str()),
});
type Stored = Static<typeof stored>;
export const instances = search.thingValue(service, "connection", {
  version: 1,
  schema: stored,
  empty: { provider: "exa", revision: 0 },
});
export function configured(s: Stored) {
  switch (s.provider) {
    case "duckduckgo":
      return true;
    case "searxng":
      return !!s.endpoint;
    case "openai":
      return !!s.model;
    case "exa":
      return s.exa === "keyless" || (s.exa === "api" && !!s.token);
    default:
      return !!s.token;
  }
}
async function validate(
  s: Omit<Stored, "revision">,
  caller: Caller,
  ctx: Context,
  key?: Uint8Array,
) {
  const { provider, endpoint, model, exa } = s;
  if (
    (provider !== "searxng" && endpoint !== undefined) ||
    (provider !== "openai" && model !== undefined) ||
    (provider !== "exa" && exa !== undefined) ||
    (key !== undefined &&
      (["duckduckgo", "openai", "searxng"].includes(provider) ||
        exa === "keyless")) ||
    (provider === "exa" && !exa)
  )
    throw forbidden("Invalid provider configuration. 请检查服务认证方式。");
  if (provider === "searxng") {
    await requireOwner(caller, ctx);
    return { endpoint: endpointOf(endpoint ?? "") };
  }
  if (model) return { model };
  if (exa) return { exa };
  return {};
}
// Only a rejected compare-and-set proves non-commit. A lost reply does not.
export async function replaceKey(
  state: {
    value: { readonly value: Stored };
    update: (fn: (s: Stored) => Stored, ctx: Context) => Promise<unknown>;
  },
  revision: number,
  config: Partial<Stored>,
  key: Uint8Array | undefined,
  put: () => Promise<string>,
  remove: (token: string) => Promise<unknown>,
  ctx: Context,
) {
  const candidate = key?.length ? await put() : undefined;
  let previous: string | undefined,
    refused = false;
  try {
    await state.update((current) => {
      if (current.revision !== revision) {
        refused = true;
        throw forbidden("Changed meanwhile. 请重新加载设置。");
      }
      previous = current.token;
      const token =
        key === undefined && config.exa !== "keyless" ? previous : candidate;
      return {
        provider: current.provider,
        ...config,
        revision: revision + 1,
        ...(token ? { token } : {}),
      };
    }, ctx);
  } catch (error) {
    if (candidate && state.value.value.token !== candidate && refused)
      await remove(candidate);
    throw error;
  }
  if (previous && (key !== undefined || config.exa === "keyless"))
    await remove(previous);
}
export async function checkEditor(
  thing: IdOf<typeof service>,
  caller: Caller,
  ctx: Context,
) {
  const workspace = (await ctx.get(ThingPlace, { thing })).workspace.value;
  if (!workspace || caller.kind !== "person")
    throw forbidden("Person required. 请由本人操作。");
  const answer = await (
    await ctx.get(Things, {})
  ).answerOf({ workspace, thing, callerKey: callerKeyOf(caller) }, ctx);
  if (
    answer?.kind !== service.name ||
    !answer.ticks.includes("edit") ||
    !answer.ticks.includes("use")
  )
    throw forbidden(
      "Edit and Use required at provider home. 请检查服务所属工作区的编辑和使用权限。",
    );
}
export function serveInstances(
  host: FacetHost<PiRoamPrincipal>,
  probe: (
    thing: IdOf<typeof service>,
    caller: Caller,
    ctx: Context,
    runtime: import("@earendil-works/pi-roam/v1").Host<PiRoamPrincipal>,
  ) => Promise<Static<typeof probeResult>>,
) {
  host.serve(Vault, ({ thing }, self) => {
    const state = instances.at(self, thing);
    return {
      read: async (_, ctx) => {
        const value = state.value.value;
        if (!configured(value))
          throw forbidden("Configure this search instance. 请先配置搜索服务。");
        const { token, ...details } = value;
        if (!token) return details;
        return withSecret(
          await ctx.get(Secrets, {}),
          { thing, token },
          (bytes) => ({ ...details, apiKey: new TextDecoder().decode(bytes) }),
          ctx,
        );
      },
    };
  });
  thingServer(host, service, {
    values: [instances],
    making: async ({ thing, input, by }, ctx) => {
      if (by?.kind !== "person") throw forbidden("Person required");
      const config = await validate(input, by, ctx);
      await instances.start(
        thing,
        { provider: input.provider, ...config, revision: 1 },
        ctx,
      );
    },
    implement: ({ thing, caller, self }) => {
      const runtime = self.registry(ServerRuntime);
      const state = instances.at(self, thing);
      return {
        info: () =>
          self.derive([state.value], ([s]) => ({
            provider: s.provider,
            revision: s.revision,
            configured: configured(s),
            ...(s.exa ? { exa: s.exa } : {}),
          })),
        configuration: () =>
          self.derive([state.value], ([{ endpoint, model }]) => ({
            ...(endpoint !== undefined ? { endpoint } : {}),
            ...(model ? { model } : {}),
          })),
        owner: () =>
          caller.kind === "person"
            ? self.get(OwnerAccess, { callerKey: callerKeyOf(caller) }).owner
            : constant(false),
        probe: (_, ctx) => probe(thing, caller, ctx, runtime.value.host),
        save: async ({ key, revision, ...input }, ctx) => {
          try {
            await checkEditor(thing, caller, ctx);
            const provider = state.value.value.provider;
            const config = await validate(
              { ...input, provider },
              caller,
              ctx,
              key,
            );
            const secrets = await ctx.get(Secrets, {});
            await replaceKey(
              state,
              revision,
              config,
              key,
              () => secrets.put({ thing, value: key! }, ctx),
              (token) => secrets.remove({ thing, token }, ctx),
              ctx,
            );
            return null;
          } finally {
            key?.fill(0);
          }
        },
      };
    },
  });
}
