// What the page and the session's worker share. A side chat is a Durable conversation of the session that no task owns
// (a branch, not a subagent): it is in no registry of the agents, so nothing reports it, lists it or wakes for it.

import {
	arr,
	bool,
	int,
	opt,
	EpochMs,
	method,
	obj,
	Session,
	SessionId,
	type Static,
	str,
	whileFollowed,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey, ModelChoice, ThinkingLevel } from "@earendil-works/pi-roam/v1/harness";
import { SendPart } from "@earendil-works/pi-roam/v1/sessions";
import { sideChatPlugin } from "./plugin.ts";

export const Turn = obj({ id: int(), answer: bool(), text: str(), key: str(), inherited: bool() });
export type Turn = Static<typeof Turn>;
export const Configuration = obj({
	current: opt(ModelChoice),
	available: arr(obj({ provider: str(), model: str(), levels: arr(ThinkingLevel) })),
});
export type Configuration = Static<typeof Configuration>;

export const TITLE_MAX = 80;

/** One side chat: `from`, the conversation it was asked beside, which "Add to chat" writes to. */
export const SideChat = obj({
	conversation: ConversationKey,
	from: ConversationKey,
	independent: opt(bool()),
	title: str({ max: TITLE_MAX + 1 }),
	at: EpochMs,
});
export type SideChat = Static<typeof SideChat>;

/**
 * A session's side chats, newest first, on its worker. Read and Send are the session's agent's own ticks: whoever may
 * read the main conversation reads them, whoever may write to it opens and deletes them.
 */
export const SideChats = sideChatPlugin.remote("chats", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: { chats: whileFollowed(arr(SideChat)) },
	methods: {
		summary: method(obj({ conversation: ConversationKey }), str()),
		turns: method(obj({ conversation: ConversationKey }), arr(Turn)),
		preview: method(obj({ from: ConversationKey }), Configuration),
		settings: method(obj({ conversation: ConversationKey, choice: opt(ModelChoice) }), Configuration),
		/** Starts a side chat from what `from` holds now and asks `parts` in it. */
		open: method(
			obj({
				from: ConversationKey,
				choice: opt(ModelChoice),
				independent: opt(bool()),
				parts: arr(SendPart, { min: 1, max: 1_000 }),
				requestId: str({ min: 1, max: 200 }),
			}),
			obj({ conversation: ConversationKey }),
		),
		/** Stops a side chat and takes it off the list. */
		remove: method(obj({ conversation: ConversationKey })),
	},
	ticks: {
		configure: { gives: ["settings", "preview"] },
		read: { gives: ["chats", "turns"] },
		send: { gives: ["open", "remove", "summary"] },
	},
});

/** Where a side chat begins, below what it took over: a marker for people, the rules for the model. */
export const StartEntry = sideChatPlugin.entry<{ readonly at: number }>("start");
