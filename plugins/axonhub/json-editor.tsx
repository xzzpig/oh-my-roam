import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./plugin.ts";
import {
  Button,
  CopyButton,
  TextArea,
  Field,
} from "@earendil-works/elanor-react";
import styles from "./settings.module.css";
export const pretty = (v: unknown) => JSON.stringify(v, null, 2);
export function Copy({ text }: { text: string }) {
  const { t } = useMessages(messages);
  return (
    <CopyButton aria-label={t("copy")} copiedLabel={t("copied")} value={text} />
  );
}
export function JsonEditor({
  text,
  change,
  valid,
}: {
  text: string;
  change: (text: string) => void;
  valid: boolean;
}) {
  const { t } = useMessages(messages);
  return (
    <>
      <Field.Root>
        <Field.Label>{t("editNote")}</Field.Label>
        <TextArea
          aria-label={t("overrideJson")}
          monospace
          spellCheck={false}
          rows={14}
          value={text}
          onValueChange={change}
        />
      </Field.Root>
      <div className={styles.actions}>
        <Button
          hierarchy="secondary"
          disabled={!valid}
          onClick={() => change(pretty(JSON.parse(text)))}
        >
          {t("format")}
        </Button>
        <Copy text={text} />
      </div>
    </>
  );
}
