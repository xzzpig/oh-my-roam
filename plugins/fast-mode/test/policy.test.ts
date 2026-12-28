import { messages } from "../plugin.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { en, zh } from "../messages.ts";
import {
  BACKGROUND_CONTEXT as context,
  createLanguage,
  isChordError,
} from "@earendil-works/pi-roam/v1";
import { compile, eligible, matchingModels } from "../policy.ts";
import { Rules } from "../plugin.ts";
import { fixture } from "./fixture.ts";
test("未声明 Hook 能力时按原始 ID、任一规则与协议匹配", () => {
  const rules = ["^other$", "^gpt-"];
  const api = "openai-responses";
  assert.equal(eligible([], "gpt-a", api), false);
  assert.equal(eligible(rules, "gpt-a", api), true);
  assert.equal(eligible(rules, "alias", api), false);
  assert.equal(eligible(rules, "gpt-a", "anthropic-messages"), false);
  for (const patterns of [
    [""],
    ["a", "["],
    ["a".repeat(257)],
    Array(33).fill("x"),
  ])
    assert.equal(compile(patterns), undefined);
});
test("同名连接隔离、上层规则跨项目共享", async (t) => {
  const { host, pi, a, b, admin, provider, other, viewer } = await fixture(t);
  await host.root(
    async (ctx) => {
      const first = await ctx.get(Rules, { workspace: pi, provider });
      assert.equal(await first.save({ patterns: ["^a"] }, ctx), true);
      assert.equal(await first.save({ patterns: ["["] }, ctx), false);
      assert.deepEqual(
        (await ctx.get(Rules, { workspace: b, provider })).patterns.value,
        ["^a"],
      );
      assert.deepEqual(
        (await ctx.get(Rules, { workspace: b, provider: other })).patterns
          .value,
        [],
      );
      assert.equal(await first.save({ patterns: [] }, ctx), true);
    },
    context,
    { principal: admin },
  );
  await assert.rejects(
    host.root(
      async (ctx) => {
        await ctx.get(Rules, { workspace: a, provider });
      },
      context,
      { principal: viewer },
    ),
    (error: unknown) => {
      assert.ok(isChordError(error));
      const { message } = error.details as {
        message: ReturnType<typeof messages.message>;
      };
      assert.deepEqual(message, messages.message("failure"));
      for (const locale of ["en", "zh-Hans", "de"]) {
        const t = messages.in(
          createLanguage(
            locale,
            { own: new Map(), catalogs: new Map(), locales: [] },
            () => {},
          ),
        );
        assert.equal(
          t.render(message),
          (locale === "zh-Hans" ? zh : en).failure,
        );
      }
      return true;
    },
  );
});

test("预览按目录顺序合并规则，匹配原始 ID 而非名称", () => {
  const models = [
    { model: "other", name: "gpt-alias" },
    { model: "gpt-b" },
    { model: "gpt-a" },
    { model: "gpt-b" },
  ];
  assert.deepEqual(matchingModels(["gpt-a", "gpt-.*"], models), [
    "gpt-b",
    "gpt-a",
  ]);
  for (const rules of [[], ["gpt-.*", "["], ["absent"]])
    assert.deepEqual(matchingModels(rules, models), []);
});
