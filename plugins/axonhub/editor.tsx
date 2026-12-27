import { equal } from "@earendil-works/pi-roam/v1";
import { ConfigIssue } from "./messages.ts";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./plugin.ts";
import { Button, SegmentedControl } from "@earendil-works/elanor-react";
import {
  ErrorLine,
  RowHeading,
  RowList,
  InputRow,
  PickRow,
  SwitchRow,
  ActionRow,
} from "@earendil-works/pi-roam/v1/web";
import styles from "./settings.module.css";
import { Fragment, useState } from "react";
import { protocols, type Values } from "./plugin.ts";
import { basic, changeBasic, sparse } from "./compose.ts";
import { ThinkingEditor } from "./thinking-editor.tsx";
import { ConfigPreview } from "./config-preview.tsx";
import { pretty, JsonEditor } from "./json-editor.tsx";
import { syntaxIssue, validate, type Override } from "./overrides.ts";
import type { Row } from "./models.ts";

const apiNames: Record<Values["api"], string> = {
  "openai-completions": "OpenAI Chat Completions",
  "openai-responses": "OpenAI Responses",
  "anthropic-messages": "Anthropic Messages",
  "google-generative-ai": "Gemini",
};
export function Editor({
  row,
  revision,
  snapshot,
  root,
  disabled,
  save,
}: {
  row: Row;
  revision: number;
  snapshot: string;
  root: string;
  disabled: boolean;
  save: (value: Override) => Promise<boolean>;
}) {
  const { t } = useMessages(messages);
  function display(value: string | boolean | number) {
    return typeof value === "boolean"
      ? value
        ? t("supported")
        : t("unsupported")
      : String(value);
  }

  const [base, reload] = useState({ revision, snapshot });
  const stale = base.revision !== revision || base.snapshot !== snapshot;
  const [typed, setTyped] = useState<Partial<Record<keyof Values, string>>>({});
  const [draft, setDraft] = useState(row.overrides);
  const [tab, show] = useState("common");
  const [raw, setRaw] = useState<string>();
  let issue: ConfigIssue | undefined;
  let current = draft;
  try {
    const value: unknown = raw === undefined ? draft : JSON.parse(raw);
    validate(value);
    current = sparse(value);
  } catch (e) {
    issue =
      e instanceof SyntaxError
        ? syntaxIssue(raw ?? "", e)
        : e instanceof ConfigIssue
          ? e
          : new ConfigIssue("badConfig");
  }
  function reset(o: Override) {
    setTyped({});
    setDraft(o);
    setRaw(undefined);
    show("common");
  }

  const manual = basic(draft);
  function field(key: keyof Values) {
    const automatic = row.automatic[key],
      value = manual[key] ?? automatic;
    const source = row.defaults.includes(key) ? t("default") : t("remote");
    const changed = manual[key] !== undefined;
    const description = changed
      ? t("manual", source, display(automatic))
      : source;
    const label = t(key);
    const change = (v?: Values[keyof Values]) =>
      setDraft(changeBasic(draft, key, v));
    const restore = () => {
      setTyped({ ...typed, [key]: undefined });
      change();
    };
    const numeric = typeof automatic === "number";
    return (
      <Fragment key={key}>
        {key === "api" ? (
          <PickRow
            label={label}
            description={description}
            presentation="dropdown"
            value={draft.api ?? row.automatic.api}
            options={protocols.map((value) => ({
              value,
              label: apiNames[value],
            }))}
            onPick={disabled ? undefined : change}
          />
        ) : typeof value === "boolean" ? (
          <SwitchRow
            label={label}
            description={description}
            checked={value}
            disabled={disabled}
            onChange={change}
          />
        ) : (
          <InputRow
            label={label}
            description={description}
            value={typed[key] ?? String(value)}
            onChange={(text) => {
              if (numeric) {
                setTyped({ ...typed, [key]: text });
                change(text.trim() ? Number(text) : Number.NaN);
              } else change(text);
            }}
            end={
              changed ? (
                <Button
                  density="compact"
                  hierarchy="tertiary"
                  aria-label={t("restoreField", label)}
                  onClick={restore}
                >
                  {t("restore")}
                </Button>
              ) : undefined
            }
          />
        )}
        {changed && (key === "api" || typeof value === "boolean") && (
          <ActionRow label={t("restoreField", label)} onChoose={restore} />
        )}
      </Fragment>
    );
  }
  return (
    <div className={styles.panel}>
      <SegmentedControl.Root
        aria-label={t("views")}
        density="compact"
        className={styles.views}
        value={[tab]}
        onValueChange={([next]) => {
          if (next && !issue) {
            setDraft(current);
            setTyped({});
            setRaw(undefined);
            show(next);
          }
        }}
      >
        {(["common", "json", "final"] as const).map((view) => (
          <SegmentedControl.Item
            key={view}
            value={view}
            disabled={!!issue && tab !== view}
          >
            {t(view)}
          </SegmentedControl.Item>
        ))}
      </SegmentedControl.Root>
      {tab === "final" ? (
        <ConfigPreview root={root} row={{ ...row, overrides: current }} />
      ) : (
        <div className={styles.panel} inert={disabled}>
          {tab === "json" ? (
            <JsonEditor
              text={raw ?? pretty(draft)}
              change={setRaw}
              valid={!issue}
            />
          ) : (
            <>
              <RowList>
                {field("name")}
                {field("api")}
                {field("contextWindow")}
                {field("maxTokens")}
              </RowList>
              <RowHeading>{t("capabilities")}</RowHeading>
              <RowList>
                {field("reasoning")}
                {field("image")}
              </RowList>
              <ThinkingEditor draft={draft} setDraft={setDraft} />
              <RowHeading>{t("prices")}</RowHeading>
              <RowList>
                {field("input")}
                {field("output")}
                {field("cacheRead")}
                {field("cacheWrite")}
              </RowList>
            </>
          )}
        </div>
      )}
      <ErrorLine text={issue?.render(t)} />
      {stale && <ErrorLine text={t("staleDraft")} />}
      <div className={styles.actions}>
        <Button
          hierarchy="tertiary"
          disabled={disabled}
          onClick={() => reset({})}
        >
          {t("reset")}
        </Button>
        <Button
          hierarchy="secondary"
          disabled={disabled}
          onClick={() => {
            reset(row.overrides);
            reload({ revision, snapshot });
          }}
        >
          {t(stale ? "reloadDraft" : "cancel")}
        </Button>
        <Button
          disabled={
            disabled || stale || !!issue || equal(current, row.overrides)
          }
          onClick={async () => {
            if (await save(current)) {
              // 单次保存只递增一个版本，不能把紧随其后的外部更新当作自己的提交。
              reload({ revision: revision + 1, snapshot });
              reset(current);
            }
          }}
        >
          {t("save")}
        </Button>
      </div>
    </div>
  );
}
