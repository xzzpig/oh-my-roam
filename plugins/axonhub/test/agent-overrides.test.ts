import test from "node:test";
import assert from "node:assert/strict";
import { parseCatalog } from "../models.ts";
import { applyChange } from "../agent-overrides.ts";
const row = parseCatalog({
  data: [
    {
      id: "a",
      type: "chat",
      capabilities: { reasoning: false },
      context_length: 128000,
      modalities: { input: ["text"] },
      pricing: { currency: "USD", unit: "per_1m_tokens", input: 0 },
    },
  ],
}).get("a")!;
test("fill 区分默认、远端、手动及各独立价格", () => {
  const overrides = {
    thinkingLevelMap: { high: null },
    cost: { output: 0 },
    compat: { supportsStore: false },
  };
  const result = applyChange(
    "",
    { ...row, overrides },
    {
      set: {
        input: ["text", "image"],
        contextWindow: 1,
        reasoning: true,
        maxTokens: 10,
        cost: { input: 5, output: 2, cacheRead: 0 },
        thinkingLevelMap: { high: "high", low: "low" },
        compat: { supportsStore: true },
      },
    },
  );
  assert.deepEqual(result.overrides, {
    ...overrides,
    maxTokens: 10,
    cost: { output: 0, cacheRead: 0 },
    thinkingLevelMap: { high: null, low: "low" },
  });
  assert.equal(
    result.report.diff.filter((d) => d.reason === "Remote value present")
      .length,
    4,
  );
});
test("patch 原子替换、转义与恢复", () => {
  const overrides = {
    input: ["text", "image"] as ("text" | "image")[],
    compat: { chatTemplateKwargs: { "a~/": false, b: 0 } },
  };
  const r = applyChange(
    "",
    { ...row, overrides },
    { set: { input: ["text"] }, unset: ["/compat/chatTemplateKwargs/a~0~1"] },
    "patch",
  );
  assert.deepEqual(r.overrides, {
    input: ["text"],
    compat: { chatTemplateKwargs: { b: 0 } },
  });
  assert.deepEqual(
    applyChange(
      "",
      { ...row, overrides: r.overrides },
      { unset: ["/input", "/compat/chatTemplateKwargs/b"] },
      "patch",
    ).overrides,
    {},
  );
  assert.equal(
    applyChange(
      "",
      row,
      { unset: ["/samplingParamsByThinkingLevel/high/top_p"] },
      "patch",
    ).changed,
    false,
  );
});
test("非法片段、冲突与敏感路径均拒绝", () => {
  for (const unset of [
    ["/input/0"],
    ["/foo"],
    ["/compat/headers"],
    ["/compat/__proto__"],
    ["/cost"],
    ["/input", "/input"],
    ["/inputLimits/bad"],
    ["/compat/chatTemplateArgs/~3"],
    ["/thinkingLevelMap/bad"],
    ["/cost/tiers/0"],
  ])
    assert.throws(() => applyChange("", row, { unset }, "patch"));
  assert.throws(() =>
    applyChange("", row, { set: { name: "a" }, unset: ["/name"] }, "patch"),
  );
  assert.throws(() => applyChange("", row, { set: { contextWindow: 0 } }));
  assert.throws(() => applyChange("", row, { unset: ["/name"] }));
});

test("set 和 unset 使用同一原子路径规则，开放模板键及跨协议键仍可往返", () => {
  for (const [set, path] of [
    [{ inputLimits: { bad: 10 } }, "/inputLimits/bad"],
    [{ promptCache: { unexpected: 4 } }, "/promptCache/unexpected"],
    [
      { inputLimits: { images: { resize: { maxWidth: 256, bad: 1 } } } },
      "/inputLimits/images/resize/bad",
    ],
  ] as const) {
    const invalid: import("../overrides.ts").Override = JSON.parse(
      JSON.stringify(set),
    );
    for (const mode of ["fill", "patch"] as const)
      assert.throws(() =>
        applyChange("", { ...row, overrides: invalid }, { set: invalid }, mode),
      );
    assert.throws(() => applyChange("", row, { unset: [path] }, "patch"));
  }
  const set = {
    compat: {
      supportsAdditionalTools: true,
      chatTemplateKwargs: { "a~/": false },
    },
    inputLimits: { images: { resize: { maxWidth: 256 } } },
    promptCache: { short: 60 },
    samplingParamsByThinkingLevel: { low: { top_p: 0.5 } },
  };
  const saved = applyChange("", row, { set });
  assert.deepEqual(saved.overrides, set);
  assert.equal(Object.hasOwn(saved.report, "warnings"), false);
  assert.deepEqual(
    applyChange(
      "",
      { ...row, overrides: saved.overrides },
      { unset: saved.report.diff.map((d) => d.path) },
      "patch",
    ).overrides,
    {},
  );
});
test("启用状态独立于 fill/patch 和参数路径", () => {
  for (const mode of ["fill", "patch"] as const) {
    const r = { ...row, overrides: { maxTokens: 10 } };
    const off = applyChange("", r, { enabled: false }, mode);
    assert.equal(off.enabled, false);
    assert.equal(off.changed, true);
    assert.deepEqual(off.overrides, r.overrides);
    assert.equal(
      applyChange("", r, { enabled: false }, mode, false).changed,
      false,
    );
    assert.equal(
      applyChange("", r, { set: { maxTokens: 12 } }, mode, false).enabled,
      false,
    );
    const on = applyChange(
      "",
      r,
      { enabled: true, set: { maxTokens: 12 } },
      mode,
      false,
    );
    assert.equal(on.enabled, true);
    assert.equal(on.overrides.maxTokens, mode === "fill" ? 10 : 12);
    assert.throws(() => applyChange("", r, { unset: ["/enabled"] }, mode));
  }
});
