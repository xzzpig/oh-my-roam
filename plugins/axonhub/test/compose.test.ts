import assert from "node:assert/strict";
import test from "node:test";
import {
  calculateCost,
  fauxAssistantMessage,
} from "@earendil-works/pi-roam/v1/worker";
import { merge, preview, changeBasic } from "../compose.ts";
import { levels, validate } from "../overrides.ts";
import { parseCatalog } from "../models.ts";
test("逐层覆盖、数组替换与恢复", () => {
  const base = {
    promptCache: { short: 30 },
    samplingParams: { top_p: 0.5 },
    samplingParamsByThinkingLevel: { low: { temperature: 0.1 } },
    compat: { chatTemplateKwargs: { a: true } },
    inputLimits: { images: { resize: { maxWidth: 40 } } },
  };
  const patch = {
    promptCache: { long: 60 },
    samplingParams: { temperature: 0 },
    samplingParamsByThinkingLevel: { low: { top_p: 0.8 } },
    compat: { chatTemplateKwargs: { b: false } },
    inputLimits: { images: { resize: { maxHeight: 50 } } },
  };
  const o = merge(base, patch);
  assert.deepEqual(o, {
    promptCache: { short: 30, long: 60 },
    samplingParams: { top_p: 0.5, temperature: 0 },
    samplingParamsByThinkingLevel: { low: { temperature: 0.1, top_p: 0.8 } },
    compat: { chatTemplateKwargs: { a: true, b: false } },
    inputLimits: { images: { resize: { maxWidth: 40, maxHeight: 50 } } },
  });
  assert.deepEqual(merge({ input: ["text", "image"] }, { input: ["text"] }), {
    input: ["text"],
  });
  const tiers = [
    { inputTokensAbove: 10, input: 3, output: 2, cacheRead: 0, cacheWrite: 0 },
  ];
  const changes = merge(
    { cost: { input: 0, tiers: [] }, reasoning: false },
    {
      cost: { tiers },
      thinkingLevelMap: Object.fromEntries(levels.map((k) => [k, null])),
    },
  );
  validate(changes);
  for (const reasoning of [false, true]) {
    const row = parseCatalog({
      data: [{ id: "a", type: "chat", capabilities: { reasoning } }],
    }).get("a")!;
    row.overrides = changeBasic(changes, "reasoning");
    const { model, sources } = preview("https://example.org", row);
    assert.equal(model.reasoning, reasoning);
    assert.deepEqual(
      Object.values(model.thinkingLevelMap!),
      levels.map(() => null),
    );
    assert.equal(sources["cost.input"], "overridden");
    assert.deepEqual(changeBasic(row.overrides, "input").cost, { tiers });
    const { usage } = fauxAssistantMessage("");
    usage.input = 100;
    calculateCost(model, usage);
    assert(Math.abs(usage.cost.input - 0.0003) < 1e-10);
  }
});
import { sparse } from "../compose.ts";
test("清除空分支不清除有效值", () => {
  const empty = {
    compat: { chatTemplateKwargs: {} },
    inputLimits: { images: { resize: {} } },
    thinkingLevelMap: {},
  };
  assert.deepEqual(sparse(empty), {});
  const values = {
    cost: { tiers: [], input: 0 },
    reasoning: false,
    thinkingLevelMap: { off: null },
  };
  assert.deepEqual(sparse({ ...empty, ...values }), values);
  const row = parseCatalog({ data: [{ id: "a", type: "chat" }] }).get("a")!;
  assert.equal(
    preview("https://example.org", { ...row, overrides: empty }).sources.compat,
    "sdk",
  );
});
import { rates } from "../overrides.ts";
test("四项价格删空不能保存；显式零与恢复自动值彼此独立", () => {
  const base = {
    name: "unchanged",
    cost: { input: 2, output: 3, cacheRead: 1, cacheWrite: 4 },
  };
  for (const key of rates) {
    const blank = changeBasic(base, key, "");
    assert.throws(() => validate(blank), new RegExp(key));
    const zero = changeBasic(blank, key, 0);
    validate(zero);
    assert.deepEqual(zero, { ...base, cost: { ...base.cost, [key]: 0 } });
    const restored = changeBasic(zero, key);
    validate(restored);
    assert.equal(restored.cost?.[key], undefined);
    assert.equal(restored.name, base.name);
    for (const other of rates)
      if (other !== key) assert.equal(restored.cost?.[other], base.cost[other]);
  }
});
