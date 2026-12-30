import { Button } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import {
  useHeld,
  useMessages,
  useAction,
} from "@earendil-works/pi-roam/v1/web";
import { useCallback, useEffect, useState } from "react";
import { SideChats, type SideChat, type Turn } from "./contract.ts";
import { handoff } from "./format.ts";
import { messages } from "./messages.ts";
import { begin } from "./delivery.tsx";
import { chatComposer } from "./composers.ts";
const NO_READ = [] as const;
const VIEW = ["view"] as const;
export function useTurns(
  session: SessionId,
  conversation: SideChat["conversation"],
) {
  const feed = useHeld(AgentConversation, { session, conversation }, VIEW);
  const view =
    feed.kind === "ready"
      ? (feed.held.data.view as { entries?: { id: number }[] } | null)
      : null;
  const last = view?.entries?.at(-1)?.id;
  const hold = useHeld(SideChats, { session }, NO_READ);
  const read = hold.kind === "ready" ? hold.held.can.read : undefined;
  const { overlap } = useAction(read);
  const load = useCallback(async () => {
    if (!read) return [];
    const result = await overlap((ctx) => read.turns({ conversation }, ctx));
    return result.kind === "done" ? result.value : [];
  }, [read, conversation, overlap]);
  return useTurnIndex(chatComposer(session, conversation), last, read && load);
}

// Hide both handoff surfaces in the render that observes a new transcript version,
// before effects run. A late response must never republish the previous index.
export function useTurnIndex(
  topic: string,
  last: number | undefined,
  load?: () => Promise<Turn[]>,
) {
  const [index, setIndex] = useState<{
    topic: string;
    last: number;
    turns: Turn[];
  }>();
  useEffect(() => {
    if (!load || last === undefined) return;
    let active = true;
    void load().then((turns) => {
      if (active) setIndex({ topic, last, turns });
    });
    return () => {
      active = false;
    };
  }, [topic, last, load]);
  return load && index?.topic === topic && index.last === last
    ? index.turns
    : [];
}
export function Transfer({
  turns,
  bring,
}: {
  turns: Turn[];
  bring: (text: string) => void;
}) {
  const { t } = useMessages(messages);
  const answers = turns.filter((row) => row.answer && !row.inherited);
  const [selected, select] = useState<number>();
  const id =
    answers.find((row) => row.id === selected)?.id ?? answers.at(-1)?.id;
  if (!answers.length) return null;
  return (
    <div style={{ display: "grid", gap: 6 }}>
      <select
        aria-label={t("selectAnswer")}
        style={{ maxWidth: "100%", minWidth: 0 }}
        value={id}
        onChange={(e) => select(Number(e.target.value))}
      >
        {answers.map((a, i) => (
          <option key={a.id} value={a.id}>
            {i + 1}. {a.text.slice(0, 60)}
          </option>
        ))}
      </select>
      <Button
        density="compact"
        hierarchy="tertiary"
        onClick={() => bring(handoff(turns, id))}
      >
        {t("addToChat")}
      </Button>
      <Button
        density="compact"
        hierarchy="tertiary"
        onClick={() => bring(handoff(turns))}
      >
        {t("bringAll")}
      </Button>
    </div>
  );
}

export function useSummary({
  session,
  chat,
}: {
  session: SessionId;
  chat: SideChat;
}) {
  const hold = useHeld(SideChats, { session }, NO_READ);
  const send = hold.kind === "ready" ? hold.held.can.send : undefined;
  const { run, pending, error } = useAction(send);
  const { t } = useMessages(messages);
  return (onDone: () => void) => {
    if (!send) return null;
    const submit = async () => {
      const finish = begin(
        chatComposer(session, chat.from),
        chatComposer(session, chat.conversation),
      );
      const result = await run((ctx) =>
        send.summary({ conversation: chat.conversation }, ctx),
      );
      if (result.kind === "done") {
        finish(result.value);
        onDone();
      }
    };
    return (
      <>
        <Button
          density="compact"
          hierarchy="tertiary"
          disabled={pending}
          onClick={() => void submit()}
        >
          {t("summary")}
        </Button>
        {error && <span role="alert">{t("summaryFailed")}</span>}
      </>
    );
  };
}
