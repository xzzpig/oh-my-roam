import { access } from "./access.mjs";
import fs from "node:fs";
import child from "node:child_process";
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import https from "node:https";
import dns from "node:dns/promises";
import net from "node:net";
import tls from "node:tls";
import { once } from "node:events";
import { generate } from "selfsigned";
import { pdfBytes } from "./pdf.mjs";
import { createNativeCore } from "../upstream.mjs";
import { sessionEngine } from "../engine.ts";
import { modelAuth } from "../accounts.ts";
import { defaults } from "../preferences.ts";

async function listen(t, server) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return `http://127.0.0.1:${server.address().port}`;
}

test("generated core: controlled DNS, actual HTTP/TLS sockets, no ambient proxy or target credentials", async (t) => {
  const observed = [],
    dials = [],
    unexpected = [];
  const trap = await listen(
    t,
    http.createServer((req, res) => {
      unexpected.push(req.url);
      res.end();
    }),
  );
  for (const name of [
    "HTTP_PROXY",
    "HTTPS_PROXY",
    "ALL_PROXY",
    "SEARXNG_BASE_URL",
  ]) {
    const old = process.env[name];
    process.env[name] = trap;
    t.after(() => {
      if (old === undefined) delete process.env[name];
      else process.env[name] = old;
    });
  }
  const service = await listen(
    t,
    http.createServer((req, res) => {
      observed.push({ host: "provider", path: req.url });
      if (req.url.startsWith("/outage/")) {
        res.writeHead(503);
        return res.end();
      }
      if (req.url.startsWith("/forward/")) {
        res.writeHead(302, { location: trap });
        return res.end();
      }
      if (req.url === "/gateway/responses") {
        assert.equal(req.headers.authorization, "Bearer search-only");
        res.setHeader("content-type", "text/event-stream");
        return res.end(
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
                          url: "http://page.example/from-model",
                          title: "Page",
                        },
                      ],
                    },
                  },
                ],
              },
            }) +
            "\n\n",
        );
      }
      res.setHeader("content-type", "application/json");
      res.end(
        JSON.stringify({
          results: Array.from({ length: 7 }, (_, i) => ({
            title: "Fixture " + i,
            url: `http://page.example/item${i}`,
            content: "summary",
          })),
        }),
      );
    }),
  );
  const html = (req, res) => {
    observed.push({
      host: req.headers.host,
      path: req.url,
      auth: req.headers.authorization,
      cookie: req.headers.cookie,
    });
    if (req.url === "/pdf") {
      res.setHeader("content-type", "application/pdf");
      return res.end(pdfBytes());
    }
    if (req.url === "/next") {
      res.writeHead(302, { location: "https://tls.example/pdf" });
      return res.end();
    }
    if (req.url.startsWith("/redirect/")) {
      res.writeHead(302, { location: decodeURIComponent(req.url.slice(10)) });
      return res.end();
    }
    res.setHeader("content-type", "text/html");
    res.end(
      "<html><body><article>Real fixture text for verification.</article></body></html>",
    );
  };
  const page = new URL(await listen(t, http.createServer(html)));
  const certificate = await generate(
    [{ name: "commonName", value: "tls.example" }],
    {
      extensions: [
        {
          name: "subjectAltName",
          altNames: [{ type: 2, value: "tls.example" }],
        },
      ],
    },
  );
  const secure = new URL(
    await listen(
      t,
      https.createServer(
        { key: certificate.private, cert: certificate.cert },
        html,
      ),
    ),
  );
  const v4 = { address: "1.1.1.1", family: 4 },
    v6 = { address: "2606:4700:4700::1111", family: 6 };
  const dnsCalls = [];
  t.mock.method(dns, "lookup", async (host) => {
    dnsCalls.push(host);
    if (host === "mixed.example")
      return [v4, { address: "10.0.0.2", family: 4 }];
    if (host === "private.example")
      return [{ address: "127.0.0.1", family: 4 }];
    if (
      host === "change.example" &&
      dnsCalls.filter((x) => x === host).length > 1
    )
      return [{ address: "127.0.0.1", family: 4 }];
    if (host === "tls.example") return [v6];
    if (
      ["page.example", "change.example", "github.com", "youtube.com"].includes(
        host,
      )
    )
      return [v4];
    throw new Error("Unexpected DNS");
  });
  // Translate only after exercising the real connector's pinned lookup. All
  // sockets remain local. Abort instead of allowing any other outbound dial.
  for (const [mod, dest] of [
    [net, page],
    [tls, secure],
  ]) {
    const connect = mod.connect;
    t.mock.method(mod, "connect", function (options, ...rest) {
      const { host, port } = options;
      if (
        host === "127.0.0.1" &&
        [new URL(service).port, new URL(trap).port].includes(String(port))
      )
        return connect.call(this, options, ...rest);
      dials.push(host);
      if (
        ![
          "page.example",
          "change.example",
          "tls.example",
          "github.com",
          "youtube.com",
        ].includes(host) ||
        !options.lookup
      )
        throw new Error("Unexpected connection");
      let selected;
      options.lookup(host, { all: true }, (e, rows) => {
        assert.ifError(e);
        selected = rows;
      });
      assert.deepEqual(selected, host === "tls.example" ? [v6] : [v4]);
      return connect.call(
        this,
        {
          ...options,
          host: "127.0.0.1",
          port: Number(dest.port),
          lookup: undefined,
          ca: certificate.cert,
        },
        ...rest,
      );
    });
  }
  const core = createNativeCore();
  const signal = AbortSignal.timeout(15000);
  const opts = {
    allowFetch: true,
    instances: [{ provider: "searxng", revision: 1, endpoint: service }],
  };
  const read = (url) => core.fetchContent({ url }, signal, opts);
  const fetchText = async (url) => {
    const r = await read(url);
    assert.ok(!r.isError, r.content[0].text);
    return r.content[0].text;
  };
  assert.match(await fetchText("http://change.example/"), /Real fixture/);
  assert.equal(dnsCalls.filter((x) => x === "change.example").length, 1);
  assert.match(await fetchText("http://page.example/next"), /Public document/);
  const sideEffects = [];
  for (const [mod, methods] of [
    [fs, ["readFileSync", "readFile"]],
    [fs.promises, ["readFile"]],
    [child, ["spawn", "exec", "execFile", "spawnSync", "execFileSync"]],
  ]) {
    for (const method of methods)
      t.mock.method(mod, method, () => {
        sideEffects.push(method);
        throw new Error("Unexpected local access");
      });
  }
  for (const host of ["github.com", "youtube.com"])
    assert.match(await fetchText(`http://${host}/user/repo`), /Real fixture/);
  for (const url of [
    service,
    service + "/gateway/responses",
    trap,
    "http://private.example/",
    "http://mixed.example/",
    "http://[ff02::1]/",
    "http://[2001:db8::1]/",
    "http://192.0.2.5/",
    "file:///tmp/not-a-page.pdf",
  ]) {
    const before = dials.length;
    assert.equal((await read(url)).isError, true, url);
    assert.equal(dials.length, before);
    assert.equal(
      (await read("http://page.example/redirect/" + encodeURIComponent(url)))
        .isError,
      true,
      url,
    );
    assert.deepEqual(dials.slice(before), ["page.example"]);
  }
  assert.deepEqual(sideEffects, []);
  const start = observed.length;
  const ordinary = await core.webSearch(
    { provider: "searxng", query: "sample" },
    signal,
    opts,
  );
  assert.ok(!ordinary.isError, ordinary.content[0].text);
  assert.deepEqual(
    observed.slice(start).map((r) => r.host),
    ["provider"],
  );
  const search = await core.webSearch(
    {
      provider: "searxng",
      query: "sample",
      numResults: 7,
      includeContent: true,
    },
    signal,
    opts,
  );
  assert.ok(search.details.fetchId);
  assert.equal(
    observed.slice(start).filter((r) => r.host === "page.example").length,
    7,
  );
  const check = await core.sourceCheck(
    { provider: "searxng", claim: "sample", numResults: 7, fetchContent: true },
    signal,
    opts,
  );
  assert.ok(!check.isError);
  assert.equal(
    observed.slice(start).filter((r) => r.host === "page.example").length,
    12,
  );
  const run = sessionEngine();
  const fallback = await run(
    "web_search",
    { query: "fallback" },
    signal,
    access({
      ...defaults,
      strategy: "auto",
      selected: ["a", "b"],
      primary: "a",
      fallback: "b",
    }),
    async (id) => ({
      provider: "searxng",
      revision: 1,
      endpoint: id === "a" ? service + "/outage" : service,
    }),
  );
  assert.ok(fallback.ok);
  assert.match(fallback.route, /searxng.*searxng/);
  let grants = 0;
  const modelSearch = (path, fetch) =>
    run(
      "web_search",
      { query: "fixture", includeContent: true },
      signal,
      async () => ({
        ...(await access({
          ...defaults,
          selected: ["model"],
          primary: "model",
        })()),
        fetch,
      }),
      async () => ({
        provider: "openai",
        revision: 1,
        model: { provider: "fixture", model: "B" },
      }),
      async (choice) => {
        grants++;
        return modelAuth(
          choice,
          { id: "B", api: "openai-responses", baseUrl: service + path },
          { apiKey: "search-only" },
        );
      },
    );
  const prior = observed.length;
  await assert.rejects(modelSearch("/gateway", false), /requires Fetch/);
  assert.equal(grants, 0);
  assert.equal(observed.length, prior);
  const response = await modelSearch("/gateway", true);
  assert.ok(response.ok, response.text);
  assert.deepEqual(
    observed.slice(prior).map((r) => r.host),
    ["provider", "page.example"],
  );
  assert.equal((await modelSearch("/forward", true)).ok, false);
  const count = observed.length;
  assert.ok(grants > 0);
  t.diagnostic(
    `model authorizations=${grants}; provider requests=${observed.filter((r) => r.host === "provider").length}; target requests=${observed.filter((r) => r.host !== "provider").length}; proxy requests=${unexpected.length}`,
  );
  for (const field of ["proxy", "endpoint", "baseUrl"])
    await assert.rejects(
      core.webSearch(
        { query: "sample", provider: "searxng", [field]: trap },
        signal,
        opts,
      ),
      /Unsupported/,
    );
  assert.equal(observed.length, count);
  assert.deepEqual(sideEffects, []);
  assert.deepEqual(unexpected, []);
  assert.ok(observed.every((row) => !row.auth && !row.cookie));
});
