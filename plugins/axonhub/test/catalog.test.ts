import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import test from "node:test";
import { Catalog } from "../catalog.ts";

test("目录时效、失败保留与凭据切换", async (t) => {
  let now = 1000;
  t.mock.method(Date, "now", () => now);
  const chat = (id: string) => ({ id, type: "chat" });
  let body: unknown = { data: [chat("a"), chat("a")] };
  let hits = 0;
  const wait = Promise.withResolvers<void>(),
    started = Promise.withResolvers<void>();
  const server = createServer(async (req, res) => {
    hits++;
    assert.equal(req.url, "/v1/models?include=all");
    const auth = req.headers.authorization;
    if (auth === "Bearer old") {
      started.resolve();
      await wait.promise;
      res.end(JSON.stringify({ data: [chat("old")] }));
      return;
    }
    assert.equal(auth, "Bearer test");
    res.end(JSON.stringify(body));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    wait.resolve();
    server.closeAllConnections();
    server.close();
  });
  const address = server.address();
  assert(address && typeof address === "object");
  const c = new Catalog(`http://127.0.0.1:${address.port}`);
  const key = async () => "test";
  await Promise.all([c.refresh(key), c.refresh(key, true)]);
  assert.equal(hits, 1);
  assert.deepEqual([...c.rows.keys()], ["a"]);
  now += 1799999;
  await c.refresh(key);
  assert.equal(hits, 1);
  now++;
  body = { data: [chat("b")] };
  await c.refresh(key);
  assert.deepEqual([...c.rows.keys()], ["b"]);
  const last = c.refreshedAt;
  now++;
  body = { data: [{}] };
  await c.refresh(key, true);
  assert.equal(c.problem?.key, "unreadable");
  assert(c.rows.has("b"));
  assert.equal(c.refreshedAt, last);
  body = { data: [] };
  await c.refresh(key, true);
  assert.equal(c.rows.size, 0);
  assert.equal(c.problem, null);
  const pending = c.refresh(async () => "old", true);
  await started.promise;
  c.reset();
  assert.equal(c.refreshedAt, null);
  body = { data: [chat("new")] };
  await c.refresh(key);
  wait.resolve();
  await pending;
  assert.deepEqual([...c.rows.keys()], ["new"]);
});
