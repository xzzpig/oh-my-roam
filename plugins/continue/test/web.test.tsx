import { componentOf, ErrorLine } from "@earendil-works/pi-roam/v1/web";
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { setImmediate as flush } from "node:timers/promises";
import { Continue, ResumeButton } from "../web.tsx";
import { Continuation, type Ticket } from "../contract.ts";
import {
  allow,
  constant,
  BACKGROUND_CONTEXT as ctx,
} from "@earendil-works/pi-roam/v1";
import { ids, ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing";
import {
  pageStandIns,
  standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";

test("only a matching send grant enables Continue; a rejection leaves the draft intact", async (t) => {
  const form = document.createElement("form");
  const draft = document.createElement("input");
  draft.value = "unsent";
  const mount = document.createElement("div");
  form.append(draft, mount);
  document.body.append(form);
  const root = createRoot(mount);
  t.after(() => {
    root.unmount();
    form.remove();
  });
  let submitted = false;
  form.onsubmit = (e) => {
    e.preventDefault();
    submitted = true;
  };
  const ticket = { task: 42, conversation: "1" } as Ticket;
  const gate = Promise.withResolvers<boolean>();
  let clicks = 0;
  const run = () => {
    clicks++;
    return gate.promise;
  };
  function draw(conversation: string, send: boolean, pending = false) {
    flushSync(() =>
      root.render(
        <ResumeButton
          ticket={ticket}
          conversation={conversation}
          pending={pending}
          resume={send ? run : undefined}
          label="Continue"
          failure="Rejected"
        />,
      ),
    );
    return mount.querySelector("button");
  }
  assert.equal(draw("1", false), null);
  assert.equal(draw("2", true), null);
  const ready = draw("1", true)!;
  assert.equal(ready.getAttribute("aria-label"), "Continue");
  assert.equal(ready.getAttribute("data-semantic"), "information");
  assert.equal(ready.textContent, "");
  assert.ok(ready.querySelector('svg[aria-hidden="true"]'));
  ready.click();
  const button = draw("1", true, true)!;
  assert.ok(button.disabled);
  button.click();
  assert.equal(clicks, 1);
  gate.resolve(false);
  await flush();
  await flush();
  assert.equal(draw("1", true)!.disabled, false);
  assert.match(mount.textContent, /Rejected/);
  assert.equal(submitted, false);
  assert.equal(draft.value, "unsent");
  assert.equal(draw("2", true), null);
});

test(
  "rejected Continue follows the worker: retry, replacement and removal",
  { timeout: 15000 },
  async (t) => {
    const session = ids.session("test-session");
    const conversation = ROOT_CONVERSATION;
    const current = standInValue<{ ticket?: Ticket }>({
      ticket: { conversation, task: 42 },
    });
    const calls: number[] = [];
    const page = await pageStandIns(
      {
        components: [componentOf(ErrorLine, ({ text }) => <span>{text}</span>)],
        serve: [
          {
            session,
            serve(host) {
              host.serve(
                Continuation,
                (_params, _principal, _admitted, self) => ({
                  current: () => current.watch(self),
                  async resume(ticket) {
                    calls.push(ticket.task);
                    return false;
                  },
                }),
                { admit: () => constant(allow({ granted: ["read", "send"] })) },
              );
            },
          },
        ],
      },
      ctx,
    );
    t.after(() => page.close(ctx));
    page.render(
      <Continue
        where={{ session, conversation, workspace: session }}
        insert={() => assert.fail()}
        focus={() => assert.fail()}
      />,
    );
    const button = () =>
      page.screen.queryByRole("button", { name: "Continue" });
    const first = await page.screen.findByRole("button", { name: "Continue" });
    await page.user.click(first);
    await page.screen.findByText(/Could not continue/);
    await waitFor(() => {
      assert.deepEqual(calls, [42]);
      assert.ok(!first.hasAttribute("disabled"));
    });
    await page.user.click(first);
    await waitFor(() => assert.deepEqual(calls, [42, 42]));
    current.set({ ticket: { conversation, task: 43 } });
    await waitFor(() => assert.ok(button() && !first.isConnected));
    assert.deepEqual(calls, [42, 42]);
    await page.user.click(button()!);
    await waitFor(() => assert.deepEqual(calls, [42, 42, 43]));
    current.set({});
    await waitFor(() => assert.ok(!button()));
    assert.deepEqual(calls, [42, 42, 43]);
  },
);
