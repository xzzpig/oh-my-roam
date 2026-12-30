import type { Turn } from "./contract.ts";
export function handoff(turns: readonly Turn[], id?: number) {
  const own = turns.filter((t) => !t.inherited);
  if (id !== undefined)
    return own.find((t) => t.answer && t.id === id)?.text ?? "";
  return own.map((t) => `${t.answer ? "BTW" : "User"}: ${t.text}`).join("\n\n");
}
export function matching(
  turns: readonly Turn[],
  answer: { key: string; markdown: string },
) {
  const matches = turns.filter(
    (t) => t.answer && t.key === answer.key && t.text === answer.markdown,
  );
  return matches.length === 1 && !matches[0]!.inherited
    ? matches[0]
    : undefined;
}
