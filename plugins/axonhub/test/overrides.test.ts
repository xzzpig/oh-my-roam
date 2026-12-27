import test from "node:test";
import assert from "node:assert/strict";
import { levels, protocols, validate, type Override } from "../overrides.ts";
test("协议恢复保留合法兼容键和七档禁用", () => {
  for (const api of protocols) {
    const x: Override = {
      api,
      compat: { supportsAdditionalTools: true },
      thinkingLevelMap: Object.fromEntries(levels.map((k) => [k, null])),
    };
    validate(x);
    delete x.api;
    validate(x);
    assert.equal(x.compat?.supportsAdditionalTools, true);
  }
});
test("覆盖限制与字段路径", () => {
  for (const [x, k] of [
    [{ api: "bad" }, "api"],
    [{ compat: { extra: { api_key: "x" } } }, "api_key"],
    [{ compat: { extra: { serviceToken: "hidden" } } }, "serviceToken"],
    [{ thinkingLevelMap: { unknown: "high" } }, "unknown"],
    [{ headers: {} }, "headers"],
    [{ samplingParams: { model: 1 } }, "model"],
    [{ samplingParamsByThinkingLevel: { high: { tools: 1 } } }, "tools"],
    [
      { inputLimits: { images: { resize: { jpegQuality: 101 } } } },
      "jpegQuality",
    ],
    [{ cost: { input: -1 } }, "input"],
  ] as const)
    assert.throws(() => validate(x), new RegExp(k));
});
