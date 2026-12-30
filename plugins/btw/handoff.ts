import type { Context } from "@earendil-works/pi-roam/v1";
import {
  type ConversationKey,
  inputAuthor,
  saidParts,
  INPUT_ENTRY,
} from "@earendil-works/pi-roam/v1/harness";
import type { EntryRecord, Harness } from "@earendil-works/pi-roam/v1/worker";
import { StartEntry, type Turn } from "./contract.ts";
import { requireChat } from "./settings.ts";

export function extract(entries: readonly EntryRecord[]): Turn[] {
  const turns: Turn[] = [];
  // Roam renders a foot even for truncated or interrupted tool-free answers.
  // Keep their identities for collision checks, never their content in the result.
  const incomplete = new Set<string>();
  let inherited = true;
  for (const entry of entries) {
    if (entry.kind === StartEntry.kind) {
      inherited = false;
      continue;
    }
    const message = entry.model?.[0];
    if (
      entry.kind === INPUT_ENTRY &&
      !inherited &&
      message?.role === "user" &&
      inputAuthor(entry)?.kind === "person"
    ) {
      const text =
        typeof message.content === "string"
          ? message.content
          : saidParts(message.content, entry)
              .map((p) => (p.type === "text" ? p.text : ""))
              .join("");
      if (text.trim())
        turns.push({ id: entry.id, answer: false, text, key: "", inherited });
    }
    if (
      entry.kind !== "pi.assistant" ||
      message?.role !== "assistant" ||
      message.content.some((p) => p.type === "toolCall")
    )
      continue;
    const text = message.content
      .flatMap((p) => (p.type === "text" ? [p.text] : []))
      .join("\n\n");
    if (!text.trim()) continue;
    const key = `a:${message.timestamp}`;
    if (message.stopReason !== "stop") {
      incomplete.add(`${key}:${text}`);
      continue;
    }
    turns.push({ id: entry.id, answer: true, text, key, inherited });
  }
  // An empty key cannot match a native answer, but the panel still has the entry ID.
  return turns.map((turn) =>
    turn.answer && incomplete.has(`${turn.key}:${turn.text}`)
      ? { ...turn, key: "" }
      : turn,
  );
}
export async function readTurns(
  durable: Harness,
  key: ConversationKey,
  ctx: Context,
) {
  const id = await durable.commit((tx) => requireChat(tx, key), ctx);
  const chat = await durable.conversation(id, ctx);
  if (!chat) return [];
  const entries: EntryRecord[] = [];
  let cursor: Parameters<typeof chat.entries>[2];
  do {
    const page = await chat.entries({ order: "ascending" }, 200, cursor, ctx);
    entries.push(...page.items);
    cursor = page.next;
  } while (cursor !== undefined);
  return extract(entries);
}
