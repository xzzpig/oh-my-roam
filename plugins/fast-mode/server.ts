import {
  str,
  and,
  bool,
  type Ctx,
  type PiRoamPrincipal,
  until,
  allow,
  constant,
  defineFacet,
  deny,
  eq,
  idOf,
  json,
  method,
  obj,
  queries,
  query,
  type SessionId,
} from "@earendil-works/pi-roam/v1";
import {
  ServerRuntime,
  SessionAccess,
  callerKey,
  callerOfPrincipal,
  givesTo,
  thingServer,
} from "@earendil-works/pi-roam/v1/server";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import {
  SessionModels,
  ProviderId,
  ModelProvider,
} from "@earendil-works/pi-roam/v1/providers";
import {
  Mode,
  messages,
  SettingsKind,
  Target,
  fastMode,
  Patterns,
  Rules,
} from "./plugin.ts";
import { eligible, compile } from "./policy.ts";
const RuleRows = fastMode.table("rules", {
  version: 1,
  columns: { provider: ProviderId, patterns: json(Patterns, { version: 1 }) },
  key: ["provider"],
});
const Choices = fastMode.table("choices", {
  version: 1,
  columns: {
    ...Target,
    conversation: str<ConversationKey>(),
    enabled: bool(),
  },
  key: ["session", "conversation"],
});
const Store = fastMode.local("store", {
  version: 1,
  params: {},
  members: {
    choices: queries(obj({ enabled: bool() }), { one: obj(Target) }),
    set: method(obj({ ...Target, enabled: bool() })),
    rules: queries(obj({ patterns: Patterns }), {
      one: obj({ provider: ProviderId }),
    }),
    save: method(obj({ provider: ProviderId, patterns: Patterns })),
  },
});
const denied = deny("fast-mode: access denied", messages.message("failure"));
export default defineFacet((host) => {
  thingServer(host, SettingsKind, { implement: () => ({}) });
  host.serve(Store, (_, self) => {
    const rules = self.table(RuleRows);
    const choices = self.table(Choices);
    return {
      choices: self.queries(
        choices,
        { reads: ["enabled"], map: ({ enabled }) => ({ enabled }) },
        {
          one: ({
            session,
            conversation,
          }: {
            session: SessionId;
            conversation: ConversationKey;
          }) =>
            query(Choices).where((row) =>
              and(eq(row.session, session), eq(row.conversation, conversation)),
            ),
        },
      ),
      set: (next, ctx) =>
        self.tx(async (tx) => {
          tx.put(choices, next);
          return null;
        }, ctx),
      rules: self.queries(
        rules,
        { reads: ["patterns"], map: ({ patterns }) => ({ patterns }) },
        {
          one: ({ provider }: { provider: ProviderId }) =>
            query(RuleRows).where((row) => eq(row.provider, provider)),
        },
      ),
      save: (next, ctx) =>
        self.tx(async (tx) => {
          tx.put(rules, next);
          return null;
        }, ctx),
    };
  });
  host.serve(
    Rules,
    ({ provider }, _p, { writable }, self) => {
      const store = self.get(Store, {});
      const row = self.liveQuery(store.rules.one, { provider }, { first: 1 });
      return {
        patterns: self.derive([row], ([{ rows }]) => rows[0]?.patterns ?? []),
        save: async ({ patterns }, ctx) => {
          if (!writable || !compile(patterns)) return false;
          await store.save({ provider, patterns }, ctx);
          return true;
        },
      };
    },
    {
      admit: ({ workspace, provider }, principal, self) => {
        if (principal.kind !== "person") return constant(denied);
        return self.derive(
          [givesTo(self, workspace, callerOfPrincipal(principal))],
          ([answers]) => {
            const answer = answers[provider];
            return answer?.ticks.includes("manage") &&
              idOf(ModelProvider, { ...answer, thing: provider })
              ? allow({
                  writable:
                    answer.depth === 0 &&
                    Object.values(answers).some(
                      (entry) =>
                        entry.kind === SettingsKind.name &&
                        entry.depth === 0 &&
                        entry.ticks.includes("read"),
                    ),
                })
              : denied;
          },
        );
      },
    },
  );
  host.serve(
    Mode,
    (
      { session, conversation, provider, model },
      principal,
      { agentThing, configure },
      self,
    ) => {
      const store = self.get(Store, {});
      const runtime = self.registry(ServerRuntime);
      const rules = self.liveQuery(store.rules.one, { provider }, { first: 1 });
      const choices = self.liveQuery(
        store.choices.one,
        { session, conversation },
        { first: 1 },
      );
      // 订阅只发送失效通知；读取具体选择和适用性时始终重新验证目标。
      const revision = self.writable(0);
      const invalidate = () => revision.set(revision.value + 1);
      self.on(choices, invalidate);
      self.on(rules, invalidate);
      const enabled = self.derive(
        [choices],
        ([{ rows }]) => rows[0]?.enabled ?? false,
      );
      const matched = self.derive(
        [rules],
        ([{ rows }]) =>
          compile(rows[0]?.patterns ?? [])?.some((rule) => rule.test(model)) ??
          false,
      );
      async function check(ctx: Ctx<PiRoamPrincipal>, api?: string) {
        if (!matched.value) return false;
        const agent = await ctx.get(AgentKind.contract, {
          workspace: session,
          thing: agentThing,
        });
        // Roam 只在订阅期间填充对话列表，直接读取可能得到空窗口。
        const list = await agent.conversations.watch(ctx);
        const exists =
          agent.main.value === conversation ||
          list.value.rows.some((row) => row.conversation === conversation);
        await list.stop();
        if (!exists) return false;
        return runtime.value.host
          .root(async (server) => {
            const directory = await server.get(SessionModels, {
              workspace: session,
              agents: "own",
            });
            await until(directory.complete, Boolean, server);
            if (!directory.providers.value.includes(provider)) return false;
            const definition = await directory.definition!(
              { provider, model },
              server,
            );
            if (
              !definition ||
              typeof definition !== "object" ||
              !("api" in definition) ||
              typeof definition.api !== "string"
            )
              return false;
            return (
              (api === undefined || api === definition.api) &&
              eligible(
                rules.value.rows[0]?.patterns ?? [],
                model,
                definition.api,
              )
            );
          }, ctx)
          .catch(() => false);
      }
      return {
        revision: self.derive([revision], ([value]) => value),
        read: async (_, ctx) =>
          principal.kind === "person" && (await check(ctx))
            ? enabled.value
            : null,
        canChange: constant(configure),
        check: async ({ api }, ctx) =>
          principal.kind === "worker"
            ? api !== undefined &&
              enabled.value &&
              (await check(ctx, api)) &&
              enabled.value
            : check(ctx),
        set: async ({ enabled }, ctx) => {
          if (!configure || !(await check(ctx))) return false;
          await store.set({ session, conversation, enabled }, ctx);
          return true;
        },
      };
    },
    {
      admit: ({ session }, principal, self) => {
        if (
          principal.kind === "server" ||
          (principal.kind === "worker" && principal.session !== session)
        )
          return constant(denied);
        const access = self.get(SessionAccess, {
          session,
          callerKey: callerKey(principal),
        });
        return self.derive([access.answer], ([answer]) =>
          answer
            ? allow({
                agentThing: answer.agentThing,
                configure:
                  principal.kind === "person" &&
                  answer.ticks.includes("configure"),
              })
            : denied,
        );
      },
    },
  );
});
