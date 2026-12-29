import { useState } from "react";
import { Button, Field, TextArea } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
  EditSquareIcon,
  PluginTexts,
  SwitchRow,
  thingPage,
  useAction,
  useMakeState,
  useMessages,
  useWatch,
  type MakeProps,
  type ThingSettingsProps,
} from "@earendil-works/pi-roam/v1/web";
import { messages, zh } from "./messages.ts";
import { RuleKind } from "./contract.ts";
import { compile, defaults, editPatch, type Form, type Rule } from "./rules.ts";
import styles from "./settings.module.css";

function form(rule: Rule): Form {
  return { ...rule, priority: String(rule.priority) };
}
function valid(value: Form) {
  return (
    !!compile(value.pattern) &&
    value.priority.trim() !== "" &&
    Number.isFinite(Number(value.priority))
  );
}
function Fields({
  value,
  disabled,
  change,
}: {
  value: Form;
  disabled: boolean;
  change: (patch: Partial<Form>) => void;
}) {
  const { t } = useMessages(messages);
  return (
    <fieldset disabled={disabled} className={styles.fields}>
      <SwitchRow
        label={t("enabled")}
        checked={value.enabled}
        disabled={disabled}
        onChange={(enabled) => change({ enabled })}
      />
      <label>
        {t("pattern")}
        <input
          type="text"
          value={value.pattern}
          spellCheck={false}
          onChange={(e) => change({ pattern: e.target.value })}
        />
      </label>
      <small>{t("example")}</small>
      <label>
        {t("priority")}
        <input
          type="number"
          step="any"
          value={value.priority}
          onChange={(e) => change({ priority: e.target.value })}
        />
      </label>
      <Field.Root>
        <Field.Label>{t("text")}</Field.Label>
        <TextArea
          disabled={disabled}
          rows={9}
          value={value.text}
          onValueChange={(text: string) => change({ text })}
        />
      </Field.Root>
      {!valid(value) && <span role="alert">{t("invalid")}</span>}
    </fieldset>
  );
}
function Make({ onState, blocked, prefill }: MakeProps<Partial<Rule>>) {
  const { t } = useMessages(messages);
  const [value, set] = useState(() => form({ ...defaults, ...prefill }));
  useMakeState(
    onState,
    () =>
      valid(value)
        ? {
            kind: "ready",
            input: { ...value, priority: Number(value.priority) },
          }
        : { kind: "missing", line: t("invalid") },
    [value, t],
  );
  return (
    <Fields
      disabled={blocked}
      value={value}
      change={(patch) => set({ ...value, ...patch })}
    />
  );
}
function Settings({ held, readOnly }: ThingSettingsProps<typeof RuleKind>) {
  const { t } = useMessages(messages);
  const current = useWatch(held.can.read?.rule);
  const edit = readOnly ? undefined : held.can.edit;
  const action = useAction(edit);
  const [patch, set] = useState<Partial<Form>>({});
  const [status, report] = useState<"saved" | "failed">();
  if (!current) return null;
  const value = { ...form(current), ...patch };
  async function save() {
    if (!edit || !valid(value)) return;
    const { priority, ...rest } = patch;
    const result = await action.run((ctx) =>
      edit.update(
        priority === undefined ? rest : { ...rest, priority: Number(priority) },
        ctx,
      ),
    );
    if (result.kind === "done") {
      set({});
      report("saved");
    } else report("failed");
  }
  return (
    <>
      <Fields
        disabled={!edit || action.pending}
        value={value}
        change={(next) => {
          set((previous) => editPatch(current, previous, next));
          report(undefined);
        }}
      />
      {edit && (
        <Button
          disabled={
            !valid(value) || !Object.keys(patch).length || action.pending
          }
          onClick={save}
        >
          {t("save")}
        </Button>
      )}
      {status && <span role="status">{t(status)}</span>}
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
  thingPage(self, RuleKind, {
    title: messages.message("title"),
    icon: EditSquareIcon,
    views: [],
    configuration: true,
    make: { component: Make },
    settings: { component: Settings },
  });
});
