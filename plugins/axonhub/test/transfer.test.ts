import assert from "node:assert/strict";
import test from "node:test";
import { createLanguage } from "@earendil-works/pi-roam/v1";
import { messages, type Settings } from "../plugin.ts";
import { issueText } from "../messages.ts";
import { protocols, validate } from "../overrides.ts";
import { applyChange } from "../agent-overrides.ts";
import { parseCatalog } from "../models.ts";
import {
  advanced,
  allFields,
  backup,
  parse,
  plan,
  providers,
  restore,
  snapshot,
  selection,
} from "../transfer.ts";
const row = parseCatalog({ data: [{ id: "a", type: "chat" }] }).get("a")!;
const settings: Settings = {
  rows: [{ ...row, overrides: { compat: { supportsStore: false } } }],
  removed: [],
  disabledModels: [],
  problem: null,
  root: "https://example.org",
  snapshot: "s",
  revision: 0,
};
const model = {
  id: "a",
  name: "A",
  headers: { secret: "hidden" },
  baseUrl: "https://different.org",
  compat: { supportsStore: true },
};
const p = {
  api: "openai-responses",
  apiKey: "hidden",
  compat: { supportsStrictMode: true },
  models: [model],
  modelOverrides: { a: { maxTokens: 33 } },
};
test("来源、继承、冲突及本地过滤", () => {
  const full = { providers: { a: p, b: p } };
  assert.deepEqual(providers(full), ["a", "b"]);
  for (const input of [full, p]) {
    const result = plan(input, "a", settings);
    assert(!JSON.stringify(result).includes("hidden"));
    const item = result.items[0]!;
    assert.match(item.notes.join(" "), /Different URL/);
    assert.deepEqual(item.overrides, {
      api: p.api,
      compat: { supportsStore: false, supportsStrictMode: true },
    });
    assert.deepEqual(
      plan(input, "a", settings, allFields, true).items[0]?.overrides,
      {
        api: p.api,
        name: "A",
        maxTokens: 33,
        compat: { supportsStore: true, supportsStrictMode: true },
      },
    );
  }
  assert.deepEqual(plan(model, "", settings, ["name"]).items[0]?.overrides, {
    name: "A",
    compat: { supportsStore: false },
  });
});
test("兼容参数只报告配置差异，不推断协议适用性", () => {
  const item = plan(
    { id: "a", compat: { supportsAdditionalTools: true } },
    "",
    settings,
  ).items[0]!;
  const t = messages.in(undefined);
  assert.deepEqual(item.notes, [
    t(
      "diff",
      "compat.supportsAdditionalTools",
      t("add"),
      t("auto"),
      "true",
      "true",
    ),
  ]);
});
test("重复、非法、未匹配", () => {
  for (const input of [
    { models: [model, model] },
    { id: "b" },
    { id: "a", api: "unsupported" },
    { id: "a", compat: { apiKey: "hidden" } },
  ]) {
    const item = plan(input, "", settings).items[0]!;
    assert(item.error);
    assert(!item.overrides);
    assert(!JSON.stringify(item).includes("hidden"));
  }
});
test("备份往返与快照分离", () => {
  const s: Settings = {
    ...settings,
    rows: protocols.map((api) => ({ ...row, id: api, overrides: { api } })),
    removed: [
      {
        id: "gone",
        overrides: { cost: { input: 0 }, thinkingLevelMap: { off: null } },
      },
    ],
  };
  const file = backup(s);
  const items = restore(parse(JSON.stringify(file)), {
    ...settings,
    rows: [],
  }).items;
  assert.deepEqual(
    items.map(({ id, overrides }) => ({ id, overrides })),
    file.models,
  );
  assert.throws(() => restore({ ...file, version: 2 }, s));
  const pi = snapshot(s);
  assert.deepEqual(
    pi.providers.axonhub.models.map((m) => m.baseUrl),
    ["/v1", "/v1", "/anthropic", "/v1beta"].map((p) => s.root + p),
  );
  assert.doesNotMatch(
    JSON.stringify([file, pi]),
    /apiKey|headers|snapshot|revision|token|"provider"/,
  );
  assert(!JSON.stringify(pi).includes("gone"));
});
test("先选字段再校验，报告忽略项", () => {
  const p = {
    other: "hidden",
    providers: {
      one: {
        models: [{ id: "a", name: "New Name", maxTokens: 0 }],
        modelOverrides: { a: { baseUrl: "hidden" } },
      },
    },
  };
  const planned = plan(p, "one", settings, ["name"]);
  assert.equal(planned.items[0]?.overrides?.name, "New Name");
  assert.match(planned.notes.join(), /other/);
  assert.match(planned.items[0]!.notes.join(), /baseUrl/);
  assert(!JSON.stringify(planned).includes("hidden"));
  assert.match(
    plan(p, "one", settings, allFields).items[0]!.error!,
    /maxTokens/,
  );
});
test("模板标记合法，扩展凭据阻止传输", () => {
  for (const key of ["private_key", "authKey"]) {
    const item = plan(
      { id: "a", compat: { extra: { [key]: "DEMO" } } },
      "",
      settings,
    ).items[0]!;
    assert(!item.overrides);
    assert(!JSON.stringify(item).includes("DEMO"));
  }
  assert(
    plan(
      { id: "a", compat: { chatTemplateKwargs: { eos_token: "END" } } },
      "",
      settings,
    ).items[0]?.overrides,
  );
});
test("原子对象按完整值比较，显示来源与丢弃的旧键", () => {
  const old = {
    compat: { openRouterRouting: { max_price: { prompt: 7, completion: 3 } } },
  };
  const patch = { compat: { openRouterRouting: { max_price: { prompt: 8 } } } };
  const s = { ...settings, rows: [{ ...row, overrides: old }] };
  for (const force of [true, false]) {
    for (const r of [
      plan({ id: "a", ...patch }, "", s, advanced, force),
      restore(
        backup({ ...settings, rows: [{ ...row, overrides: patch }] }),
        s,
        force,
      ),
    ]) {
      const x = r.items[0]!;
      assert.match(x.notes.join(), /completion.*Source.*8.*Final/);
      assert.deepEqual(x.overrides, force ? patch : old);
    }
  }
});
test("模型显式协议屏蔽不受支持的默认协议", () => {
  const config = {
    api: "bedrock-converse-stream",
    models: [{ id: "a", api: "openai-responses" }],
  };
  assert.equal(
    plan(config, "", settings).items[0]?.overrides?.api,
    "openai-responses",
  );
  assert.match(
    plan({ ...config, models: [{ id: "a" }] }, "", settings).items[0]!.error!,
    /api/,
  );
});
test("模板标记往返与认证隔离", () => {
  const compat = {
    chatTemplateArgs: { assistant_token: "assistant" },
    chatTemplateKwargs: {
      add_generation_token: true,
      end_of_turn_token: "END",
    },
  };
  const result = plan({ id: "a", compat }, "", { ...settings, rows: [row] });
  assert.deepEqual(result.items[0]?.overrides, { compat });
  const file = backup({
    ...settings,
    rows: [{ ...row, overrides: { compat } }],
  });
  assert.deepEqual(
    restore(file, { ...settings, rows: [] }).items[0]?.overrides,
    { compat },
  );
  for (const key of [
    "auth_token",
    "refresh_token",
    "serviceToken",
    "authKey",
    "private_key",
  ])
    assert(
      !plan(
        { id: "a", compat: { chatTemplateArgs: { [key]: "hidden" } } },
        "",
        settings,
      ).items[0]?.overrides,
    );
});
test("语法诊断只返回行列，不回显输入", () => {
  for (const text of ['{"name":', '{"name": foo}', '{\n"name": SECRET}'])
    assert.throws(() => parse(text), {
      message: `JSON syntax error at line ${text.includes("\n") ? 2 : 1}, column ${text.includes("\n") ? 9 : text.endsWith(":") ? 9 : 10}`,
    });
});

