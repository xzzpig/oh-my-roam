import {
  defineFacet,
  equal,
  int,
  invalid,
  obj,
  str,
  arr,
  method,
  bool,
  unknown,
  type IdOf,
  type JsonValue,
  type PiRoamPrincipal,
  type Ctx,
  type Context,
  type PersonId,
  type EpochMs,
} from "@earendil-works/pi-roam/v1";
import { flowOf, type AttemptId } from "@earendil-works/pi-roam/v1/auth";
import {
  DEFAULT_PROMPT_CACHE,
  ModelProviderInfo,
  PromptCache,
  ModelsRefreshedAt,
  ModelId,
  RequestAuth,
  type ProviderTypeId,
} from "@earendil-works/pi-roam/v1/providers";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import {
  CredentialFlows,
  CredentialSignIns,
  saveSignInCredential,
} from "@earendil-works/pi-roam/v1/server/auth";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import {
  ModelDefinitions,
  ModelRows,
  modelRows,
  setPromptCache,
} from "@earendil-works/pi-roam/v1/server/providers";
import {
  AxonHub,
  rootUrl,
  axonhubPlugin as plugin,
  messages,
  CatalogProblem,
  Settings,
  Change,
  type AgentUpdate,
  type AgentResult,
} from "./plugin.ts";
import { applyChange } from "./agent-overrides.ts";
import { sparse, preview } from "./compose.ts";
import { validate } from "./overrides.ts";
import { Catalog } from "./catalog.ts";
import { definition, validDisabledModels } from "./models.ts";

