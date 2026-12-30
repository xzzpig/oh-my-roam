import { test } from "node:test";
import assert from "node:assert/strict";
import { draftKey, remembered, resumeTarget } from "../history.ts";
import type { SideChat } from "../contract.ts";
test("newest fallback skips removed topics and other sources, drafts include session, source and mode", () => {
  const chats = [
    { conversation: "4", from: "2" },
    { conversation: "3", from: "1" },
    { conversation: "2", from: "1" },
  ] as SideChat[];
  assert.equal(remembered(chats, "1", "2"), "2");
  assert.equal(remembered(chats.slice(0, 2), "1", "2"), "3");
  assert.equal(remembered(chats, "1", "4"), "3");
  assert.equal(remembered([], "1", "4"), undefined);
  assert.equal(
    new Set([
      draftKey("s", "1", false),
      draftKey("s", "1", true),
      draftKey("s", "2", false),
      draftKey("other", "1", false),
    ]).size,
    4,
  );
});

test("wait for a source's list before deciding between resume and a new topic", () => {
  const chats = [
    { conversation: "4", from: "1" },
    { conversation: "2", from: "1" },
  ] as SideChat[];
  assert.equal(resumeTarget(undefined, "1", "2"), undefined);
  assert.equal(resumeTarget(chats, "1", "2"), "2");
  assert.equal(resumeTarget(chats, "1", "deleted"), "4");
  assert.equal(resumeTarget(chats, "3", "2"), "new");
  assert.equal(resumeTarget([], "1", null), "new");
});
