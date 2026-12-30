import { test } from "node:test";
import assert from "node:assert/strict";
import { INPUT_ENTRY } from "@earendil-works/pi-roam/v1/harness";
import {
  fauxAssistantMessage as reply,
  fauxText,
  fauxThinking,
  fauxToolCall,
  type EntryRecord,
} from "@earendil-works/pi-roam/v1/worker";
import { StartEntry } from "../contract.ts";
import { extract } from "../handoff.ts";
import { handoff, matching } from "../format.ts";
test("only new human text and completed assistant answers, preserving order and ambiguous times", () => {
  const assistant = (id: number, content: Parameters<typeof reply>[0]) => ({
    kind: "pi.assistant",
    id,
    model: [reply(content, { timestamp: 1 })],
  });
  const entries = [
    assistant(1, "same"),
    { kind: StartEntry.kind },
    {
      id: 3,
      kind: INPUT_ENTRY,
      data: { author: { kind: "person" }, mentions: [{ blocks: 1 }] },
      model: [
        {
          role: "user",
          content: ["sender", "hello", "expansion"].map((text) => ({
            type: "text",
            text,
          })),
        },
      ],
    },
    assistant(4, [fauxText("intermediate"), fauxToolCall("read", {})]),
    {
      kind: "pi.tool-result",
      model: [{ role: "toolResult", content: "secret" }],
    },
    assistant(6, [fauxThinking("private"), fauxText("same")]),
    assistant(7, "final"),
  ];
  const turns = extract(entries as unknown as EntryRecord[]);
  assert.equal(handoff(turns), "User: hello\n\nBTW: same\n\nBTW: final");
  assert.equal(handoff(turns, 1), "");
  assert.equal(handoff(turns, 6), "same");
  assert.equal(matching(turns, { key: "a:1", markdown: "same" }), undefined);
  assert.equal(matching(turns, { key: "a:1", markdown: "final" })?.id, 7);
});

for (const stopReason of ["length", "aborted", "error"] as const) {
  test(`an inherited ${stopReason} answer blocks only its ambiguous shortcut`, () => {
    const assistant = (
      id: number,
      text: string,
      reason: typeof stopReason | "stop",
    ) => ({
      kind: "pi.assistant",
      id,
      model: [{ ...reply(text, { timestamp: 1 }), stopReason: reason }],
    });
    const turns = extract([
      assistant(1, "same", stopReason),
      { kind: StartEntry.kind, id: 2 },
      assistant(3, "same", "stop"),
      assistant(4, "unique", "stop"),
      assistant(5, "partial", stopReason),
    ] as unknown as EntryRecord[]);
    assert.deepEqual(
      turns.map((row) => row.id),
      [3, 4],
    );
    assert.equal(matching(turns, { key: "a:1", markdown: "same" }), undefined);
    assert.equal(matching(turns, { key: "a:1", markdown: "unique" })?.id, 4);
    assert.equal(handoff(turns, 3), "same");
    assert.equal(handoff(turns), "BTW: same\n\nBTW: unique");
  });
}