test("切换语言只改变校验和差异文案，不改覆盖或导出", () => {
  const render = (locale: string) => {
    const t = messages.in(
      createLanguage(
        locale,
        { catalogs: new Map(), own: new Map(), locales: [] },
        () => {},
      ),
    );
    const chinese = locale === "zh-Hans";
    assert.equal(
      t("models", 1, 2),
      chinese ? "聊天模型 · 1 / 2" : "Chat models · 1 / 2",
    );
    assert.throws(
      () => parse('{\n"name": SECRET}'),
      (e) => {
        const text = issueText(e, t);
        assert.doesNotMatch(text, /SECRET/);
        return chinese
          ? /第 2 行，第 9 列/.test(text)
          : /line 2, column 9/.test(text);
      },
    );
    assert.throws(
      () => validate({ maxTokens: 0 }),
      (e) => {
        const text = issueText(e, t);
        return chinese
          ? /maxTokens.*无效/.test(text)
          : /maxTokens.*Invalid/.test(text);
      },
    );
    const result = plan(p, "", settings, advanced, false, t);
    const first = result.items[0]!;
    assert.match(
      first.notes.join(" "),
      chinese ? /未选择.*最终/ : /not selected.*Final/,
    );
    assert(!JSON.stringify(result).includes("hidden"));
    const imported = {
      ...settings,
      rows: [{ ...row, overrides: first.overrides! }],
    };
    return [backup(imported), snapshot(imported)];
  };
  assert.deepEqual(render("en"), render("zh-Hans"));
});

