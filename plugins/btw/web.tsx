import { Marker } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { PluginTexts, command, ForumIcon, useMessages } from "@earendil-works/pi-roam/v1/web";
import { composerPart, entryRenderer, SessionParts, sidePart } from "@earendil-works/pi-roam/v1/web/transcript";
import { answerAction } from "./answer-foot-contract.web.ts";
import { SideAnswerFoot } from "./answer-foot.tsx";
import { OpenBTW } from "./open.tsx";
import { StartEntry } from "./contract.ts";
import { SideChatPane } from "./contract.web.ts";
import { detailsSection } from "./details-contract.ts";
import { SideChatsSection } from "./details-section.tsx";
import { messages } from "./messages.ts";
import { NewSideChat } from "./new-command.ts";
import { sideChatPlugin } from "./plugin.ts";
import { SideChatCommands, SideChatPaneView, SideChatTabName, sideChatRoute } from "./side-chat-pane.tsx";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	self.contribute(PluginTexts, [
		{
			locale: "zh-Hans",
			plugins: { [messages.namespace]: { title: "BTW", description: "在只读侧聊中追问，按需将回答带回主聊草稿。" } },
		},
	]);
	self.contribute(SessionParts, [
		sidePart({
			token: SideChatPane,
			title: messages.message("title"),
			icon: ForumIcon,
			component: SideChatPaneView,
			route: sideChatRoute,
			// The generic + menu supplies no topic; reserve that route for explicit new drafts.
			opens: "open",
			tabs: "each",
			tabName: SideChatTabName,
			commands: SideChatCommands,
		}),
	]);
	answerAction(self, { id: sideChatPlugin.id("answer"), order: 10, component: SideAnswerFoot });
	composerPart(self, { slot: "controls", part: sideChatPlugin.id("open"), component: OpenBTW });
	command(self, NewSideChat);
	entryRenderer(self, StartEntry, StartMarker);
	detailsSection(self, {
		section: sideChatPlugin.id("chats"),
		title: messages.message("listTitle"),
		order: 10,
		component: SideChatsSection,
	});
});

function StartMarker() {
	const { t } = useMessages(messages);
	return (
		<Marker.Root placement="center">
			<Marker.Label>
				<ForumIcon />
				{t("started")}
			</Marker.Label>
		</Marker.Root>
	);
}
