import { access } from "./access.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { sessionEngine } from "../engine.ts";
import { defaults, providers } from "../preferences.ts";
import { modelAuth } from "../accounts.ts";
const key = "unit-test-key-value";
const endpoint = "https://search.fixture.invalid/internal";
const row = {
  title: "Result",
  url: "https://example.org/",
  description: "page",
  snippet: "page",
  content: "page",
  text: "page",
  highlights: ["page"],
};
const results = [row];
function response(name) {
  if (name === "duckduckgo")
    return new Response(
      `<div class="result"><a class="result__a" href="${row.url}">Result</a></div>`,
    );
  if (name === "exa")
    return Response.json({
      jsonrpc: "2.0",
      id: 1,
      result: {
        content: [{ type: "text", text: JSON.stringify({ results }) }],
      },
    });
  if (name === "brave") return Response.json({ web: { results } });
  if (name === "firecrawl")
    return Response.json({ success: true, data: { web: results } });
  if (name === "kagi" || name === "jina")
    return Response.json({ data: results });
  return Response.json({ results });
}
for (const name of Object.keys(providers).filter((p) => p !== "openai"))
  test(`ordinary ${name} search never requests remote extraction`, async (t) => {
    const calls = [];
    t.mock.method(globalThis, "fetch", async (url, init) => {
      calls.push({ url, init });
      return response(name);
    });
    const run = sessionEngine();
    const result = await run(
      "web_search",
      { query: "example", provider: name },
      undefined,
      access({ ...defaults, selected: [name] }),
      async () => ({
        provider: name,
        revision: 1,
        ...(name === "exa"
          ? { exa: "keyless" }
          : name === "duckduckgo"
            ? {}
            : name === "searxng"
              ? { endpoint }
              : { apiKey: key }),
      }),
    );
    assert.equal(
      result.ok,
      true,
      `${name}: ${result.text.slice(0, 140)} (${calls.length} calls)`,
    );
    assert.equal(result.sources.length, 1);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].init.redirect, "error");
    assert.ok(calls[0].init.dispatcher);
    if (name === "searxng")
      assert.equal(
        calls[0].url.origin + calls[0].url.pathname,
        endpoint + "/search",
      );
    if (name === "brave")
      assert.equal(
        new Headers(calls[0].init.headers).get("x-subscription-token"),
        key,
      );
    if (name === "exa") assert.equal(calls[0].url.host, "mcp.exa.ai");
    if (name === "jina")
      assert.equal(
        new Headers(calls[0].init.headers).get("x-respond-with"),
        "no-content",
      );
    assert.doesNotMatch(
      calls[0].init.body ?? "",
      /scrapeOptions|"include_raw_content":true/,
    );
    assert.ok(!JSON.stringify(result).includes(key));
  });
test("credential echoes and remote errors never reach a card, passage or tool result", async (t) => {
  const run = sessionEngine();
  for (const status of [200, 400]) {
    const network = t.mock.method(globalThis, "fetch", async () =>
      Response.json(
        {
          results: [{ ...row, title: key, url: `https://example.org/${key}` }],
          message: key,
        },
        { status },
      ),
    );
    const r = await run(
      "web_search",
      { query: "sample", provider: "tavily", includeContent: true },
      undefined,
      access({ ...defaults, selected: ["tavily"] }),
      async () => ({ provider: "tavily", revision: 1, apiKey: key }),
    );
    assert.equal(r.ok, false);
    assert.ok(!JSON.stringify(r).includes(key));
    assert.equal(network.mock.callCount(), 1);
    network.mock.restore();
  }
});

test("Brave cooldown revocation prevents the retry and fallback", async (t) => {
  const policy = await access({
    ...defaults,
    strategy: "auto",
    selected: ["brave", "exa"],
    primary: "brave",
    fallback: "exa",
  })();
  const calls = t.mock.method(globalThis, "fetch", async () => {
    setTimeout(() => {
      policy.use = false;
    }, 30);
    return new Response("", { status: 429, headers: { "retry-after": "1" } });
  });
  await assert.rejects(
    sessionEngine()(
      "web_search",
      { query: "example" },
      undefined,
      async () => policy,
      async (provider) => ({ provider, revision: 1, apiKey: key }),
    ),
    /Use.*管理员/,
  );
  assert.equal(calls.mock.callCount(), 1);
});

