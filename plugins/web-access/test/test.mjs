import test from "node:test";
import assert from "node:assert/strict";
import { access } from "./access.mjs";
function sessionEngine(...args) {
  const execute = engine(...args);
  return (name, input, signal, prefs, ...rest) =>
    execute(name, input, signal, access(prefs ?? defaults), connect, ...rest);
}
import { sessionEngine as engine } from "../engine.ts";
import { createNativeCore } from "../upstream.mjs";
const fake = () => {
  let n = 0;
  const reply = async () => ({
    details: { responseId: String(++n) },
    content: [{ type: "text", text: "ok" }],
  });
  return {
    enabledToolNames: [
      "web_search",
      "fetch_content",
      "get_search_content",
      "source_check",
    ],
    webSearch: reply,
    fetchContent: reply,
    getSearchContent: reply,
    sourceCheck: reply,
  };
};
test("all four upstream entry points load", () => {
  const core = createNativeCore();
  for (const name of [
    "webSearch",
    "fetchContent",
    "getSearchContent",
    "sourceCheck",
  ])
    assert.equal(typeof core[name], "function");
});
test("access and URL boundaries", async () => {
  const run = sessionEngine(fake);
  await assert.rejects(
    engine(fake)("web_search", { query: "test" }, undefined, async () => {
      throw Error("policy unavailable");
    }),
    /policy unavailable/,
  );
  for (const url of ["file:///tmp/x", "https://user:pass@example.org"])
    await assert.rejects(run("fetch_content", { url }), /HTTP/);
  await assert.rejects(run("source_check", {}, AbortSignal.abort()), /abort/i);
});
test("four tool routes, isolation and eviction", async () => {
  const a = sessionEngine(fake),
    b = sessionEngine(fake);
  const { responseId } = await a("web_search", { query: "test" });
  await assert.rejects(b("get_search_content", { responseId }), /Unknown/);
  assert.equal((await a("get_search_content", { responseId })).text, "ok");
  await a("fetch_content", { url: "https://example.org" });
  for (let i = 0; i < 49; i++) await a("source_check", { claim: "test" });
  await assert.rejects(a("get_search_content", { responseId }), /Unknown/);
});
import { defaults as empty, plan } from "../preferences.ts";
import { citations, compact, evidence, safeURL } from "../sources.ts";
test("provider routing and explicit choices", () => {
  const route = (strategy, explicit) =>
    plan({ ...defaults, strategy }, explicit);
  assert.throws(() => plan(empty));
  assert.deepEqual(route("fast"), ["one"]);
  assert.deepEqual(route("deep"), [["one", "two"]]);
  assert.throws(() => route("manual"));
  assert.deepEqual(route("manual", "two"), ["two"]);
  assert.throws(() => route("fast", "exa"));
  assert.throws(() => plan({ ...defaults, strategy: "deep", fallback: "one" }));
});
test("auto retries empty searches, errors and exceptions; explicit false overrides fetch default", async () => {
  for (const mode of ["empty", "error", "throw"]) {
    const calls = [];
    const run = sessionEngine(() => ({
      ...fake(),
      webSearch: async (args) => {
        calls.push(args);
        if (calls.length === 1 && mode === "throw") throw Error("offline");
        return {
          details: { totalResults: calls.length === 1 ? 0 : 1 },
          content: [],
          isError: mode === "error" && calls.length === 1,
        };
      },
    }));
    const r = await run(
      "web_search",
      { query: "example", includeContent: false },
      undefined,
      { ...defaults, strategy: "auto", fetchPages: true, count: 9 },
    );
    assert.equal(r.route, "exa → duckduckgo");
    assert.equal(r.ok, true);
    assert.equal(calls[1].numResults, 9);
    assert.equal(calls[1].includeContent, false);
  }
});
test("source checks never label generated text as a page passage", () => {
  const url = "https://example.org";
  const artifact = {
    sources: [
      { url, title: "Example", fetched: true, snippet: "Search snippet" },
    ],
    passages: [
      { source_url: url, origin: "provider_summary", text: "Summary" },
    ],
  };
  const r = { details: { artifact } };
  assert.equal(evidence(r)[0].status, "snippet");
  artifact.passages.push({
    source_url: url,
    extraction_span: { start: 0, end: 80 },
    text: "The example domain is reserved for documentation.",
  });
  const [s] = evidence(r);
  assert.equal(s.status, "page");
  assert.equal(citations(s.citation)[0].passage, s.preview);
});
test("preview links use only safe HTTP(S), matching text, and no bare search quotes", () => {
  for (const url of [
    "javascript:alert(1)",
    "file:///local",
    "https://a:b@example.org",
  ])
    assert.equal(safeURL(url), undefined);
  const quote = "A specific passage found in the source.";
  const r = {
    details: {},
    structuredContent: {
      urls: [
        {
          url: "https://example.org/a(b)",
          content: "Before. " + quote + " After.",
        },
      ],
    },
  };
  const [s] = evidence(r, quote);
  assert.equal(s.preview, quote);
  assert.equal(
    citations("`" + s.citation + "` " + s.citation)[0].passage,
    quote,
  );
  assert.ok(
    !evidence(r, "another passage not in the original")[0].citation.includes(
      ":~:text=",
    ),
  );
});
test("transcript subject stays under 1024 characters even after escaping", () => {
  const sources = Array.from({ length: 20 }, (_, i) => ({
    title: '"'.repeat(180),
    preview: "\\".repeat(650),
    url: `https://example.org/${i}`,
    status: "snippet",
  }));
  const card = compact(sources, "exa", 10, true, "test");
  assert.ok(card.rows.length);
  assert.ok(JSON.stringify(card).length <= 1024);
});
function mockOpenAI(t) {
  return t.mock.method(globalThis, "fetch", async () => openAIResponse());
}
function openAIResponse() {
  return new Response(
    "data: " +
      JSON.stringify({
        type: "response.completed",
        response: {
          output: [
            {
              type: "web_search_call",
              action: {
                type: "search",
                sources: [
                  {
                    type: "url",
                    title: "Example",
                    url: "https://example.org",
                  },
                ],
              },
            },
            {
              type: "message",
              content: [
                {
                  type: "output_text",
                  text: "An example page.",
                  annotations: [
                    {
                      type: "url_citation",
                      url: "https://example.org",
                      title: "Example",
                      start_index: 11,
                      end_index: 16,
                    },
                  ],
                },
              ],
            },
          ],
        },
      }) +
      "\n\n",
    { headers: { "content-type": "text/event-stream" } },
  );
}
test("bundled core isolates concurrent research stores and paginates without network", async (t) => {
  const network = mockOpenAI(t);
  const options = {
    instances: [
      {
        provider: "openai",
        revision: 1,
        auth: auth({ provider: "fixture", model: "gpt-test" }),
      },
    ],
  };
  const a = createNativeCore(),
    b = createNativeCore();
  const signal = AbortSignal.timeout(5000);
  const [first, second] = await Promise.all(
    [a, b].map((host, i) =>
      host.sourceCheck(
        { provider: "openai", claim: "claim " + i },
        signal,
        options,
      ),
    ),
  );
  const responseId = first.details.responseId;
  assert.ok(responseId, JSON.stringify(first.details).slice(0, 100));
  assert.notEqual(responseId, second.details.responseId);
  const page = await a.getSearchContent({ responseId, limit: 30 }, signal);
  assert.equal(page.details.nextOffset, 30);
  const next = await a.getSearchContent(
    { responseId, limit: 30, offset: 30 },
    signal,
  );
  assert.equal(next.details.offset, 30);
  assert.equal(
    (await b.getSearchContent({ responseId }, signal)).isError,
    true,
  );
  a.clear();
  assert.equal(
    (await a.getSearchContent({ responseId }, signal)).isError,
    true,
  );
  assert.equal(network.mock.callCount(), 2);
});
test("core denies hidden CLI arguments and implicit body requests before calling providers", async (t) => {
  const network = mockOpenAI(t);
  const core = createNativeCore();
  for (const arg of [
    "proxy",
    "auth",
    "forceClone",
    "urls",
    "model",
    "mode",
    "timestamp",
    "frames",
  ]) {
    await assert.rejects(
      core.fetchContent(
        { url: "https://example.org", [arg]: true },
        undefined,
        { allowFetch: true },
      ),
      /Unsupported/,
    );
  }
  await assert.rejects(
    core.webSearch({ query: "example", includeContent: true }),
    /Fetch permission/,
  );
  await assert.rejects(
    core.sourceCheck({ claim: "example", fetchContent: true }),
    /Fetch permission/,
  );
  assert.equal(network.mock.callCount(), 0);
});