test("备份整表替换禁用 ID，无覆盖和已下架项也保留，Pi 快照不携带状态", () => {
  const s = {
    ...settings,
    disabledModels: ["a", "gone"],
    rows: [{ ...row, overrides: {} }],
  };
  const file = backup(s);
  assert.deepEqual(file.models, []);
  assert.deepEqual(file.disabledModels, ["a", "gone"]);
  for (const incoming of [false, true]) {
    const restored = restore(
      file,
      { ...settings, disabledModels: ["other"] },
      incoming,
    );
    assert.deepEqual(restored.disabledModels, file.disabledModels);
    assert.deepEqual(restored.notes.slice(-3), [
      "Remove from disabled list: other",
      "Disable: a",
      "Disable: gone",
    ]);
  }
  const legacy = {
    format: file.format,
    version: file.version,
    models: file.models,
  };
  assert.equal(restore(legacy, s).disabledModels, undefined);
  assert.deepEqual(
    restore({ ...file, disabledModels: [] }, s).disabledModels,
    [],
  );
  for (const invalid of [
    null,
    1,
    "a",
    [""],
    [" "],
    ["a", "a"],
    ["x".repeat(201)],
    [1],
  ])
    assert.throws(() => restore({ ...file, disabledModels: invalid }, s));
  const pi = snapshot(s);
  assert.deepEqual(
    pi.providers.axonhub.models.map((m) => m.id),
    ["a"],
  );
  assert.doesNotMatch(
    JSON.stringify(pi),
    /disabledModels|"enabled"|gone|apiKey/,
  );
  assert.equal(
    plan({ id: "a", enabled: true, maxTokens: 32 }, "current", s, allFields)
      .items.length,
    1,
  );
});
test("切换字段后错误模型保持选中并阻止整个批次，直到明确取消或修正", () => {
  const target = {
    ...settings,
    rows: [row, { ...row, id: "b" }, { ...row, id: "c" }],
  };
  const source = {
    models: [
      { id: "a", api: "openai-responses" },
      { id: "b", api: "openai-responses", maxTokens: 0 },
      { id: "c", type: "image" },
      { id: "missing" },
    ],
  };
  const preview = (fields: string[]) => plan(source, "", target, fields).items;
  assert.equal(selection(preview(advanced), []).changes?.length, 2);
  const all = preview(allFields);
  assert.deepEqual(selection(all, []), { count: 2, changes: undefined });
  assert.deepEqual(
    selection(all, ["b"]).changes?.map((c) => c.id),
    ["a"],
  );
  assert.equal(
    selection(preview(allFields.filter((k) => k !== "maxTokens")), []).changes
      ?.length,
    2,
  );
  source.models[1]!.maxTokens = 128;
  assert.equal(selection(preview(allFields), []).changes?.length, 2);
});
test("整表、导入、恢复和 Agent 统一限制非扩展字段，保留开放兼容参数", () => {
  const target = { ...settings, rows: [row] };
  const file = (overrides: unknown) => ({
    ...backup(target),
    models: [{ id: "a", overrides }],
  });
  const tier = {
    inputTokensAbove: 100,
    input: 1,
    output: 2,
    cacheRead: 0,
    cacheWrite: 0,
  };
  for (const invalid of [
    { cost: { tiers: [{ ...tier, unexpected: 1 }] } },
    { inputLimits: { maxRequestByte: 1 } },
    { inputLimits: { images: { bad: 1 } } },
    { inputLimits: { images: { resize: { bad: 1 } } } },
    { promptCache: { unexpected: 4 } },
  ]) {
    assert.throws(() => validate(invalid), /Unsupported field/);
    assert.match(
      plan({ id: "a", ...invalid }, "", target).items[0]!.error!,
      /Unsupported field/,
    );
    assert.throws(() => restore(file(invalid), target), /Unsupported field/);
    assert.throws(() =>
      applyChange("", row, { set: JSON.parse(JSON.stringify(invalid)) }),
    );
  }
  const good = {
    cost: { tiers: [tier] },
    inputLimits: { images: { resize: { maxWidth: 200 } } },
    promptCache: { short: 60 },
    compat: {
      supportsStore: false,
      customFlag: true,
      chatTemplateKwargs: {
        user_token: "user",
        assistant_token: "assistant",
        system_token: "system",
        eos_token: "END",
        template_secret: "marker",
      },
    },
  };
  validate(good);
  assert.deepEqual(
    plan({ id: "a", ...good }, "", target).items[0]!.overrides,
    good,
  );
  assert.deepEqual(restore(file(good), target).items[0]!.overrides, good);
  const saved = applyChange("", row, { set: good });
  assert.deepEqual(saved.overrides, good);
  assert.deepEqual(
    applyChange(
      "",
      { ...row, overrides: good },
      { unset: saved.report.diff.map((d) => d.path) },
      "patch",
    ).overrides,
    {},
  );
});

