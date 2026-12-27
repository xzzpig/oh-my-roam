import { ConfigIssue, issueText, type Translate } from "./messages.ts";
import { validDisabledModels } from "./models.ts";
import { messages } from "./plugin.ts";
import { definition, merge, mergedBranch, sparse } from "./compose.ts";
import {
  syntaxIssue,
  fieldNames,
  record,
  validate,
  rates,
  type Override,
} from "./overrides.ts";
import type { Settings } from "./plugin.ts";
export const advanced = [
  "api",
  "thinkingLevelMap",
  "compat",
  "inputLimits",
  "cost.tiers",
  "promptCache",
  "samplingParams",
  "samplingParamsByThinkingLevel",
];
export const allFields = [
  ...advanced,
  "name",
  "reasoning",
  "input",
  "contextWindow",
  "maxTokens",
  ...rates.map((k) => "cost." + k),
];
export type Source = Record<string, unknown>;
export function parse(text: string): Source {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    if (error instanceof SyntaxError) throw syntaxIssue(text, error);
    throw error;
  }
  if (!record(value)) throw new ConfigIssue("jsonObject");
  return value;
}
export function providers(source: Source) {
  if (!("providers" in source)) return ["current"];
  if (!record(source.providers) || !Object.keys(source.providers).length)
    throw new ConfigIssue("badProviders");
  return Object.keys(source.providers);
}
export interface PlanRow {
  id: string;
  notes: string[];
  error?: string;
  skipped?: boolean;
  overrides?: Override;
  before: Override;
}
export function selection(items: PlanRow[], excluded: string[]) {
  const selected = items.filter(
    (item) => !item.skipped && !excluded.includes(item.id),
  );
  const changes = [];
  for (const { id, overrides } of selected) {
    if (!overrides) return { count: selected.length, changes: undefined };
    changes.push({ id, overrides });
  }
  return { count: selected.length, changes };
}
function project(
  source: Source,
  notes: string[],
  prefix: string,
  fields: string[],
  t: Translate,
) {
  const chosen: Source = {};
  for (const [key, value] of Object.entries(source)) {
    if (prefix === "models" && ["id", "baseUrl", "type"].includes(key))
      continue;
    if (
      !fieldNames.includes(key) ||
      (prefix === "modelOverrides" && ["api", "baseUrl"].includes(key))
    ) {
      notes.push(t("skipUnsupported", `${prefix}.${key}`));
      continue;
    }
    if (key === "cost" && record(value)) {
      const cost: Source = {};
      const selectingCost = fields.some((f) => f.startsWith("cost."));
      for (const [rate, amount] of Object.entries(value)) {
        const field = "cost." + rate;
        if (rate === "imageOutput") {
          notes.push(t("skipUnsupported", `${prefix}.${field}`));
          continue;
        }
        // 未知费率没有独立复选框。选中价格时交给共享校验，不能静默剔除。
        if (
          fields.includes(field) ||
          (selectingCost && !allFields.includes(field))
        )
          cost[rate] = amount;
        else notes.push(t("notIncluded", `${prefix}.${field}`));
      }
      if (Object.keys(cost).length) chosen.cost = cost;
    } else if (
      fields.includes(key) ||
      (key === "cost" && fields.some((f) => f.startsWith("cost.")))
    )
      chosen[key] = value;
    else notes.push(t("unselected", `${prefix}.${key}`));
  }
  validate(chosen);
  return sparse(chosen);
}
export function plan(
  source: Source,
  provider: string,
  settings: Settings,
  fields = advanced,
  incoming = false,
  t = messages.in(undefined),
) {
  const p = record(source.providers) ? source.providers[provider] : source;
  if (!record(p)) throw new ConfigIssue("chooseProvider");
  const single = Object.hasOwn(p, "id");
  const list = single ? [p] : (p.models ?? []);
  const patches = p.modelOverrides ?? {};
  if (
    !Array.isArray(list) ||
    !record(patches) ||
    (!list.length && !Object.keys(patches).length)
  )
    throw new ConfigIssue("noModels");
  const models = new Map<string, Source>(),
    duplicate = new Set<string>();
  for (const m of list) {
    if (!record(m) || typeof m.id !== "string" || !m.id.trim())
      throw new ConfigIssue("missingId");
    if (models.has(m.id)) duplicate.add(m.id);
    // 混合类型的重复 ID 不因最后一条恰为非聊天模型而绕过重复检查。
    if (!models.has(m.id) || m.type === undefined || m.type === "chat")
      models.set(m.id, m);
  }
  const rows = new Map(settings.rows.map((r) => [r.id, r]));
  const global = single ? {} : p;
  const notes = Object.keys(global)
    .filter(
      (k) =>
        ![
          "models",
          "modelOverrides",
          "api",
          "compat",
          "baseUrl",
          "name",
        ].includes(k),
    )
    .map((k) => t("skip", `provider.${k}`));
  if (record(source.providers))
    for (const k of Object.keys(source))
      if (k !== "providers") notes.push(t("skipUnsupported", `$.${k}`));
  const items = Array.from(
    new Set([...models.keys(), ...Object.keys(patches)]),
    (id): PlanRow => {
      const row = rows.get(id);
      const before = row?.overrides ?? {};
      const item: PlanRow = { id, notes: [], before };
      try {
        if (!row) throw new ConfigIssue("unmatched");
        const m = models.get(id);
        if (m && m.type !== undefined && m.type !== "chat")
          throw new ConfigIssue("notChat");
        if (duplicate.has(id)) throw new ConfigIssue("duplicate");
        const patch = Object.hasOwn(patches, id) ? patches[id] : {};
        if (!record(patch)) throw new ConfigIssue("badPatch");
        if (!m) item.notes.push(t("onlyPatch"));
        const defaults = project(
          Object.fromEntries(
            Object.entries(global).filter(
              ([k]) =>
                k === "compat" || (k === "api" && m && m.api === undefined),
            ),
          ),
          item.notes,
          "provider",
          fields,
          t,
        );
        const extra = project(patch, item.notes, "modelOverrides", fields, t);
        const chosen = merge(
          merge(defaults, project(m ?? {}, item.notes, "models", fields, t)),
          extra,
        );
        const overrides = incoming
          ? merge(before, chosen)
          : merge(chosen, before);
        validate(overrides);
        const address = m?.baseUrl ?? global.baseUrl;
        const effective = definition(settings.root, { ...row, overrides });
        if (
          typeof address === "string" &&
          address.replace(/\/+$/, "") !== effective.baseUrl
        )
          item.notes.push(t("addressDiff"));
        if (!Object.keys(chosen).length) throw new ConfigIssue("noFields");
        item.notes.push(...differences(before, chosen, overrides, t));
        item.overrides = overrides;
      } catch (e) {
        item.skipped =
          e instanceof ConfigIssue &&
          ["unmatched", "notChat", "noFields"].includes(e.key);
        item.error = issueText(e, t);
      }
      return item;
    },
  );
  return { items, notes };
}
function differences(
  before: Source,
  patch: Source,
  after: Source,
  t: Translate,
  prefix = "",
): string[] {
  return Object.entries(patch).flatMap(([key, value]) => {
    const path = prefix + key;
    const a = before[key],
      b = after[key];
    if (mergedBranch(path) && record(value) && record(b))
      return differences(record(a) ? a : {}, value, b, t, path + ".");
    const old = JSON.stringify(a),
      next = JSON.stringify(b);
    return [
      t(
        "diff",
        path,
        old === undefined
          ? t("add")
          : old === next
            ? t("retain")
            : t("replace"),
        old ?? t("auto"),
        JSON.stringify(value),
        next,
      ),
    ];
  });
}
const format = "xzzpig.axonhub.overrides";
export function backup(settings: Settings) {
  return {
    format,
    version: 1,
    disabledModels: settings.disabledModels,
    models: [...settings.rows, ...(settings.pendingCatalog ?? settings.removed)]
      .map(({ id, overrides }) => ({ id, overrides: sparse(overrides) }))
      .filter((c) => Object.keys(c.overrides).length),
  };
}
export function snapshot(settings: Settings) {
  if (!settings.rows.length) throw new ConfigIssue("emptySnapshot");
  const models = settings.rows.map((row) => {
    const { provider: _, ...rest } = definition(settings.root, row);
    return rest;
  });
  return {
    providers: {
      axonhub: {
        api: "openai-completions",
        baseUrl: settings.root + "/v1",
        models,
      },
    },
  };
}
export function restore(
  source: Source,
  settings: Settings,
  incoming = false,
  t = messages.in(undefined),
) {
  if (
    source.format !== format ||
    source.version !== 1 ||
    !Array.isArray(source.models)
  )
    throw new ConfigIssue("backupVersion");
  const seen = new Set<string>();
  const originals = new Map(
    [...settings.rows, ...(settings.pendingCatalog ?? settings.removed)].map(
      (r) => [r.id, r.overrides],
    ),
  );
  const active = new Set(settings.rows.map((r) => r.id));
  const items = source.models.map((entry): PlanRow => {
    if (
      !record(entry) ||
      typeof entry.id !== "string" ||
      !entry.id.trim() ||
      seen.has(entry.id)
    )
      throw new ConfigIssue("backupId");
    const { id, overrides: raw } = entry;
    seen.add(id);
    validate(raw);
    const patch = sparse(raw);
    const before = originals.get(id) ?? {};
    const overrides = incoming ? merge(before, patch) : merge(patch, before);
    validate(overrides);
    return {
      id,
      before,
      overrides,
      notes: [
        ...(active.has(id) || settings.pendingCatalog
          ? []
          : [t("onlyRemoved")]),
        ...differences(before, patch, overrides, t),
      ],
    };
  });
  const notes = [t("backupNote")];
  if (!Object.hasOwn(source, "disabledModels")) return { items, notes };
  const ids = source.disabledModels;
  if (!validDisabledModels(ids)) throw new ConfigIssue("backupId");
  const before = new Set(settings.disabledModels),
    after = new Set(ids);
  notes.push(t("replaceDisabled"));
  for (const id of before)
    if (!after.has(id)) notes.push(t("removeDisabled", id));
  for (const id of after) if (!before.has(id)) notes.push(t("addDisabled", id));
  return { items, notes, disabledModels: ids };
}
