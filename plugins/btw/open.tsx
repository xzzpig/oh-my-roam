import { createContext, useContext, useLayoutEffect } from "react";
import { chatComposer, registerEditor } from "./composers.ts";
import { Composer } from "@earendil-works/elanor-react";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";

// The start composer shares the main conversation's mention scope, not its draft.
export const InsideBTW = createContext(false);
export function DraftConnection({ where }: ComposerButtonProps) {
  const inside = useContext(InsideBTW);
  const editor = Composer.useActions();
  const { session, conversation } = where;
  useLayoutEffect(() => {
    if (!inside && session && conversation)
      return registerEditor(chatComposer(session, conversation), editor);
  }, [inside, session, conversation, editor]);
  return null;
}
