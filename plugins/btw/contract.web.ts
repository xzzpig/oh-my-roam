import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { plugin } from "@earendil-works/pi-roam/v1/web";

/** The pane: a side chat, or with no conversation the place to start one, with the earlier ones. */
export type Topic = ConversationKey | "resume" | undefined;
export const SideChatPane = plugin("xzzpig.btw").sidePart<Topic>("pane");