test("four tools recheck policy, switches, explicit flags, defaults and fallback before IO", async () => {
  const policy = await access(defaults)(),
    read = async () => policy;
  const calls = [];
  const execute = engine(() => {
    const core = fake();
    for (const key of [
      "webSearch",
      "fetchContent",
      "sourceCheck",
      "getSearchContent",
    ]) {
      const method = core[key];
      core[key] = async (...args) => {
        calls.push(key);
        return method(...args);
      };
    }
    return core;
  });
  const run = (key, args) => execute(key, args, undefined, read, connect);
  const { responseId } = await run("web_search", { query: "first" });
  const cases = [
    ["web_search", { query: "q" }, "includeContent"],
    ["source_check", { claim: "c" }, "fetchContent"],
    ["fetch_content", { url: "https://example.org" }],
    ["get_search_content", { responseId }],
  ];
  for (const [tool, args, field] of cases) {
    let before = calls.length;
    policy.use = false;
    await assert.rejects(run(tool, args), /Use.*administrator.*请联系管理员/);
    policy.use = true;
    policy.disabled = [tool];
    await assert.rejects(run(tool, args), /disabled/);
    policy.disabled = [];
    policy.fetch = false;
    policy.routing = { ...defaults, fetchPages: true };
    if (tool !== "get_search_content")
      await assert.rejects(run(tool, args), /Fetch.*administrator.*主动抓取/);
    if (field) {
      await assert.rejects(run(tool, { ...args, [field]: true }), /Fetch/);
      await assert.rejects(run(tool, { ...args, [field]: "false" }), /boolean/);
      assert.equal(calls.length, before);
      await run(tool, { ...args, [field]: false });
      before++;
      policy.routing = { ...defaults };
      await run(tool, args);
      before++;
    }
    assert.equal(calls.length, before);
    policy.fetch = true;
    await run(tool, args);
    assert.equal(calls.length, before + 1);
  }
  policy.routing = { ...defaults, strategy: "auto" };
  await assert.rejects(
    run("web_search", { query: "q", provider: "brave" }),
    /Select.*搜索服务/,
  );
  let attempts = 0;
  const retry = engine(() => ({
    ...fake(),
    webSearch: async () => {
      attempts++;
      policy.use = false;
      throw new Error("offline");
    },
  }));
  await assert.rejects(
    retry("web_search", { query: "q" }, undefined, read, connect),
    /Use.*administrator.*请联系管理员/,
  );
  assert.equal(attempts, 1);
});

