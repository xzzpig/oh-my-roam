import assert from "node:assert/strict";
import test from "node:test";
import { createLanguage } from "@earendil-works/pi-roam/v1";
import { en, zh, messages } from "../messages.ts";

test("complete parameterless catalogs and English fallback", () => {
  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort());
  for (const [locale, catalog] of [
    ["en", en],
    ["zh-Hans", zh],
    ["de", en],
  ] as const) {
    const t = messages.in(
      createLanguage(
        locale,
        { own: new Map(), catalogs: new Map(), locales: [] },
        () => {},
      ),
    );
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      assert.equal(typeof catalog[key], "string", key);
      assert.ok(catalog[key].trim(), key);
      assert.equal(t.render(messages.message(key)), catalog[key]);
    }
  }
});
