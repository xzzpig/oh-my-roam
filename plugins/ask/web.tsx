// On the page: the questions' form, in the conversation and in the Inbox, and the words for the tool's call.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { AskTools, ASK_SWITCHES } from "./tool-settings.ts";
import { CheckRow, requestForm } from "@earendil-works/pi-roam/v1/web";
import { toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { Ask } from "./contract.ts";
import { messages } from "./messages.ts";
import { QuestionsForm } from "./questions-form.tsx";
import { ASK_TOOL } from "./tool-name.ts";

export default defineFacet((_host, self) => {
	switchesPage(self, AskTools, {
		title: messages.message("toolsTitle"),
		icon: () => (
			<svg
				aria-hidden="true"
				viewBox="0 0 24 24"
				width="1em"
				height="1em"
				fill="none"
				stroke="currentColor"
				strokeWidth="2"
				strokeLinecap="round"
				strokeLinejoin="round"
			>
				<path d="M4 4h16v13H9l-5 4zM9.5 9a2.5 2.5 0 1 1 3.5 2.3l-1 1M12 15h.01" />
			</svg>
		),
		makeRow: CheckRow,
		note: messages.message("toolsNote"),
		hiddenLine: messages.message("toolsHidden"),
		switches: ASK_SWITCHES,
		labels: { ask: { label: messages.message("toolsTitle"), line: messages.message("toolsLine") } },
	});
	// Visit-local state survives refresh. Remount on settlement or loss of access to release unsent input.
	requestForm(
		self,
		Ask,
		(props) => (
			<QuestionsForm
				key={`${props.request}:${props.status === "open" && (props.refreshing || props.canAnswer) ? "editing" : "closed"}`}
				{...props}
			/>
		),
		{ keepDraft: true },
	);
	toolCard(self, ASK_TOOL, {
		describe: () => ({ kind: "tool", verb: messages.message("asked") }),
		running: () => ({ kind: "tool", verb: messages.message("asking") }),
		summary: (count, place) => ({ message: messages.message("askedTimes", count, place), count }),
	});
	self.contribute(Translations, messages.translations);
});
