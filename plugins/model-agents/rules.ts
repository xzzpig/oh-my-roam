export interface Rule {
  enabled: boolean;
  pattern: string;
  priority: number;
  text: string;
}
export const defaults: Rule = {
  enabled: true,
  pattern: "*/*",
  priority: 100,
  text: "",
};
export type HeldRule = Rule & { id: string; depth: number };

// Only the most recent star needs to be extended when a literal fails.
function glob(pattern: string) {
  const tokens = Array.from(pattern, (c) => c.toLowerCase());
  return (value: string) => {
    const chars = Array.from(value, (c) => c.toLowerCase());
    let i = 0,
      j = 0,
      star = -1,
      retry = 0;
    while (j < chars.length) {
      if (tokens[i] === "*") {
        star = i++;
        retry = j;
      } else if (tokens[i] === "?" || tokens[i] === chars[j]) {
        i++;
        j++;
      } else if (star >= 0) {
        i = star + 1;
        j = ++retry;
      } else return false;
    }
    while (tokens[i] === "*") i++;
    return i === tokens.length;
  };
}
export function compile(pattern: string) {
  const slash = pattern.indexOf("/");
  if (slash < 1 || slash === pattern.length - 1) return undefined;
  const connection = glob(pattern.slice(0, slash)),
    model = glob(pattern.slice(slash + 1));
  return (name: string, id: string) => connection(name) && model(id);
}

// Scope this cache to one held list; never cache model identity or rule text.
export function renderer() {
  const cache = new Map<
    string,
    { pattern: string; matches: ReturnType<typeof compile> }
  >();
  return (rules: readonly HeldRule[], name: string, model: string) => {
    const unique = new Map(rules.map((rule) => [rule.id, rule]));
    for (const id of cache.keys()) if (!unique.has(id)) cache.delete(id);
    const matched = Array.from(unique.values()).filter(
      ({ id, pattern, enabled, text }) => {
        let entry = cache.get(id);
        if (entry?.pattern !== pattern) {
          entry = { pattern, matches: compile(pattern) };
          cache.set(id, entry);
        }
        return enabled && text.trim() !== "" && entry.matches?.(name, model);
      },
    );
    matched.sort(
      (a, b) =>
        b.depth - a.depth ||
        a.priority - b.priority ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
    return matched.length
      ? ["# Model instructions", ...matched.map((rule) => rule.text)].join(
          "\n\n",
        )
      : undefined;
  };
}

export type Form = Omit<Rule, "priority"> & { priority: string };

// Drop reverted edits immediately: they must follow later updates from other editors.
export function editPatch(
  current: Rule,
  patch: Partial<Form>,
  change: Partial<Form>,
) {
  const next = { ...patch, ...change };
  for (const key of ["enabled", "text", "pattern"] as const) {
    if (next[key] === current[key]) delete next[key];
  }
  if (next.priority?.trim() && Number(next.priority) === current.priority)
    delete next.priority;
  return next;
}
