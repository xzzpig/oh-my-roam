import { Composer, type ComposerActions } from "@earendil-works/elanor-react";
import { test } from "node:test";
import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { ids, ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing";
import { pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { SessionSideProvider } from "@earendil-works/pi-roam/v1/web/transcript";
import { DraftConnection } from "../open.tsx";
import { handoff } from "../format.ts";
import { begin, CopyResult } from "../delivery.tsx";
import { capture, registerEditor, chatComposer } from "../composers.ts";
test("real editor preserves remembered selection, chip and text; detached delivery stays copy-only", async (t) => {
  const page = await pageStandIns({}, ctx);
  t.after(() => page.close(ctx));
  const session = ids.session("source");
  const source = chatComposer(session, ROOT_CONVERSATION);
  const delayed = begin(source, "mobile");
  const chip = { id: "test", label: "chip" };
  const ref: { current: ComposerActions<typeof chip> | null } = {
    current: null,
  };
  let sent = 0;
  page.render(
    <SessionSideProvider value={{ area: "main", open() {} }}>
      <Composer.Root
        actionsRef={ref}
        defaultValue={["before", chip, "after"]}
        renderChip={() => <span>chip</span>}
        toText={(parts) => parts.join("")}
        onSubmit={() => {
          sent++;
        }}
      >
        <Composer.Prompt aria-label="message" />
        <DraftConnection
          where={{
            session,
            workspace: session,
            conversation: ROOT_CONVERSATION,
          }}
          insert={() => assert.fail()}
          focus={() => assert.fail()}
        />
      </Composer.Root>
      <button type="button">blur</button>
      <CopyResult topic="mobile" />
    </SessionSideProvider>,
  );
  await page.screen.findByLabelText("message");
  const editor = ref.current!;
  const field = page.screen.getByLabelText("message");
  field.focus();
  const node = Array.from(field.childNodes).find(
    (n) => n.nodeType === 3 && n.textContent?.includes("before"),
  );
  assert.ok(node);
  document.getSelection()!.setBaseAndExtent(node, 1, node, 4);
  document.dispatchEvent(new Event("selectionchange"));
  page.screen.getByText("blur").focus();
  const thread = handoff(
    [false, true].map((answer, id) => ({
      id,
      answer,
      key: "",
      text: answer ? "回答" : "提问",
      inherited: false,
    })),
  );
  assert.equal(thread, "User: 提问\n\nBTW: 回答");
  delayed(thread);
  await page.screen.findByDisplayValue("User: 提问 BTW: 回答");
  assert.deepEqual(editor.getValue(), ["before", chip, "after"]);
  const append = capture(source);
  await Promise.resolve();
  assert.ok(append(thread));
  assert.ok(!append("answer"));
  assert.deepEqual(editor.getValue(), ["before", chip, `after\n\n${thread}`]);
  assert.equal(sent, 0);
});
test("ambiguous, replaced and refused targets never replay", () => {
  let writes = 0;
  const editor = {
    getValue: () => [],
    insert: () => {
      writes++;
      return false;
    },
  };
  const first = registerEditor("s", editor);
  const delayed = capture("s");
  const second = registerEditor("s", editor);
  const ambiguous = capture("s");
  first();
  assert.ok(!delayed("test"));
  assert.ok(!ambiguous("test"));
  assert.equal(writes, 0);
  const refused = capture("s");
  assert.ok(!refused("test"));
  second();
  assert.ok(!refused("test"));
  assert.equal(writes, 1);
});
