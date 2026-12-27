import { answers, optionsOf, type Mode, type Question, type Row } from "./questions.ts";

export function validateRows(questions: readonly Question[], rows: readonly Row[], mode?: Mode) {
	if (rows.length !== questions.length) throw new Error("Expected one row per question.");
	questions.forEach((q, i) => {
		const row = rows[i]!;
		const options = optionsOf(q);
		const indices = row.optionNotes?.map((n) => n.index) ?? [];
		if (
			[...indices, ...row.picked].some((n) => !Number.isInteger(n) || n < 0 || n >= options.length) ||
			new Set(indices).size !== indices.length
		)
			throw new Error(`Invalid option index in row ${i}.`);
		if (mode === "submit" && indices.some((n) => !row.picked.includes(n)))
			throw new Error(`Unexpected note on unselected option in row ${i}.`);
		const text = row.text?.trim() ? row.text : undefined;
		if ((text || row.picked.length) && !answers(q, { picked: row.picked.map((n) => options[n]!.label), text }))
			throw new Error(`Invalid answer in row ${i}.`);
	});
}

export function project(mode: Mode, rows: readonly Row[]) {
	return {
		mode,
		rows: rows.map((row) => {
			const optionNotes = (row.optionNotes ?? []).filter(
				(n) => n.note.trim() && (mode === "elaborate" || row.picked.includes(n.index)),
			);
			return {
				picked: [...row.picked].sort((a, b) => a - b),
				...(row.text?.trim() ? { text: row.text } : {}),
				...(row.note?.trim() ? { note: row.note } : {}),
				...(optionNotes.length ? { optionNotes } : {}),
			};
		}),
	};
}

export const outputLimits = { maxBytes: 16 * 1024 * 1024, maxLines: 2000 };
export function resultText(questions: readonly Question[], given: { mode: Mode; rows: readonly Row[] }) {
	validateRows(questions, given.rows);
	const { mode, rows } = project(given.mode, given.rows);
	const affectedQuestionIds: number[] = [];
	const preservedAnswerIds: number[] = [];
	const results = questions.map((q, id) => {
		const row = rows[id]!;
		const answered = !!(row.picked.length || row.text);
		const clarify = mode === "elaborate" && !!(row.note || row.optionNotes?.length);
		if (clarify) affectedQuestionIds.push(id);
		else if (answered) preservedAnswerIds.push(id);
		return {
			id,
			...q,
			options: optionsOf(q),
			status: clarify ? "needs_clarification" : answered ? "answered" : "unanswered",
			...(answered ? { answer: { picked: row.picked, text: row.text } } : {}),
			note: row.note,
			optionNotes: row.optionNotes?.map((n) => ({ ...n, selected: row.picked.includes(n.index) })),
		};
	});
	return JSON.stringify({
		mode,
		questions: results,
		summary: results.map((r) => [r.id, r.status]),
		instruction:
			"Indices are zero-based. Unanswered is neither approval nor refusal." +
			(mode === "elaborate"
				? " Explain notes first, then ask structured follow-ups only for affectedQuestionIds still requiring a decision. Keep preserved answers."
				: ""),
		...(mode === "elaborate" ? { affectedQuestionIds, preservedAnswerIds } : {}),
	});
}
