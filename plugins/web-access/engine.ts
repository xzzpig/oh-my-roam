import {
  AccessError,
  validKey,
  unsupported,
  type AccountSource,
  type Connection,
  type Prepared,
  type Instance,
} from "./accounts.ts";
import { plan, requireSelected, type Preferences } from "./preferences.ts";
import { compact, evidence } from "./sources.ts";
import type { Result } from "./upstream.mjs";
import { createNativeCore } from "./upstream.mjs";
const methods = {
  web_search: "webSearch",
  fetch_content: "fetchContent",
  get_search_content: "getSearchContent",
  source_check: "sourceCheck",
} as const;
export type Tool = keyof typeof methods;
type Access = {
  routing: Preferences;
  use: boolean;
  fetch: boolean;
  disabled: string[];
};
export type ReadAccess = (signal?: AbortSignal) => Promise<Access>;
function sameInstance(a: Instance, b: Instance) {
  return (
    a.provider === b.provider &&
    a.revision === b.revision &&
    a.endpoint === b.endpoint &&
    a.exa === b.exa &&
    a.apiKey === b.apiKey &&
    a.model?.provider === b.model?.provider &&
    a.model?.model === b.model?.model
  );
}
function sameHeaders(
  a: Record<string, string> = {},
  b: Record<string, string> = {},
) {
  return (
    Object.keys(a).length === Object.keys(b).length &&
    Object.entries(a).every(([name, value]) => b[name] === value)
  );
}
function enforce(
  policy: Access,
  tool: Tool,
  pages: boolean,
  route?: string | string[] | null,
) {
  if (!policy.use)
    throw new Error(
      "Web Access requires Use. Ask an administrator to enable Web Access. 请联系管理员开启联网访问。",
    );
  if (policy.disabled.includes(tool))
    throw new Error(
      `${tool} disabled. Enable it in Web Access settings. 请在联网访问设置中开启此工具。`,
    );
  if (pages && !policy.fetch)
    throw new Error(
      "Web Access requires Fetch. Ask an administrator to enable page fetching. 请联系管理员允许主动抓取。",
    );
  if (route !== null && (tool === "web_search" || tool === "source_check"))
    for (const name of Array.isArray(route) ? route : [route ?? ""])
      requireSelected(policy.routing, name);
}
export function sessionEngine(create = createNativeCore) {
  let core: ReturnType<typeof create> | undefined;
  // Refuse unknown ids before invoking the core, including ids from the probe.
  const ids = new Set<string>();
  const run = async (
    tool: Tool,
    args: {
      quote?: string;
      url?: string;
      responseId?: string;
      query?: string;
      claim?: string;
      provider?: string;
      numResults?: number;
      includeContent?: boolean;
      fetchContent?: boolean;
    } & object,
    signal: AbortSignal | undefined,
    read: ReadAccess,
    connection?: Connection,
    accounts?: AccountSource,
  ) => {
    signal?.throwIfAborted();
    const policy = await read(signal);
    const prefs = policy.routing;
    for (const value of [args.includeContent, args.fetchContent])
      if (value !== undefined && typeof value !== "boolean")
        throw new Error("Expected a boolean content option.");
    if (args.provider !== undefined && typeof args.provider !== "string")
      throw new Error("Expected a provider name.");
    const pages =
      tool === "fetch_content" ||
      (tool === "web_search" && (args.includeContent ?? prefs.fetchPages)) ||
      (tool === "source_check" && (args.fetchContent ?? prefs.fetchPages));
    const search = tool === "web_search" || tool === "source_check";
    enforce(policy, tool, pages, null);
    const routes = search ? plan(prefs, args.provider) : [undefined];
    enforce(policy, tool, pages, routes[0]);
    if (tool === "fetch_content") {
      const url = new URL(args.url ?? "");
      if (
        !["http:", "https:"].includes(url.protocol) ||
        url.username ||
        url.password
      )
        throw new Error("Expected an HTTP(S) page without credentials.");
    }
    if (tool === "get_search_content" && !ids.has(args.responseId ?? ""))
      throw new Error(
        "Unknown or expired result in this session. Run the search or fetch again.",
      );
    core ??= create();
    if (!core.enabledToolNames.includes(tool))
      throw new Error(
        `${tool} disabled in Pi Web Access configuration. 请在联网访问设置中启用该工具。`,
      );
    const start = Date.now();
    const timeout = AbortSignal.timeout(prefs.timeout * 1000);
    const denied = new AbortController();
    const abort = AbortSignal.any([
      timeout,
      denied.signal,
      ...(signal ? [signal] : []),
    ]);
    // The core can turn an authorization error into a result. Keep the denial
    // outside it so neither an error result nor an exception can trigger fallback.
    const deny = (reason: "authorization" | "unsupported"): never => {
      const error = new AccessError(
        reason === "unsupported"
          ? unsupported
          : "Provider authorization denied. Check credentials and Use, or reselect an unavailable instance in Web Access. 请检查凭据与使用授权；实例已失效时，请在联网访问中重新选择。",
      );
      denied.abort(error);
      throw error;
    };
    const prepare = async (id: string): Promise<Prepared> => {
      try {
        if (!connection) return deny("authorization");
        const record = await connection(id, abort);
        if (record.provider !== "openai") {
          const needsKey =
            record.provider !== "duckduckgo" &&
            record.provider !== "searxng" &&
            (record.provider !== "exa" || record.exa === "api");
          if (
            (needsKey || record.apiKey !== undefined) &&
            !validKey(record.apiKey)
          )
            return deny("authorization");
          return record;
        }
        if (!accounts || !record.model) return deny("unsupported");
        const auth = await accounts(record.model, abort);
        if (!validKey(auth.apiKey)) return deny("authorization");
        return { ...record, auth };
      } catch (error) {
        abort.throwIfAborted();
        if (error instanceof AccessError) {
          denied.abort(error);
          throw error;
        }
        return deny("authorization");
      }
    };
    const { quote, ...request } = args;

    const attempted: string[] = [];
    let result: Result | undefined;
    for (const [i, provider] of routes.entries()) {
      abort.throwIfAborted();
      const ids =
        provider === undefined
          ? []
          : Array.isArray(provider)
            ? provider
            : [provider];
      if (i > 0 && prefs.primary === provider)
        throw new AccessError(
          "Choose a distinct fallback. 备用服务必须不同于主服务。",
        );
      enforce(await read(abort), tool, pages, provider);
      // Never await between this final live-reference guard and dispatch.
      const verifyHeld = (batch: Prepared[]) => {
        try {
          for (const item of batch) {
            if (
              item.stillHeld?.() === false ||
              item.auth?.stillHeld?.() === false
            )
              deny("authorization");
          }
        } catch (error) {
          if (error instanceof AccessError) {
            denied.abort(error);
            throw error;
          }
          deny("authorization");
        }
      };
      const prepareBatch = async () => {
        const current = await Promise.all(ids.map(prepare));
        // Any service can block on credentials. Revalidate the entire batch after
        // the slowest grant, without starting a new authorization cycle.
        if (connection && ids.length) {
          try {
            const latest = await Promise.all(
              ids.map((id) => connection(id, abort)),
            );
            for (const [index, record] of latest.entries()) {
              const previous = current[index];
              if (!previous || !sameInstance(previous, record))
                deny("authorization");
            }
          } catch (error) {
            abort.throwIfAborted();
            if (error instanceof AccessError) throw error;
            deny("authorization");
          }
        }
        enforce(await read(abort), tool, pages, provider);
        if (current.some((item) => item.auth?.verifyDefinition)) {
          try {
            await Promise.all(
              current.map((item) => item.auth?.verifyDefinition?.()),
            );
          } catch {
            abort.throwIfAborted();
            deny("authorization");
          }
          // Definition RPCs may have outlived the policy snapshot. Only live,
          // synchronous guards may follow the final policy read.
          enforce(await read(abort), tool, pages, provider);
        }
        verifyHeld(current);
        return current;
      };
      const instances = await prepareBatch();
      const check = async () => {
        try {
          enforce(await read(abort), tool, pages, provider);
          const current = await prepareBatch();
          verifyHeld(instances);
          for (const [index, before] of instances.entries()) {
            const now = current[index];
            if (
              !now ||
              !sameInstance(before, now) ||
              now.auth?.apiKey !== before.auth?.apiKey ||
              !sameHeaders(now.auth?.headers, before.auth?.headers) ||
              now.auth?.responsesUrl !== before.auth?.responsesUrl ||
              now.auth?.provider !== before.auth?.provider ||
              now.auth?.model !== before.auth?.model
            )
              deny("authorization");
          }
          abort.throwIfAborted();
        } catch (error) {
          denied.abort(error);
          throw error;
        }
      };
      const types = instances.map((v) => v.provider);
      const params = search
        ? {
            ...args,
            provider: types.length === 1 ? types[0] : types,
            numResults: args.numResults ?? prefs.count,
            ...(tool === "web_search"
              ? { includeContent: args.includeContent ?? prefs.fetchPages }
              : { fetchContent: args.fetchContent ?? prefs.fetchPages }),
          }
        : request;
      const last = i === routes.length - 1;
      const name = types.join(" + ");
      const release: Array<() => Promise<void>> = [];
      try {
        try {
          for (const { auth } of instances)
            if (auth?.watchSelection) release.push(await auth.watchSelection());
          verifyHeld(instances);
        } catch {
          abort.throwIfAborted();
          deny("authorization");
        }
        result = await core[methods[tool]](params, abort, {
          instances,
          verifyHeld: () => verifyHeld(instances),
          deny,
          allowFetch: pages,
          check,
        });
        denied.signal.throwIfAborted();
        await check();
        attempted.push(name);
        if (
          last ||
          (!result.isError &&
            result.details.totalResults !== 0 &&
            result.details.artifact?.sources.length !== 0)
        )
          break;
      } catch (err) {
        denied.signal.throwIfAborted();
        abort.throwIfAborted();
        await check();
        if (last) throw err;
        attempted.push(name);
      } finally {
        await Promise.allSettled(release.map((stop) => stop()));
      }
    }
    abort.throwIfAborted();
    if (!result) throw Error("No result");
    const sources = evidence(result, quote);
    const route = attempted.join(" → ");
    const ms = Date.now() - start;
    const card = compact(
      sources,
      route,
      ms,
      !result.isError,
      args.query ?? args.claim ?? args.url ?? args.responseId ?? "",
    );
    const { responseId, searchId, fetchId } = result.details;
    const id = responseId ?? searchId;
    if (tool !== "get_search_content" && !result.isError) {
      for (const key of [id, fetchId])
        if (key) {
          ids.add(key);
          if (ids.size > 50) ids.delete(ids.values().next().value!);
        }
    }
    const text = result.content
      .map((c) => (c.type === "text" ? c.text : ""))
      .join("\n");
    return {
      ok: !result.isError,
      card,
      route,
      ms,
      sources,
      text: text.length > 32000 ? text.slice(0, 32000) + "\n[Truncated]" : text,
      ...(id ? { responseId: id } : {}),
      ...(fetchId ? { fetchId } : {}),
    };
  };
  return Object.assign(run, {
    clear() {
      core?.clear();
      core = undefined;
      ids.clear();
    },
  });
}

// A ticketed check bypasses only route membership, never the send-time checks.
export function runCheck(
  trial: ReturnType<typeof sessionEngine>,
  provider: string,
  signal: AbortSignal,
  read: ReadAccess,
  grant: Connection,
  accounts: AccountSource,
) {
  return trial(
    "web_search",
    {
      provider,
      query: "IANA example domains",
      numResults: 1,
      includeContent: false,
    },
    signal,
    async (s) => {
      const current = await read(s);
      return {
        ...current,
        routing: { ...current.routing, selected: [provider] },
      };
    },
    grant,
    accounts,
  );
}
