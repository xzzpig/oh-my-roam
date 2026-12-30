import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BACKGROUND_CONTEXT as ctx,
  defineFacet,
} from "@earendil-works/pi-roam/v1";
import { pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { AnswerFoot } from "@earendil-works/pi-roam/v1/web/transcript";
import facet from "../web.tsx";
import { answerAction } from "../contract.web.ts";
for (const names of [[], ["a", "b"], ["b", "a"], ["a"]])
  test(`Answer Foot: ${names.join(",") || "native"}`, async (t) => {
    const clicks: string[] = [];
    const contributor = (id: string) =>
      defineFacet((_host, self) =>
        answerAction(self, {
          id: `demo.${id}`,
          order: 10,
          component: ({ answer }) =>
            answer.markdown === "hide" ? null : (
              <button type="button" onClick={() => clicks.push(id)}>
                {id}
              </button>
            ),
        }),
      );
    const page = await pageStandIns(
      {
        facets: [
          { name: "xzzpig.answer-foot", facet },
          ...names.map((id) => ({
            name: `demo.${id}`,
            facet: contributor(id),
          })),
        ],
      },
      ctx,
    );
    t.after(() => page.close(ctx));
    const draw = (text: string) => (
      <AnswerFoot
        arrived={false}
        answer={{ key: "a:1", markdown: text }}
        time={null}
        quote={null}
        copy={
          <button type="button" onClick={() => clicks.push("copy")}>
            copy
          </button>
        }
        quoteButton={
          <button type="button" onClick={() => clicks.push("quote")}>
            quote
          </button>
        }
        timeNode={<time>12:27</time>}
        BuiltIn={({ copy, quoteButton, timeNode }) => (
          <div>
            {copy}
            {quoteButton}
            {timeNode}
          </div>
        )}
      />
    );
    page.render(
      <>
        {draw("show")}
        {draw("hide")}
      </>,
    );
    const buttons = await page.screen.findAllByRole("button");
    const expected = ["copy", "quote", ...names.toSorted(), "copy", "quote"];
    assert.deepEqual(
      buttons.map((b) => b.textContent),
      expected,
    );
    assert.equal(page.screen.getAllByText("12:27").length, 2);
    for (const b of buttons) await page.user.click(b);
    assert.deepEqual(clicks, expected);
  });
