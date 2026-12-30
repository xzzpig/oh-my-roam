import { Composer } from "@earendil-works/elanor-react";
import { test } from "node:test";
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { ids, ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing";
import { pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { SessionSideProvider } from "@earendil-works/pi-roam/v1/web/transcript";
import { OpenBTW, InsideBTW } from "../open.tsx";
import { SideChatPane } from "../contract.web.ts";
test("BTW opens from native controls without submitting the form or requiring Answer Foot", async (t) => {
  const page = await pageStandIns({}, ctx);
  t.after(() => page.close(ctx));
  const session = ids.session("test");
  const calls: unknown[] = [];
  let sends = 0;
  const control = (
    <OpenBTW
      where={{ session, workspace: session, conversation: ROOT_CONVERSATION }}
      insert={() => assert.fail()}
      focus={() => assert.fail()}
    />
  );
  page.render(
    <SessionSideProvider
      value={{
        area: "main",
        open(token: unknown, route?: unknown) {
          assert.equal(route, "resume");
          calls.push(token);
        },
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
          <InsideBTW value={true}>{control}</InsideBTW>
        </Composer.Root>
        <button type="submit">Send</button>
      </form>
    </SessionSideProvider>,
  );
  await page.user.click(
    await page.screen.findByRole("button", { name: "BTW" }),
  );
  assert.deepEqual(calls, [SideChatPane]);
  assert.equal(sends, 0);
  assert.ok(page.screen.getByDisplayValue("/btw untouched"));
  await page.user.click(page.screen.getByText("Send"));
  assert.equal(sends, 1);
});
