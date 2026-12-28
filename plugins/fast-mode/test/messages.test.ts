import { messages } from "../plugin.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { createLanguage } from "@earendil-works/pi-roam/v1";
import { en, zh } from "../messages.ts";

test("目录完整，保留模型参数，未覆盖语言回退英语", () => {
  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort());
  for (const key of Object.keys(en) as (keyof typeof en)[]) {
    assert.equal(typeof en[key], typeof zh[key]);
    for (const entry of [en[key], zh[key]]) {
      const value = typeof entry === "string" ? entry : entry("model-42");
      assert.ok(value.trim(), key);
      if (typeof entry === "function") assert.match(value, /model-42/);
    }
  }
  for (const locale of ["en", "zh-Hans", "de"]) {
    const t = messages.in(
      createLanguage(
        locale,
        { own: new Map(), catalogs: new Map(), locales: [] },
        () => {},
      ),
    );
    const catalog = locale === "zh-Hans" ? zh : en;
    assert.equal(t("toggle", "demo"), catalog.toggle("demo"));
    assert.equal(t.render(messages.message("failure")), catalog.failure);
    assert.equal(t("readOnly"), catalog.readOnly);
  }
});
