import assert from "node:assert/strict";
import test from "node:test";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import {
  GenerationTask,
  type Harness,
  type HookApi,
  type Message,
} from "@earendil-works/pi-roam/v1/worker";
import { beforeRequest, providerName } from "../worker.ts";
import { defaults, type HeldRule } from "../rules.ts";
const key = "xzzpig.model-agents";
const user: Message = { role: "user", content: "input", timestamp: 1 };
const original: Message[] = [
  {
    role: "system",
    timestamp: 0,
    content: "base",
    sections: { [key]: "other" },
  },
  user,
  {
    role: "system",
    timestamp: 2,
    content: "",
    sections: { [key + "-1"]: null },
  },
];
function fixture() {
  const names = ["Hub", "hub", ""].map((value, i) => ({
    thing: String(i),
    ref: { name: { value }, info: { value: { providerName: "Fallback" } } },
    granted: new Set(["use"]),
  }));
  const rules: HeldRule[] = ["hub/a", "*/b", "fallback/a"].map(
    (pattern, i) => ({
      ...defaults,
      pattern,
      id: String(i),
      depth: 0,
      text: `rule${i}`,
    }),
  );
  const harness = {
    getTask: async (task: string) => {
      if (task === "missing") return;
      const [provider, modelId] = task.split("/");
      return {
        conversationId: task,
        kind: GenerationTask.definition.name,
        state: {
          status: "running",
          checkpoint: { phase: "request", model: { provider, modelId } },
        },
      };
    },
  } as unknown as Harness;
  function load() {
    return beforeRequest(
      () => harness,
      (id) =>
        providerName(
          names as unknown as Parameters<typeof providerName>[0],
          id,
        ),
      () => rules,
    );
  }
  let run = load();
  return {
    names,
    rules,
    restart() {
      run = load();
    },
    send: (taskId: string, messages = original, conversationId = taskId) =>
      run(
        { messages },
        {
          conversationId,
          taskId,
          agent: async () => ({ model: { modelId: "not-selected" } }),
        } as unknown as HookApi,
        ctx,
      ),
  };
}
test("checkpoint isolation, concurrent requests, restart, same names and fallback", async () => {
  const { send, restart, names, rules } = fixture();
  const baseline = structuredClone(original);
  const results = await Promise.all(
    ["0/a", "1/a", "0/b", "2/a"].map((id) => send(id)),
  );
  for (const [i, n] of [0, 0, 1, 2].entries())
    assert.deepEqual(results[i]?.messages[0], {
      ...original[0],
      sections: {
        [key]: "other",
        [key + "-2"]: "# Model instructions\n\nrule" + n,
      },
    });
  assert.deepEqual(original, baseline);
  restart();
  assert.deepEqual(await send("0/a"), results[0]);
  names[0]!.ref.name.value = "renamed";
  assert.equal(await send("0/a"), undefined);
  rules[0]!.pattern = "renamed/a";
  rules[0]!.text = "updated";
  assert.match(JSON.stringify(await send("0/a")), /updated/);
  rules.length = 0;
  assert.equal(await send("0/a"), undefined);
  rules.push({ ...defaults, depth: 0, id: "1", text: "new" });
  assert.deepEqual((await send("0/a", [user]))?.messages, [
    { role: "system", timestamp: 0, content: "# Model instructions\n\nnew" },
    user,
  ]);
});
test("missing or mismatched task and missing or revoked provider do not contribute", async () => {
  const { send, names } = fixture();
  assert.equal(await send("missing"), undefined);
  assert.equal(await send("0/a", original, "different"), undefined);
  assert.equal(await send("none/b"), undefined);
  names[0]!.granted.clear();
  assert.equal(await send("0/a"), undefined);
});
