import assert from "node:assert/strict";
import { test } from "node:test";
import {
  GenerationTask,
  LiveDoc,
  ResetEntry,
  type Tx,
  type ConversationId,
} from "@earendil-works/pi-roam/v1/worker";
import { eligibleTask } from "../eligibility.ts";

const conversationId = 1 as ConversationId;
const kind = GenerationTask.definition.name;
function check(
  reason: string,
  options: {
    stop?: { kind: string; id: number };
    busy?: boolean;
    missing?: boolean;
    latest?: number;
    reset?: number | null;
    gap?: boolean;
    detail?: string;
  } = {},
) {
  const failure = {
    reason,
    taskId: 9,
    inputs: [7],
    first: options.missing ? undefined : 1,
    detail: options.detail,
  };
  const tx = {
    doc: async (doc: unknown) =>
      doc === LiveDoc
        ? {
            run: options.busy ? {} : undefined,
            runFailure: reason ? failure : undefined,
          }
        : { run: options.stop },
    scanTasks: async () => ({
      items: [{ id: options.latest ?? 9, state: { status: "terminal" } }],
    }),
    task: async () => ({ conversationId, kind }),
    scanEntries: async (_query: unknown, limit: number, cursor: unknown) =>
      cursor
        ? {
            items: [
              ...(options.reset === undefined
                ? []
                : [
                    {
                      id: 2,
                      kind: ResetEntry.kind,
                      byTaskId: options.reset ?? undefined,
                    },
                  ]),
              ...(options.gap ? [] : [{ id: 1 }]),
            ],
          }
        : {
            items: Array.from({ length: limit }, (_, i) => ({
              id: limit + 2 - i,
            })),
            next: { more: true },
          },
  } as unknown as Tx;
  return eligibleTask(tx, conversationId);
}
test("final model errors including required compaction failure", async () => {
  assert.equal(await check("model_error"), 9);
  assert.equal(
    await check("model_error", { detail: "compaction restart_limit" }),
    9,
  );
});
test("only matching Roam stops", async () => {
  for (const stop of [
    { kind: "submission", id: 7 },
    { kind: "task", id: 9 },
  ]) {
    assert.equal(await check("aborted", { stop }), 9);
    assert.equal(
      await check("aborted", { stop: { ...stop, id: 8 } }),
      undefined,
    );
  }
  assert.equal(await check("aborted"), undefined);
});
test("in progress (including retry), superseded, missing evidence and non-target failures", async () => {
  for (const options of [
    { busy: true },
    { latest: 10 },
    { missing: true },
    { gap: true },
  ])
    assert.equal(await check("model_error", options), undefined);
  for (const reason of [
    "",
    "reset",
    "no_model",
    "faulted",
    "orphaned",
    "interrupted",
    "turn_limit",
    "restart_limit",
    "nothing_to_answer",
  ])
    assert.equal(await check(reason), undefined);
});
test("scan past first page for idle reset or earlier handoff", async () => {
  for (const reset of [null, 9, 10])
    assert.equal(await check("model_error", { reset }), undefined);
  assert.equal(await check("model_error", { reset: 5 }), 9);
});
