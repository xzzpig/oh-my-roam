import test from "node:test";
import assert from "node:assert/strict";
import { publicAddress, pinnedLookup, parsePage } from "../safe-fetch.ts";
import { createNativeCore } from "../upstream.mjs";

const blocked = [
  "0.0.0.0",
  "127.0.0.1",
  "10.0.0.1",
  "169.254.1.1",
  "172.16.0.1",
  "192.168.0.1",
  "192.0.2.7",
  "198.51.100.1",
  "203.0.113.1",
  "192.0.0.1",
  "224.0.0.1",
  "::",
  "::1",
  "::ffff:127.0.0.1",
  "::ffff:192.0.2.3",
  "64:ff9b::1",
  "fc00::1",
  "fe80::3",
  "ff02::1",
  "2001:db8::1",
  "3fff::4",
  "2002::1234",
];
test("accept global unicast only, including every DNS answer", () => {
  const public4 = { address: "1.1.1.1", family: 4 },
    public6 = { address: "2606:4700:4700::1111", family: 6 };
  for (const address of blocked) {
    assert.equal(publicAddress(address), false, address);
    assert.throws(
      () =>
        pinnedLookup("example.org", [
          public4,
          { address, family: address.includes(":") ? 6 : 4 },
        ]),
      /Non-public/,
    );
  }
  const lookup = pinnedLookup("example.org", [public4, public6]);
  lookup("example.org", { all: true }, (e, rows) => {
    assert.ifError(e);
    assert.deepEqual(rows, [public4, public6]);
  });
  lookup("other.org", {}, (err) => assert.ok(err));
});
test("upstream validation and supplemental address checks reject before dialing", async () => {
  for (const address of blocked) {
    const url = `http://${address.includes(":") ? `[${address}]` : address}/`;
    const page = await createNativeCore().fetchContent(
      { url },
      AbortSignal.timeout(1000),
      { allowFetch: true },
    );
    assert.equal(page.isError, true);
    assert.match(page.content[0].text, /blocked/);
  }
});
test("HTML extraction strips active content and rejects binary responses", async () => {
  const bytes = Buffer.from(
    '<html><head><title>Title</title></head><body><article>Public article.</article><script>secret</script><iframe src="file:///tmp/test">hidden</iframe></body></html>',
  );
  const { content } = await parsePage(bytes, "text/html; charset=utf-8");
  assert.match(content, /Public article/);
  assert.doesNotMatch(content, /secret|hidden/);
  await assert.rejects(parsePage(bytes, "video/mp4"), /Unsupported/);
});
import { pdfBytes } from "./pdf.mjs";
test("PDF text from bytes", async () => {
  const { content } = await parsePage(pdfBytes(), "application/pdf");
  assert.match(content, /Public document/);
});
