import { isDeepStrictEqual } from "node:util";
import { definition, mergedBranch, sparse } from "./compose.ts";
import {
  record,
  validate,
  checkOverridePath,
  type Override,
} from "./overrides.ts";
import type { JsonValue } from "@earendil-works/pi-roam/v1";
import type { Row } from "./models.ts";

type Change = { enabled?: boolean; set?: Override; unset?: string[] };
function leaves(
  value: unknown,
  parts: string[],
  add: (parts: string[], value: unknown) => void,
) {
  if (record(value) && mergedBranch(parts.join("."))) {
    for (const [key, item] of Object.entries(value))
      leaves(item, [...parts, key], add);
  } else add(parts, value);
}
function at(value: unknown, parts: string[]) {
  for (const key of parts)
    value = record(value) && Object.hasOwn(value, key) ? value[key] : undefined;
  return value;
}
function present(value: unknown): JsonValue {
  return value === undefined ? {} : { value: value as JsonValue };
}
export function applyChange(
  root: string,
  row: Row,
  change: Change,
  mode: "fill" | "patch" = "fill",
  enabled = true,
) {
  const set = change.set === undefined ? {} : change.set;
  validate(set);
  const before = definition(root, row);
  const next: Record<string, unknown> = sparse(row.overrides);
  const entries = new Map<string, { parts: string[]; reason: string }>();
  function edit(parts: string[], value?: unknown) {
    checkOverridePath(parts);
    if (
      mergedBranch(parts.join(".")) ||
      parts.some((_, i) => !mergedBranch(parts.slice(0, i).join(".")))
    )
      throw Error("Expected an atomic field");
    const path = parts
      .map((k) => "/" + k.replaceAll("~", "~0").replaceAll("/", "~1"))
      .join("");
    if (entries.has(path) || parts.some((k) => !k))
      throw Error("Conflicting paths");
    const old = at(row.overrides, parts);
    const field =
      parts[0] === "input"
        ? "image"
        : parts[0] === "cost"
          ? parts[1]
          : parts[0];
    const remote =
      field &&
      Object.hasOwn(row.automatic, field) &&
      !row.defaults.includes(field);
    const reason =
      mode === "fill" && old !== undefined
        ? "Already overridden"
        : mode === "fill" && remote
          ? "Remote value present"
          : isDeepStrictEqual(old, value)
            ? value === undefined
              ? "No override to remove"
              : "Unchanged"
            : "";
    entries.set(path, { parts, reason });
    if (reason) return;
    let target = next;
    for (const key of parts.slice(0, -1)) {
      if (!Object.hasOwn(target, key)) target[key] = {};
      const child = target[key];
      if (!record(child)) throw Error("Conflicting paths");
      target = child;
    }
    const last = parts.at(-1)!;
    if (value === undefined) delete target[last];
    else target[last] = value;
  }
  leaves(set, [], edit);
  for (const path of change.unset ?? []) {
    if (mode !== "patch" || !path.startsWith("/") || /~(?![01])/.test(path))
      throw Error("Invalid removal");
    const parts = path
      .slice(1)
      .split("/")
      .map((k) => k.replaceAll("~1", "/").replaceAll("~0", "~"));
    edit(parts);
  }
  if (!entries.size && change.enabled === undefined)
    throw Error("Empty change");
  validate(next);
  const overrides = sparse(next);
  const after = definition(root, { ...row, overrides });
  const diff = Array.from(entries, ([path, { parts, reason }]) => ({
    path,
    reason,
    old: present(at(row.overrides, parts)),
    target: present(at(overrides, parts)),
    before: present(at(before, parts)),
    after: present(at(after, parts)),
  }));
  const target = change.enabled ?? enabled;
  if (change.enabled !== undefined)
    diff.push({
      path: "/enabled",
      old: present(enabled),
      target: present(target),
      before: present(enabled),
      after: present(target),
      reason: enabled === target ? "Unchanged" : "",
    });
  return {
    enabled: target,
    overrides,
    changed: diff.some((d) => !d.reason),
    report: { model: row.id, diff },
  };
}
