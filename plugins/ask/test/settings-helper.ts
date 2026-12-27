import assert from "node:assert/strict";
import { ThingsList, type WorkspaceId, type Ctx, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { AskTools } from "../tool-settings.ts";
export async function current(ctx: Ctx<PiRoamPrincipal>, workspace: WorkspaceId) {
	const list = await ctx.get(ThingsList, { workspace, kind: AskTools.name, from: "" });
	const watch = await list.list.watch(ctx);
	const row = watch.value.rows.findLast((r) => !r.hidden);
	await watch.stop();
	assert.ok(row, "expected Ask settings");
	const ref = await ctx.get(AskTools.contract, { workspace, thing: row.thing });
	return ref;
}
