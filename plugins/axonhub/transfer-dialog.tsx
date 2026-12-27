import { ConfigIssue } from "./messages.ts";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./plugin.ts";
import {
  ActionRow,
  CheckRow,
  ErrorLine,
  PickRow,
  RowHeading,
  RowList,
  RowNote,
  RowSheet,
  ValueRow,
  CloudSyncIcon,
} from "@earendil-works/pi-roam/v1/web";
import {
  Button,
  ButtonLink,
  TextArea,
  Field,
} from "@earendil-works/elanor-react";
import styles from "./settings.module.css";
import { useState, useRef, Fragment } from "react";
import { batch, type Batch, type Settings } from "./plugin.ts";
import {
  advanced,
  allFields,
  backup,
  snapshot,
  selection,
  parse,
  providers,
  plan,
  restore,
  type Source,
} from "./transfer.ts";
import { pretty, Copy } from "./json-editor.tsx";
function toggle(list: string[], k: string) {
  return list.includes(k) ? list.filter((v) => v !== k) : [...list, k];
}
export function TransferDialog({
  settings,
  saveError,
  disabled,
  save,
}: {
  settings: Settings;
  saveError: string | undefined;
  disabled: boolean;
  save: (batch: Batch) => Promise<boolean>;
}) {
  const { t } = useMessages(messages);
  const panels = ["importConfig", "exportBackup", "exportPi"] as const;
  type Panel = (typeof panels)[number] | "";
  const [panel, setPanel] = useState<Panel>("");
  const [raw, setRaw] = useState("");
  const [error, setError] = useState<ConfigIssue>();
  const [source, setSource] = useState<Source>();
  const [provider, setProvider] = useState("");
  const [fields, setFields] = useState(advanced);
  const [incoming, setIncoming] = useState(false);
  const [excluded, setExcluded] = useState<string[]>([]);
  const [target, setTarget] = useState(settings);
  function reset(next: Panel = "") {
    setPanel(next);
    setRaw("");
    setSource(undefined);
    setFields(advanced);
    setIncoming(false);
    setError(undefined);
    setExcluded([]);
  }
  function load(text: string) {
    try {
      const doc = parse(text);
      const choices = providers(doc);
      setProvider(choices.length === 1 ? choices[0]! : "");
      setSource(doc);
      setRaw("");
      setTarget(settings);
      setError(undefined);
    } catch (e) {
      setError(e instanceof ConfigIssue ? e : new ConfigIssue("badConfig"));
    }
  }
  const restoring = source && "format" in source;
  function compare(): ReturnType<typeof restore> | ConfigIssue | undefined {
    if (!source || (!restoring && !provider)) return;
    try {
      return restoring
        ? restore(source, target, incoming, t)
        : plan(source, provider, target, fields, incoming, t);
    } catch (e) {
      return e instanceof ConfigIssue ? e : new ConfigIssue("badConfig");
    }
  }
  const result = compare();
  const { count, changes } = selection(
    result && !(result instanceof ConfigIssue) ? result.items : [],
    excluded,
  );
  const disabledModels =
    result instanceof ConfigIssue ? undefined : result?.disabledModels;
  const stale =
    target.revision !== settings.revision ||
    target.snapshot !== settings.snapshot;
  const fileInput = useRef<HTMLInputElement>(null);
  const [expanded, setExpanded] = useState(false);
  const pi = panel === "exportPi";
  const empty = settings.rows.length === 0;
  const importing = panel === "importConfig";
  const text =
    panel && !importing && !(pi && empty)
      ? pretty(pi ? snapshot(settings) : backup(settings))
      : "";
  return (
    <>
      <RowHeading>{t("management")}</RowHeading>
      <RowList>
        {panels.map((p) => (
          <ActionRow
            key={p}
            label={t(p)}
            disabled={disabled || (p === "exportPi" && empty)}
            onChoose={() => {
              setExpanded(false);
              reset(p);
            }}
          />
        ))}
      </RowList>
      {empty && <RowNote>{t("emptySnapshot")}</RowNote>}
      {panel && (
        <RowSheet
          Icon={CloudSyncIcon}
          title={t(panel)}
          line="AxonHub"
          onClose={() => reset()}
        >
          {({ close }) => (
            <div className={styles.panel}>
              {pi && empty ? (
                <RowNote>{t("emptySnapshot")}</RowNote>
              ) : !importing ? (
                <>
                  <RowNote>{pi ? t("snapshotHelp") : t("backupHelp")}</RowNote>
                  <TextArea
                    aria-label={t("exportContent")}
                    monospace
                    rows={12}
                    readOnly
                    value={text}
                  />
                  <div className={styles.actions}>
                    <Copy text={text} />
                    <Button hierarchy="secondary" onClick={close}>
                      {t("close")}
                    </Button>
                    <ButtonLink
                      download={pi ? "models.json" : "axonhub-overrides.json"}
                      href={
                        "data:application/json;charset=utf-8," +
                        encodeURIComponent(text)
                      }
                    >
                      {t("download")}
                    </ButtonLink>
                  </div>
                </>
              ) : (
                <>
                  {!source ? (
                    <>
                      <RowNote>{t("importHelp")}</RowNote>
                      <input
                        hidden
                        ref={fileInput}
                        aria-label={t("chooseFile")}
                        type="file"
                        accept=".json,application/json"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = "";
                          if (file)
                            try {
                              load(await file.text());
                            } catch {
                              setError(new ConfigIssue("fileFailed"));
                            }
                        }}
                      />
                      <Button
                        hierarchy="secondary"
                        onClick={() => fileInput.current?.click()}
                      >
                        {t("chooseFile")}
                      </Button>
                      <Field.Root>
                        <Field.Label>{t("orPaste")}</Field.Label>
                        <TextArea
                          aria-label={t("paste")}
                          monospace
                          rows={8}
                          spellCheck={false}
                          value={raw}
                          onValueChange={setRaw}
                        />
                      </Field.Root>
                      <ErrorLine text={error?.render(t)} />
                    </>
                  ) : (
                    <>
                      <RowList>
                        {!restoring && (
                          <PickRow
                            label={t("provider")}
                            placeholder={t("chooseProvider")}
                            presentation="dropdown"
                            value={provider}
                            options={providers(source).map((value) => ({
                              value,
                              label:
                                "providers" in source ? value : t("current"),
                            }))}
                            onPick={(v) => {
                              setProvider(v);
                              setExcluded([]);
                            }}
                          />
                        )}
                        <PickRow
                          label={t("conflict")}
                          presentation="dropdown"
                          options={[
                            { value: "keep", label: t("keep") },
                            { value: "incoming", label: t("incoming") },
                          ]}
                          value={incoming ? "incoming" : "keep"}
                          onPick={(v) => setIncoming(v === "incoming")}
                        />
                        {!restoring && (
                          <>
                            <PickRow
                              label={t("scope")}
                              presentation="dropdown"
                              options={[
                                { value: "advanced", label: t("advanced") },
                                { value: "all", label: t("explicit") },
                              ]}
                              value={
                                fields.length === allFields.length
                                  ? "all"
                                  : fields.length === advanced.length &&
                                      advanced.every((k) => fields.includes(k))
                                    ? "advanced"
                                    : ""
                              }
                              placeholder={t("custom")}
                              onPick={(v) =>
                                setFields(v === "all" ? allFields : advanced)
                              }
                            />
                            <ValueRow
                              label={t("selectFields")}
                              value={
                                expanded ? t("collapse") : String(fields.length)
                              }
                              onChoose={() => setExpanded(!expanded)}
                            />
                          </>
                        )}
                      </RowList>
                      {!restoring && expanded && (
                        <>
                          <RowList>
                            {allFields.map((k) => (
                              <CheckRow
                                key={k}
                                label={k}
                                checked={fields.includes(k)}
                                onChange={() => setFields(toggle(fields, k))}
                              />
                            ))}
                          </RowList>
                          <RowNote>{t("fixed")}</RowNote>
                        </>
                      )}
                      {result instanceof ConfigIssue ? (
                        <ErrorLine text={result.render(t)} />
                      ) : result ? (
                        <>
                          <RowHeading>
                            {t("selected", count, result.items.length)}
                          </RowHeading>
                          {result.notes.map((note, index) => (
                            <RowNote key={index}>{note}</RowNote>
                          ))}
                          <RowList>
                            {result.items.map((item) => (
                              <Fragment key={item.id}>
                                <CheckRow
                                  label={item.id}
                                  description={item.error}
                                  disabled={item.skipped}
                                  checked={
                                    !item.skipped && !excluded.includes(item.id)
                                  }
                                  onChange={() =>
                                    setExcluded(toggle(excluded, item.id))
                                  }
                                />
                                {item.notes.length > 0 && (
                                  <li className={styles.diff}>
                                    {item.notes.map((note, i) => (
                                      <div key={i}>{note}</div>
                                    ))}
                                  </li>
                                )}
                              </Fragment>
                            ))}
                          </RowList>
                        </>
                      ) : (
                        <RowNote>{t("selectHelp")}</RowNote>
                      )}
                    </>
                  )}
                  {!changes && <ErrorLine text={t("invalidSelection")} />}
                  <ErrorLine text={saveError} />
                  <div className={styles.actions}>
                    <Button
                      hierarchy="secondary"
                      disabled={disabled}
                      onClick={close}
                    >
                      {t("cancelImport")}
                    </Button>
                    {!source ? (
                      <Button disabled={!raw.trim()} onClick={() => load(raw)}>
                        {t("preview")}
                      </Button>
                    ) : stale ? (
                      <Button onClick={() => setTarget(settings)}>
                        {t("repreview")}
                      </Button>
                    ) : (
                      <Button
                        disabled={
                          disabled ||
                          !changes ||
                          (!changes.length && disabledModels === undefined)
                        }
                        onClick={async () => {
                          if (
                            changes &&
                            (await save({
                              ...batch(
                                target,
                                changes,
                                restoring ? "restore" : "import",
                              ),
                              ...(disabledModels !== undefined
                                ? { disabledModels }
                                : {}),
                            }))
                          )
                            close();
                        }}
                      >
                        {disabledModels !== undefined
                          ? t("confirmRestore")
                          : t("confirm", count)}
                      </Button>
                    )}
                  </div>
                </>
              )}
            </div>
          )}
        </RowSheet>
      )}
    </>
  );
}
