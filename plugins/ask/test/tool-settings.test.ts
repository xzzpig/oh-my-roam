import assert from "node:assert/strict";
import { cpSync, readFileSync, writeFileSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	Workspace,
	type WorkspaceId,
	type Ctx,
	type PiRoamPrincipal,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { Things, makeWorkspace } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, owner, person, testServer } from "@earendil-works/pi-roam/v1/testing";
import { AskTools, ASK_SEED } from "../tool-settings.ts";

import { current } from "./settings-helper.ts";
it("seeds both switches, persists independent changes and restores the nearest whole override", async (t) => {
	const dir = realpathSync(mkdtempSync(join(tmpdir(), "ask-switches-")));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const root = join(dir, "ask");
	cpSync(new URL("../", import.meta.url), root, {
		recursive: true,
		filter: (p) => !["test", "node_modules", ".git"].includes(basename(p)),
	});
	const path = join(root, "plugin.json");
	const manifest = JSON.parse(readFileSync(path, "utf8"));
	assert.equal(manifest.default, "off");
	writeFileSync(path, JSON.stringify({ ...manifest, default: "on" }));
	let server = await testServer({ plugins: [root] }, context);
	t.after(() => server.close(context));
	const user = await owner(server, context);
	const by = { kind: "person", person: user.person } as const;
	const { pi, project, session, sibling } = await server.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const pi = await things.pi({}, ctx);
		const project = (
			await makeWorkspace(
				things,
				Project,
				{ workspace: pi, name: "Project", input: { folder: ids.folder(dir) }, by },
				ctx,
			)
		).workspace;
		const make = async (name: string) =>
			(await makeWorkspace(things, SessionWorkspace, { workspace: project, name, input: {}, by }, ctx)).workspace;
		return { pi, project, session: await make("Session"), sibling: await make("Sibling") };
	}, context);
	const as = async <T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>, who = user) =>
		(await server.client(who, context)).root(fn, context);
	const off = (workspace: WorkspaceId) => as(async (ctx) => (await current(ctx, workspace)).disabled!.value);
	const set = (workspace: WorkspaceId, tool: "ask" | "manage", on: boolean, who = user) =>
		as(async (ctx) => (await current(ctx, workspace)).switchTool!({ tool, on }, ctx), who);
	const override = (workspace: WorkspaceId, disabled: string[]) =>
		as(async (ctx) =>
			(await ctx.get(Workspace, { workspace })).makeThing!(
				{ kind: AskTools.name, name: ASK_SEED, input: { disabled } },
				ctx,
			),
		);
	assert.deepEqual(await off(pi), []);
	const viewer = await person(server, { name: "Reader", in: [pi], role: "viewer" }, context);
	await as(async (ctx) => {
		const ref = await current(ctx, pi);
		assert.ok(ref.disabled);
		assert.equal(ref.switchTool, undefined);
	}, viewer);
	const editor = await person(server, { name: "Editor", in: [pi], role: "editor" }, context);
	assert.deepEqual(await set(pi, "manage", false, editor), ["manage"]);
	server = await server.restart(context);
	assert.deepEqual(await off(session), ["manage"]);
	const local = await override(project, ["manage", "ask"]);
	assert.deepEqual(await off(session), ["ask", "manage"]);
	await set(pi, "manage", true);
	assert.deepEqual(await off(project), ["ask", "manage"]);
	const nested = await override(session, ["manage"]);
	assert.deepEqual(await off(session), ["manage"]);
	assert.deepEqual(await off(sibling), ["ask", "manage"]);
	assert.deepEqual(await set(session, "manage", true), []);
	assert.deepEqual(await set(session, "ask", false), ["ask"]);
	await as(async (ctx) => (await ctx.get(Workspace, { workspace: session })).removeThing!(nested, ctx));
	assert.deepEqual(await off(session), ["ask", "manage"]);
	await as(async (ctx) => (await ctx.get(Workspace, { workspace: project })).removeThing!(local, ctx));
	assert.deepEqual(await off(session), []);
});