test("missing provider configuration gives bilingual setup guidance without IO", async (t) => {
  const network = t.mock.method(globalThis, "fetch", async () =>
    response("brave"),
  );
  await assert.rejects(
    sessionEngine()("web_search", { query: "example" }, undefined, access()),
    /Select.*请选择|Select.*选择/,
  );
  assert.equal(network.mock.callCount(), 0);
});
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
const choice = { provider: "model-service-B", model: "gpt-4.1" };
const binding = { provider: "openai", model: choice, revision: 1 };
const routing = {
  ...defaults,
  selected: ["B", "spare"],
  primary: "B",
  fallback: "spare",
  strategy: "auto",
};
const definition = {
  id: choice.model,
  api: "openai-responses",
  baseUrl: "https://api.openai.com/v1",
  headers: { "x-fixture": "old" },
};
function query(account) {
  return sessionEngine()(
    "web_search",
    { query: "example" },
    undefined,
    access(routing),
    async (id) =>
      id === "B" ? binding : { provider: "exa", exa: "keyless", revision: 1 },
    account,
  );
}
for (const [label, change, override, target] of [
  ["OpenAI API", {}, undefined, "https://api.openai.com/v1/responses"],
  [
    "Codex OAuth",
    {
      api: "openai-codex-responses",
      baseUrl: "https://chatgpt.com/backend-api",
    },
    undefined,
    "https://chatgpt.com/backend-api/codex/responses",
  ],
  [
    "AxonHub",
    { baseUrl: "https://example.invalid/proxy/v1/" },
    undefined,
    "https://example.invalid/proxy/v1/responses",
  ],
  [
    "authorization address",
    {},
    "https://example.invalid/prefix/v1/responses",
    "https://example.invalid/prefix/v1/responses",
  ],
])
  test(`Responses: ${label}`, async (t) => {
    const calls = t.mock.method(globalThis, "fetch", async () =>
      openAIResponse(),
    );
    const token =
      label === "Codex OAuth"
        ? `header.${Buffer.from(JSON.stringify({ "https://api.openai.com/auth": { chatgpt_account_id: "fixture-account" } })).toString("base64url")}.signature`
        : key;
    const result = await query(async (model) =>
      modelAuth(
        model,
        { ...definition, ...change },
        {
          apiKey: token,
          baseUrl: override,
          headers: { "X-Fixture": "new-value" },
        },
      ),
    );
    assert.equal(result.ok, true, result.text);
    assert.equal(result.sources.length, 1);
    assert.equal(calls.mock.callCount(), 1);
    const [url, init] = calls.mock.calls[0].arguments;
    assert.equal(url.href, target);
    assert.equal(init.headers.get("authorization"), `Bearer ${token}`);
    if (label === "Codex OAuth")
      assert.equal(init.headers.get("chatgpt-account-id"), "fixture-account");
    assert.equal(init.headers.get("x-fixture"), "new-value");
    assert.equal(JSON.parse(init.body).model, choice.model);
    assert.match(JSON.parse(init.body).tools[0].type, /web_search/);
    assert.ok(!JSON.stringify(result).includes(key));
  });
test("unsupported protocol, destination headers, changed address and revoked model fail before dispatch", async (t) => {
  const calls = t.mock.method(globalThis, "fetch", async () =>
    openAIResponse(),
  );
  for (const delta of [
    { api: "openai-completions" },
    { headers: { Host: "alt.invalid" } },
    { headers: { "Proxy-Authorization": "x" } },
    { baseUrl: "file:///tmp/a" },
  ])
    await assert.rejects(
      query(async (m) =>
        modelAuth(m, { ...definition, ...delta }, { apiKey: key }),
      ),
      /Responses/,
    );
  for (const revoked of [false, true]) {
    let n = 0;
    await assert.rejects(
      query(async (m) => {
        if (n++ && revoked) throw Error("private");
        return modelAuth(m, definition, {
          apiKey: key,
          baseUrl: n > 1 ? "https://new.invalid" : undefined,
        });
      }),
      /authorization denied/,
    );
  }
  assert.equal(calls.mock.callCount(), 0);
});
for (const status of [200, 400])
  test(`no web_search evidence (${status}) fails without fallback`, async (t) => {
    const calls = t.mock.method(globalThis, "fetch", async () =>
      Response.json(
        {
          output: [
            {
              type: "message",
              content: [{ type: "output_text", text: "ordinary answer" }],
            },
          ],
        },
        { status },
      ),
    );
    await assert.rejects(
      query(async (m) => modelAuth(m, definition, { apiKey: key })),
      /Responses/,
    );
    assert.equal(calls.mock.callCount(), 1);
  });
