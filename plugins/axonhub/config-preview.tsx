import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./plugin.ts";
import { RowHeading, RowList, ValueRow } from "@earendil-works/pi-roam/v1/web";
import { preview } from "./compose.ts";
import type { Row } from "./models.ts";
import { Copy, pretty } from "./json-editor.tsx";
import styles from "./settings.module.css";
export function ConfigPreview({ root, row }: { root: string; row: Row }) {
  const { t } = useMessages(messages);
  const { model, sources } = preview(root, row);
  const text = pretty(model);
  return (
    <>
      <div className={styles.actions}>
        <Copy text={text} />
      </div>
      <pre className={styles.code} tabIndex={0}>
        {text}
      </pre>
      <RowHeading>{t("sources")}</RowHeading>
      <RowList>
        {Object.entries(sources).map(([key, v]) => (
          <ValueRow key={key} label={key} value={t(v)} />
        ))}
      </RowList>
    </>
  );
}