test("未匹配及非聊天条目即使重复也跳过，匹配的重复聊天 ID 仍报错", () => {
  const target = { ...settings, rows: [row, { ...row, id: "b" }] };
  const models = [
    { id: "a", name: "A" },
    { id: "x" },
    { id: "x" },
    { id: "b", type: "image" },
    { id: "b", type: "image" },
  ];
  const { items } = plan({ models }, "", target, allFields);
  assert.match(items[1]!.error!, /No matching model/);
  assert.match(items[2]!.error!, /Not a chat model/);
  assert.deepEqual(selection(items, []).changes, [
    { id: "a", overrides: { name: "A" } },
  ]);
  for (const mixed of [
    [{ id: "a" }, { id: "a", type: "image" }],
    [{ id: "a", type: "image" }, { id: "a" }],
  ]) {
    const result = plan({ models: mixed }, "", target, allFields);
    assert.match(result.items[0]!.error!, /Duplicate ID/);
    assert.equal(selection(result.items, []).changes, undefined);
  }
});
test("价格未知键不能随字段过滤消失，未选择价格时仍可只导入名称", () => {
  const target = { ...settings, rows: [row] };
  const overrides = { name: "A", cost: { input: 2, typo: 4 } };
  const source = { id: "a", ...overrides };
  assert.throws(() => validate(overrides), /cost\/typo/);
  assert.throws(
    () =>
      restore({ ...backup(target), models: [{ id: "a", overrides }] }, target),
    /cost\/typo/,
  );
  assert.throws(() => applyChange("", row, { set: overrides }), /cost\/typo/);
  for (const input of [source, { modelOverrides: { a: overrides } }]) {
    const { items } = plan(input, "", target, allFields);
    assert.match(items[0]!.error!, /cost\/typo/);
    assert.equal(selection(items, []).changes, undefined);
    assert.deepEqual(plan(input, "", target, ["name"]).items[0]!.overrides, {
      name: "A",
    });
  }
});
test("明确认证字段在各入口拒绝，模板字段不按后缀猜测", () => {
  const target = { ...settings, rows: [row] };
  for (const [key, value] of Object.entries({
    "API-Key": "demo",
    auth_token: "demo",
    identityToken: "demo",
    jwt_token: "demo",
    login_token: "demo",
    secretToken: "demo",
    securityToken: "demo",
    privateToken: "demo",
    personalToken: "demo",
    "CSRF-token": "demo",
    clientToken: "demo",
    passwordToken: "demo",
    Authorization: "demo",
    headers: "demo",
    base_url: "demo",
    __PROTO__: "demo",
    label: "Bearer demo",
  })) {
    const overrides = { compat: { chatTemplateKwargs: { [key]: value } } };
    assert.throws(() => validate(overrides));
    assert.ok(plan({ id: "a", ...overrides }, "", target).items[0]!.error);
    assert.throws(() =>
      restore({ ...backup(target), models: [{ id: "a", overrides }] }, target),
    );
    assert.throws(() => applyChange("", row, { set: overrides }));
  }
});
test("无在架模型时拒绝空快照，待确认覆盖能备份并参与恢复合并", () => {
  const saved = { id: "a", overrides: { maxTokens: 91 } };
  const pending = { ...settings, rows: [], pendingCatalog: [saved] };
  assert.throws(() => snapshot(pending), /Pi snapshot unavailable/);
  assert.throws(
    () => snapshot({ ...settings, rows: [], removed: [saved] }),
    /Pi snapshot unavailable/,
  );
  assert.deepEqual(backup(pending).models, [saved]);
  const restored = restore(backup(settings), pending).items[0]!;
  assert.deepEqual(restored.overrides, {
    ...saved.overrides,
    ...settings.rows[0]!.overrides,
  });
  assert(!restored.notes.includes(messages.in(undefined)("onlyRemoved")));
  const disabled = { ...settings, disabledModels: ["a"] };
  assert.deepEqual(snapshot(disabled), snapshot(settings));
});
test("开放路由扩展从 Pi 导入、恢复、Agent 修改到删除保留兄弟字段", () => {
  const target = { ...settings, rows: [row] };
  for (const key of ["openRouterRouting", "vercelGatewayRouting"]) {
    const compat = { [key]: { region: "eu", order: ["sample"] } };
    const imported = plan({ id: "a", compat }, "", target).items[0]!.overrides!;
    assert.deepEqual(imported, { compat });
    const file = backup({ ...target, rows: [{ ...row, overrides: imported }] });
    const overrides = restore(file, target).items[0]!.overrides!;
    const changed = applyChange(
      "",
      { ...row, overrides },
      { set: { compat: { [key]: { region: "us" } } } },
      "patch",
    );
    assert.deepEqual(changed.overrides, {
      compat: { [key]: { region: "us", order: ["sample"] } },
    });
    const remove = (suffix: string) =>
      applyChange(
        "",
        { ...row, overrides: changed.overrides },
        { unset: [`/compat/${key}/${suffix}`] },
        "patch",
      );
    assert.deepEqual(remove("region").overrides, {
      compat: { [key]: { order: ["sample"] } },
    });
    for (const path of [
      "region/child",
      "order/0",
      "apiKey",
      "max_price/prompt",
    ])
      assert.throws(() => remove(path));
    assert.throws(() =>
      applyChange(
        "",
        row,
        { set: { compat: { [key]: { apiKey: "demo" } } } },
        "patch",
      ),
    );
  }
});

