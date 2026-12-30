// The composers on the page by a key, to quote into one from another pane. A quote for a composer that isn't there (on a
// phone one view shows at a time) waits until it comes.

import type { SessionId } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { ComposerHandle, Quote } from "@earendil-works/pi-roam/v1/web/transcript";

const shown = new Map<string, ComposerHandle>();
const switches = new Map<string, () => void>();
export function switchForQuote(key: string, reset: () => void) {
	switches.set(key, reset);
	if (waiting.has(key)) reset();
	return () => {
		switches.delete(key);
	};
}
const waiting = new Map<string, Quote[]>();

/** The key of a conversation's own composer: its draft's, as the transcript plugin documents it (`ComposerProps`). */
export function chatComposer(session: SessionId, conversation: ConversationKey): string {
	return `${session}/${conversation}`;
}

/** The key of the start page's composer in the session area `area`. */
export function startComposer(area: string): string {
	return `start:${area}`;
}

export function composerShown(key: string, handle: ComposerHandle): () => void {
	shown.set(key, handle);
	for (const quote of waiting.get(key) ?? []) handle.quote(quote);
	waiting.delete(key);
	return () => {
		if (shown.get(key) === handle) shown.delete(key);
	};
}

export function quoteInto(key: string, quote: Quote): void {
	const handle = shown.get(key);
	if (handle !== undefined) handle.quote(quote);
	else {
		waiting.set(key, [...(waiting.get(key) ?? []), quote]);
		switches.get(key)?.();
	}
}

// A registration is a mount, not just an editor reference. A remount never inherits a pending write.
type Editor = { getValue(): readonly unknown[]; insert(text: string, options: { at: "end" }): boolean };
const editors = new Map<string, Set<{ editor: Editor }>>();
export function registerEditor(source: string, editor: Editor) {
	const set = editors.get(source) ?? new Set<{ editor: Editor }>();
	const item = { editor };
	set.add(item);
	editors.set(source, set);
	return () => {
		set.delete(item);
		if (!set.size) editors.delete(source);
	};
}
function unique(source: string) {
	const set = editors.get(source);
	return set?.size === 1 ? [...set][0] : undefined;
}
function normalized(parts: readonly unknown[]) {
	const out: unknown[] = [];
	for (const part of parts) {
		if (typeof part === "string" && typeof out.at(-1) === "string") out[out.length - 1] = String(out.at(-1)) + part;
		else if (part !== "") out.push(part);
	}
	return out;
}
export function capture(source: string) {
	const item = unique(source);
	let used = false;
	return (text: string) => {
		if (used || !text || !item || unique(source) !== item) return false;
		used = true;
		try {
			const before = [...item.editor.getValue()];
			const value = (before.length ? "\n\n" : "") + text;
			const expected = normalized([...before, value]);
			if (!item.editor.insert(value, { at: "end" })) return false;
			const actual = normalized(item.editor.getValue());
			return expected.length === actual.length && expected.every((part, i) => part === actual[i]);
		} catch {
			return false;
		}
	};
}
