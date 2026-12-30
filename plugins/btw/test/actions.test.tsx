import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BACKGROUND_CONTEXT as ctx,
  defineFacet,
  Translations,
} from "@earendil-works/pi-roam/v1";
import { pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import {
  AnswerFoot,
  SessionSideProvider,
  type ComposerHandle,
} from "@earendil-works/pi-roam/v1/web/transcript";
import {
  componentOf,
  Components,
  useMessages,
} from "@earendil-works/pi-roam/v1/web";
import manager from "../../answer-foot/web.tsx";
import { answerAction } from "../answer-foot-contract.web.ts";
import { AddToChat, SideAnswerFoot } from "../answer-foot.tsx";
import { composerShown, startComposer, switchForQuote } from "../composers.ts";
import { messages } from "../messages.ts";
import { cloneElement, useState } from "react";
import { Transfer, useTurnIndex } from "../transfer.tsx";
const btw = defineFacet((_, self) => {
  self.contribute(Translations, messages.translations);
  answerAction(self, {
    id: "xzzpig.btw.answer",
    order: 10,
    component: SideAnswerFoot,
  });
});
const other = defineFacet((_, self) =>
  self.contribute(Components, [
    componentOf(AnswerFoot, () => <span>other</span>, { replaces: true }),
  ]),
);
const row = {
  id: 2,
  key: "a:1",
  text: "whole answer",
  answer: true,
  inherited: false,
};
const foot = (
  <AnswerFoot
    arrived={false}
    answer={{ key: row.key, markdown: row.text }}
    time={null}
    quote={() => {}}
    quoteButton={null}
    copy={null}
    timeNode={null}
    BuiltIn={({ quoteButton }) => <>{quoteButton}</>}
  />
);
for (const mode of ["enabled", "absent", "disabled", "other"])
  test(`optional actions: ${mode}`, async (t) => {
    const enabled = mode === "enabled";
    const page = await pageStandIns(
      {
        facets: [
          { name: "xzzpig.btw", facet: btw },
          ...(enabled || mode === "other"
            ? [{ name: "xzzpig.answer-foot", facet: manager }]
            : []),
          ...(mode === "other" ? [{ name: "a.other", facet: other }] : []),
        ],
        ...(mode === "other" ? { allowWarnings: "answer-foot" } : {}),
      },
      ctx,
    );
    t.after(() => page.close(ctx));
    const sent: string[] = [];
    const bring = (text: string) => sent.push(text);
    const opened: unknown[] = [];
    const quotes: unknown[] = [];
    let independent = true;
    const key = startComposer("test");
    t.after(
      switchForQuote(key, () => {
        independent = false;
      }),
    );
    page.render(
      <SessionSideProvider
        value={{
          area: "test",
          open(...args: unknown[]) {
            assert.equal(args[1], "new");
            opened.push(args);
          },
        }}
      >
        <Transfer turns={[row]} bring={bring} />
        {(enabled || mode === "other") && (
          <>
            <article>
              <p>whole answer</p>
              {foot}
            </article>
            <AddToChat value={{ add: bring, turns: [row] }}>{foot}</AddToChat>
            <AddToChat
              value={{
                add: bring,
                turns: [{ ...row, inherited: true, id: 1 }, row],
              }}
            >
              {foot}
            </AddToChat>
          </>
        )}
      </SessionSideProvider>,
    );
    const buttons = await page.screen.findAllByRole("button", {
      name: "Add to chat",
    });
    assert.equal(buttons.length, enabled ? 2 : 1);
    if (enabled) {
      const shortcut = page.screen.getByLabelText("Add to chat");
      assert.ok(shortcut.querySelector("svg"));
      assert.equal(shortcut.textContent, "");
    }
    for (const b of buttons) await page.user.click(b);
    assert.deepEqual(
      sent,
      buttons.map(() => row.text),
    );
    await page.user.click(page.screen.getByText("Bring back thread"));
    assert.equal(sent.at(-1), "BTW: whole answer");
    if (enabled) {
      const ask = page.screen.getByLabelText("Ask in side chat");
      ask.click();
      assert.equal(independent, false);
      assert.equal(quotes.length, 0);
      t.after(
        composerShown(key, {
          quote: (q: unknown) => quotes.push(q),
        } as unknown as ComposerHandle),
      );
      const node = document.querySelector("article p")!.firstChild!;
      document.getSelection()!.setBaseAndExtent(node, 0, node, 5);
      ask.click();
      assert.equal(opened.length, 2);
      assert.deepEqual(quotes, [
        { kind: "answer", key: "a:1", markdown: row.text },
        { kind: "text", markdown: "whole" },
      ]);
    }
  });

test("a pending answer index hides both stale handoff surfaces", async (t) => {
  const page = await pageStandIns(
    {
      facets: [
        { name: "xzzpig.btw", facet: btw },
        { name: "xzzpig.answer-foot", facet: manager },
      ],
    },
    ctx,
  );
  t.after(() => page.close(ctx));
  const sent: string[] = [];
  const bring = (text: string) => sent.push(text);
  const before = [
    { ...row, id: 1, answer: false, text: "first" },
    row,
    { ...row, id: 3, answer: false, text: "second" },
  ];
  const after = [...before, { ...row, id: 4, key: "a:2", text: "reply" }];
  const pending = Promise.withResolvers<typeof after>();
  const initial = async () => before;
  const refresh = () => pending.promise;
  function Panel() {
    const [updated, setUpdated] = useState(false);
    const turns = useTurnIndex(
      "session/topic",
      updated ? 4 : 3,
      updated ? refresh : initial,
    );
    return (
      <>
        <button type="button" onClick={() => setUpdated(true)}>
          Commit second answer
        </button>
        <Transfer turns={turns} bring={bring} />
        <AddToChat value={{ add: bring, turns }}>{foot}</AddToChat>
      </>
    );
  }
  page.render(<Panel />);
  const all = { name: "Bring back thread" };
  const single = { name: "Add to chat" };
  await page.screen.findByRole("button", all);
  assert.equal(page.screen.getAllByRole("button", single).length, 2);
  await page.user.click(page.screen.getByText("Commit second answer"));
  assert.equal(page.screen.queryByRole("button", all), null);
  assert.equal(page.screen.queryAllByRole("button", single).length, 0);
  pending.resolve(after);
  await page.user.click(await page.screen.findByRole("button", all));
  assert.deepEqual(sent, [
    "User: first\n\nBTW: whole answer\n\nUser: second\n\nBTW: reply",
  ]);
  assert.equal(page.screen.getAllByRole("button", single).length, 2);
});

test("colliding native feet stay hidden while panel and unique answers still work", async (t) => {
  const page = await pageStandIns(
    {
      facets: [
        { name: "xzzpig.btw", facet: btw },
        { name: "xzzpig.answer-foot", facet: manager },
      ],
    },
    ctx,
  );
  t.after(() => page.close(ctx));
  const sent: string[] = [];
  const bring = (text: string) => sent.push(text);
  const turns = [
    { ...row, id: 3, key: "" },
    { ...row, id: 4, text: "unique" },
  ];
  page.render(
    <>
      <Transfer turns={turns} bring={bring} />
      <AddToChat value={{ add: bring, turns }}>
        {foot}
        {foot}
        {cloneElement(foot, { answer: { key: row.key, markdown: "unique" } })}
      </AddToChat>
    </>,
  );
  const buttons = await page.screen.findAllByRole("button", {
    name: "Add to chat",
  });
  assert.equal(buttons.length, 2);
  await page.user.selectOptions(page.screen.getByRole("combobox"), "3");
  for (const button of buttons) await page.user.click(button);
  assert.deepEqual(sent, [row.text, "unique"]);
});

function DefaultTitle() {
  const { t } = useMessages(messages);
  return <span>{t("title")}</span>;
}
for (const [language, title, ask] of [
  ["en", "BTW", "Ask in side chat"],
  ["zh-Hans", "旁聊", "在旁聊中提问"],
  ["zh-Hant", "BTW", "Ask in side chat"],
] as const) {
  test(`title and shortcut: ${language}`, async (t) => {
    const page = await pageStandIns(
      {
        language,
        facets: [
          { name: "xzzpig.btw", facet: btw },
          { name: "xzzpig.answer-foot", facet: manager },
        ],
      },
      ctx,
    );
    t.after(() => page.close(ctx));
    page.render(
      <SessionSideProvider value={{ area: "test", open() {} }}>
        <DefaultTitle />
        {foot}
      </SessionSideProvider>,
    );
    await page.screen.findByText(title);
    assert.ok(page.screen.getByLabelText(ask));
  });
}
