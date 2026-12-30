import { collectedByKey, defineFacet } from "@earendil-works/pi-roam/v1";
import {
  Components,
  PluginTexts,
  componentOf,
  useRegistry,
} from "@earendil-works/pi-roam/v1/web";
import {
  AnswerFoot,
  type AnswerFootProps,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { actions } from "./contract.web.ts";
function Foot(props: AnswerFootProps) {
  const { BuiltIn, quoteButton } = props;
  const registered = useRegistry(actions);
  if (!registered?.size) return <BuiltIn {...props} />;
  const ordered = Array.from(registered.values(), (item) => item.value).sort(
    (a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  return (
    <BuiltIn
      {...props}
      quoteButton={
        <>
          {quoteButton}
          {ordered.map(({ component: Action, id }) => (
            <Action key={id} {...props} />
          ))}
        </>
      }
    />
  );
}
export default defineFacet((host, self) => {
  self.contribute(PluginTexts, [
    {
      locale: "zh-Hans",
      plugins: {
        "xzzpig.answer-foot": {
          title: "回答操作栏",
          description: "在原生回答操作栏中组合多个插件的按钮。",
        },
      },
    },
  ]);
  host.serve(actions, {
    compose: (table, { report }) =>
      collectedByKey(table, (item) => item.id, report),
  });
  self.contribute(Components, [
    componentOf(AnswerFoot, Foot, { replaces: true }),
  ]);
});
