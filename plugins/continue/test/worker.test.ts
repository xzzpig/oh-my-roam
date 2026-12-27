import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { setImmediate as flush } from "node:timers/promises";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import {
  stopConversation,
  StopsDoc,
} from "@earendil-works/pi-roam/v1/worker/sessions";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
  createModels,
  createRegistry,
  Harness,
  MemoryStorage,
  fauxProvider,
  fauxAssistantMessage as message,
  type HarnessSettings,
  LiveDoc,
} from "@earendil-works/pi-roam/v1/worker";
import {
  SessionHarness,
  type OpenHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import type { Ticket } from "../contract.ts";
import worker, { observe } from "../worker.ts";

const error = () =>
  message("", { stopReason: "error", errorMessage: "failed" });
const person = { kind: "person", person: "alice" };
// Exercise the registered remote factory with Chord's admission and registry boundaries.
function bind(open: OpenHarness, settings: unknown) {
  let resume!: (ticket: Ticket, call: unknown) => Promise<boolean>;
  let granted!: string[];
  const host = {
    serve(_type: unknown, make: Function, options: { admit: Function }) {
      const admission = options.admit({}, person, {
        registry: () => ({ value: { session: "test" } }),
        get: () => ({ answer: {} }),
        derive: (_: unknown, compute: Function) =>
          compute([{ ticks: ["read"] }]),
      });
      granted = admission.value.granted;
      const self = {
        registry: (key: unknown) =>
          key === SessionHarness ? { value: open } : settings,
        retryOn: () => {},
      };
      resume = make({}, person, {}, self).resume;
    },
  };
  worker.setup(host as never, {} as never);
  return {
    granted,
    resume: (ticket: Ticket, principal: unknown = person) =>
      resume(ticket, { ...ctx, principal }),
  };
}
async function fixture(t: TestContext, options: HarnessSettings = {}) {
  const faux = fauxProvider();
  const models = createModels();
  models.setProvider(faux.provider);
  const durable = await Harness.open(
    new MemoryStorage(),
    {
      models,
      registry: createRegistry(),
      settings: { retry: { enabled: false }, ...options },
    },
    ctx,
  );
  t.after(() => durable.close(ctx));
  const { provider, id: modelId } = faux.getModel();
  const root = await durable.root(ctx, {
    agent: { model: { provider, modelId } },
  });
  const key = conversationKey(root.id);
  const open = {
    durable,
    closing: false,
    ready: async () => {},
  } as unknown as OpenHarness;
  let notify!: () => Promise<void>;
  let stopped = false;
  const settings = {
    value: { known: true, ended: false, main: key },
    watch: async () => ({
      start(fn: typeof notify) {
        notify = fn;
      },
      stop() {
        stopped = true;
      },
    }),
  };
  async function follow() {
    let ticket: Ticket | undefined;
    const observation = await observe(
      open,
      settings as never,
      {
        advance(call) {
          if (call.kind === "value") ticket = call.value.ticket;
        },
        end() {},
      },
      ctx,
    );
    t.after(() => observation.detach());
    await flush();
    return {
      get ticket() {
        return ticket;
      },
      detach: observation.detach,
    };
  }
  const input = (content = "hello") =>
    root.submit({ type: "input", content }, ctx);
  const live = () =>
    root.commit(
      async (tx) => JSON.parse(JSON.stringify(await tx.doc(LiveDoc, root.id))),
      ctx,
    );
  async function fail() {
    faux.setResponses([error()]);
    await (await input()).wait(ctx);
    assert.equal((await live()).runFailure?.reason, "model_error");
  }
  return {
    ...bind(open, settings),
    root,
    live,
    fail,
    follow,
    input,
    faux,
    key,
    settings,
    open,
    change: () => notify(),
    stopped: () => stopped,
  };
}
test("initial state, session access, main switch, close and release", async (t) => {
  const f = await fixture(t);
  await f.fail();
  const view = await f.follow();
  assert.deepEqual(f.granted, ["read"]);
  const ticket = view.ticket;
  assert.ok(ticket);
  assert.equal(await f.resume(ticket, { kind: "server" }), false);
  assert.equal(
    await f.resume({ ...ticket, conversation: "42" as Ticket["conversation"] }),
    false,
  );
  f.settings.value.main = "42" as Ticket["conversation"];
  await f.change();
  assert.equal(view.ticket, undefined);
  f.settings.value.main = f.key;
  await f.change();
  assert.deepEqual(view.ticket, ticket);
  f.settings.value.ended = true;
  await f.change();
  assert.equal(view.ticket, undefined);
  assert.equal(await f.resume(ticket), false);
  view.detach();
  assert.ok(f.stopped());
});

test("two simultaneous callers, another failure and a later successful run", async (t) => {
  const f = await fixture(t);
  await f.fail();
  const view = await f.follow();
  const first = view.ticket;
  assert.ok(first);
  f.faux.setResponses([error(), message("ok")]);
  const results = await Promise.all([f.resume(first), f.resume(first)]);
  assert.deepEqual(results.sort(), [false, true]);
  await f.root.waitForIdle(ctx);
  await flush();
  const second = view.ticket;
  assert.ok(second);
  assert.notEqual(second.task, first.task);
  assert.equal(await f.resume(first), false);
  await (await f.input("next")).wait(ctx);
  await flush();
  assert.equal(view.ticket, undefined);
  assert.equal(await f.resume(second), false);
});
async function queue(f: Awaited<ReturnType<typeof fixture>>) {
  const gate = Promise.withResolvers<void>();
  const started = Promise.withResolvers<void>();
  const seen: unknown[] = [];
  f.faux.setResponses([
    async () => {
      started.resolve();
      await gate.promise;
      return error();
    },
    (request) => {
      seen.push(...request.messages.map((m) => m.content));
      return message("ok");
    },
  ]);
  const initial = await f.input();
  await started.promise;
  const queued = await f.input("queued");
  gate.resolve();
  await initial.wait(ctx);
  return { queued, seen };
}
test("native continuation places queued input without another prompt", async (t) => {
  const f = await fixture(t, { afterFailedRun: "keep" });
  const { queued, seen } = await queue(f);
  const view = await f.follow();
  assert.ok(view.ticket);
  assert.equal(await f.resume(view.ticket), true);
  assert.equal((await queued.wait(ctx)).status, "done");
  assert.deepEqual(seen, ["hello", "queued"]);
});
for (const mode of ["reset", "successor"])
  test(`stale failure after ${mode}`, async (t) => {
    const f = await fixture(t, { afterFailedRun: "continue" });
    const view = await f.follow();
    if (mode === "reset") {
      await f.fail();
      await flush();
      assert.ok(view.ticket);
      await f.root.reset(undefined, ctx);
    } else {
      const { queued } = await queue(f);
      assert.equal((await queued.wait(ctx)).status, "done");
    }
    await flush();
    const { runFailure, run } = await f.live();
    assert.equal(run, undefined);
    assert.equal(runFailure.reason, "model_error");
    assert.equal(view.ticket, undefined);
    assert.equal((await f.follow()).ticket, undefined);
    assert.equal(
      await f.resume({ conversation: f.key, task: runFailure.taskId }),
      false,
    );
  });
test("blocking compaction failure is eligible", async (t) => {
  const f = await fixture(t, {
    compaction: {
      enabled: true,
      reserveTokens: 127900,
      keepRecentTokens: 1,
      backgroundTokens: 0,
    },
  });
  f.faux.setResponses([message("ok"), error()]);
  await (await f.input()).wait(ctx);
  await (await f.input("x".repeat(2000))).wait(ctx);
  const { runFailure } = await f.live();
  assert.equal(runFailure.reason, "model_error");
  assert.match(runFailure.detail, /Compaction failed/);
  assert.equal((await f.follow()).ticket?.task, runFailure.taskId);
});
for (const mode of ["Stop", "abort"])
  test(
    `running model interrupted with ${mode}`,
    { timeout: 10000 },
    async (t) => {
      const f = await fixture(t);
      const view = await f.follow();
      const started = Promise.withResolvers<void>();
      f.faux.setResponses([
        async (_, options) => {
          started.resolve();
          await new Promise<void>((resolve) =>
            options?.signal?.addEventListener("abort", () => resolve(), {
              once: true,
            }),
          );
          return message("late");
        },
        message("ok"),
      ]);
      const first = await f.input();
      await started.promise;
      assert.equal(view.ticket, undefined);
      if (mode === "Stop") await stopConversation(f.open, f.key, ctx);
      else await f.root.abort(ctx);
      await first.wait(ctx);
      await flush();
      const { runFailure } = await f.live();
      assert.equal(runFailure.reason, "aborted");
      const marker = await f.root.commit(
        async (tx) => (await tx.doc(StopsDoc, f.root.id)).run?.id,
        ctx,
      );
      if (mode === "abort") {
        assert.equal(marker, undefined);
        assert.equal(view.ticket, undefined);
        return;
      }
      assert.equal(marker, runFailure.inputs[0]);
      const other = await f.follow();
      assert.ok(other.ticket);
      assert.deepEqual(view.ticket, other.ticket);
      assert.equal(await f.resume(other.ticket), true);
      await f.root.waitForIdle(ctx);
      await flush();
      assert.equal(view.ticket, undefined);
      assert.equal(other.ticket, undefined);
    },
  );
test("a retry is not a final failure", { timeout: 10000 }, async (t) => {
  const f = await fixture(t, {
    retry: { enabled: true, baseDelayMs: 1, maxRetries: 1 },
  });
  const view = await f.follow();
  const retryable = message("", {
    stopReason: "error",
    errorMessage: "503 Service Unavailable",
  });
  let duringRetry: Ticket | undefined;
  f.faux.setResponses([
    retryable,
    () => {
      duringRetry = view.ticket;
      return retryable;
    },
  ]);
  await (await f.input()).wait(ctx);
  await flush();
  assert.equal(f.faux.state.callCount, 2);
  assert.equal(duringRetry, undefined);
  assert.ok(view.ticket);
});