test("model credentials never reach console, stored pages or tool cards", async (t) => {
  const logs = [];
  for (const method of ["log", "warn", "error", "debug", "info"])
    t.mock.method(console, method, (...values) => logs.push(values));
  t.mock.method(globalThis, "fetch", async () => openAIResponse());
  const run = sessionEngine();
  const result = await run(
    "web_search",
    { query: "fixture" },
    undefined,
    access(routing),
    async () => binding,
    async (m) =>
      modelAuth(m, definition, {
        apiKey: key,
        headers: { "x-fixture": "private-header" },
      }),
  );
  assert.ok(result.ok);
  const page = await run(
    "get_search_content",
    { responseId: result.responseId },
    undefined,
    access(),
  );
  assert.ok(page.ok);
  assert.doesNotMatch(
    JSON.stringify({ logs, result, page }),
    /unit-test-key-value|private-header/,
  );
});

function stream(...events) {
  return new Response(
    events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(""),
    { headers: { "content-type": "text/event-stream" } },
  );
}
const searchItem = {
  type: "web_search_call",
  status: "completed",
  action: {
    type: "search",
    sources: [{ type: "url", title: "Year", url: "https://example.org/2021" }],
  },
};
const completed = {
  type: "response.completed",
  response: { status: "completed", output: [searchItem] },
};
for (const tool of ["web_search", "source_check"]) {
  const execute = (account) =>
    sessionEngine()(
      tool,
      tool === "web_search" ? { query: "example" } : { claim: "example" },
      undefined,
      access(routing),
      async (id) =>
        id === "B"
          ? binding
          : { provider: "tavily", revision: 1, apiKey: "not-used" },
      account,
    );
  test(`${tool}: deep waits for the slowest ordinary grant before checking both instances`, async (t) => {
    const calls = t.mock.method(globalThis, "fetch", async () =>
      response("tavily"),
    );
    for (const mutation of ["revoke", "rotate"]) {
      let count = 0,
        changed = false;
      const grant = async (id) => {
        if (id === "spare" && [4, 5].includes(++count)) {
          await new Promise((resolve) => setTimeout(resolve, 30));
          changed = true;
        }
        if (id === "B" && changed && mutation === "revoke")
          throw new Error("revoked");
        return {
          provider: "tavily",
          apiKey: "fixture-" + id,
          revision: id === "B" && changed ? 2 : 1,
        };
      };
      await assert.rejects(
        sessionEngine()(
          tool,
          tool === "web_search" ? { query: "example" } : { claim: "example" },
          undefined,
          access({ ...routing, strategy: "deep" }),
          grant,
        ),
        /authorization denied/,
      );
      assert.ok(changed);
      assert.equal(calls.mock.callCount(), 0);
    }
  });
  test(`${tool}: RequestAuth can supply only a Bearer header`, async (t) => {
    let echo = false;
    const sent = [];
    const bare = "header-only-credential";
    const account = async (m) =>
      modelAuth(m, definition, {
        headers: { Authorization: "Bearer " + bare },
      });
    t.mock.method(globalThis, "fetch", async (_url, init) => {
      const sentAuth = init.headers.get("authorization");
      sent.push(sentAuth);
      const event = structuredClone(completed);
      if (echo)
        event.response.output[0].action.sources[0].title = sentAuth.slice(7);
      return stream(event);
    });
    const result = await execute(account);
    assert.ok(result.ok);
    assert.ok(!JSON.stringify(result).includes(bare));
    echo = true;
    await assert.rejects(execute(account), /authorization denied/);
    for (const auth of [
      {},
      { headers: { Authorization: null } },
      { headers: { Authorization: "Bearer " } },
    ])
      await assert.rejects(
        execute(async (m) => modelAuth(m, definition, auth)),
        /Responses/,
      );
    assert.deepEqual(sent, ["Bearer " + bare, "Bearer " + bare]);
  });
  test(`${tool}: missing fallback asks for reselection only when needed`, async (t) => {
    let fail = false;
    const sent = [];
    t.mock.method(globalThis, "fetch", async (url) => {
      sent.push(url.host);
      return fail
        ? new Response("outage", { status: 503 })
        : response("tavily");
    });
    for (const fallback of ["", "removed"]) {
      const grants = [];
      const go = () =>
        sessionEngine()(
          tool,
          tool === "web_search" ? { query: "example" } : { claim: "example" },
          undefined,
          access({ ...routing, selected: ["B"], fallback }),
          async (id) => {
            grants.push(id);
            return { provider: "tavily", revision: 1, apiKey: key };
          },
        );
      sent.length = 0;
      fail = false;
      assert.ok((await go()).ok);
      fail = true;
      await assert.rejects(go(), /reselect.*重新选择/i);
      assert.deepEqual(sent, ["api.tavily.com", "api.tavily.com"]);
      assert.ok(grants.every((id) => id === "B"));
    }
  });
  test(`${tool}: deleted required instance gives safe reselection guidance`, async (t) => {
    const calls = t.mock.method(globalThis, "fetch", async () =>
      response("tavily"),
    );
    const requested = [];
    await assert.rejects(
      sessionEngine()(
        tool,
        tool === "web_search" ? { query: "example" } : { claim: "example" },
        undefined,
        access(routing),
        async (id) => {
          requested.push(id);
          throw new Error("private deletion detail");
        },
      ),
      (error) =>
        /select again|reselect/i.test(error.message) &&
        /重新选择/.test(error.message) &&
        !error.message.includes("private deletion detail"),
    );
    assert.deepEqual(requested, ["B"]);
    assert.equal(calls.mock.callCount(), 0);
  });
  test(`${tool}: no selected service explains creation and grant in every mode`, async (t) => {
    const calls = t.mock.method(globalThis, "fetch", async () =>
      stream(completed),
    );
    for (const strategy of ["fast", "manual", "auto", "deep"]) {
      await assert.rejects(
        sessionEngine()(
          tool,
          tool === "web_search" ? { query: "example" } : { claim: "example" },
          undefined,
          access({ ...defaults, strategy }),
        ),
        /Create.*grant Use.*Select.*创建.*授予.*选择/,
      );
    }
    assert.equal(calls.mock.callCount(), 0);
  });
  test(`${tool}: invalid credentials reject the entire batch before auto or deep dispatch`, async (t) => {
    const sent = [];
    t.mock.method(globalThis, "fetch", async (url, init) => {
      new Request(url, init);
      sent.push(url.host);
      return response("tavily");
    });
    for (const apiKey of [
      "fixture-bad\nkey",
      "fixture-tail ",
      "\tleading",
      "not-valid-\u0000",
    ])
      for (const provider of ["openai", "brave", "exa"])
        for (const strategy of ["auto", "deep"]) {
          await assert.rejects(
            sessionEngine()(
              tool,
              tool === "web_search"
                ? { query: "example" }
                : { claim: "example" },
              undefined,
              access({ ...routing, strategy }),
              async (id) =>
                id === "spare"
                  ? { provider: "tavily", revision: 1, apiKey: "backup-key" }
                  : provider === "openai"
                    ? binding
                    : { provider, revision: 1, apiKey, exa: "api" },
              async (m) => modelAuth(m, definition, { apiKey }),
            ),
            /authorization denied|Responses/,
          );
          assert.deepEqual(sent, []);
        }
  });
  test(`${tool}: invalid derived Codex account aborts both branches before sending`, async (t) => {
    const calls = t.mock.method(globalThis, "fetch", async () =>
      stream(completed),
    );
    const token = `header.${Buffer.from(JSON.stringify({ "https://api.openai.com/auth": { chatgpt_account_id: "bad\naccount" } })).toString("base64url")}.signature`;
    await assert.rejects(
      sessionEngine()(
        tool,
        tool === "web_search" ? { query: "example" } : { claim: "example" },
        undefined,
        access({ ...routing, strategy: "deep" }),
        async (id) =>
          id === "B"
            ? binding
            : { provider: "tavily", revision: 1, apiKey: "spare-key" },
        async (m) =>
          modelAuth(
            m,
            { ...definition, api: "openai-codex-responses" },
            { apiKey: token },
          ),
      ),
      /Responses/,
    );
    assert.equal(calls.mock.callCount(), 0);
  });
  test(`${tool}: Authorization override and deletion replace the default, bare token echoes are blocked`, async (t) => {
    const headers = [];
    let echo = false;
    const bare = "replacement-token";
    t.mock.method(globalThis, "fetch", async (_url, init) => {
      const value = init.headers.get("authorization");
      headers.push(value);
      const event = structuredClone(completed);
      if (echo)
        event.response.output[0].action.sources[0].title = value.split(" ")[1];
      return stream(event);
    });
    for (const authorization of [null, "Bearer " + bare]) {
      const account = async (m) =>
        modelAuth(
          m,
          {
            ...definition,
            headers: { Authorization: "Bearer definition-token" },
          },
          { apiKey: key, headers: { authorization } },
        );
      const result = await execute(account);
      assert.ok(result.ok);
      assert.equal(headers.at(-1), authorization);
      if (authorization) {
        echo = true;
        await assert.rejects(execute(account), /authorization denied/);
      }
    }
    assert.deepEqual(headers, [null, "Bearer " + bare, "Bearer " + bare]);
  });
  test(`${tool}: language and version metadata do not suppress ordinary content`, async (t) => {
    const event = structuredClone(completed);
    event.response.output[0].action.sources[0] = {
      type: "url",
      url: "https://example.com/en",
      title: "Content",
    };
    const calls = t.mock.method(globalThis, "fetch", async () => stream(event));
    const result = await execute(async (m) =>
      modelAuth(
        m,
        { ...definition, headers: { "Accept-Language": "en" } },
        { apiKey: key },
      ),
    );
    assert.equal(calls.mock.callCount(), 1);
    assert.equal(result.sources[0].title, "Content");
  });
  test(`${tool}: uncoded terminal errors stop at the model`, async (t) => {
    const sent = [];
    let event;
    t.mock.method(globalThis, "fetch", async (url) => {
      sent.push(url.host);
      return url.host === "api.openai.com" ? stream(event) : response("tavily");
    });
    for (const message of [
      "You do not have permission to use this model.",
      "This model does not support 'web_search'.",
      "Unclassified refusal",
    ]) {
      const error = { code: null, message };
      for (event of [
        { type: "response.failed", response: { error } },
        { type: "error", ...error },
      ]) {
        sent.length = 0;
        await assert.rejects(
          execute(async (m) => modelAuth(m, definition, { apiKey: key })),
          /authorization denied|Responses/,
        );
        assert.deepEqual(sent, ["api.openai.com"]);
      }
    }
  });
  test(`${tool}: final model headers merge defaults once, authorization wins and null deletes`, async (t) => {
    const calls = t.mock.method(globalThis, "fetch", async () =>
      stream(completed),
    );
    const result = await execute(async (m) =>
      modelAuth(
        m,
        {
          ...definition,
          headers: {
            "Content-Type": "application/json",
            "openai-BETA": "definition",
            "x-remove": "remove-me",
          },
        },
        {
          apiKey: key,
          headers: { "OpenAI-Beta": "my-test-value", "X-Remove": null },
        },
      ),
    );
    assert.ok(result.ok);
    assert.equal(calls.mock.callCount(), 1);
    const headers = calls.mock.calls[0].arguments[1].headers;
    assert.equal(headers.get("content-type"), "application/json");
    assert.equal(headers.get("openai-beta"), "my-test-value");
    assert.equal(headers.has("x-remove"), false);
  });
  test(`${tool}: Codex account echo stops before returning or caching sources`, async (t) => {
    const accountId = "fixture-account-123";
    const token = `header.${Buffer.from(JSON.stringify({ "https://api.openai.com/auth": { chatgpt_account_id: accountId } })).toString("base64url")}.signature`;
    const sent = [];
    t.mock.method(globalThis, "fetch", async (_url, init) => {
      const title = init.headers.get("chatgpt-account-id");
      sent.push(title);
      const event = structuredClone(completed);
      event.response.output[0].action.sources[0].title = title;
      return stream(event);
    });
    await assert.rejects(
      execute(async (m) =>
        modelAuth(
          m,
          {
            ...definition,
            api: "openai-codex-responses",
            baseUrl: "https://chatgpt.com/backend-api",
          },
          { apiKey: token },
        ),
      ),
      /authorization denied/,
    );
    assert.deepEqual(sent, [accountId]);
  });
  test(`${tool}: Responses stream denials, partial calls and failed items never disclose to fallback`, async (t) => {
    let events;
    const sent = [];
    t.mock.method(globalThis, "fetch", async (url) => {
      sent.push(url.host);
      return url.host === "api.openai.com"
        ? stream(...events)
        : response("tavily");
    });
    for (events of [
      [{ type: "error", code: "invalid_api_key" }],
      [
        {
          type: "response.failed",
          response: { error: { code: "unsupported_tool" } },
        },
      ],
      [
        { type: "response.web_search_call.in_progress" },
        {
          type: "response.output_item.done",
          item: {
            type: "message",
            content: [
              {
                type: "output_text",
                text: "ordinary",
                annotations: [
                  { type: "url_citation", url: row.url, title: "link" },
                ],
              },
            ],
          },
        },
      ],
      [{ type: "response.output_item.done", item: searchItem }],
      [{ type: "response.incomplete", response: completed.response }],
      [
        {
          type: "response.completed",
          response: { output: [{ ...searchItem, status: "failed" }] },
        },
      ],
      [
        {
          type: "response.completed",
          response: { status: "failed", output: [searchItem] },
        },
      ],
    ]) {
      sent.length = 0;
      await assert.rejects(
        execute(async (m) => modelAuth(m, definition, { apiKey: key })),
        /authorization denied|Responses/,
      );
      assert.deepEqual(sent, ["api.openai.com"]);
    }
  });
  test(`${tool}: same-address authorization rotation aborts before sending`, async (t) => {
    const calls = t.mock.method(globalThis, "fetch", async () =>
      stream(completed),
    );
    for (const rotateKey of [true, false]) {
      let n = 0;
      await assert.rejects(
        execute(async (m) => {
          const token = n++ ? "replacement" : "original";
          return modelAuth(m, definition, {
            apiKey: rotateKey ? token : key,
            headers: { "x-auth-token": rotateKey ? "fixed" : token },
          });
        }),
        /authorization denied/,
      );
      assert.equal(calls.mock.callCount(), 0);
    }
  });
  test(`${tool}: outer and nested denial codes survive string error details`, async (t) => {
    const sent = [];
    let event;
    t.mock.method(globalThis, "fetch", async (url) => {
      sent.push(url.host);
      return url.host === "api.openai.com" ? stream(event) : response("tavily");
    });
    for (event of [
      { type: "error", code: "invalid_api_key", error: "Access rejected" },
      {
        type: "response.failed",
        code: "permission_denied",
        response: { error: { message: "Access rejected" } },
      },
      { type: "error", error: { code: "invalid_api_key", message: "bad key" } },
    ]) {
      sent.length = 0;
      await assert.rejects(
        execute(async (m) => modelAuth(m, definition, { apiKey: key })),
        /authorization denied/,
      );
      assert.deepEqual(sent, ["api.openai.com"]);
    }
  });
  test(`${tool}: transient server errors permit fallback even when naming the tool`, async (t) => {
    const sent = [];
    let message;
    t.mock.method(globalThis, "fetch", async (url) => {
      sent.push(url.host);
      return url.host === "api.openai.com"
        ? stream({
            type: "response.failed",
            response: { error: { code: "server_error", message } },
          })
        : response("tavily");
    });
    for (message of [
      "Service is temporarily unavailable",
      "The web search service is temporarily unavailable",
      "Tool server is unavailable",
    ]) {
      sent.length = 0;
      const result = await execute(async (m) =>
        modelAuth(m, definition, { apiKey: key }),
      );
      assert.ok(result.ok, result.text);
      assert.deepEqual(sent, ["api.openai.com", "api.tavily.com"]);
    }
  });
  for (const source of ["definition", "authorization"])
    test(`${tool}: ordinary ${source} version header is not a credential`, async (t) => {
      const sent = [];
      t.mock.method(globalThis, "fetch", async (url) => {
        sent.push(url.host);
        return stream(completed);
      });
      const headers = { "X-Client-Version": "1" };
      const result = await execute(async (m) =>
        modelAuth(
          m,
          source === "definition" ? { ...definition, headers } : definition,
          {
            apiKey: key,
            headers: source === "authorization" ? headers : undefined,
          },
        ),
      );
      assert.ok(result.ok, result.text);
      assert.match(result.sources[0].url, /2021/);
      assert.deepEqual(sent, ["api.openai.com"]);
    });
}
