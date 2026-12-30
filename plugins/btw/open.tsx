import { createContext, useContext, useLayoutEffect } from "react";
import { chatComposer, registerEditor } from "./composers.ts";
import { Composer, IconButton } from "@earendil-works/elanor-react";
import { ForumIcon } from "@earendil-works/pi-roam/v1/web";
import {
  type ComposerButtonProps,
  useSessionSide,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { SideChatPane } from "./contract.web.ts";

// The start composer deliberately shares the main conversation's mention scope, not its draft.
export const InsideBTW = createContext(false);
export function OpenBTW({ where }: ComposerButtonProps) {
  const side = useSessionSide();
  if (useContext(InsideBTW) || !side || !where.session || !where.conversation)
    return null;
  return (
    <MainControl
      source={chatComposer(where.session, where.conversation)}
      open={() => side.open(SideChatPane, "resume")}
    />
  );
}
function MainControl({ source, open }: { source: string; open: () => void }) {
  const editor = Composer.useActions();
  useLayoutEffect(() => registerEditor(source, editor), [editor, source]);
  return (
    <IconButton
      type="button"
      aria-label="BTW"
      hierarchy="tertiary"
      onClick={open}
    >
      <ForumIcon />
    </IconButton>
  );
}
