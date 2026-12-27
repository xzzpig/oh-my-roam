import assert from "node:assert/strict";
import { it } from "node:test";
import { createLanguage } from "@earendil-works/pi-roam/v1";
import { en, zh, messages } from "../messages.ts";
import { initial, sendDraft, edit, visit, annotate, discard, toggle } from "../ask-state.ts";
import { project } from "../ask-result.ts";
it("keeps drafts across review, editing and failed sends", async () => {
	const empty = initial(2);
	assert.equal(discard(empty), null);
	const d = edit(empty, annotate({ picked: [], text: "draft", note: "context" }, 1, "why"));
	const review = visit(d, 2);
	const edited = edit(visit(review, 0), toggle(d.rows[0]!, { kind: "one", question: "?" }, 0));
	assert.deepEqual(edited.rows[0]?.picked, [0]);
	assert.equal(edited.rows[0]?.text, undefined);
	const submit = project("submit", edited.rows);
	await assert.rejects(
		sendDraft(edited, "submit", async (value) => {
			assert.deepEqual(value, submit);
			throw new Error("offline");
		}),
		/offline/,
	);
	assert.equal(submit.rows[0]?.optionNotes, undefined);
	assert.equal(project("elaborate", edited.rows).rows[0]?.optionNotes?.[0]?.note, "why");
	for (const row of [
		{ picked: [0] },
		{ picked: [], note: "?" },
		{ picked: [], text: "draft" },
		annotate({ picked: [] }, 0, "n"),
	]) {
		const dirty = edit(empty, row);
		const pending = discard(dirty);
		assert.ok(pending);
		assert.equal(discard(pending), null);
		assert.deepEqual(visit(pending, 0), dirty);
	}
});
it("provides both catalogs, parameters and English fallback", () => {
	assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort());
	const t = (locale: string) =>
		messages.in(createLanguage(locale, { own: new Map(), catalogs: new Map(), locales: [] }, () => {}));

	assert.equal(t("zh-Hans")("optionNote", 2), "选项 2 备注");
	assert.equal(t("zh-Hans")("step", 1, 2), "第 1 题，共 2 题");
	assert.equal(t("fr")("optionNote", 2), "Note for option 2");
	assert.equal(t("en")("review"), "Review");
});
