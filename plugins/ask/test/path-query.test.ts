import assert from "node:assert/strict";
import { it } from "node:test";
import { fragment, insertPath, suggestions } from "../path-query.ts";
import { project } from "../ask-result.ts";
it("inserts plain paths at the caret without attachments", () => {
	const input = "see @doc now";
	const range = fragment(input, 8)!;
	assert.equal(range.query, "doc");
	assert.equal(fragment("a@b", 3), undefined);
	const { value, caret } = insertPath(input, range, "docs/a.md");
	assert.equal(caret, 14);
	assert.equal(value, "see @docs/a.md now");
	const row = { picked: [0], text: value, note: value, optionNotes: [{ index: 0, note: value }] };
	assert.deepEqual(project("submit", [row]), { mode: "submit", rows: [row] });
});
it("ignores stale searches and leaves manual text on unavailable files", async () => {
	const seen: string[][] = [];
	const stop = suggestions(
		async () => ["stale"],
		(v) => seen.push(v),
	);
	stop();
	suggestions(
		async () => {
			throw new Error("unavailable");
		},
		(v) => seen.push(v),
	);
	await Promise.resolve();
	assert.deepEqual(seen, [[]]);
});
