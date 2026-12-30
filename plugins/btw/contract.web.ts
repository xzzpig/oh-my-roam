import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { plugin } from "@earendil-works/pi-roam/v1/web";

/** An omitted topic resumes the last chat; only "new" opens the draft and history. */
export type Topic = ConversationKey | "resume" | "new" | undefined;
export const SideChatPane = plugin("xzzpig.btw").sidePart<Topic>("pane");