const row = {
  title: "Fixture",
  url: "https://second.example.org/",
  content: "Fixture text",
  snippet: "Fixture text",
};
for (const tool of ["web_search", "source_check"]) {
  const args =
    tool === "web_search" ? { query: "example" } : { claim: "example" };
  const request = (strategy, lookup, authorize, explicit) =>
    engine()(
      tool,
      { ...args, ...(explicit ? { provider: explicit } : {}) },
      undefined,
      access({ ...defaults, strategy }),
      lookup,
      authorize,
    );
  const connection = async (id) => ({
    provider: "tavily",
    revision: 1,
    apiKey: `key-${id}`,
  });
  test(`${tool} explicit IDs and fallback classes`, async (t) => {
    let mode = 200;
    const sent = [];
    t.mock.method(globalThis, "fetch", async (_url, init) => {
      const id =
        new Headers(init.headers).get("authorization") ??
        JSON.parse(init.body).api_key;
      sent.push(id);
      if (sent.length === 1 && mode !== 200)
        return mode === 0
          ? Response.json({ results: [] })
          : new Response("remote private error", { status: mode });
      return Response.json({ results: [row] });
    });
    const result = await request("manual", connection, undefined, "two");
    assert.ok(result.ok, result.text);
    assert.match(sent[0], /key-two/);
    assert.doesNotMatch(JSON.stringify(result), /key-two/);
    await assert.rejects(request("manual", connection, undefined, "tavily"));
    assert.equal(sent.length, 1);
    for (mode of [200, 401, 403, 503, 0]) {
      sent.length = 0;
      const go = request("auto", async (id) => {
        if (id === "two" && mode === 200) throw Error("deleted");
        return connection(id);
      });
      if ([401, 403].includes(mode))
        await assert.rejects(go, /authorization denied/);
      else assert.ok((await go).ok, `mode ${mode}`);
      assert.equal(sent.length, mode === 503 || mode === 0 ? 2 : 1);
      assert.match(sent[0], /key-one/);
      if (sent.length === 2) assert.match(sent[1], /key-two/);
    }
    mode = 200;
    sent.length = 0;
    assert.ok((await request("deep", connection)).ok);
    assert.equal(sent.length, 2);
    assert.notEqual(sent[0], sent[1]);
  });
  test(`${tool} parallel grants and revocation`, async (t) => {
    const sent = [];
    let revoked = false,
      fail = false;
    t.mock.method(globalThis, "fetch", async (url) => {
      sent.push(url.host);
      if (url.host === "api.tavily.com")
        return fail
          ? new Response("outage", { status: 503 })
          : Response.json({ results: [row] });
      return openAIResponse();
    });
    for (const mixed of [true, false]) {
      const lookup = async (id) =>
        mixed && id === "one"
          ? connection(id)
          : {
              provider: "openai",
              model: { provider: id, model: "gpt-test" },
              revision: 1,
            };
      sent.length = 0;
      await assert.rejects(
        request("deep", lookup, async (m) => {
          if (m.provider === "two") {
            await new Promise((r) => setTimeout(r, 20));
            throw Error("private");
          }
          return auth(m);
        }),
        /authorization denied/,
      );
      assert.deepEqual(sent, []);
      const result = await request("deep", lookup, auth);
      assert.ok(result.ok, result.text);
      assert.deepEqual(sent.sort(), [
        mixed ? "api.tavily.com" : "one.invalid",
        "two.invalid",
      ]);
      assert.doesNotMatch(JSON.stringify(result), /secret-two|key-one/);
      if (tool === "source_check")
        assert.match(result.text, /summary|generated|not page/i);
      if (mixed) {
        fail = true;
        assert.equal((await request("deep", lookup, auth)).ok, false);
        fail = false;
      }
    }
    sent.length = 0;
    await assert.rejects(
      request("auto", async (id) => {
        if (sent.length) revoked = true;
        if (revoked) throw Error("private");
        return connection(id);
      }),
      /authorization denied/,
    );
    assert.equal(sent.length, 1);
  });
}
import { modelAuth } from "../accounts.ts";
const defaults = {
  ...empty,
  primary: "one",
  fallback: "two",
  selected: ["one", "two"],
};
const connect = async (id) => ({
  provider: id === "one" ? "exa" : "duckduckgo",
  revision: 1,
});
const auth = (model) =>
  modelAuth(
    model,
    {
      id: model.model,
      api: "openai-responses",
      baseUrl: `https://${model.provider}.invalid/v1`,
    },
    { apiKey: `secret-${model.provider}` },
  );