type Id = IdOf<typeof AxonHub>;
const flow = flowOf(AxonHub);
const Connection = plugin.thingValue(AxonHub, "model-connection", {
  version: 1,
  schema: obj({
    root: str(),
    token: str(),
    revision: int(),
    changes: arr(Change),
    disabledModels: arr(str()),
  }),
  empty: { root: "", token: "", revision: 0, changes: [], disabledModels: [] },
});
const Cache = plugin.thingValue(AxonHub, "cache", {
  version: 1,
  schema: PromptCache,
  empty: DEFAULT_PROMPT_CACHE,
});
const Account = plugin.local("account", {
  version: 4,
  params: { thing: str<Id>() },
  members: {
    settings: Settings,
    info: ModelProviderInfo,
    rows: ModelRows,
    at: ModelsRefreshedAt,
    refresh: method(obj({ force: bool() }), CatalogProblem),
    auth: method(obj({}), RequestAuth),
    definition: method(obj({ model: ModelId }), unknown()),
  },
});
function refusal(message: NonNullable<Settings["problem"]>) {
  return invalid("args", messages.in(undefined).render(message), { message });
}
export function normalizeRoot(value: string) {
  const url = rootUrl(value);
  if (!url) throw refusal(messages.message("rootRequired"));
  return url.href.replace(/\/+$/, "");
}
async function save(
  thing: Id,
  attempt: AttemptId,
  person: PersonId | undefined,
  binding: "thing" | "unbound",
  ctx: Ctx<PiRoamPrincipal>,
) {
  if (!person) throw refusal(messages.message("loginRequired"));
  return saveSignInCredential(
    { thing, flow, person, binding, attempt },
    (value) => {
      if (typeof value !== "string" || !value.trim())
        throw refusal(messages.message("keyRequired"));
      return { value: value.trim(), metadata: null };
    },
    ctx,
  );
}
export default defineFacet((host, facet) => {
  facet.contribute(CredentialFlows, [
    {
      flow,
      methods: [{ method: "api_key", label: messages.message("key") }],
      failures: "own",
      run: async (interaction) =>
        interaction.prompt({ type: "secret", message: "AxonHub API Key" }),
    },
  ]);
  facet.contribute(ModelDefinitions, [
    {
      kind: AxonHub.name,
      typed: async () => [],
      definition: async (provider, model, ctx) => {
        const account = await ctx.get(Account, { thing: provider as Id });
        return ((await account.definition({ model }, ctx)) ?? undefined) as
          | JsonValue
          | undefined;
      },
    },
  ]);
  const snapshots = new Map<Id, { token: string; catalog: Catalog }>();
  host.serve(Account, ({ thing }, self) => {
    const config = Connection.at(self, thing).value;
    const secrets = self.get(Secrets, {});
    const revision = self.writable(0);
    function snapshot({ root, token }: { root: string; token: string }) {
      let entry = snapshots.get(thing);
      if (!entry || entry.token !== token) {
        entry?.catalog.reset();
        entry = { token, catalog: new Catalog(root) };
        snapshots.set(thing, entry);
      }
      return entry;
    }
    const read = (ctx: Context) =>
      withSecret(
        secrets,
        { thing, token: snapshot(config.value).token },
        (bytes) => JSON.parse(new TextDecoder().decode(bytes)) as string,
        ctx,
      );
    async function refresh(force: boolean, ctx: Context) {
      const { catalog } = snapshot(config.value);
      await catalog.refresh(() => read(ctx), force);
      revision.set(revision.value + 1);
      return catalog.problem;
    }
    const settings = self.derive([config, revision], ([current]): Settings => {
      const { catalog } = snapshot(current);
      const changes = new Map(current.changes.map((c) => [c.id, c.overrides]));
      return {
        root: current.root,
        problem: catalog.problem,
        revision: current.revision,
        disabledModels: current.disabledModels,
        snapshot: catalog.snapshot,
        ...(catalog.refreshedAt === null
          ? { removed: [], pendingCatalog: current.changes }
          : {
              removed: current.changes.filter((c) => !catalog.rows.has(c.id)),
            }),
        rows: Array.from(catalog.rows.values(), (row) => ({
          ...row,
          overrides: changes.get(row.id) ?? {},
        })),
      };
    });
    const enabledRows = self.derive([settings], ([s]) => {
      const disabled = new Set(s.disabledModels);
      return s.rows.filter((r) => !disabled.has(r.id));
    });
    const summaries = self.derive([settings, enabledRows], ([s, rows]) =>
      rows.map((r) => {
        const {
          name,
          reasoning,
          contextWindow,
          cost: { input, output, cacheRead, cacheWrite },
        } = definition(s.root, r);
        return {
          model: r.id as ModelId,
          name,
          reasoning,
          contextWindow,
          cost: { input, output, cacheRead, cacheWrite },
        };
      }),
    );
    return {
      settings,
      rows: modelRows(self, {
        get value() {
          return summaries.value;
        },
        async watch(ctx) {
          await refresh(false, ctx);
          return summaries.watch(ctx);
        },
      }),
      info: self.derive(
        [revision, config],
        ([, current]): ModelProviderInfo => {
          const { catalog } = snapshot(current);
          return {
            providerType: "xzzpig.axonhub" as ProviderTypeId,
            providerName: "AxonHub",
            method: "api_key",
            status: "signedIn",
            catalog:
              catalog.problem && catalog.refreshedAt === null
                ? {
                    kind: "failed",
                    message: catalog.problem,
                    details: "",
                  }
                : { kind: "listed" },
          };
        },
      ),
      at: self.derive([revision, config], ([, current]): ModelsRefreshedAt => {
        const { catalog } = snapshot(current);
        return catalog.refreshedAt === null
          ? { kind: "never" }
          : { kind: "refreshed", at: catalog.refreshedAt as EpochMs };
      }),
      refresh: ({ force }, ctx) => refresh(force, ctx),
      auth: async (_, ctx) => {
        const { token, catalog } = snapshot(config.value);
        if (catalog.refreshedAt === null)
          throw refusal(messages.message("notReady"));
        const apiKey = await read(ctx);
        if (token !== config.value.token)
          throw refusal(messages.message("rotated"));
        return { auth: { apiKey } };
      },
      definition: async ({ model }) => {
        const s = settings.value;
        const row = enabledRows.value.find((r) => r.id === model);
        return row ? definition(s.root, row) : null;
      },
    };
  });
  function matchingSnapshot(
    thing: Id,
    now: { token: string; revision: number },
    batch: Pick<Settings, "revision" | "snapshot">,
  ) {
    const entry = snapshots.get(thing);
    if (
      !entry ||
      now.token !== entry.token ||
      now.revision !== batch.revision ||
      entry.catalog.snapshot !== batch.snapshot
    )
      return undefined;
    return entry;
  }
  function compute(
    thing: Id,
    now: ReturnType<typeof Connection.at>["value"]["value"],
    batch: AgentUpdate,
  ) {
    const entry = matchingSnapshot(thing, now, batch);
    if (!entry)
      throw invalid("args", "Configuration or catalog changed. Query again.");
    if (!batch.changes.length) throw invalid("args", "Empty batch");
    const changes = new Map(now.changes.map((c) => [c.id, c]));
    const seen = new Set<string>();
    const disabled = new Set(now.disabledModels);
    let changed = false;
    const reports = batch.changes.map((change, i) => {
      const id = change.model,
        row = entry.catalog.rows.get(id);
      if (!row || seen.has(id))
        throw invalid("args", `Item ${i + 1}: duplicate or unavailable model`);
      seen.add(id);
      try {
        // Chord 事务结束后草稿代理失效，差异中的旧数组或对象不能引用它。
        const overrides = JSON.parse(
          JSON.stringify(changes.get(id)?.overrides ?? {}),
        );
        const item = applyChange(
          now.root,
          { ...row, overrides },
          change,
          batch.mode,
          !disabled.has(id),
        );
        if (item.changed) {
          changed = true;
          if (item.enabled) disabled.delete(id);
          else disabled.add(id);
          if (Object.keys(item.overrides).length)
            changes.set(id, { id, overrides: item.overrides });
          else changes.delete(id);
        }
        return item.report;
      } catch {
        throw invalid("args", `Item ${i + 1}: invalid override or path`);
      }
    });
    const next =
      changed && !batch.preview
        ? {
            ...now,
            disabledModels: [...disabled],
            changes: [...changes.values()],
            revision: now.revision + 1,
          }
        : now;
    const reply: AgentResult = {
      revision: next.revision,
      snapshot: batch.snapshot,
      result: { preview: batch.preview ?? false, changed, reports },
    };
    return { next, reply };
  }
  thingServer(host, AxonHub, {
    policy: { restrict: {} },
    deleted: async (thing) => {
      snapshots.delete(thing);
    },
    values: [Connection, Cache],
    making: async ({ thing, input, by }, ctx) => {
      const root = normalizeRoot(input.root);
      const { token } = await save(
        thing,
        input.attempt,
        by.kind === "person" ? by.person : undefined,
        "unbound",
        ctx,
      );
      await Connection.start(
        thing,
        { root, token, revision: 0, changes: [], disabledModels: [] },
        ctx,
      );
      await (await ctx.get(Account, { thing })).refresh({ force: true }, ctx);
    },
    implement: ({ thing, self, caller }) => {
      const account = self.get(Account, { thing });
      const cache = Cache.at(self, thing);
      const connection = Connection.at(self, thing);
      function currentCatalog(
        now: typeof connection.value.value,
        batch: Pick<Settings, "revision" | "snapshot">,
      ) {
        const entry = matchingSnapshot(thing, now, batch);
        if (!entry) throw refusal(messages.message("stale"));
        return entry;
      }
      return {
        problem: () => self.derive([account.settings], ([s]) => s.problem),
        settings: () => self.derive([account.settings], ([s]) => s),
        info: self.derive([account.info], ([s]) => s),
        models: self.list("models", account.rows).value,
        modelsRefreshedAt: self.derive([account.at], ([s]) => s),
        promptCache: cache.value,
        setPromptCache: (change, ctx) => setPromptCache(cache, change, ctx),
        authorize: (_, ctx) => account.auth({}, ctx),
        refreshModels: async (_, ctx) => {
          const problem = await account.refresh({ force: true }, ctx);
          if (problem) throw refusal(problem);
          return null;
        },
        agentConfig: async ({ model }): Promise<AgentResult> => {
          const { root, rows, revision, snapshot, disabledModels } =
            account.settings.value;
          const disabled = new Set(disabledModels);
          if (model === undefined)
            return {
              revision,
              snapshot,
              result: {
                models: rows.map((r) => ({
                  id: r.id,
                  name: r.overrides.name ?? r.automatic.name,
                  enabled: !disabled.has(r.id),
                  overridden: !!Object.keys(r.overrides).length,
                })),
              },
            };
          const row = rows.find((r) => r.id === model);
          if (!row) throw invalid("args", "Model unavailable");
          const { model: effective, sources } = preview(root, row);
          return {
            revision,
            snapshot,
            result: {
              id: row.id,
              enabled: !disabled.has(row.id),
              automatic: row.automatic,
              defaults: row.defaults,
              overrides: row.overrides,
              effective,
              sources,
            },
          };
        },
        agentUpdate: async (batch, ctx) => {
          if (batch.preview)
            return compute(thing, connection.value.value, batch).reply;
          let reply: AgentResult;
          await connection.update((now) => {
            const result = compute(thing, now, batch);
            reply = result.reply;
            return result.next;
          }, ctx);
          return reply!;
        },
        startReplacement: async (_, ctx) => {
          if (caller.kind !== "person" || !caller.person)
            throw refusal(messages.message("loginRequired"));
          return (
            await ctx.get(CredentialSignIns, { person: caller.person })
          ).start({ flow, thing, method: "api_key" }, ctx);
        },
        checkCatalog: async (_, ctx) => {
          await account.refresh({ force: false }, ctx);
          return null;
        },
        signInAgain: async ({ attempt }, ctx) => {
          const { token } = await save(
            thing,
            attempt,
            caller.kind === "person" ? caller.person : undefined,
            "thing",
            ctx,
          );
          let previous = "";
          await connection.update((now) => {
            previous = now.token;
            return { ...now, token, revision: now.revision + 1 };
          }, ctx);
          await (
            await ctx.get(Secrets, {})
          ).remove({ thing, token: previous }, ctx);
          await account.refresh({ force: true }, ctx);
          return null;
        },
        setModelEnabled: async (input, ctx) => {
          await connection.update((now) => {
            const { id, enabled } = input;
            if (!currentCatalog(now, input).catalog.rows.has(id))
              throw refusal(messages.message("badModel"));
            const disabled = new Set(now.disabledModels);
            if (disabled.has(id) !== enabled) return now;
            if (enabled) disabled.delete(id);
            else disabled.add(id);
            return {
              ...now,
              disabledModels: [...disabled],
              revision: now.revision + 1,
            };
          }, ctx);
          return null;
        },
        replaceOverrides: async (batch, ctx) => {
          await connection.update((now) => {
            const entry = currentCatalog(now, batch);
            const { disabledModels } = batch;
            if (
              disabledModels !== undefined &&
              (batch.mode !== "restore" || !validDisabledModels(disabledModels))
            )
              throw refusal(messages.message("backupId"));
            const changes = new Map(now.changes.map((c) => [c.id, c]));
            const seen = new Set<string>();
            let edited = false;
            for (const change of batch.changes) {
              const { id } = change;
              try {
                validate(change.overrides);
              } catch {
                throw refusal(messages.message("badConfig"));
              }
              const overrides = sparse(change.overrides);
              const row = entry.catalog.rows.get(id);
              const remove = !Object.keys(overrides).length;
              if (
                !id.trim() ||
                seen.has(id) ||
                (remove && entry.catalog.refreshedAt === null) ||
                (!row &&
                  batch.mode !== "restore" &&
                  !(batch.mode === "edit" && remove && changes.has(id)))
              )
                throw refusal(messages.message("badModel"));
              seen.add(id);
              try {
                if (row) definition(now.root, { ...row, overrides });
              } catch {
                throw refusal(messages.message("badConfig"));
              }
              if (equal(overrides, changes.get(id)?.overrides ?? {})) continue;
              edited = true;
              if (remove) changes.delete(id);
              else changes.set(id, { id, overrides });
            }
            if (
              !edited &&
              (disabledModels === undefined ||
                (disabledModels.length === now.disabledModels.length &&
                  now.disabledModels.every((id) =>
                    disabledModels.includes(id),
                  )))
            )
              return now;
            return {
              ...now,
              changes: [...changes.values()],
              disabledModels: disabledModels ?? now.disabledModels,
              revision: now.revision + 1,
            };
          }, ctx);
          return null;
        },
      };
    },
  });
});
