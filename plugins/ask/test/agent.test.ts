// The tool on a real server with real session workers, and a model that says what the test tells it to: the questions
// reach the person, the call waits (through a restart too), and what they answered is its result.

import assert from "node:assert/strict";
import { cpSync, existsSync, readFileSync, writeFileSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { after, afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	Workspace,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	idOf,
	type JsonValue,
	type PiRoamPrincipal,
	Request,
	RequestInbox,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView } from "@earendil-works/pi-roam/v1/web";
import { current } from "./settings-helper.ts";
import { AskTools } from "../tool-settings.ts";
import { ASK_TOOL } from "../tool-name.ts";

// A copy, as people get it: a Pi takes no plugin from a folder it runs in itself (`node_modules`).
const ROOT = join(realpathSync(mkdtempSync(join(tmpdir(), "pi-ask-plugin-"))), "pi-ask");
cpSync(fileURLToPath(new URL("../", import.meta.url)), ROOT, {
	recursive: true,
	filter: (from) => !["node_modules", ".git", "test"].includes(basename(from)),
});
after(() => rmSync(dirname(ROOT), { recursive: true, force: true }));

// Enable only the test copy. Instrument the public test fixture at the model boundary,
// echoing the actual second-turn tool input instead of reading a rendered transcript.
const manifest = join(ROOT, "plugin.json");
writeFileSync(manifest, JSON.stringify({ ...JSON.parse(readFileSync(manifest, "utf8")), default: "on" }));
const modelRoot = join(dirname(ROOT), "capture-model");
cpSync(TEST_MODEL_PROVIDER, modelRoot, { recursive: true });
const worker = join(modelRoot, "worker.ts");
const source = readFileSync(worker, "utf8");
const probe = join(dirname(ROOT), "snapshot.json");
const marker = "faux.setResponses([answerOf(";
assert.ok(source.includes(marker));
cpSync(new URL("./settings-probe.ts", import.meta.url), join(modelRoot, "settings-probe.ts"));
writeFileSync(
	worker,
	`import {observe, report} from "./settings-probe.ts";
` +
		source
			.replace(
				"thingHarness(self, FauxModelProvider);",
				`thingHarness(self, FauxModelProvider);observe(_host,${JSON.stringify(probe)});`,
			)
			.replace(
				marker,
				`const last=context.messages.findLast(m=>m.role!=="system");
 if(script[0]==="probe"){
 faux.setResponses([()=>report(context,${JSON.stringify(probe)})]);
 return faux.provider.streamSimple(model,context,options);
 }
 if (answered && script[1] === "capture" && last?.role === "toolResult") {
  faux.setResponses([fauxAssistantMessage("Done." + last.content.map(p=>p.text).join(""))]);
  return faux.provider.streamSimple(model, context, options);
 }
 ${marker}`,
			),
);

const QUESTIONS: JsonValue = [
	{ question: "Which way?", kind: "one", options: [{ label: "North", recommended: true }, { label: "South" }] },
	{ question: "Sure?", kind: "confirm" },
];

let t: TestServer;
let owner: PagePerson;
let folder: string;
beforeEach(async () => {
	rmSync(probe, { force: true });
	folder = realpathSync(mkdtempSync(join(tmpdir(), "pi-ask-")));
	t = await testServer({ plugins: [ROOT], idleMs: 60000, shipped: [modelRoot] }, context);
	owner = await machineOwner(t, context);
});
afterEach(async () => {
	await t?.close(context);
	rmSync(folder, { recursive: true, force: true });
});

const as = async <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> =>
	(await t.client(owner, context)).root(fn, context);

/** A session whose model asks `questions` and then says "Done.", told to begin. */
async function asking(questions: JsonValue, capture = false): Promise<SessionId> {
	const by = { kind: "person", person: owner.person } as const;
	const home = await t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const input = { folder: ids.folder(folder) };
		return (await makeWorkspace(things, Project, { workspace: pi, name: "Home", input, by }, ctx)).workspace;
	}, context);
	const script = questions === null ? ["probe"] : [callAnswer(ASK_TOOL, { questions }), capture ? "capture" : "Done."];
	const provider = await testModelProvider(t, { workspace: home, by: owner, script }, context);
	const model = { provider, model: ids.model("faux-1"), thinking: "off" } as const;
	const session = await t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const made = await makeWorkspace(
			things,
			SessionWorkspace,
			{ workspace: home, name: "Asking", input: { model }, by },
			ctx,
		);
		return sessionOf(made.workspace);
	}, context);
	await as(async (ctx) => {
		const feed = await mainOf(session, ctx);
		await withTicks(feed, "send")?.submit({ parts: ["Go."], whenBusy: "steer", requestId: uuidv7() }, ctx);
	});
	return session;
}

