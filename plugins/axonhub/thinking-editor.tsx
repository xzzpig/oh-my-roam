import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./plugin.ts";
import {
  RowList,
  ValueRow,
  InputRow,
  PickRow,
  RowNote,
} from "@earendil-works/pi-roam/v1/web";
import { Fragment, useState } from "react";
import { levels, type Override } from "./overrides.ts";
export function ThinkingEditor({
  draft,
  setDraft,
}: {
  draft: Override;
  setDraft: (o: Override) => void;
}) {
  const { t } = useMessages(messages);
  const [custom, setCustom] = useState<Record<string, boolean>>({});
  const [expanded, expand] = useState(false);
  const map = draft.thinkingLevelMap ?? {};
  return (
    <>
      <RowList>
        <ValueRow
          label={t("levels")}
          value={expanded ? t("collapse") : t("count", Object.keys(map).length)}
          onChoose={() => expand(!expanded)}
        />
      </RowList>
      {expanded && (
        <>
          <RowNote>{t("levelNote")}</RowNote>
          <RowList>
            {levels.map((level) => {
              const v = map[level],
                mode =
                  v === undefined
                    ? "auto"
                    : v === null
                      ? "disabled"
                      : v === level && !custom[level]
                        ? "supported"
                        : "custom";
              function change(value?: string | null) {
                const next = { ...draft },
                  copy = { ...map };
                if (value === undefined) delete copy[level];
                else copy[level] = value;
                if (Object.keys(copy).length) next.thinkingLevelMap = copy;
                else delete next.thinkingLevelMap;
                setDraft(next);
              }
              return (
                <Fragment key={level}>
                  <PickRow
                    label={level}
                    presentation="dropdown"
                    options={(
                      ["auto", "supported", "disabled", "custom"] as const
                    ).map((value) => ({ value, label: t(value) }))}
                    value={mode}
                    onPick={(m) => {
                      setCustom({ ...custom, [level]: m === "custom" });
                      change(
                        m === "auto"
                          ? undefined
                          : m === "disabled"
                            ? null
                            : m === "supported"
                              ? level
                              : "",
                      );
                    }}
                  />
                  {mode === "custom" && (
                    <InputRow
                      label={t("mapping", level)}
                      value={String(v)}
                      onChange={change}
                    />
                  )}
                </Fragment>
              );
            })}
          </RowList>
        </>
      )}
    </>
  );
}
