import assert from "node:assert/strict";
import { it } from "node:test";
import { checkValue } from "@earendil-works/pi-roam/v1";
import { Answers } from "../contract.ts";
import { validateRows } from "../ask-result.ts";
import type { Question } from "../questions.ts";
const one: Question = { question: "?", kind: "one", options: [{ label: "A" }, { label: "B" }] };
const many: Question = { ...one, kind: "many" };
const text: Question = { question: "why", kind: "text" };
const confirm: Question = { question: "ok?", kind: "confirm" };
it("accepts empty and note-only rows but no malformed choices", () => {
	const rows = [{ picked: [] }, { picked: [1, 0], text: "other" }, { picked: [0] }, { picked: [], note: "why" }];
	for (const mode of ["submit", "elaborate"]) assert.equal(checkValue(Answers, { mode, rows }), undefined);
	assert.notEqual(checkValue(Answers, { mode: "other", rows }), undefined);
	assert.notEqual(checkValue(Answers, { mode: "submit", rows: [{ picked: [], note: "a".repeat(10001) }] }), undefined);
	validateRows([one, many, confirm, text], rows);
	assert.throws(() => validateRows([one], []));
	for (const row of [
		{ picked: [0, 1] },
		{ picked: [0], text: "x" },
		{ picked: [-1] },
		{ picked: [2] },
		{ picked: [], optionNotes: [{ index: 2, note: "?" }] },
		{ picked: [], optionNotes: Array(2).fill({ index: 0, note: "?" }) },
	])
		assert.throws(() => validateRows([one], [row]));
	assert.throws(() => validateRows([many], [{ picked: [0, 0] }]));
	assert.throws(() => validateRows([text], [{ picked: [0] }]));
	assert.throws(() => validateRows([confirm], [{ picked: [], text: "x" }]));
});

import { outputLimits, resultText } from "../ask-result.ts";
it("separates submitted answers, noted choices and clarification scope", () => {
	const questions = [one, many, text, confirm];
	const rows = [
		{ picked: [0] },
		{
			picked: [1],
			optionNotes: [
				{ index: 0, note: "why not?" },
				{ index: 1, note: "yes" },
			],
		},
		{ picked: [], note: "why?" },
		{ picked: [] },
	];
	const submit = JSON.parse(resultText(questions, { mode: "submit", rows }));
	assert.deepEqual(submit.questions[1].optionNotes, [{ index: 1, note: "yes", selected: true }]);
	assert.equal(submit.questions[2].note, "why?");
	assert.equal(submit.questions[2].answer, undefined);
	const explain = JSON.parse(resultText(questions, { mode: "elaborate", rows }));
	assert.deepEqual(explain.summary, [
		[0, "answered"],
		[1, "needs_clarification"],
		[2, "needs_clarification"],
		[3, "unanswered"],
	]);
	assert.deepEqual(explain.affectedQuestionIds, [1, 2]);
	assert.deepEqual(explain.preservedAnswerIds, [0]);
	assert.equal(explain.questions[1].optionNotes[0].selected, false);
	assert.equal(explain.questions[3].status, "unanswered");
	for (const mode of ["submit", "elaborate"] as const) {
		const empty = JSON.parse(resultText([one], { mode, rows: [{ picked: [] }] }));
		assert.deepEqual(empty.summary, [[0, "unanswered"]]);
		assert.deepEqual(empty.affectedQuestionIds, mode === "submit" ? undefined : []);
	}
});
it("bounds worst-case escaped inputs without breaking JSON", () => {
	const words = "\u0001".repeat(10000);
	const options = Array.from({ length: 12 }, (_, i) => ({
		label: String(i).padStart(200, "a"),
		description: words.slice(0, 600),
	}));
	const questions = Array(10).fill({ ...many, question: words.slice(0, 600), detail: words.slice(0, 2000), options });
	const rows = questions.map(() => ({
		picked: options.map((_, i) => i),
		text: words,
		note: words,
		optionNotes: options.map((_, index) => ({ index, note: words })),
	}));
	for (const mode of ["submit", "elaborate"] as const) {
		const raw = resultText(questions, { mode, rows });
		assert.ok(Buffer.byteLength(raw) < outputLimits.maxBytes);
		assert.ok(!raw.includes("\n"));
		assert.equal(JSON.parse(raw).questions[9].optionNotes[11].note, words);
	}
});