async function mainOf(session: SessionId, ctx: Ctx<PiRoamPrincipal>) {
	const things = await ctx.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
	const [row] = (await until(things.list, (list) => list.rows.length > 0, within("the agent", ctx))).rows;
	const thing = row === undefined ? undefined : idOf(AgentKind, row);
	assert.ok(thing);
	const agent = await ctx.get(AgentKind.contract, { workspace: session, thing });
	const conversation = await until(agent.main, (key) => key !== null, within("the conversation", ctx));
	assert.ok(conversation);
	return ctx.get(AgentConversation, { session, conversation });
}

/** What the call of the tool answered the model, once the run is over. */
const result = (session: SessionId, capture = false): Promise<string> =>
	as(async (ctx) => {
		const read = withTicks(await mainOf(session, ctx), "read");
		assert.ok(read);
		const done = (view: unknown) =>
			(view as ConversationView | null)?.entries.some(
				({ kind, model }) => kind === "pi.assistant" && JSON.stringify(model).includes("Done."),
			) ?? false;
		const view = (await until(read.view, done, within("the answer", ctx))) as ConversationView;
		if (capture) {
			const assistant = view.entries.filter((e) => e.kind === "pi.assistant").at(-1)?.model?.[0];
			assert.ok(assistant?.role === "assistant");
			return assistant.content
				.map((p) => (p.type === "text" ? p.text : ""))
				.join("")
				.slice(5);
		}
		const message = view.entries.filter(({ kind }) => kind === "pi.tool-result").at(-1)?.model?.[0];
		assert.equal(message?.role, "toolResult");
		return message?.role === "toolResult"
			? message.content.map((part) => (part.type === "text" ? part.text : "")).join("")
			: "";
	});

/** The questions the owner is asked: waits for them. */
const asked = () =>
	as(async (ctx) => {
		const inbox = await ctx.get(RequestInbox, {});
		const watching = await inbox.revision.watch(ctx);
		try {
			for (;;) {
				const seen = inbox.revision.value;
				const [row] = (await inbox.actionablePage({ limit: 10 }, ctx)).rows;
				if (row !== undefined) return row;
				await until(inbox.revision, (now) => now !== seen, within("the questions", ctx));
			}
		} finally {
			await watching.stop();
		}
	});
const waiting = () => as(async (ctx) => (await ctx.get(RequestInbox, {})).count({}, ctx));
const reply = (request: Awaited<ReturnType<typeof asked>>["request"], rows: JsonValue, mode = "submit") =>
	as(async (ctx) => (await ctx.get(Request, { request })).answer?.({ answer: { mode, rows } }, ctx));

it("waits for the answers and gets them as the call's result", async () => {
	const session = await asking(QUESTIONS);
	const { request, description } = await asked();
	assert.equal(description, "2 questions");
	await assert.rejects(reply(request, [{ picked: [9] }, { picked: [0] }]), "an option nobody offered");
	await assert.rejects(reply(request, [{ picked: [0] }]), "a question left out");
	await reply(request, [{ picked: [], text: "West" }, { picked: [0] }]);
	assert.equal(JSON.parse(await result(session)).questions[0].answer.text, "West");
});

it("says that nothing was approved when the person goes back to the chat", async () => {
	const session = await asking([{ question: "Delete it?", kind: "confirm" }]);
	const { request, description } = await asked();
	assert.equal(description, "Delete it?");
	await as(async (ctx) => (await ctx.get(Request, { request })).decline?.({}, ctx));
	assert.match(await result(session), /Nothing was approved/);
});

it("still gets the answers after Pi restarted, having asked once", async () => {
	const session = await asking(QUESTIONS);
	const { request } = await asked();
	t = await t.restart(context);
	assert.equal(await waiting(), 1);
	await reply(request, [{ picked: [1] }, { picked: [1] }]);
	assert.deepEqual(
		JSON.parse(await result(session)).questions.map((q: { answer: unknown }) => q.answer),
		[{ picked: [1] }, { picked: [1] }],
	);
	assert.equal(await waiting(), 0);
});

it("asks nobody a question that makes no sense, and says how to mend it", async () => {
	const session = await asking([{ question: "Which?", kind: "one", options: [{ label: "Only" }] }]);
	assert.match(await result(session), /at least two options/);
	assert.equal(await waiting(), 0);
});

