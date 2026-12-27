import assert from "node:assert/strict";
import test from "node:test";
import { configuredOrigin, publicOrigin } from "../origin.ts";

test("only a single explicit HTTPS origin", () => {
  assert.equal(
    publicOrigin("https://xn--bcher-kva.test")?.host,
    "xn--bcher-kva.test",
  );
  assert.equal(
    publicOrigin("https://Roam.example.org:443/")?.origin,
    "https://roam.example.org",
  );
  assert.equal(
    publicOrigin("https://roam.example.org:8443")?.host,
    "roam.example.org:8443",
  );
  assert.equal(
    publicOrigin("https://example.xn--p1ai")?.host,
    "example.xn--p1ai",
  );
  for (const port of [1, 65535]) {
    assert.equal(publicOrigin(`https://roam.test:${port}`)?.port, String(port));
  }
  for (const input of [
    undefined,
    "",
    "http://roam.test",
    "https://*.test",
    "https://foo@roam.test",
    "https://a.test:0",
    "https://a.test:65536",
    "https://127.0.0.1",
    "https://-a.test",
    "https://xn--a.test",
    "https://example.xn--a",
    "https://example.xn--abc-",
    "https://example.123",
    "https://a..test",
    "https://a.test/#x",
    "https://a.test/path",
    "https://a.test?x",
    "https://a.test,b.test",
  ])
    assert.equal(publicOrigin(input), undefined);
});

test("warn only for invalid nonempty configuration, without echoing input", (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  assert.equal(configuredOrigin(undefined), undefined);
  assert.equal(configuredOrigin(""), undefined);
  assert.equal(configuredOrigin("https://roam.test")?.host, "roam.test");
  assert.equal(warn.mock.callCount(), 0);
  assert.equal(configuredOrigin("https://private-marker@roam.test"), undefined);
  assert.equal(warn.mock.callCount(), 1);
  const message = JSON.stringify(warn.mock.calls[0]?.arguments);
  assert.match(message, /invalid ROAM_PUBLIC_URL/);
  assert.ok(message.includes("https://roam.example.org:8443"));
  assert.doesNotMatch(message, /private-marker|roam\.test/);
});
