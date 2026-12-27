import { project } from "./ask-result.ts";
import type { Mode, Question, Row } from "./questions.ts";
export type Draft = { step: number; rows: Row[]; confirmDiscard: boolean };
export const initial = (count: number): Draft => ({
	step: 0,
	rows: Array.from({ length: count }, () => ({ picked: [] })),
	confirmDiscard: false,
});
export function edit(d: Draft, row: Row): Draft {
	return { ...d, confirmDiscard: false, rows: d.rows.map((old, i) => (i === d.step ? row : old)) };
}
export function visit(d: Draft, step: number): Draft {
	return { ...d, step, confirmDiscard: false };
}
export function toggle(row: Row, q: Question, index: number): Row {
	if (row.picked.includes(index)) return { ...row, picked: row.picked.filter((i) => i !== index) };
	return q.kind === "many" ? { ...row, picked: [...row.picked, index] } : { ...row, picked: [index], text: undefined };
}
export function annotate(row: Row, index: number, note: string): Row {
	const other = (row.optionNotes ?? []).filter((n) => n.index !== index);
	return { ...row, optionNotes: note ? [...other, { index, note }] : other };
}
export function discard(d: Draft): Draft | null {
	const dirty = d.rows.some((r) => r.picked.length || r.text || r.note || r.optionNotes?.length);
	return dirty && !d.confirmDiscard ? { ...d, confirmDiscard: true } : null;
}

// Keep the source draft intact: failed sends can be retried in either mode.
export async function sendDraft(
	draft: Draft,
	mode: Mode,
	answer: (value: ReturnType<typeof project>) => Promise<void>,
) {
	await answer(project(mode, draft.rows));
}
