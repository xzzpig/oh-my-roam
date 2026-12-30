import type { SessionId } from "@earendil-works/pi-roam/v1";
import type {
  ConversationKey,
  ModelChoice,
} from "@earendil-works/pi-roam/v1/harness";
import {
  useHeld,
  useAction,
  useMessages,
} from "@earendil-works/pi-roam/v1/web";
import {
  ModelPicker,
  type ModelPickerProps,
  useSessionModels,
} from "@earendil-works/pi-roam/v1/web/providers";
import { useEffect, useState, useCallback } from "react";
import { SideChats, type Configuration } from "./contract.ts";
import { messages } from "./messages.ts";
import styles from "./side-chat.module.css";
const NO_READ = [] as const;
export function Picker({
  session,
  draft,
  conversation,
}: {
  draft?: {
    choice: ModelChoice | undefined;
    select: (value: ModelChoice) => void;
  };
  session: SessionId;
  conversation: ConversationKey;
}) {
  const hold = useHeld(SideChats, { session }, NO_READ);
  const can = hold.kind === "ready" ? hold.held.can.configure : undefined;
  const offered = useSessionModels(session, "own");
  const { run, pending } = useAction(can);
  const { t } = useMessages(messages);
  const [config, setConfig] = useState<Configuration>();
  const [failed, setFailed] = useState(false);
  const preview = !!draft;
  const change = useCallback(
    async (choice?: ModelChoice) => {
      if (!can) return;
      const result = await run((ctx) =>
        preview
          ? can.preview({ from: conversation }, ctx)
          : can.settings({ conversation, ...(choice ? { choice } : {}) }, ctx),
      );
      if (result.kind === "done") {
        setConfig(result.value);
        setFailed(false);
      } else {
        setConfig(undefined);
        setFailed(true);
      }
    },
    [can, conversation, run, preview],
  );
  useEffect(() => {
    void change();
  }, [change]);
  if (!can) return null;
  return (
    <div className={styles.picker}>
      {failed && (
        <button type="button" onClick={() => void change()}>
          {t("retryModels")}
        </button>
      )}
      {config && offered.kind === "ready" && (
        <TopicPicker
          config={draft?.choice ? { ...config, current: draft.choice } : config}
          models={offered.rows}
          pending={pending}
          change={draft?.select ?? change}
        />
      )}
    </div>
  );
}

// Roam carries the previous level across models and its native level list is unfiltered.
// Keep its model search, but offer only the levels the runtime reported for this topic.
export function TopicPicker({
  config,
  models,
  pending,
  change,
}: {
  config: Configuration;
  models: NonNullable<ModelPickerProps["models"]>;
  pending: boolean;
  change: (choice: ModelChoice) => void;
}) {
  const { t } = useMessages(messages);
  const supported = (provider: string, model: string) =>
    config.available.find((x) => x.provider === provider && x.model === model)
      ?.levels ?? [];
  const rows = models
    .map((row) => ({
      ...row,
      models: row.models
        .filter((m) => supported(row.provider, m.model).length)
        .map((m) => ({ ...m, reasoning: false })),
    }))
    .filter((row) => row.models.length);
  const value = config.current;
  const levels = value ? supported(value.provider, value.model) : [];
  const visible =
    value &&
    rows.some(
      (r) =>
        r.provider === value.provider &&
        r.models.some((m) => m.model === value.model),
    );
  function choose(next: ModelChoice) {
    const allowed = supported(next.provider, next.model);
    const thinking = allowed.includes(next.thinking)
      ? next.thinking
      : allowed[0];
    if (thinking) change({ ...next, thinking });
  }
  return (
    <>
      <div className={styles.model}>
        <ModelPicker
          variant="ghost"
          value={visible ? value : null}
          models={rows}
          {...(!pending ? { onChange: choose } : {})}
        />
      </div>
      {visible && levels.length > 1 && (
        <select
          className={styles.level}
          aria-label={t("thinking")}
          title={t("thinking")}
          disabled={pending}
          value={value.thinking}
          onChange={(e) => {
            const thinking = levels.find((x) => x === e.target.value);
            if (thinking) change({ ...value, thinking });
          }}
        >
          {levels.map((level) => (
            <option key={level}>{level}</option>
          ))}
        </select>
      )}
    </>
  );
}
