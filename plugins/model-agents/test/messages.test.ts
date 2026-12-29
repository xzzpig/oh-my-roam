import assert from "node:assert/strict";
import test from "node:test";
import { createLanguage } from "@earendil-works/pi-roam/v1";
import { en, zh, messages } from "../messages.ts";
test("all labels and server errors are translated, with English fallback", () => {
  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort());
  for (const locale of ["en", "zh-Hans", "de"]) {
    const t = messages.in(
      createLanguage(
        locale,
        { own: new Map(), catalogs: new Map(), locales: [] },
        () => {},
      ),
    );
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      const expected = (locale === "zh-Hans" ? zh : en)[key];
      assert.ok(expected.trim());
      assert.equal(t.render(messages.message(key)), expected);
    }
  }
});
