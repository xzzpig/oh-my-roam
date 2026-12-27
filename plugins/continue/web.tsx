import { IconButton, Tooltip } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
  ErrorLine,
  PluginTexts,
  useAction,
  useHeld,
  useMessages,
} from "@earendil-works/pi-roam/v1/web";
import {
  composerPart,
  type ComposerButtonProps,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { type ReactNode, useState } from "react";
import { Continuation, type Ticket } from "./contract.ts";
import { messages, zh } from "./messages.ts";

const READ = ["current"] as const;
export function Continue({
  where: { session, conversation },
}: ComposerButtonProps) {
  const hold = useHeld(
    Continuation,
    session && conversation ? { session } : undefined,
    READ,
  );
  const held = hold.kind === "ready" ? hold.held : undefined;
  const send = held?.can.send;
  const action = useAction(send);
  const { t } = useMessages(messages);
  const ticket = held?.data.current.ticket;
  if (!ticket || !conversation) return null;
  return (
    <ResumeButton
      key={`${session}:${conversation}:${ticket.task}`}
      ticket={ticket}
      conversation={conversation}
      label={t("resume")}
      failure={<ErrorLine text={t("failed")} />}
      pending={action.pending}
      resume={
        send &&
        (async () => {
          const result = await action.run((ctx) => send.resume(ticket, ctx));
          return result.kind === "done" && result.value;
        })
      }
    />
  );
}

export function ResumeButton({
  ticket,
  conversation,
  label,
  failure,
  pending,
  resume,
}: {
  ticket: Ticket;
  conversation: string;
  label: string;
  failure: ReactNode;
  pending: boolean;
  resume: (() => Promise<boolean>) | undefined;
}) {
  const [failed, setFailed] = useState(false);
  if (!resume || ticket.conversation !== conversation) return null;
  return (
    <>
      <Tooltip.Root>
        <Tooltip.Trigger
          render={
            <IconButton
              type="button"
              aria-label={label}
              hierarchy="tertiary"
              semantic="information"
              density="default"
              disabled={pending}
              onClick={async () => {
                setFailed(false);
                setFailed(!(await resume()));
              }}
            />
          }
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            width="1em"
            height="1em"
            fill="currentColor"
          >
            <path d="M6.5 5.2a1.5 1.5 0 0 1 2.27-1.29l11.3 6.8a1.5 1.5 0 0 1 0 2.58l-11.3 6.8A1.5 1.5 0 0 1 6.5 18.8z" />
          </svg>
        </Tooltip.Trigger>
        <Tooltip.Portal>
          <Tooltip.Positioner side="top">
            <Tooltip.Popup>{label}</Tooltip.Popup>
          </Tooltip.Positioner>
        </Tooltip.Portal>
      </Tooltip.Root>
      {failed && failure}
    </>
  );
}
export default defineFacet((_host, self) => {
  self.contribute(Translations, messages.translations);
  self.contribute(PluginTexts, [
    {
      locale: "zh-Hans",
      plugins: {
        [messages.namespace]: { title: zh.title, description: zh.description },
      },
    },
  ]);
  composerPart(self, {
    slot: "controls",
    part: "xzzpig.continue.resume",
    component: Continue,
  });
});