it("takes the questions back when the run is stopped", async () => {
	const session = await asking(QUESTIONS);
	const { request } = await asked();
	await as(async (ctx) => {
		await withTicks(await mainOf(session, ctx), "stop")?.abort(ctx);
	});
	await as(async (ctx) => {
		const inbox = await ctx.get(RequestInbox, {});
		const watching = await inbox.revision.watch(ctx);
		while ((await inbox.count({}, ctx)) > 0) {
			const seen = inbox.revision.value;
			await until(inbox.revision, (now) => now !== seen, within("the questions to go", ctx));
		}
		await watching.stop();
		const read = (await ctx.get(Request, { request })).read;
		assert.equal((await read?.({}, ctx))?.outcome?.kind, "closed");
	});
});
for (const mode of ["submit", "elaborate"])
	it(`model receives complete ${mode} above default limits`, async () => {
		const session = await asking(
			[
				{ kind: "many", question: "choose", options: [{ label: "a" }, { label: "b" }] },
				{ kind: "text", question: "reason" },
			],
			true,
		);
		const { request } = await asked();
		const last = "末".repeat(9000);
		const text = "start" + "\n".repeat(2100) + "end";
		await reply(
			request,
			[
				{
					picked: [0, 1],
					optionNotes: [
						{ index: 0, note: "甲".repeat(9000) },
						{ index: 1, note: last },
					],
				},
				{ picked: [], text },
			],
			mode,
		);
		const raw = await result(session, true);
		assert.ok(Buffer.byteLength(raw) > 51200);
		const parsed = JSON.parse(raw);
		assert.equal(parsed.questions[0].optionNotes[1].note, last);
		assert.equal(parsed.questions[1].answer.text, text);
		assert.deepEqual(parsed.affectedQuestionIds, mode === "submit" ? undefined : [0]);
	});

it("rejects hidden option notes before storing a submit but accepts them for clarification", async () => {
	const session = await asking([{ question: "Go?", kind: "confirm" }]);
	const { request } = await asked();
	const rows = [{ picked: [0], optionNotes: [{ index: 1, note: "why not?" }] }];
	await assert.rejects(reply(request, rows, "submit"));
	assert.equal(await waiting(), 1);
	await reply(request, rows, "elaborate");
	const resultRow = JSON.parse(await result(session));
	assert.deepEqual(resultRow.summary, [[0, "needs_clarification"]]);
	assert.equal(resultRow.questions[0].optionNotes[0].selected, false);
});

const inspect = async (session: SessionId, turn: number, code?: string) =>
	as(async (ctx) => {
		const feed = await mainOf(session, ctx);
		if (turn > 1)
			await withTicks(feed, "send")!.submit(
				{ parts: [code ? "Run:" + code : "check"], whenBusy: "followUp", requestId: uuidv7() },
				ctx,
			);
		const reports = (view: unknown) =>
			(view as ConversationView | null)?.entries.flatMap((e) =>
				e.kind === "pi.assistant"
					? (e.model?.flatMap((m) =>
							m.role === "assistant"
								? m.content.flatMap((c) => (c.type === "text" && c.text.startsWith("Report:") ? [c.text.slice(7)] : []))
								: [],
						) ?? [])
					: [],
			) ?? [];
		const view = await until(
			withTicks(feed, "read")!.view,
			(v) => reports(v).length >= turn,
			within("tool report", ctx),
		);
		return JSON.parse(reports(view).at(-1)!) as {
			tools: string[];
			callable: string[];
			prompt: boolean;
			output?: string;
		};
	});
