import { fieldNames, validate } from "../overrides.ts";
import { agentPart } from "../agent-tools.ts";
import test from "node:test";
import assert from "node:assert/strict";
import {
  BACKGROUND_CONTEXT as ctx,
  checkValue,
} from "@earendil-works/pi-roam/v1";
import { runTool, toolNames } from "@earendil-works/pi-roam/v1/testing";
import { setup } from "./setup.ts";
import { AgentResult } from "../plugin.ts";
const config = "xzzpig__axonhub__models__config",
  configure = config + "ure";
test("worker 工具授权、查询、直接写入、预览与撤回", async (t) => {
  const { server, agent, provider, workspace, connect } = await setup(t);
  const other = await connect("unheld-test");
  const give = agentPart();
  const party = { kind: "agent" as const, session: agent.session };
  await server.holding(agent, workspace, provider, async (ref) => {
    const denied = give([{ thing: provider, ref, granted: ref.granted }]);
    assert.deepEqual(toolNames(denied), []);
    assert.equal(denied.description, undefined);
  });
  for (const thing of [provider, other])
    await server.role(workspace, thing, party, "admin");
  await server.holding(agent, workspace, provider, async (ref) => {
    const part = give([{ thing: provider, ref, granted: ref.granted }]);
    assert.deepEqual(toolNames(part), [config, configure]);
    assert.ok(part.description && part.tools);
    for (const tool of part.tools)
      assert.doesNotMatch(tool.description, /\p{Script=Han}/u);
    const read = part.tools.find((t) => t.name === config)!;
    assert.match(read.description, /automatic.*effective/);
    const help = part.tools.find((t) => t.name === configure)!.description;
    assert.match(help, /effective.*automatic/);
    assert.ok(help.includes(fieldNames.join(", ")));
    const example = JSON.parse(
      help.match(/Example set[^:]*: (\{.*?\})\. /)![1]!,
    );
    validate(example);
    assert.deepEqual(example, { input: ["text", "image"], cost: { input: 2 } });
    assert.ok(checkValue(read.parameters, {}));
    const reply = await read.execute({ provider } as never, {} as never, ctx);
    assert.equal(checkValue(AgentResult, reply.structuredOutput), undefined);
    assert.deepEqual(
      reply.structuredOutput,
      JSON.parse(await runTool(part, config, { provider }, ctx)),
    );
    const call = async (name: string, args: object) => {
      const value = JSON.parse(await runTool(part, name, args, ctx));
      assert.equal(checkValue(AgentResult, value), undefined);
      return value;
    };
    await assert.rejects(call(config, { provider: other }));
    const { revision, snapshot, result } = await call(config, { provider });
    assert.equal(result.models.length, 2);
    assert.equal(result.models[0].enabled, true);
    const first = await call(configure, {
      provider,
      revision,
      snapshot,
      changes: [
        { model: "a", enabled: false, set: { maxTokens: 4096 } },
        { model: "b", set: { thinkingLevelMap: { high: null } } },
      ],
    });
    assert.equal(
      (await call(config, { provider, model: "a" })).result.enabled,
      false,
    );
    const summary = await call(config, { provider });
    assert.equal(
      summary.result.models.find((m: { id: string }) => m.id === "a").enabled,
      false,
    );
    const args = {
      provider,
      revision: first.revision,
      snapshot,
      mode: "patch",
      changes: [
        { model: "a", enabled: true, unset: ["/maxTokens"] },
        { model: "b", enabled: false },
      ],
    };
    const plan = await call(configure, { ...args, preview: true });
    assert.equal(
      (await call(config, { provider, model: "a" })).result.sources.maxTokens,
      "overridden",
    );
    assert.equal(
      (await call(config, { provider, model: "a" })).result.effective.maxTokens,
      4096,
    );
    const done = await call(configure, args);
    assert.deepEqual(plan.result.reports, done.result.reports);
    assert.equal(
      (await call(config, { provider, model: "a" })).result.enabled,
      true,
    );
    assert.equal(
      (await call(config, { provider, model: "b" })).result.enabled,
      false,
    );
    assert.deepEqual(
      (await call(config, { provider, model: "a" })).result.overrides,
      {},
    );
    const array = await call(configure, {
      provider,
      snapshot,
      revision: done.revision,
      mode: "patch",
      changes: [{ model: "a", set: { input: ["text", "image"] } }],
    });
    const cleared = await call(configure, {
      provider,
      snapshot,
      revision: array.revision,
      mode: "patch",
      changes: [{ model: "a", unset: ["/input"] }],
    });
    assert.deepEqual(cleared.result.reports[0].diff[0].old.value, [
      "text",
      "image",
    ]);
    {
      const revoked = give([{ thing: provider, ref, granted: new Set() }]);
      assert.deepEqual(toolNames(revoked), []);
      assert.equal(revoked.description, undefined);
      await assert.rejects(call(config, { provider }));
      await assert.rejects(
        call(configure, { ...args, revision: cleared.revision }),
      );
      const empty = give([]);
      assert.equal(empty.description, undefined);
      assert.deepEqual(toolNames(empty), []);
      await assert.rejects(call(config, { provider }));
      await assert.rejects(
        call(configure, { ...args, revision: cleared.revision }),
      );
    }
  });
});
