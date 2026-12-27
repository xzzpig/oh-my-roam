import { project } from "./ask-result.ts";
import { PathField } from "./path-completion.tsx";
import { Button } from "@earendil-works/elanor-react";
import type { Static } from "@earendil-works/pi-roam/v1";
import { type RequestFormProps, useMessages } from "@earendil-works/pi-roam/v1/web";
import { type KeyboardEvent, useState } from "react";
import type { Answers, Ask } from "./contract.ts";
import { messages } from "./messages.ts";
import { type Mode, optionsOf, type Question, type Row } from "./questions.ts";
import { annotate, sendDraft, discard, edit, initial, toggle, visit } from "./ask-state.ts";
import styles from "./questions.module.css";

type Props = RequestFormProps<Static<typeof Ask.input>, Static<typeof Answers>>;

export function QuestionsForm({
	request,
	session,
	input,
	status,
	mine,
	canAnswer,
	refreshing,
	pending,
	failed,
	answer,
	decline,
}: Props) {
	const { t } = useMessages(messages);
	const { questions } = input;
	const ids = questions.map((_, i) => `${request}:q${i}`);
	const [draft, setDraft] = useState(() => initial(questions.length));
	const { step, rows } = draft;
	const q = questions[step];
	const row = rows[step]!;
	const change = (r: Row) => setDraft(edit(draft, r));
	const go = (n: number) => setDraft(visit(draft, n));
	const answered = (r: Row) => !!(r.picked.length || r.text?.trim());
	const send = (mode: Mode) => {
		if (!pending && canAnswer) void sendDraft(draft, mode, answer);
	};
	const leave = () => {
		const next = discard(draft);
		if (next) setDraft(next);
		else void decline();
	};
	const labels = (q: Question) =>
		optionsOf(q).map((o, i) => (q.kind === "confirm" && !q.options?.length ? t(i ? "no" : "yes") : o.label));
	function summary(values: readonly Row[], editable: boolean) {
		return questions.map((question, i) => {
			const r = values[i]!;
			const names = labels(question);
			return (
				<div key={ids[i]} className={styles.told}>
					{editable ? (
						<button type="button" className={styles.edit} onClick={() => go(i)}>
							{i + 1}. {question.question}
						</button>
					) : (
						<strong>
							{i + 1}. {question.question}
						</strong>
					)}
					<div className={answered(r) ? styles.answer : styles.quiet}>
						{[...r.picked.map((n) => names[n]), r.text].filter((v) => v?.trim()).join(", ") || t("skipped")}
					</div>
					{r.note && (
						<div className={styles.annotation}>
							{t("questionNote")}: {r.note}
						</div>
					)}
					{r.optionNotes?.map((n) => (
						<div className={styles.annotation} key={n.index}>
							{names[n.index]}: {n.note} {editable && !r.picked.includes(n.index) && <small>{t("onlyExplain")}</small>}
						</div>
					))}
				</div>
			);
		});
	}
	// While authorization is being re-read keep the draft in memory, not the old prompt or search results.
	if (refreshing) return null;
	if (status !== "open") {
		return mine ? (
			<div className={styles.card} data-ask-result={mine.mode}>
				<strong>{t(mine.mode === "elaborate" ? "requested" : "submitted")}</strong>
				{summary(mine.rows, false)}
			</div>
		) : null;
	}
	if (!canAnswer) return null;
	function keyDown(event: KeyboardEvent<HTMLFormElement>) {
		if (!canAnswer || pending || event.nativeEvent.isComposing || event.ctrlKey || event.altKey || event.metaKey)
			return;
		const target = event.target;
		if (!(target instanceof HTMLButtonElement) || target.closest("[data-ask-candidates]")) return;
		const form = event.currentTarget;
		const choices = Array.from(form.querySelectorAll<HTMLButtonElement>("[data-ask-choice]"));
		const i = choices.indexOf(target);
		const { key } = event;
		if (key === "ArrowLeft" || key === "ArrowRight") {
			go(Math.min(questions.length, Math.max(0, step + (key === "ArrowLeft" ? -1 : 1))));
			requestAnimationFrame(() =>
				(
					form.querySelector<HTMLElement>("[data-ask-choice], [data-ask-step] textarea") ??
					form.querySelector<HTMLElement>("[aria-current]")
				)?.focus(),
			);
		} else if (q && /^[1-9]$/.test(key)) {
			const button = choices[Number(key) - 1];
			button?.focus();
			button?.click();
		} else if (q && choices.length && (key === "ArrowDown" || key === "ArrowUp")) {
			choices[(Math.max(0, i) + (i < 0 ? 0 : key === "ArrowDown" ? 1 : -1) + choices.length) % choices.length]?.focus();
		} else if (q && key.toLowerCase() === "n") {
			const editor = event.shiftKey
				? form.querySelector<HTMLDetailsElement>("[data-question-note]")
				: (target.closest("[data-option]") ?? choices[0]?.parentElement)?.querySelector("details");
			if (editor) {
				editor.open = true;
				editor.querySelector("textarea")?.focus();
			}
		} else if (q && i >= 0 && key === "Enter") {
			go(step + 1);
			requestAnimationFrame(() =>
				(
					form.querySelector<HTMLElement>("[data-ask-choice], [data-ask-step] textarea") ??
					form.querySelector<HTMLElement>("[aria-current]")
				)?.focus(),
			);
		} else return; // Space uses the focused button's native click.
		event.preventDefault();
		event.stopPropagation();
	}
	function editor(
		label: string,
		value: string | undefined,
		update: (v: string) => void,
		kind: "option" | "own" | "question",
	) {
		return (
			<details
				className={styles.editor}
				data-question-note={kind === "question" ? true : undefined}
				onToggle={(e) => {
					if (e.currentTarget.open) e.currentTarget.querySelector("textarea")?.focus();
				}}
			>
				<summary aria-label={label}>
					{kind === "own" ? (
						"＋"
					) : (
						<svg
							aria-hidden="true"
							viewBox="0 0 24 24"
							width="17"
							height="17"
							fill="none"
							stroke="currentColor"
							strokeWidth="1.7"
							strokeLinecap="round"
							strokeLinejoin="round"
						>
							<path d="M20 12v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h7M10 11l8-8a2 2 0 0 1 3 3l-8 8-4 1z" />
						</svg>
					)}
					<span>{kind === "option" ? t("note") : label}</span>
				</summary>
				<PathField session={session} label={label} value={value ?? ""} update={update} />
			</details>
		);
	}
	function preview(value?: string) {
		return value?.trim() ? <div className={styles.preview}>{value}</div> : null;
	}

	return (
		<form onKeyDown={keyDown} className={styles.card} onSubmit={(e) => e.preventDefault()}>
			<fieldset disabled={pending || !canAnswer}>
				<div className={styles.header}>
					<strong>
						{input.title || t("title")} {q && q.kind !== "text" && ` · ${t(q.kind === "many" ? "several" : "single")}`}
					</strong>
					<div className={styles.tabs}>
						{questions.map((_, i) => (
							<button
								type="button"
								key={ids[i]}
								aria-label={`${t("step", i + 1, questions.length)}, ${t(answered(rows[i]!) ? "answered" : "skipped")}`}
								aria-current={step === i ? "step" : undefined}
								onClick={() => go(i)}
							>
								{i + 1}
								{answered(rows[i]!) ? " ✓" : ""}
							</button>
						))}
						<button type="button" aria-current={!q ? "step" : undefined} onClick={() => go(questions.length)}>
							{t("review")}
						</button>
					</div>
				</div>
				{q ? (
					<section key={step} data-ask-step={step + 1}>
						<strong className={styles.question}>{q.question}</strong>
						{q.detail && <p className={styles.quiet}>{q.detail}</p>}
						{optionsOf(q).map((option, i) => {
							const note = row.optionNotes?.find((n) => n.index === i)?.note;
							return (
								<div key={option.label} data-option className={styles.option}>
									<button
										type="button"
										data-ask-choice={i}
										aria-pressed={row.picked.includes(i)}
										onClick={() => change(toggle(row, q, i))}
									>
										<span aria-hidden="true" className={q.kind === "many" ? styles.square : styles.circle}>
											{row.picked.includes(i) && q.kind === "many" ? "✓" : ""}
										</span>
										<span>
											<strong>{labels(q)[i]}</strong>{" "}
											{option.recommended && <small className={styles.badge}>{t("recommended")}</small>}
											{option.description && <span className={styles.quiet}>{option.description}</span>}
										</span>
									</button>
									{editor(t("optionNote", i + 1), note, (s) => change(annotate(row, i, s)), "option")}
									{preview(note)}
								</div>
							);
						})}
						{q.kind === "text" && (
							<PathField
								session={session}
								label={t("answer")}
								value={row.text ?? ""}
								update={(text) => change({ ...row, text })}
							/>
						)}
						<div className={styles.extras}>
							{(q.kind === "one" || q.kind === "many") && (
								<div>
									{editor(
										t("otherField"),
										row.text,
										(text) => change({ ...row, text, picked: q.kind === "one" && text.trim() ? [] : row.picked }),
										"own",
									)}
									{preview(row.text)}
								</div>
							)}
							<div>
								{editor(t("questionNote"), row.note, (note) => change({ ...row, note }), "question")}
								{preview(row.note)}
							</div>
						</div>
					</section>
				) : (
					// Review includes everything that either action can send, in delivery order.
					summary(project("elaborate", rows).rows, true)
				)}
				{failed && <div role="alert">{t("failed")}</div>}
				<div className={styles.actions}>
					{draft.confirmDiscard ? (
						<>
							<Button type="button" onClick={leave}>
								{t("discard")}
							</Button>
							<Button type="button" onClick={() => go(step)}>
								{t("keep")}
							</Button>
						</>
					) : (
						<Button type="button" hierarchy="tertiary" onClick={leave}>
							{t("inChat")}
						</Button>
					)}
					{step > 0 && (
						<Button hierarchy="secondary" type="button" onClick={() => go(step - 1)}>
							{t("back")}
						</Button>
					)}
					{q ? (
						<Button type="button" onClick={() => go(step + 1)}>
							{t("next")}
						</Button>
					) : (
						<>
							<Button hierarchy="secondary" type="button" onClick={() => send("elaborate")}>
								{t("explain")}
							</Button>
							<Button type="button" pending={pending} onClick={() => send("submit")}>
								{t("send")}
							</Button>
						</>
					)}
				</div>
			</fieldset>
		</form>
	);
}