test("Pi 导入明确跳过 imageOutput，不阻断同批模型或放宽其他配置入口", () => {
  const target = { ...settings, rows: [row, { ...row, id: "b" }] };
  const rates = { input: 2, output: 4, cacheRead: 1, cacheWrite: 0 };
  const cost = { ...rates, imageOutput: 4 };
  const api = "openai-responses";
  for (const locale of ["en", "zh-Hans"]) {
    const t = messages.in(
      createLanguage(
        locale,
        { catalogs: new Map(), own: new Map(), locales: [] },
        () => {},
      ),
    );
    for (const fields of [
      advanced,
      allFields,
      ["api"],
      ["api", "cost.input"],
    ]) {
      const { items } = plan(
        {
          models: [
            { id: "a", api, cost },
            { id: "b", api },
          ],
        },
        "",
        target,
        fields,
        false,
        t,
      );
      assert.ok(
        items[0]!.notes.includes(
          t("skipUnsupported", "models.cost.imageOutput"),
        ),
      );
      const expected =
        fields === allFields
          ? rates
          : fields.includes("cost.input")
            ? { input: 2 }
            : undefined;
      assert.deepEqual(selection(items, []).changes, [
        { id: "a", overrides: { api, ...(expected && { cost: expected }) } },
        { id: "b", overrides: { api } },
      ]);
    }
  }
  const patch = plan({ modelOverrides: { a: { cost } } }, "", target, allFields)
    .items[0]!;
  assert.deepEqual(patch.overrides, { cost: rates });
  assert.ok(
    patch.notes.includes(
      messages.in(undefined)(
        "skipUnsupported",
        "modelOverrides.cost.imageOutput",
      ),
    ),
  );
  const bad = plan({ id: "a", api, cost: { ...cost, typo: 1 } }, "", target);
  assert.match(bad.items[0]!.error!, /cost\/typo/);
  assert.equal(selection(bad.items, []).changes, undefined);
  assert.throws(() => validate({ cost }), /imageOutput/);
  assert.throws(
    () =>
      restore(
        { ...backup(target), models: [{ id: "a", overrides: { cost } }] },
        target,
      ),
    /imageOutput/,
  );
  assert.throws(() => applyChange("", row, { set: { cost } }), /imageOutput/);
});
