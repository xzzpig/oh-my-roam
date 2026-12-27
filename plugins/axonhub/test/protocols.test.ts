import test from "node:test";
import assert from "node:assert/strict";
import {
  BACKGROUND_CONTEXT as context,
  until,
  type Api,
  type Model,
} from "@earendil-works/pi-roam/v1";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import {
  fauxAssistantMessage,
  normalizeContext,
} from "@earendil-works/pi-roam/v1/worker";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { batch, AxonHub, protocols } from "../plugin.ts";
import { provider } from "../worker.ts";
import { setup } from "./setup.ts";

const part = { type: "output_text", text: "ok", annotations: [] };
const item = {
  id: "msg_a",
  type: "message",
  role: "assistant",
  content: [part],
  status: "completed",
};
const usage = { input_tokens: 10, output_tokens: 5, total_tokens: 15 };
const routes = {
  "openai-completions": {
    path: "/v1/chat/completions",
    header: "authorization",
    events: [
      {
        id: "reply",
        choices: [
          { index: 0, delta: { content: "ok" }, finish_reason: "stop" },
        ],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
      },
    ],
  },
  "openai-responses": {
    path: "/v1/responses",
    header: "authorization",
    events: [
      {
        type: "response.output_item.added",
        output_index: 0,
        item: { ...item, content: [] },
      },
      {
        type: "response.content_part.added",
        item_id: item.id,
        output_index: 0,
        content_index: 0,
        part: { ...part, text: "" },
      },
      {
        type: "response.output_text.delta",
        item_id: item.id,
        output_index: 0,
        content_index: 0,
        delta: "ok",
      },
      { type: "response.output_item.done", output_index: 0, item },
      {
        type: "response.completed",
        response: { id: "resp_a", output: [item], status: "completed", usage },
      },
    ],
  },
  "anthropic-messages": {
    path: "/anthropic/v1/messages",
    header: "x-api-key",
    events: [
      {
        type: "message_start",
        message: {
          id: "msg_a",
          role: "assistant",
          type: "message",
          model: "a",
          content: [],
          usage,
        },
      },
      {
        type: "content_block_start",
        index: 0,
        content_block: { type: "text", text: "" },
      },
      {
        type: "content_block_delta",
        index: 0,
        delta: { type: "text_delta", text: "ok" },
      },
      { type: "content_block_stop", index: 0 },
      { type: "message_delta", delta: { stop_reason: "end_turn" }, usage },
      { type: "message_stop" },
    ],
  },
  "google-generative-ai": {
    path: "/v1beta/models/a:streamGenerateContent",
    header: "x-goog-api-key",
    events: [
      {
        candidates: [
          {
            index: 0,
            content: { role: "model", parts: [{ text: "ok" }] },
            finishReason: "STOP",
          },
        ],
        usageMetadata: {
          promptTokenCount: 10,
          candidatesTokenCount: 5,
          totalTokenCount: 15,
        },
      },
    ],
  },
};
const prompt = normalizeContext({
  messages: [{ role: "user", content: "hello", timestamp: Date.now() }],
});
test("在同一个提供商切换协议后，新会话按新定义发出请求", async (t) => {
  const {
    host,
    workspace,
    provider: thing,
    maker,
    agent,
    mock,
    server,
  } = await setup(t);
  for (const api of protocols) {
    await t.test(api, async () => {
      const { path, header, events } = routes[api];
      let received = { path: "", key: "", body: "" };
      mock.inference = async (req, res) => {
        let body = "";
        for await (const chunk of req) body += chunk;
        received = {
          path: req.url!.split("?")[0],
          key: String(req.headers[header]),
          body,
        };
        res.writeHead(200, { "content-type": "text/event-stream" });
        for (const event of events)
          res.write(
            `${"type" in event ? "event: " + event.type + "\n" : ""}data: ${JSON.stringify(event)}\n\n`,
          );
        res.end();
      };
      await host.root(
        async (ctx) => {
          const ref = await ctx.get(AxonHub.contract, { workspace, thing });
          await ref.replaceOverrides!(
            batch(ref.settings!.value, [
              {
                id: "a",
                overrides: {
                  cost: { input: 2, output: 4 },
                  api,
                  reasoning: true,
                  thinkingLevelMap: { low: null, medium: "medium" },
                  compat:
                    api === "openai-completions"
                      ? {
                          requiresReasoningContentOnAssistantMessages: true,
                          supportsReasoningEffort: true,
                          supportsDeveloperRole: false,
                          maxTokensField: "max_tokens",
                        }
                      : {},
                  promptCache: { short: 300 },
                  samplingParams: { top_p: 0.5 },
                  samplingParamsByThinkingLevel: { medium: { top_p: 0.8 } },
                },
              },
            ]),
            ctx,
          );
        },
        context,
        { principal: maker },
      );
      await host.root(
        async (ctx) => {
          const ref = await ctx.get(AxonHub.contract, { workspace, thing });
          const session = await ctx.get(SessionModels, {
            workspace,
            agents: "own",
          });
          await until(session.complete, Boolean, within("目录", ctx));
          const model = (await session.definition!(
            { provider: thing, model: ids.model("a") },
            ctx,
          )) as Model<Api>;
          assert.equal(model.api, api);
          const send = async () =>
            provider
              .streamSimple(model, prompt, (await ref.authorize!({}, ctx)).auth)
              .result();
          const answer = await send();
          assert.equal(received.path, path);
          assert.equal(
            received.key,
            (header === "authorization" ? "Bearer " : "") + "mock-private-key",
          );
          assert.match(received.body, /hello/);
          if (api !== "google-generative-ai")
            assert.equal(JSON.parse(received.body).model, "a");
          assert.equal(answer.stopReason, "stop");
          assert.partialDeepStrictEqual(answer.content[0], {
            type: "text",
            text: "ok",
          });
          assert(Math.abs(answer.usage.cost.total - 0.00004) < 1e-12);
          assert.equal(model.promptCache?.short, 300);
          assert.equal(model.samplingParamsByThinkingLevel?.medium?.top_p, 0.8);
          const prior = {
            ...fauxAssistantMessage("prior"),
            model: model.id,
            api: model.api,
            provider: model.provider,
          };
          prior.content.unshift({
            type: "thinking",
            thinking: "past reasoning",
            ...(api === "openai-completions"
              ? { thinkingSignature: "reasoning_content" }
              : {}),
          });
          const chat = normalizeContext({
            systemPrompt: "system note",
            tools: [
              {
                name: "lookup",
                description: "lookup",
                parameters: { type: "object", properties: {} },
              },
            ],
            messages: [
              { role: "user", content: "before", timestamp: 0 },
              prior,
              { role: "user", content: "hello", timestamp: 1 },
            ],
          });
          const advanced = await provider
            .streamSimple(model, chat, {
              ...(await ref.authorize!({}, ctx)).auth,
              reasoning: "low",
              sessionId: "session-test",
              cacheRetention: "short",
            })
            .result();
          assert.equal(advanced.stopReason, "stop");
          const body = JSON.parse(received.body);
          assert.match(JSON.stringify(body.tools), /lookup/);
          // 1.11.0 的两种 OpenAI 实现应用分档采样；另两种实现使用自己的思考预算。
          if (api === "openai-completions") {
            assert.equal(body.top_p, 0.8);
            assert.equal(body.reasoning_effort, "medium");
            assert.equal(body.max_tokens, 16384);
            assert.equal(body.messages[0].role, "system");
            assert.equal(body.messages[2].reasoning_content, "past reasoning");
            assert.equal(body.prompt_cache_key, undefined);
          } else if (api === "openai-responses") {
            assert.equal(body.top_p, 0.8);
            assert.equal(body.reasoning.effort, "medium");
            assert.equal(body.prompt_cache_key, "session-test");
            assert(!received.body.includes("past reasoning"));
          } else if (api === "anthropic-messages") {
            assert.equal(body.top_p, undefined);
            assert.equal(body.thinking.type, "enabled");
            assert.equal(body.system[0].cache_control.type, "ephemeral");
            assert.equal(body.messages[1].content[0].text, "past reasoning");
          } else {
            assert.equal(body.generationConfig.topP, undefined);
            assert.equal(
              body.generationConfig.thinkingConfig.includeThoughts,
              true,
            );
            assert.equal(body.contents[1].parts[0].thought, true);
            assert.equal(body.cachedContent, undefined);
          }
          mock.inference = (req, res) => {
            res.writeHead(401, { "content-type": "application/json" });
            res.end(
              JSON.stringify({ error: { message: req.headers[header] } }),
            );
          };
          const error = await send();
          if (api === "openai-completions") {
            mock.inference = (req, res) => {
              res.writeHead(200, { "content-type": "text/event-stream" });
              res.end(
                `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: "ok" }, finish_reason: req.headers.authorization }] })}\n\ndata: [DONE]\n\n`,
              );
            };
            const stream = provider.streamSimple(
              model,
              prompt,
              (await ref.authorize!({}, ctx)).auth,
            );
            const records = [];
            for await (const event of stream) records.push(event);
            const final = await stream.result();
            assert.equal(final.stopReason, "error");
            assert.doesNotMatch(
              JSON.stringify([records, final]),
              /mock-private-key/,
            );
          }
          assert.equal(error.stopReason, "error");
          assert.doesNotMatch(
            JSON.stringify([error, server.world.errors]),
            /mock-private-key/,
          );
        },
        context,
        { principal: agent },
      );
    });
  }
});
