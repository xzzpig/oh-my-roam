import { BACKGROUND_CONTEXT, idOf, type SessionId } from "@earendil-works/pi-roam/v1";
import { AgentKind } from "@earendil-works/pi-roam/v1/sessions";
import { Files } from "@earendil-works/pi-roam/v1/files";
import { useThing, useThings, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef, useState } from "react";
import { fragment, insertPath, suggestions } from "./path-query.ts";
import { messages } from "./messages.ts";

const locationRead = ["location"] as const;
const plain = [] as const;
function Candidates({ session, query, select }: { session: SessionId; query: string; select: (path: string) => void }) {
	const { t } = useMessages(messages);
	const agents = useThings(session, { kind: AgentKind });
	const own = agents.kind === "ready" ? agents.rows.findLast((r) => r.from === null) : undefined;
	const agent = useThing(AgentKind, session, own ? idOf(AgentKind, own) : undefined, locationRead);
	const at = agent.kind === "ready" ? agent.held.data.location : null;
	const hold = useHeld(Files, at ? { workspace: session, machine: at.machine } : undefined, plain);
	const files = hold.kind === "ready" ? hold.held.plain : undefined;
	const folder = at?.folder;
	// The session can move while the same @ fragment is still being edited.
	const [found, setFound] = useState<{ files: typeof files; folder: typeof folder; paths: string[] }>();
	useEffect(() => {
		if (!files || !folder) return;
		return suggestions(
			async () => {
				const result = await files.search({ folder, query }, BACKGROUND_CONTEXT);
				return result.files
					.filter((f) => f.kind === "file")
					.slice(0, 8)
					.map((f) => f.path);
			},
			(paths) => setFound({ files, folder, paths }),
		);
	}, [files, folder, query]);
	if (!files || found?.files !== files || found.folder !== folder || !found.paths.length) return null;
	return (
		<fieldset data-ask-candidates aria-label={t("files")}>
			{found.paths.map((path) => (
				<button key={path} type="button" onClick={() => select(path)}>
					{path}
				</button>
			))}
		</fieldset>
	);
}
export function PathField({
	label,
	session,
	value,
	update,
}: {
	label: string;
	session: SessionId | undefined;
	value: string;
	update: (text: string) => void;
}) {
	const ref = useRef<HTMLTextAreaElement>(null);
	useEffect(() => {
		const viewport = window.visualViewport;
		const reveal = () => {
			if (document.activeElement === ref.current) ref.current?.scrollIntoView({ block: "center" });
		};
		viewport?.addEventListener("resize", reveal);
		return () => viewport?.removeEventListener("resize", reveal);
	}, []);
	const [caret, setCaret] = useState<number>();
	const range = caret === undefined ? undefined : fragment(value, caret);
	const choose = (path: string) => {
		if (!range) return;
		const next = insertPath(value, range, path);
		if (next.value.length > 10000) return;
		update(next.value);
		setCaret(undefined);
		requestAnimationFrame(() => {
			ref.current?.focus();
			ref.current?.setSelectionRange(next.caret, next.caret);
			setCaret(undefined);
		});
	};
	return (
		<fieldset
			onBlur={(e) => {
				if (!e.currentTarget.contains(e.relatedTarget)) setCaret(undefined);
			}}
		>
			<label>
				{label}
				<textarea
					ref={ref}
					onFocus={(e) => e.currentTarget.scrollIntoView({ block: "center" })}
					aria-label={label}
					maxLength={10000}
					rows={1}
					value={value}
					onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
					onChange={(e) => {
						update(e.currentTarget.value);
						setCaret(e.currentTarget.selectionStart);
					}}
				/>
			</label>
			{session && range && (
				<Candidates key={`${session}:${range.query}`} session={session} query={range.query} select={choose} />
			)}
		</fieldset>
	);
}
