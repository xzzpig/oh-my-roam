import { useEffect, useState, useRef, useId } from "react";
import { Button } from "@earendil-works/elanor-react";
import {
  defineFacet,
  Translations,
  type WorkspaceId,
  type SessionId,
} from "@earendil-works/pi-roam/v1";
import {
  type ConversationKey,
  type ModelChoice,
} from "@earendil-works/pi-roam/v1/harness";
import {
  ModelProvider,
  type ProviderId,
} from "@earendil-works/pi-roam/v1/providers";
import { ConversationChoice } from "@earendil-works/pi-roam/v1/sessions";
import {
  PluginTexts,
  BoltIcon,
  AddIcon,
  DeleteIcon,
  ExpandMoreIcon,
  thingPage,
  useMakeState,
  useManagedThings,
  useLocate,
  useLinks,
  useNames,
  type MakeProps,
  type ThingSettingsProps,
  useMessages,
  useAction,
  useHeld,
  RowNote,
  ErrorLine,
} from "@earendil-works/pi-roam/v1/web";
import { useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import {
  composerPart,
  type ComposerButtonProps,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { fastMode, Rules, Mode, SettingsKind, messages } from "./plugin.ts";
import { zh } from "./messages.ts";
import { compile, matchingModels, maxPatterns, maxLength } from "./policy.ts";
import styles from "./settings.module.css";
type Catalog = ReturnType<typeof useSessionModels>;
const previewLimit = 5;
function Preview({
  catalog,
  provider,
  patterns,
}: {
  catalog: Catalog;
  provider: ProviderId;
  patterns: string[];
}) {
  const { t } = useMessages(messages);
  const [expanded, setExpanded] = useState(false);
  if (catalog.kind !== "ready")
    return (
      <RowNote>
        {t(catalog.kind === "loading" ? "loadingModels" : "unavailable")}
      </RowNote>
    );
  const models = catalog.rows.find((row) => row.provider === provider)?.models;
  if (!models?.length) return <RowNote>{t("noModels")}</RowNote>;
  const ids = matchingModels(patterns, models);
  return (
    <div className={styles.preview}>
      <div className={styles.caption} role="status">
        {ids.length ? t("matched", String(ids.length)) : t("noMatches")}
      </div>
      {ids.length > 0 && (
        <ul>
          {(expanded ? ids : ids.slice(0, previewLimit)).map((id) => (
            <li key={id}>
              <code>{id}</code>
            </li>
          ))}
        </ul>
      )}
      {ids.length > previewLimit && (
        <Button
          hierarchy="tertiary"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {t(expanded ? "less" : "all")}
        </Button>
      )}
    </div>
  );
}
type ConnectionProps = {
  catalog: Catalog;
  name: string;
  workspace: WorkspaceId;
  provider: ProviderId;
  from: WorkspaceId | null;
  readOnly: boolean;
  single: boolean;
};
type Rule = { id: string; value: string };
function Editor({
  catalog,
  workspace,
  provider,
  name,
  from,
  readOnly,
  single,
}: ConnectionProps) {
  const { t } = useMessages(messages);
  const rules = useHeld(Rules, { workspace, provider }, ["patterns"]);
  const held = rules.kind === "ready" ? rules.held : undefined;
  const action = useAction(held);
  const prefix = useId();
  const next = useRef(0);
  const [draft, edit] = useState<Rule[]>();
  const [status, setStatus] = useState<"saved" | "invalid" | "failure">();
  const saved = held?.data.patterns ?? [];
  const rows = draft ?? saved.map((value, i) => ({ id: `saved-${i}`, value }));
  const errors = rows.map(({ value }) =>
    !value.trim()
      ? "required"
      : value.length > maxLength
        ? "tooLong"
        : !compile([value])
          ? "invalid"
          : undefined,
  );
  const changed =
    rows.length !== saved.length || rows.some((r, i) => r.value !== saved[i]);
  function update(nextRows: Rule[]) {
    edit(nextRows);
    setStatus(undefined);
  }
  async function save() {
    if (!held || readOnly || !changed || errors.some(Boolean)) return;
    const result = await action.run((ctx) =>
      held.plain.save({ patterns: rows.map((r) => r.value) }, ctx),
    );
    if (result.kind !== "done") setStatus("failure");
    else if (!result.value) setStatus("invalid");
    else {
      edit(undefined);
      setStatus("saved");
    }
  }
  return (
    <details className={styles.connection} open={single}>
      <summary>
        <strong>{name}</strong>
        <span>
          {readOnly
            ? t("inherited")
            : held
              ? rows.length
                ? t("count", String(rows.length))
                : t("off")
              : null}
        </span>
        <ExpandMoreIcon aria-hidden="true" />
      </summary>
      <div className={styles.editor}>
        {from !== null && <Origin workspace={from} />}
        {!held ? (
          rules.kind !== "loading" && <ErrorLine text={t("failure")} />
        ) : (
          <>
            {rows.length > 0 ? (
              <span className={styles.caption}>{t("field")}</span>
            ) : (
              <RowNote>{t(changed ? "clear" : "noRules")}</RowNote>
            )}
            {rows.map(({ id, value }, i) => {
              const error = errors[i];
              const errorId = `${prefix}-${id}`;
              return (
                <div key={id}>
                  <div className={styles.row}>
                    <input
                      className={styles.field}
                      value={value}
                      placeholder="gpt-.*"
                      spellCheck={false}
                      autoCapitalize="none"
                      autoComplete="off"
                      autoFocus={id.startsWith("new-")}
                      readOnly={readOnly}
                      disabled={action.pending}
                      aria-label={t("rule", String(i + 1))}
                      aria-invalid={!!error}
                      aria-describedby={error ? errorId : undefined}
                      onChange={(e) =>
                        update(
                          rows.map((row) =>
                            row.id === id ? { id, value: e.target.value } : row,
                          ),
                        )
                      }
                    />
                    {!readOnly && (
                      <Button
                        hierarchy="tertiary"
                        disabled={action.pending}
                        aria-label={t("remove", String(i + 1))}
                        onClick={() =>
                          update(rows.filter((row) => row.id !== id))
                        }
                      >
                        <DeleteIcon aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                  {error && (
                    <div id={errorId}>
                      <ErrorLine text={t(error)} />
                    </div>
                  )}
                </div>
              );
            })}
            {!readOnly && (
              <div className={styles.actions}>
                <Button
                  hierarchy="tertiary"
                  disabled={action.pending || rows.length >= maxPatterns}
                  onClick={() =>
                    update([
                      ...rows,
                      { id: `new-${next.current++}`, value: "" },
                    ])
                  }
                >
                  <AddIcon aria-hidden="true" />
                  {t("add")}
                </Button>
                <span role="status">{status === "saved" && t(status)}</span>
                {changed && (
                  <Button
                    disabled={action.pending || errors.some(Boolean)}
                    onClick={save}
                  >
                    {t("save")}
                  </Button>
                )}
              </div>
            )}
            {rows.length > 0 && !errors.some(Boolean) && (
              <Preview
                catalog={catalog}
                provider={provider}
                patterns={rows.map((row) => row.value)}
              />
            )}
            {status && status !== "saved" && <ErrorLine text={t(status)} />}
          </>
        )}
      </div>
    </details>
  );
}
function MakeEntry({ onState }: MakeProps<Record<string, never>>) {
  const { t } = useMessages(messages);
  useMakeState(onState, () => ({ kind: "ready", input: {} }), []);
  return <RowNote>{t("create")}</RowNote>;
}
function Origin({ workspace }: { workspace: WorkspaceId }) {
  const { t } = useMessages(messages);
  const names = useNames();
  const links = useLinks();
  const target = { kind: "workspace" as const, workspace };
  const location = useLocate(target);
  const step =
    location.kind === "ready"
      ? location.path.find((s) => s.workspace === workspace)
      : undefined;
  return step ? (
    <a href={links.href(target, { kind: "settings" })}>
      {t("source", names.place(step.kind, step.name))}
    </a>
  ) : (
    <span>{t("inherited")}</span>
  );
}
const read = [] as const;
function Panel({
  workspace,
  readOnly,
}: ThingSettingsProps<typeof SettingsKind, typeof read>) {
  const { t } = useMessages(messages);
  const list = useManagedThings(workspace);
  const catalog = useSessionModels(workspace, "new");
  if (list.kind !== "ready")
    return list.kind === "loading" ? null : <ErrorLine text={t("failure")} />;
  const rows = list.rows.filter(
    (r) => r.implements === ModelProvider.name && !r.hidden && r.letIn,
  );
  return (
    <div className={styles.panel}>
      <RowNote>{t("note")}</RowNote>
      {readOnly && <RowNote>{t("override")}</RowNote>}
      {!rows.length && <RowNote>{t("empty")}</RowNote>}
      {rows.map((row) => {
        const duplicate = rows.some(
          (other) => other !== row && other.name === row.name,
        );
        const name = duplicate
          ? `${row.name} · ${row.thing.slice(-8)}`
          : row.name;
        if (!row.ticks.includes("manage"))
          return (
            <div className={styles.locked} key={row.thing}>
              <strong>{name}</strong>
              {row.from !== null && <Origin workspace={row.from} />}
              <RowNote>{t("restricted")}</RowNote>
            </div>
          );
        return (
          <Editor
            key={`${workspace}:${row.thing}:${row.from}:${readOnly}`}
            catalog={catalog}
            name={name}
            workspace={workspace}
            provider={row.thing as ProviderId}
            from={row.from}
            readOnly={readOnly || row.from !== null}
            single={rows.length === 1}
          />
        );
      })}
      <details className={styles.help}>
        <summary>{t("help")}</summary>
        <p>{t("hint")}</p>
        <p>{t("cost")}</p>
      </details>
    </div>
  );
}
type Target = {
  session: SessionId;
  conversation: ConversationKey;
};
function Conversation(props: Target) {
  const { session, conversation } = props;
  const choice = useHeld(ConversationChoice, { session, conversation }, [
    "model",
  ]);
  const models = useSessionModels(session, "own");
  const selected = choice.kind === "ready" ? choice.held.data.model : null;
  if (
    !selected ||
    models.kind !== "ready" ||
    !models.rows.some(
      (row) =>
        row.provider === selected.provider &&
        row.models.some((m) => m.model === selected.model),
    )
  )
    return null;
  return (
    <Toggle
      key={JSON.stringify([
        session,
        conversation,
        selected.provider,
        selected.model,
      ])}
      {...props}
      selected={selected}
    />
  );
}
function Toggle({
  session,
  conversation,
  selected,
}: Target & { selected: ModelChoice }) {
  const { t } = useMessages(messages);
  const { provider, model } = selected;
  const state = useHeld(Mode, { session, conversation, provider, model }, [
    "revision",
    "canChange",
  ]);
  const held = state.kind === "ready" ? state.held : undefined;
  const access = held?.plain;
  const changed = held?.data.revision;
  const { overlap } = useAction(held);
  const write = useAction(held);
  const [enabled, show] = useState<boolean | null>(null);
  const [failed, fail] = useState(false);
  // 选择契约不区分空主对话和正在交接的主对话，恢复开启状态时也要提示。
  const [notice, notify] = useState(false);
  useEffect(() => {
    const announce = conversation === "1" && enabled === true;
    notify(announce);
    if (!announce) return;
    const timer = window.setTimeout(() => notify(false), 6000);
    return () => window.clearTimeout(timer);
  }, [conversation, enabled]);
  const sequence = useRef(0);
  useEffect(() => {
    if (!access) {
      show(null);
      return;
    }
    const check = async () => {
      const id = ++sequence.current;
      const result = await overlap((ctx) => access.read({}, ctx));
      if (id === sequence.current)
        show(result.kind === "done" ? result.value : null);
    };
    const onVisibility = () => {
      if (!document.hidden) void check();
    };
    void check();
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      sequence.current++;
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [access, changed, overlap]);
  if (!held || !access || enabled === null) return null;
  const { canChange } = held.data;
  async function toggle() {
    if (!access) return;
    const id = ++sequence.current;
    const result = await write.run(async (ctx) => {
      if (!(await access.check({}, ctx))) return "hide";
      return (await access.set({ enabled: !enabled }, ctx)) ? "ok" : "failed";
    });
    if (id !== sequence.current) return;
    if (result.kind === "done" && result.value === "hide") show(null);
    else fail(result.kind !== "done" || result.value !== "ok");
  }
  return (
    <>
      <Button
        className={styles.bolt}
        hierarchy="tertiary"
        disabled={!canChange || write.pending}
        aria-label={t("toggle", model)}
        aria-pressed={enabled}
        title={t(canChange ? "title" : "readOnly")}
        onClick={toggle}
      >
        <BoltIcon aria-hidden="true" />
      </Button>
      {enabled && notice && (
        <span role="status" className={styles.notice}>
          {t("firstSend")}
        </span>
      )}
      {failed && <ErrorLine text={t("failure")} />}
    </>
  );
}
function Control({ where: { session, conversation } }: ComposerButtonProps) {
  return session && conversation ? (
    <Conversation session={session} conversation={conversation} />
  ) : null;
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
  thingPage(self, SettingsKind, {
    title: messages.message("title"),
    icon: BoltIcon,
    views: [],
    configuration: true,
    make: { component: MakeEntry },
    settings: { component: Panel, read },
    hiddenLine: messages.message("hidden"),
  });
  composerPart(self, {
    slot: "controls",
    part: fastMode.id("toggle"),
    component: Control,
  });
});
