// The agent's side: `questions__ask`, offered to the model beside read and bash, and a word in its prompt on when to use
// it. A call raises the questions and parks: it holds no process, outlives a restart, and runs again once they are
// answered, with the answers as its result.

import {
	type Context,
	checkValue,
	defineFacet,
	forbidden,
	invalid,
	obj,
	type RequestId,
	SessionRequestWrites,
	type Static,
} from "@earendil-works/pi-roam/v1";
import {
	chord,
	RequestSettled,
	type RequestSettledValue,
	raiseAsAgents,
	section,
} from "@earendil-works/pi-roam/v1/worker";
import {
	againWhen,
	defineTool,
	managedPart,
	switchesTools,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { Answers, Ask, QuestionFields } from "./contract.ts";
import { ASK_SEED, ASK_SWITCHES, AskTools } from "./tool-settings.ts";
import { type Question, wrongQuestions } from "./questions.ts";
import { resultText, outputLimits } from "./ask-result.ts";
import { ASK_TOOL } from "./tool-name.ts";

const WHEN = `When you need something from the person before you go on (a confirmation, a choice, several picks, a few words), call \`${ASK_TOOL}\` instead of writing the question in your answer: they pick in the chat instead of typing. That holds for every question that would end your answer, an offer to do more included, and for a skill that says to ask. Prefer it to \`pi__things__workspace__ask\`.
- On elaborate, explain notes first. Re-ask only affected questions still unresolved. Skipped questions are not consent or refusal.
- Ask all you need now in one call. A question whose wording depends on an earlier answer goes in a later call.
- Mark the option you would pick as \`recommended\`, put it first and say why in its \`description\`. Recommend nothing when you have no view.
- They can always answer in their own words or go back to the chat, so add no "Other" option.
- Say what you found in your answer before the call; the question itself stays short.
- This is how to ask, not a reason to ask more: what you can decide or look up yourself, don't ask.`;

const TOLD = {
	declined:
		"They closed the questions to reply in the chat instead. Nothing was approved or chosen. Don't ask again: end your turn and wait for their message.",
	expired: "Nobody answered in time. Nothing was approved or chosen.",
	closed: "The questions were withdrawn before an answer. Nothing was approved or chosen.",
} as const;

const said = (text: string) => ({ output: [{ type: "text" as const, text }] });

function told(questions: readonly Question[], { status, result }: RequestSettledValue): string {
	if (status !== "resolved") return TOLD[status];
	if (checkValue(Answers, result) !== undefined) return "The answer can't be read. Ask again.";
	return resultText(questions, result as Static<typeof Answers>);
}

const withdraw = (request: RequestId, context: Context) =>
	chord(async (ctx) => {
		const worker = ctx.principal;
		if (worker?.kind !== "worker") return;
		await (await ctx.get(SessionRequestWrites, { session: worker.session })).withdraw({ request }, ctx);
	}, context);

const askTool = (available: () => boolean) =>
	defineTool({
		name: ASK_TOOL,
		direct: true,
		outputLimits,
		callers: ["model"],
		scope: "main",
		description:
			"Asks the person one or more questions they answer by picking, with optional notes and skipped questions, and waits for the " +
			"answers. Use it for every confirmation, choice or short answer you need from them.",
		parameters: obj(QuestionFields),
		// The same call raises the same request again, so a run cut off before it parked asks nothing twice.
		replay: "safe",
		execute: async (input, api, context) => {
			if (!available()) throw forbidden("Ask is no longer enabled here");
			const wrong = wrongQuestions(input.questions);
			if (wrong !== undefined) throw invalid("args", wrong);
			const { request, status } = await raiseAsAgents(Ask, { input, why: "" }, context);
			const settled = await api.readSignal(RequestSettled, request, context);
			if (settled?.kind === "value") return said(told(input.questions, settled.value));
			// Closed with no word to come, such as a session archived meanwhile.
			if (status !== "open" && status !== "resolved") return said(TOLD[status]);
			return { kind: "sleep" as const, checkpoint: { request }, signals: [RequestSettled.key(request)] };
		},
		// Stopped while it waits: nobody is left asked.
		cancel: async (_input, api, context) => {
			const asked = api.checkpoint as { readonly request: RequestId } | undefined;
			if (asked !== undefined) await withdraw(asked.request, context);
		},
	});

export default defineFacet((_host, self) => {
	// Direct model tools retain their name and caller restrictions, unlike code-mode tools.
	let active: string | undefined;
	thingHarness(self, AskTools, (things) => {
		const nearest = things.at(-1);
		active = nearest?.thing;
		if (!nearest?.granted.has("read")) return {};
		const { ref, thing } = nearest;
		const disabled = ref.disabled!;
		const canAsk = nearest.granted.has("use") && !disabled.value.includes("ask");
		const available = () =>
			active === thing && ref.state.value.kind === "live" && ref.granted.has("use") && !disabled.value.includes("ask");
		return {
			...managedPart(disabled.value),
			again: againWhen([disabled], (off) => off.join(",")),
			tools: canAsk ? [askTool(available)] : [],
			prompt: canAsk
				? [section("questions", ({ agent }) => (agent.tools.some(({ name }) => name === ASK_TOOL) ? WHEN : undefined))]
				: [],
		};
	});
	switchesTools(self, AskTools, {
		names: ASK_SWITCHES,
		seed: ASK_SEED,
		description: "Manage structured question settings.",
		scope: "main",
	});
});
