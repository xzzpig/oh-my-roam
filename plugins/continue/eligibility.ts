import {
  type ConversationId,
  type Cursor,
  GenerationTask,
  LiveDoc,
  ResetEntry,
  type Tx,
} from "@earendil-works/pi-roam/v1/worker";
import { StopsDoc } from "@earendil-works/pi-roam/v1/worker/sessions";

// Shared by observation and admission. Never carry a decision across transactions.
export async function eligibleTask(tx: Tx, conversationId: ConversationId) {
  const { run, runFailure: failure } = await tx.doc(LiveDoc, conversationId);
  if (run || !failure || failure.first === undefined) return;
  if (failure.reason === "aborted") {
    const { run: stop } = await tx.doc(StopsDoc, conversationId);
    if (
      !stop ||
      stop.id !==
        (stop.kind === "submission" ? failure.inputs[0] : failure.taskId)
    )
      return;
  } else if (failure.reason !== "model_error") return;

  // A successor started in the same commit may leave the prior failure behind.
  const kind = GenerationTask.definition.name;
  const [latest] = (
    await tx.scanTasks({ conversationId, kind, order: "descending" }, 1)
  ).items;
  if (latest?.id !== failure.taskId || latest.state.status !== "terminal")
    return;

  // An idle reset writes an entry without necessarily touching LiveDoc.
  const query = {
    conversationId,
    minEntryId: failure.first,
    order: "descending",
  } as const;
  let cursor: Cursor | undefined;
  do {
    const page = await tx.scanEntries(query, 64, cursor);
    for (const entry of page.items) {
      if (entry.id === failure.first) return failure.taskId;
      if (entry.kind !== ResetEntry.kind) continue;
      // Only a handoff from an earlier generation can precede this failure.
      if (entry.byTaskId === undefined || entry.byTaskId >= failure.taskId)
        return;
      const origin = await tx.task(entry.byTaskId);
      if (origin?.conversationId !== conversationId || origin.kind !== kind)
        return;
    }
    cursor = page.next;
  } while (cursor);
}
