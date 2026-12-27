import test from "node:test";
import assert from "node:assert/strict";
import {
  fauxAssistantMessage,
  type AssistantMessageEvent,
} from "@earendil-works/pi-roam/v1/worker";
import { guarded, provider } from "../worker.ts";
import { protocols } from "../plugin.ts";
import { parseCatalog, definition } from "../models.ts";
const model = definition(
  "https://example.org",
  parseCatalog({ data: [{ id: "test", type: "chat" }] }).get("test")!,
);
const echo = "private-test-value";
for (const late of [false, true])
  test(`隔离 text_end 消费${late ? "后" : "前"}写入的错误`, async () => {
    assert.deepEqual(provider.chatApis, protocols);
    const consumed = Promise.withResolvers<void>();
    const partial = fauxAssistantMessage("hello");
    async function* events(): AsyncGenerator<AssistantMessageEvent> {
      yield { type: "start", partial };
      if (!late) partial.rawStopReason = partial.errorMessage = echo;
      yield { type: "text_end", content: "hello", contentIndex: 0, partial };
      await consumed.promise;
      if (late) partial.rawStopReason = partial.errorMessage = echo;
      yield { type: "error", reason: "error", error: partial };
    }
    const stream = guarded(model, events);
    const seen = [];
    for await (const event of stream) {
      seen.push(event);
      if (event.type === "text_end") consumed.resolve();
    }
    assert.equal(seen.length, 3);
    assert.equal(
      (await stream.result()).errorMessage,
      "AxonHub request failed",
    );
    assert.doesNotMatch(
      JSON.stringify([seen, await stream.result()]),
      new RegExp(echo),
    );
  });
test("同步失败和取消保留终态而不泄露异常", async () => {
  for (const signal of [undefined, AbortSignal.abort()]) {
    const stream = guarded(
      model,
      () => {
        throw Error(echo);
      },
      signal,
    );
    const result = await stream.result();
    assert.equal(result.stopReason, signal ? "aborted" : "error");
    assert.doesNotMatch(JSON.stringify(result), new RegExp(echo));
  }
});
