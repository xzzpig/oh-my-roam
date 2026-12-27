// Copied only into the temporary model provider. Observe the live harness even when
// the model is waiting to reply or a call is parked and no new prompt is rendered.
import { existsSync, writeFileSync, renameSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { BACKGROUND_CONTEXT, contribute, type FacetHost, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import {
	section,
	defineExtension,
	getCurrentSystemMessage,
	type TranscriptContext,
	fauxAssistantMessage,
	fauxToolCall,
} from "@earendil-works/pi-roam/v1/worker";
import { SessionHarness, HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";

let callable: string[] = [];
function publish(path: string, value: string) {
	writeFileSync(path + ".tmp", value);
	renameSync(path + ".tmp", path);
}
export function observe(host: FacetHost<PiRoamPrincipal>, path: string) {
	contribute(host, "pi.test-model-provider.observer", (self) => {
		const harness = self.registry(SessionHarness);
		let watching = false;
		self.contribute(HarnessPlugins, [
			defineExtension({
				name: "test.ask-observer",
				sections: [
					section("inspectask", ({ agent, conversationId }) => {
						callable = agent.callable.map((t) => t.name);
						if (watching) return undefined;
						watching = true;
						let previous = "";
						async function poll() {
							const running = harness.value;
							if (!running || running.closing) return;
							const conversation = await running.durable.conversation(conversationId, BACKGROUND_CONTEXT);
							const live = await conversation?.agent(BACKGROUND_CONTEXT);
							if (live) {
								const snapshot = JSON.stringify({
									tools: live.tools.map((t) => t.name),
									callable: live.callable.map((t) => t.name),
								});
								if (snapshot !== previous) {
									publish(path, snapshot);
									previous = snapshot;
								}
							}
							if (!running.closing) setTimeout(poll, 50);
						}
						setTimeout(poll, 0);
						return undefined;
					}),
				],
			}),
		]);
	});
}

export async function report(context: TranscriptContext, path: string) {
	const last = context.messages.findLast((m) => m.role !== "system");
	const text =
		typeof last?.content === "string"
			? last.content
			: last?.content.map((p) => (p.type === "text" ? p.text : "")).join("");
	const code = last?.role === "user" ? text?.split("Run:")[1]?.split("\n")[0] : undefined;
	const system = getCurrentSystemMessage(context.messages);
	const snapshot = JSON.stringify({
		tools: system?.toolsAdded?.map((t) => t.name) ?? [],
		callable,
		prompt: !!system?.sections?.questions?.includes("questions__ask"),
		output: last?.role === "toolResult" ? text : undefined,
	});
	if (!code) return fauxAssistantMessage("Report:" + snapshot);
	// Let the test change access after the model sees a tool but before emitting its call.
	if (existsSync(path + ".wait")) {
		publish(path + ".offered", snapshot);
		for (let i = 0; existsSync(path + ".wait") && i < 400; i++) await delay(25);
	}
	const call =
		code === "ask"
			? fauxToolCall("questions__ask", { questions: [{ question: "Go?", kind: "confirm" }] })
			: fauxToolCall("codemode", { code });
	return fauxAssistantMessage([call], { stopReason: "toolUse" });
}
