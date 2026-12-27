import assert from "node:assert/strict";
import test from "node:test";
import {
  createLanguage,
  ticksOf,
  BACKGROUND_CONTEXT,
} from "@earendil-works/pi-roam/v1";
import { en, zh } from "../messages.ts";
import { messages, AxonHub } from "../plugin.ts";
import { CredentialSignIn, flowOf } from "@earendil-works/pi-roam/v1/auth";
import { setup } from "./setup.ts";

test("双语目录键与动态参数一致，宿主无匹配语言时使用英语", () => {
  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort());
  for (const key of Object.keys(en) as (keyof typeof en)[]) {
    assert.equal(typeof en[key], typeof zh[key]);
    if (typeof en[key] === "function")
      assert.equal(en[key].length, zh[key].length, key);
    for (const entry of [en[key], zh[key]]) {
      const args = Array.from(
        { length: typeof entry === "function" ? entry.length : 0 },
        (_, i) => 421 + i,
      );
      const text =
        typeof entry === "string" ? entry : Reflect.apply(entry, null, args);
      assert.ok(text.trim(), key);
      for (const arg of args) assert.ok(text.includes(String(arg)), key);
    }
  }
  const t = (locale: string) =>
    messages.in(
      createLanguage(
        locale,
        { own: new Map(), catalogs: new Map(), locales: [] },
        () => {},
      ),
    );
  assert.match(t("zh-Hans")("enabledCount", 0, 3), /已启用 0 \/ 3/);
  assert.equal(t("en")("enableModel", "demo"), "Enable demo");
  assert.equal(t("zh-Hans")("enableModel", "demo"), "启用 demo");
  const msg = messages.message("http", 503);
  assert.equal(t("en").render(msg), en.http(503));
  assert.equal(t("zh-Hans").render(msg), zh.http(503));
  assert.equal(t("de").render(msg), en.http(503));
});

test("注册的权限与登录方式标签随阅读者语言渲染", async (context) => {
  const { host, maker } = await setup(context);
  await host.root(
    async (ctx) => {
      const login = await ctx.get(CredentialSignIn, {});
      const method = login.flows.value
        .find((f) => f.flow === flowOf(AxonHub))
        ?.methods.find((m) => m.method === "api_key");
      assert.ok(method);
      const ticks = ticksOf(AxonHub.contract);
      for (const locale of ["en", "zh-Hans", "de"]) {
        const t = messages.in(
          createLanguage(
            locale,
            { own: new Map(), catalogs: new Map(), locales: [] },
            () => {},
          ),
        );
        const labels = ["configure", "agentConfigure", "inspect"].map(
          (name) => {
            const tick = ticks.find((item) => item.name === name);
            assert.ok(tick?.label);
            return t.render(tick.label);
          },
        );
        assert.deepEqual(
          [...labels, t.render(method.label)],
          locale === "zh-Hans"
            ? ["配置模型", "配置模型", "查看模型", "API 密钥"]
            : [
                "Configure models",
                "Configure models",
                "View models",
                "API key",
              ],
        );
      }
    },
    BACKGROUND_CONTEXT,
    { principal: maker },
  );
});
