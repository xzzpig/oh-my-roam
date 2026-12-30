import { isLookupTab, sideChatRoute } from "../side-chat-pane.tsx";
import { Composer } from "@earendil-works/elanor-react";
import { test } from "node:test";
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { ids, ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing";
import { pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { SessionSideProvider } from "@earendil-works/pi-roam/v1/web/transcript";
import { DraftConnection, InsideBTW } from "../open.tsx";
import { capture, chatComposer } from "../composers.ts";
import { SideChatPane } from "../contract.web.ts";
test("draft connection has no controls, ignores the start composer and never intercepts send", async (t) => {
  const page = await pageStandIns({}, ctx);
  t.after(() => page.close(ctx));
  const session = ids.session("test");
  let sends = 0;
  const control = (
    <DraftConnection
      where={{ session, workspace: session, conversation: ROOT_CONVERSATION }}
      insert={() => assert.fail()}
      focus={() => assert.fail()}
    />
  );
  page.render(
    <SessionSideProvider
      value={{
        area: "main",
        open: () => assert.fail(),
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          sends++;
        }}
      >
        <input defaultValue="/btw untouched" />
        <Composer.Root toText={(parts) => parts.join("")}>
          <Composer.Prompt aria-label="main" />
          {control}
        </Composer.Root>
        <InsideBTW value={true}>
          <Composer.Root toText={(parts) => parts.join("")}>
            <Composer.Prompt aria-label="new topic" />
            {control}
          </Composer.Root>
        </InsideBTW>
        <button type="submit">Send</button>
      </form>
    </SessionSideProvider>,
  );
  const main = await page.screen.findByLabelText("main");
  assert.deepEqual(page.screen.getAllByRole("button"), [
    page.screen.getByText("Send"),
  ]);
  assert.ok(capture(chatComposer(session, ROOT_CONVERSATION))("answer"));
  assert.equal(main.textContent, "answer");
  assert.equal(page.screen.getByLabelText("new topic").textContent, "");
  assert.equal(sends, 0);
  assert.ok(page.screen.getByDisplayValue("/btw untouched"));
  await page.user.click(page.screen.getByText("Send"));
  assert.equal(sends, 1);
});

test("menu and command empty paths resume; repeated cleanup preserves drafts and topics", () => {
  const part = `side:${SideChatPane.part}`;
  const kept = [`${part}/new`, `${part}/42`, "side:other"];
  for (const topic of [
    undefined,
    "resume",
    "new",
    ROOT_CONVERSATION,
  ] as const) {
    const path = sideChatRoute.format(topic);
    assert.equal(sideChatRoute.parse([...path])?.value, topic);
  }
  assert.deepEqual(sideChatRoute.format(undefined), []);
  for (const lookup of [part, `${part}/resume`, part]) {
    assert.deepEqual(
      [...kept, lookup].filter((p) => !isLookupTab(p)),
      kept,
    );
  }
});
