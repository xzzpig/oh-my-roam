import assert from "node:assert/strict";
import test from "node:test";
import { parseCatalog, effective } from "../models.ts";
const chat = {
  id: "m",
  type: "chat",
  name: "模型",
  context_length: 9000,
  max_output_tokens: 500,
  capabilities: { reasoning: true, vision: true, tool_call: false },
  modalities: { input: [] },
  icon: "secret-icon",
  pricing: {
    currency: "USD",
    unit: "per_1m_tokens",
    input: 2,
    output: 4,
    cache_read: 1,
    cache_write: 0,
  },
};
test("聊天目录只投影有效字段，空模态回退到 vision", () => {
  const rows = parseCatalog({
    data: [chat, { id: "x" }, { id: "y", type: "embedding" }],
  });
  assert.deepEqual([...rows.keys()], ["m"]);
  const row = rows.get("m")!;
  assert.deepEqual(row.defaults, ["api"]);
  assert.deepEqual(effective(row), {
    name: "模型",
    contextWindow: 9000,
    maxTokens: 500,
    image: true,
    reasoning: true,
    input: 2,
    output: 4,
    cacheRead: 1,
    cacheWrite: 0,
    api: "openai-completions",
  });
  row.overrides = { input: ["text"], cost: { input: 0 }, maxTokens: 20 };
  assert.equal(effective(row).image, false);
  assert.equal(effective(row).input, 0);
  delete row.overrides.maxTokens;
  assert.equal(effective(row).maxTokens, 500);
});
test("缺项和未知单位标记默认来源", () => {
  const row = parseCatalog({
    data: [
      { id: "m", type: "chat", pricing: { ...chat.pricing, unit: "other" } },
    ],
  }).get("m")!;
  assert.equal(row.defaults.length, 10);
  assert.equal(row.automatic.output, 0);
  assert.equal(row.automatic.contextWindow, 128000);
  assert.equal(row.automatic.maxTokens, 16384);
});
import { definition } from "../models.ts";
for (const [api, path] of [
  ["openai-completions", "/v1"],
  ["openai-responses", "/v1"],
  ["anthropic-messages", "/anthropic"],
  ["google-generative-ai", "/v1beta"],
] as const) {
  test(api, () => {
    const row = parseCatalog({ data: [chat] }).get("m")!;
    row.overrides = { name: "别名", api };
    const model = definition("https://example.org/gateway", row);
    assert.equal(model.api, api);
    assert.equal(model.name, "别名");
    assert.equal(model.id, "m");
    assert.equal(model.baseUrl, "https://example.org/gateway" + path);
    assert.deepEqual(model.input, ["text", "image"]);
  });
}
test("选择器只收到符合宿主 ModelChoice 的原始 ID", () => {
  const id = "x".repeat(200);
  const rows = parseCatalog({
    data: [
      { type: "chat", id: id + "x" },
      { type: "chat", id },
    ],
  });
  assert.deepEqual([...rows.keys()], [id]);
});
