import {
  collect,
  plugin,
  type FacetSelf,
  type TableItem,
} from "@earendil-works/pi-roam/v1";
import type { AnswerFootProps } from "@earendil-works/pi-roam/v1/web/transcript";
import type { ComponentType } from "react";
export type AnswerAction = {
  readonly id: string;
  readonly order: number;
  readonly component: ComponentType<AnswerFootProps>;
};
export const actions = plugin("xzzpig.answer-foot").registry<
  readonly AnswerAction[],
  ReadonlyMap<string, TableItem<AnswerAction>>
>("actions", { version: 1 });
export function answerAction(self: FacetSelf, action: AnswerAction) {
  collect(self, actions, [action]);
}