const manageName = "xzzpig__ask__tools__switch";
async function settled(ask: boolean, manage = true) {
	for (let i = 0; i < 120; i++) {
		const raw = existsSync(probe) ? readFileSync(probe, "utf8") : "";
		if (raw) {
			const state = JSON.parse(raw);
			if (state.tools.includes(ASK_TOOL) === ask && state.callable.includes(manageName) === manage) return;
		}
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
	assert.fail(`Expected ask=${ask} manage=${manage}`);
}
const flip = (session: SessionId, tool: "ask" | "manage", on: boolean) =>
	as(async (ctx) => (await current(ctx, session)).switchTool!({ tool, on }, ctx));
const local = (session: SessionId, disabled: string[]) =>
	as(async (ctx) =>
		(await ctx.get(Workspace, { workspace: session })).makeThing!(
			{ kind: AskTools.name, name: "Ask", input: { disabled } },
			ctx,
		),
	);
async function stale(session: SessionId, turn: number, code: string, change: () => Promise<void>) {
	rmSync(probe + ".offered", { force: true });
	writeFileSync(probe + ".wait", "");
	const pending = inspect(session, turn, code);
	try {
		for (let i = 0; i < 200 && !existsSync(probe + ".offered"); i++) await new Promise((r) => setTimeout(r, 25));
		const snapshot = JSON.parse(readFileSync(probe + ".offered", "utf8"));
		assert.ok(code === "ask" ? snapshot.tools.includes(ASK_TOOL) : snapshot.callable.includes(manageName));
		await change();
	} finally {
		rmSync(probe + ".wait", { force: true });
	}
	const response = await pending;
	assert.ok(response.output);
	assert.equal(await waiting(), 0);
	return response;
}
function check(report: Awaited<ReturnType<typeof inspect>>, enabled: boolean) {
	assert.equal(report.tools.includes(ASK_TOOL), enabled);
	assert.equal(report.prompt, enabled);
	assert.ok(report.callable.includes("pi__things__workspace__ask"));
	assert.ok(!report.callable.includes(ASK_TOOL));
}
it("observes direct, native and management tools on the same session", async () => {
	const session = await asking(null);
	check(await inspect(session, 1), true);
	check(
		await stale(session, 2, "ask", async () => {
			await flip(session, "ask", false);
			await settled(false);
		}),
		false,
	);
	const { thing } = await local(session, ["ask"]);
	const code = `return await tools.${manageName}(${JSON.stringify({ thing, tool: "ask", on: true })})`;
	const denied = await inspect(session, 3, code);
	assert.match(denied.output!, /not edit/);
	check(denied, false);
	await as(async (ctx) =>
		(await ctx.get(Workspace, { workspace: session })).setRole!(
			{ party: { kind: "agent", session }, thing, role: "admin" },
			ctx,
		),
	);
	const allowed = await inspect(session, 4, code);
	assert.match(allowed.output!, /"disabled":\[\]/);
	await settled(true);
	check(await inspect(session, 5), true);
	await flip(session, "ask", false);
	await settled(false);
	const blocked = await stale(session, 6, code, async () => {
		await flip(session, "manage", false);
		await settled(false, false);
	});
	assert.ok(!blocked.callable.includes(manageName));
	assert.deepEqual(await as(async (ctx) => (await current(ctx, session)).disabled!.value), ["ask", "manage"]);
	await flip(session, "ask", true);
	await settled(true, false);
	check(await inspect(session, 7), true);
});
it("rejects previously offered calls after a nearer disabled override", async () => {
	const session = await asking(null);
	check(await inspect(session, 1), true);
	check(
		await stale(session, 2, "ask", async () => {
			await local(session, ["ask"]);
			await settled(false);
		}),
		false,
	);
});
it("withdraws use for an inherited tool and keeps native first-entry permissions", async () => {
	const session = await asking(null);
	check(await inspect(session, 1), true);
	const thing = await as(async (ctx) => {
		const list = await ctx.get(ThingsList, { workspace: session, kind: AskTools.name, from: "" });
		const watch = await list.list.watch(ctx);
		const id = watch.value.rows.at(-1)!.thing;
		await watch.stop();
		return id;
	});
	const party = { kind: "agent", session } as const;
	check(
		await stale(session, 2, "ask", async () => {
			await as(async (ctx) =>
				(await ctx.get(Workspace, { workspace: session })).setRole!({ party, thing, role: "none" }, ctx),
			);
			await settled(false);
		}),
		false,
	);
	await as(async (ctx) => {
		const ws = await ctx.get(Workspace, { workspace: session });
		await ws.unsetRole!({ party, thing }, ctx);
		await ws.hideThing!({ thing, shown: false }, ctx);
	});
	await settled(false);
	const make = "return await tools.xzzpig__ask__tools__make({})";
	const hidden = await inspect(session, 3, make);
	check(hidden, false);
	assert.ok(hidden.callable.includes("xzzpig__ask__tools__make"));
	assert.match(hidden.output!, /may not make/);
	await as(async (ctx) => (await ctx.get(Workspace, { workspace: session })).setRole!({ party, role: "admin" }, ctx));
	const made = await inspect(session, 4, make);
	assert.match(made.output!, /in-effect/);
	await settled(true);
});
it("withdraws the offer while an existing question is parked without reissuing it", async () => {
	const session = await asking(QUESTIONS);
	const { request } = await asked();
	await settled(true);
	assert.deepEqual(await flip(session, "ask", false), ["ask"]);
	await settled(false);
	assert.equal(await waiting(), 1);
	await reply(request, [{ picked: [0] }, { picked: [1] }]);
	const outcome = await result(session);
	await as(async (ctx) => {
		const feed = await mainOf(session, ctx);
		const watch = await withTicks(feed, "read")!.view.watch(ctx);
		const view = watch.value as ConversationView;
		await watch.stop();
		assert.equal(view.entries.filter((e) => e.kind === "pi.tool-result").length, 1);
	});
	assert.ok(outcome);
	assert.equal(await waiting(), 0);
});
