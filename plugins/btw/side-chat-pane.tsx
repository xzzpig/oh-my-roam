// The side pane (`SideChatPane`): one side chat, its transcript over a composer; or, with none named, the start page:
// the earlier side chats and a composer whose first message starts a new one. A chat exists only once it was asked
// something, so an unused pane leaves nothing behind. On a phone the coding app shows it as a view of its own.

import { Button, Text } from "@earendil-works/elanor-react";
import { type Context, checkValue, type SessionId, uuidv7 } from "@earendil-works/pi-roam/v1";
import { ConversationKey, type ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { MentionWhere } from "@earendil-works/pi-roam/v1/mentions";
import { AgentConversation, COMPACT_COMMAND, type SendPart } from "@earendil-works/pi-roam/v1/sessions";
import {
	ConfirmPopover,
	DeleteIcon,
	ErrorLine,
	ForumIcon,
	PickerShell,
	Popover,
	usePopup,
	useNarrowViewport,
	type Held,
	NotAvailable,
	type RouteShape,
	useCommand,
	useHeld,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useSessionTabs } from "@earendil-works/pi-roam/v1/web/coding";
import {
	AttachDrop,
	Composer,
	type ComposerHandle,
	type Quote,
	type SideCommandsProps,
	type SidePartProps,
	type SideTabNameProps,
	Transcript,
	TranscriptColumn,
	TranscriptDock,
	useSessionSide,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { type ReactNode, type RefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AddToChat } from "./answer-foot.tsx";
import { ChatRows } from "./chat-rows.tsx";
import { chatComposer, composerShown, switchForQuote, startComposer } from "./composers.ts";
import { type SideChat, SideChats } from "./contract.ts";
import { resumeTarget, remember, recent, topicKey, draftKey } from "./history.ts";
import { begin, CopyResult } from "./delivery.tsx";
import { Transfer, useTurns, useSummary } from "./transfer.tsx";
import { Picker } from "./picker.tsx";
import { SideChatPane, type Topic } from "./contract.web.ts";
import { messages } from "./messages.ts";
import { NewSideChat } from "./new-command.ts";
import { InsideBTW } from "./open.tsx";
import styles from "./side-chat.module.css";

/** The pane's piece of the address: a conversation's key, checked, or nothing. */
export const sideChatRoute: RouteShape<Topic> = {
	parse: ([key, ...inner]) => {
		if (key === "resume" || key === "new") return { value: key, inner };
		if (key === undefined) return { value: undefined, inner: [] };
		return checkValue(ConversationKey, key) === undefined ? { value: key as ConversationKey, inner } : undefined;
	},
	format: (conversation) => (conversation === undefined ? [] : [conversation]),
};

const READ = ["chats"] as const;
const NO_READ = [] as const;

export function SideChatPaneView({ session, conversation: main, route }: SidePartProps<Topic>) {
	const { t } = useMessages(messages);
	const hold = useHeld(SideChats, { session }, READ);
	const key = topicKey(session, main);
	const [independent, setIndependent] = useState(false);
	const list = hold.kind === "ready" ? hold.held.data.chats : undefined;
	const shown = route.value;
	const restoring = shown === undefined || shown === "resume";
	const { replace } = route;
	useEffect(() => {
		if (!restoring) return;
		const target = resumeTarget(list, main, recent(key));
		if (target !== undefined) replace(target);
	}, [restoring, list, main, key, replace]);
	const tabs = useSessionTabs();
	// With tabs: "each", wait for the destination to take focus before retiring lookup tabs.
	useEffect(() => {
		if (!tabs || restoring || !isTabOf(tabs.shown, shown)) return;
		const lookups = tabs.views.map(({ pane }) => pane).filter(isLookupTab);
		if (lookups.length) tabs.close(lookups);
	}, [tabs, restoring, shown]);
	const start = tabs?.views.find(({ pane }) => isTabOf(pane, "new"))?.pane;
	// The start page gives way to the chat it opened: a tab each would leave an empty one behind every question. Closed
	// from here, once the chat shows: closed in the same step, the move to the chat is lost.
	useEffect(() => {
		if (restoring || shown === "new" || !openedFromStart.delete(topicKey(session, shown))) return;
		if (start !== undefined) tabs?.close([start]);
	}, [session, shown, start, tabs, restoring]);
	switch (hold.kind) {
		case "loading":
			return null;
		case "unavailable":
			return <NotAvailable />;
		case "failed":
			return <ErrorLine text={hold.error} />;
	}
	if (restoring) return null;
	const chats = hold.held.data.chats.filter((c) => c.from === main);
	const can = hold.held.can.send;
	const own = tabs?.views.find(({ pane }) => isTabOf(pane, shown))?.pane;
	if (shown === "new") {
		const open = (conversation: ConversationKey) => {
			remember(key, conversation);
			openedFromStart.add(topicKey(session, conversation));
			replace(conversation);
		};
		const ask =
			can &&
			(async (parts: readonly SendPart[], ctx: Context, choice?: ModelChoice) => {
				const made = await can.open({ from: main, independent, ...(choice ? { choice } : {}), parts: [...parts], requestId: uuidv7() }, ctx);
				open(made.conversation);
			});
		return (
			<Start
				key={key}
				independent={independent}
				setIndependent={setIndependent}
				chats={chats}
				main={main}
				onOpen={open}
				session={session}
				start={ask}
			/>
		);
	}
	const chat = chats.find(({ conversation }) => conversation === shown);
	const all = () => replace("new");
	if (chat === undefined)
		return (
			<div className={styles.gone}>
				<Text>{t("deleted")}</Text>
				<Button density="compact" hierarchy="secondary" onClick={all}>
					{t("allChats")}
				</Button>
			</div>
		);
	const remove =
		can &&
		(async (ctx: Context) => {
			await can.remove({ conversation: shown }, ctx);
			if (own === undefined) all();
			else tabs?.close([own]);
		});
	return <Chat chat={chat} key={topicKey(session, shown)} onAll={all} remove={remove} session={session} />;
}

/** The side chats the start page just opened, until their tab shows. */
const openedFromStart = new Set<string>();

/**
 * Whether tab `pane` is this entry's at `shown`. The coding app tells a view its piece but not its tab, whose id ends
 * with the piece; should that change, the tab only stays open.
 */
function isTabOf(pane: string, shown: Topic): boolean {
	return pane.endsWith(shown === undefined ? `:${SideChatPane.part}` : `:${SideChatPane.part}/${shown}`);
}

export function isLookupTab(pane: string) {
	return isTabOf(pane, undefined) || isTabOf(pane, "resume");
}

/** The start page: what a side chat is, the earlier ones, and with `start` (Send) the composer. */
function Start(props: {
	readonly independent: boolean;
	readonly setIndependent: (value: boolean) => void;
	readonly session: SessionId;
	readonly main: ConversationKey;
	readonly chats: readonly SideChat[];
	readonly onOpen: (conversation: ConversationKey) => void;
	readonly start: ((parts: readonly SendPart[], ctx: Context, choice?: ModelChoice) => Promise<void>) | undefined;
}) {
	const { t } = useMessages(messages);
	const { session, main, chats, onOpen, start, independent, setIndependent } = props;
	const [choice, select] = useState<ModelChoice>();
	const area = useSessionSide()?.area;
	const composer = useRef<ComposerHandle>(null);
	const composerRef = useCallback(
		(handle: ComposerHandle | null) => {
			composer.current = handle;
			if (handle === null || area === undefined) return;
			const key = startComposer(area);
			const gone = independent ? switchForQuote(key, () => setIndependent(false)) : composerShown(key, handle);
			return () => {
				gone();
				composer.current = null;
			};
		},
		[area, independent, setIndependent],
	);
	const where = useMemo<MentionWhere>(() => ({ workspace: session, session, conversation: main }), [session, main]);
	return (
		<AttachDrop to={composer}>
			<div className={styles.pane} data-side-chat-start="">
				<div className={styles.start}>
					<TranscriptColumn>
						<div className={styles.intro}>
							{chats.length === 0 ? null : (
								<section aria-label={t("listTitle")}>
									<h2 className={styles.heading}>{t("listTitle")}</h2>
									<ChatRows chats={chats} onOpen={onOpen} />
								</section>
							)}
						</div>
					</TranscriptColumn>
				</div>
				{start === undefined ? null : (
					<TranscriptDock>
						<div className={styles.bar}>
							<Picker session={session} conversation={main} draft={{ choice, select }} />
							<div className={styles.mode} role="group" aria-label={t("intro")}>
								{[false, true].map((mode) => (
									<button key={String(mode)} type="button" aria-pressed={mode === independent}
										onClick={() => setIndependent(mode)}>{t(mode ? "independent" : "inherit")}</button>
								))}
							</div>
						</div>
						<InsideBTW value={true}>
							<Composer
								key={String(independent)}
								draft={draftKey(session, main, independent)}
								placeholder={t("placeholder")}
								ref={composerRef}
								send={(parts, _how, ctx) => start(parts, ctx, choice)}
								where={where}
							/>
						</InsideBTW>
					</TranscriptDock>
				)}
			</div>
		</AttachDrop>
	);
}

/** A side chat: what it took over and everything since, and for a reader with Send its composer. */
function Chat(props: {
	readonly session: SessionId;
	readonly chat: SideChat;
	readonly onAll: () => void;
	readonly remove: ((ctx: Context) => Promise<void>) | undefined;
}) {
	const { t } = useMessages(messages);
	const { session, chat, onAll, remove } = props;
	const { conversation, from } = chat;
	const feed = useHeld(AgentConversation, { session, conversation }, NO_READ);
	const can = feed.kind === "ready" ? feed.held.can : undefined;
	const turns = useTurns(session, conversation);
	const summary = useSummary({ session, chat });
	const writes = can?.send !== undefined;
	const source = chatComposer(session, from),
		topic = chatComposer(session, conversation);
	const composer = useRef<ComposerHandle>(null);
	const quote = useCallback((quoted: Quote) => composer.current?.quote(quoted), []);
	const bring = (text: string) => begin(source, topic)(text);
	const add = { turns, add: writes ? bring : undefined };
	return (
		<AttachDrop to={composer}>
			<div
				className={styles.pane}
				data-side-chat={conversation}
				onPointerDownCapture={() => remember(topicKey(session, from), conversation)}
				onInputCapture={() => remember(topicKey(session, from), conversation)}
			>
				<AddToChat value={add}>
					<Transcript conversation={conversation} onQuote={writes ? quote : undefined} session={session} />
				</AddToChat>
				<TranscriptDock>
					{writes && <CopyResult topic={topic} />}
					<div className={styles.bar}>
						<Picker session={session} conversation={conversation} />
						{writes && turns.some((turn) => turn.answer && !turn.inherited) && (
							<ActionMenu title={t("bring")} label={`${t("bring")} ▾`}>
								{(close) => (
									<div className={styles.menu}>
										<Transfer turns={turns} bring={(text) => { bring(text); close(); }} />
										{summary(close)}
									</div>
								)}
							</ActionMenu>
						)}
						<ActionMenu title={t("more")} label="⋯">
							{(close) => (
								<div className={styles.menu}>
									<Button density="compact" hierarchy="tertiary" onClick={() => { close(); onAll(); }}>
										<ForumIcon />{t("allChats")}
									</Button>
									{remove && (
										<ConfirmPopover act={t("deleteAct")} onConfirm={remove} text={t("deleteText")} title={t("deleteTitle")}
											trigger={<Button density="compact" hierarchy="tertiary"><DeleteIcon />{t("deleteChat")}</Button>} />
									)}
								</div>
							)}
						</ActionMenu>
					</div>
					{can?.send === undefined ? null : (
						<ChatComposer can={can} composer={composer} conversation={conversation} session={session} />
					)}
				</TranscriptDock>
			</div>
		</AttachDrop>
	);
}

/** Keep the native phone sheet, but size the desktop popover to its actions above the composer. */
function ActionMenu({ title, label, children }: {
	readonly title: string;
	readonly label: string;
	readonly children: (close: () => void) => ReactNode;
}) {
	const popup = usePopup();
	const narrow = useNarrowViewport();
	const trigger = <button type="button" className={styles.trigger} aria-label={title}>{label}</button>;
	if (narrow) return <PickerShell title={title} trigger={trigger}>{children}</PickerShell>;
	return (
		<Popover.Root popup={popup}>
			<Popover.Trigger render={trigger} />
			<Popover.Portal>
				<Popover.Positioner side="top" align="end" sideOffset={4}>
					<Popover.Popup aria-label={title} className={styles.popup}>
						{children(() => popup.onOpenChange(false))}
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

/** The feed's own composer rather than the session's: the picker targets only this topic. */
function ChatComposer(props: {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly can: Held<typeof AgentConversation>["can"];
	readonly composer: RefObject<ComposerHandle | null>;
}) {
	const { t } = useMessages(messages);
	const { session, conversation, can, composer } = props;
	const [busy, setBusy] = useState(false);
	const where = useMemo<MentionWhere>(() => ({ workspace: session, session, conversation }), [session, conversation]);
	const send = async (parts: readonly SendPart[], whenBusy: "steer" | "followUp", ctx: Context) => {
		// `/compact` is in the composer's list wherever the reader may compact, so it works here as in the main chat.
		const [only] = parts;
		const compact = parts.length === 1 && typeof only === "string" ? COMPACT.exec(only) : null;
		if (compact !== null && can.configure !== undefined) {
			const instructions = compact[1]?.trim() ?? "";
			return can.configure.compact(instructions === "" ? {} : { instructions }, ctx);
		}
		return can.send?.submit({ parts: [...parts], whenBusy, to: "agent", requestId: uuidv7() }, ctx);
	};
	return (
		<>
			<Busy conversation={conversation} onBusy={setBusy} session={session} />
			<InsideBTW value={true}>
				<Composer
					draft={chatComposer(session, conversation)}
					placeholder={t("placeholder")}
					ref={composer}
					send={(parts, { whenBusy }, ctx) => send(parts, whenBusy, ctx)}
					stop={busy ? can.stop?.abort : undefined}
					where={where}
				/>
			</InsideBTW>
		</>
	);
}

const COMPACT = new RegExp(`^/${COMPACT_COMMAND}(?:\\s+([\\s\\S]*))?$`);

const VIEW = ["view"] as const;

/** Reports whether the side chat works. Apart, as the view changes with each streamed piece and the composer must not. */
function Busy(props: {
	readonly session: SessionId;
	readonly conversation: ConversationKey;
	readonly onBusy: (busy: boolean) => void;
}) {
	const { session, conversation, onBusy } = props;
	const hold = useHeld(AgentConversation, { session, conversation }, VIEW);
	// The feed's view is Durable's, `unknown` on its contract.
	const view = hold.kind === "ready" ? (hold.held.data.view as ConversationView | null) : null;
	const live = view?.docs["pi.live"] as { readonly run?: unknown } | undefined;
	const busy = live?.run !== undefined;
	useEffect(() => onBusy(busy), [busy, onBusy]);
	return null;
}

type ConversationView = { readonly docs: Readonly<Record<string, unknown>> };

/** The tab's name: the side chat's. */
export function SideChatTabName({ session, value, onName }: SideTabNameProps<Topic>) {
	const hold = useHeld(SideChats, { session }, READ);
	const chats = hold.kind === "ready" ? hold.held.data.chats : undefined;
	const chat = chats?.find(({ conversation }) => conversation === value);
	const title = chat?.title;
	// A tab's name reporter remains mounted while its content is hidden. A focus move
	// between open tabs is a selection; removing the previous tab is not.
	const tabs = useSessionTabs();
	const previous = useRef(tabs?.shown);
	useEffect(() => {
		const before = previous.current;
		previous.current = tabs?.shown;
		if (!tabs || !chat || !before || before === tabs.shown) return;
		if (isTabOf(tabs.shown, chat.conversation) && tabs.views.some(({ pane }) => pane === before))
			remember(topicKey(session, chat.from), chat.conversation);
	}, [tabs, chat, session]);
	const name = title === "" ? undefined : title;
	useEffect(() => onName(name), [name, onName]);
	return null;
}

export function SideChatCommands({ open }: SideCommandsProps<Topic>) {
	useCommand(NewSideChat, () => open());
	return null;
}
