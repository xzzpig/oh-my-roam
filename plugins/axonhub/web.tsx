import { zh } from "./messages.ts";
import { PluginTexts, useMessages } from "@earendil-works/pi-roam/v1/web";
import { TransferDialog } from "./transfer-dialog.tsx";
import {
  defineFacet,
  Translations,
  type InputOf,
} from "@earendil-works/pi-roam/v1";
import { flowOf, type AttemptId } from "@earendil-works/pi-roam/v1/auth";
import {
  ErrorLine,
  PickRow,
  ChevronRightIcon,
  RowSheet,
  RowHeading,
  RowNote,
  SearchField,
  InputRow,
  RowList,
  ValueRow,
  ActionRow,
  CloudSyncIcon,
  thingPage,
  useMakeState,
  useWatch,
  useAction,
  type MakeProps,
  type ThingSettingsProps,
} from "@earendil-works/pi-roam/v1/web";
import { SignInForm, SignInResume } from "@earendil-works/pi-roam/v1/web/auth";
import { Button, Switch } from "@earendil-works/elanor-react";
import { useState, useEffect } from "react";
import { batch, AxonHub, messages, rootUrl } from "./plugin.ts";
import styles from "./settings.module.css";
import { Editor } from "./editor.tsx";
const flow = flowOf(AxonHub);
function Make({
  onState,
  blocked,
  prefill,
}: MakeProps<InputOf<typeof AxonHub>>) {
  const { t } = useMessages(messages);
  const [address, setAddress] = useState(prefill?.root ?? "");
  const root = rootUrl(address.trim())?.href.replace(/\/+$/, "") ?? "";
  return (
    <div className={styles.settings} inert={blocked}>
      <RowList>
        <InputRow
          label={t("root")}
          value={address}
          onChange={setAddress}
          placeholder="https://axonhub.example.org"
        />
      </RowList>
      <RowNote>{t("rootHelp")}</RowNote>
      <ConnectionSignIn key={root} root={root} onState={onState} />
    </div>
  );
}
// 每个规范化地址独立持有尝试；旧表单迟到的完成通知不能改变新表单。
function ConnectionSignIn({
  root,
  onState,
}: {
  root: string;
  onState: MakeProps<InputOf<typeof AxonHub>>["onState"];
}) {
  const { t } = useMessages(messages);
  const [attempt, setAttempt] = useState<AttemptId>();

  useMakeState(onState, () => {
    const url = rootUrl(root);
    if (!url) return { kind: "missing", line: t("rootHint") };
    if (!attempt) return { kind: "missing", line: t("finishKey") };
    return {
      kind: "ready",
      input: { root, attempt },
      name: `AxonHub · ${url.host}`,
    };
  }, [root, attempt, t]);
  return root ? (
    <SignInResume value="started-here">
      <SignInForm
        flow={flow}
        name="AxonHub"
        press="row"
        onDone={setAttempt}
        onUndone={() => setAttempt(undefined)}
      />
    </SignInResume>
  ) : null;
}
const read = ["models"] as const;
function Settings({
  held,
  thing,
  readOnly,
}: ThingSettingsProps<typeof AxonHub, typeof read>) {
  const { t } = useMessages(messages);
  const config = readOnly ? undefined : held.can.configure;
  const settings = useWatch(config?.settings);
  const manage = readOnly ? undefined : held.can.manage;
  const request = useAction(held);
  const replacement = useAction(held);
  const [lastReplacement, setLastReplacement] =
    useState<typeof replacement.run>();
  // useAction 保存调用时的译文；切换语言后 run 会更换，旧错误不再显示。
  const problem = useWatch(held.can.inspect?.problem);
  const [lastAction, setLastAction] = useState<{
    run: typeof request.run;
    refresh: boolean;
  }>();
  const run = (call: Parameters<typeof request.run>[0], refresh = false) => {
    setLastAction({ run: request.run, refresh });
    return request.run(call);
  };
  const error =
    lastAction?.run === request.run && !(lastAction.refresh && problem)
      ? request.error
      : undefined;
  const [search, setSearch] = useState(""),
    [filter, setFilter] = useState("all"),
    [availability, setAvailability] = useState("all");
  const [selected, select] = useState<string>();
  const rows = new Map(settings?.rows.map((row) => [row.id, row]));
  const active = selected ? rows.get(selected) : undefined;
  const removed = settings?.removed.find((item) => item.id === selected);
  const disabled = new Set(settings?.disabledModels);
  const models = settings
    ? settings.rows
        .map((r) => ({
          model: r.id,
          name: r.overrides.name ?? r.automatic.name,
        }))
        .sort(
          (a, b) =>
            a.name.localeCompare(b.name) || a.model.localeCompare(b.model),
        )
    : held.data.models.rows;
  const enabledCount = models.filter((m) => !disabled.has(m.model)).length;
  const matches = models.filter(
    (m) =>
      (availability === "all" ||
        (availability === "disabled") === disabled.has(m.model)) &&
      `${m.name} ${m.model}`
        .toLowerCase()
        .includes(search.trim().toLowerCase()) &&
      (filter === "all" ||
        (filter === "overridden") ===
          !!Object.keys(rows.get(m.model)?.overrides ?? {}).length),
  );
  const check = held.can.inspect?.checkCatalog;
  useEffect(() => {
    // 目录失败由共享消息呈现；其他阅读者刷新成功后也不能再显示旧的调用错误。
    if (lastAction?.refresh && problem && request.error)
      setLastAction(undefined);
  }, [lastAction, problem, request.error]);
  useEffect(() => {
    if (check) void run((ctx) => check({}, ctx));
  }, [check, thing]);
  return (
    <div className={styles.settings}>
      <RowHeading>{t("connection")}</RowHeading>
      <RowList>
        {settings && (
          <ValueRow
            label={t("root")}
            description={t("newConnection")}
            value={settings.root}
          />
        )}
        {manage && (
          <ActionRow
            Icon={CloudSyncIcon}
            disabled={request.pending}
            label={t("refresh")}
            onChoose={() =>
              void run((ctx) => manage.refreshModels({}, ctx), true)
            }
          />
        )}
      </RowList>
      {config && manage && (
        <div inert={replacement.pending}>
          <SignInForm
            name="AxonHub"
            label={t("replaceKey")}
            flow={flow}
            forThing={{
              thing,
              start: (_, ctx) => config.startReplacement({}, ctx),
            }}
            onDone={(attempt) => {
              setLastReplacement(() => replacement.run);
              void replacement.run((ctx) =>
                manage.signInAgain({ attempt }, ctx),
              );
            }}
          />
          <ErrorLine
            text={
              lastReplacement === replacement.run
                ? replacement.error
                : undefined
            }
          />
        </div>
      )}
      <ErrorLine text={problem ? t.render(problem) : undefined} />
      <ErrorLine text={error} />
      {settings && config && !readOnly && (
        <TransferDialog
          key={thing}
          settings={settings}
          saveError={error}
          disabled={request.pending}
          save={async (b) =>
            (await run((ctx) => config.replaceOverrides(b, ctx))).kind ===
            "done"
          }
        />
      )}
      <RowHeading>
        {settings
          ? t("enabledCount", enabledCount, models.length)
          : t("models", matches.length, models.length)}
      </RowHeading>
      {settings && (
        <>
          <SearchField
            autoFocus={false}
            placeholder={t("search")}
            clearLabel={t("clear")}
            value={search}
            onChange={setSearch}
          />
          <RowList>
            <PickRow
              presentation="dropdown"
              label={t("availability")}
              options={(["all", "enabled", "disabled"] as const).map(
                (value) => ({ value, label: t(value) }),
              )}
              value={availability}
              onPick={setAvailability}
            />
            <PickRow
              presentation="dropdown"
              label={t("status")}
              options={(["all", "overridden", "unmodified"] as const).map(
                (value) => ({
                  value,
                  label: t(value),
                }),
              )}
              value={filter}
              onPick={setFilter}
            />
          </RowList>
        </>
      )}
      {settings && models.length > 0 && !enabledCount && (
        <RowNote>{t("allDisabled")}</RowNote>
      )}
      {matches.length === 0 ? (
        <RowNote>
          {models.length ? t("noMatch") : problem ? null : t("empty")}
        </RowNote>
      ) : (
        <RowList>
          {matches.map((m) => {
            const row = rows.get(m.model);
            if (!row || !settings || !config)
              return (
                <ValueRow
                  key={m.model}
                  label={m.name}
                  description={m.model}
                  value=""
                />
              );
            const status = t(
              Object.keys(row.overrides).length ? "overridden" : "auto",
            );
            return (
              <li className={styles.model} key={m.model}>
                <Button
                  hierarchy="tertiary"
                  className={styles.details}
                  onClick={() => select(m.model)}
                >
                  <span className={styles.lines}>
                    <span>{m.name}</span>
                    <span className={styles.meta}>
                      <span title={m.model}>{m.model}</span> · {status}
                    </span>
                  </span>
                  <ChevronRightIcon />
                </Button>
                <Switch.Root
                  aria-label={t("enableModel", m.model)}
                  checked={!disabled.has(m.model)}
                  disabled={request.pending}
                  onCheckedChange={(enabled) =>
                    void run((ctx) =>
                      config.setModelEnabled(
                        {
                          id: m.model,
                          enabled,
                          revision: settings.revision,
                          snapshot: settings.snapshot,
                        },
                        ctx,
                      ),
                    )
                  }
                >
                  <Switch.Thumb />
                </Switch.Root>
              </li>
            );
          })}
        </RowList>
      )}
      {settings && settings.removed.length > 0 && (
        <>
          <RowHeading>{t("removed")}</RowHeading>
          <RowList>
            {settings.removed.map((c) => (
              <ValueRow
                key={c.id}
                label={c.id}
                value={t("retained")}
                onChoose={() => select(c.id)}
              />
            ))}
          </RowList>
        </>
      )}
      {settings && config && selected && (active || removed) && (
        <RowSheet
          Icon={AxonHubIcon}
          title={
            active?.overrides.name ??
            active?.automatic.name ??
            t("removedModel")
          }
          line={selected}
          onClose={() => select(undefined)}
        >
          {({ close }) => (
            <div className={styles.panel}>
              <ErrorLine text={error} />
              {active ? (
                <Editor
                  key={JSON.stringify([thing, selected])}
                  revision={settings.revision}
                  snapshot={settings.snapshot}
                  row={active}
                  root={settings.root}
                  disabled={readOnly || request.pending}
                  save={async (overrides) =>
                    (
                      await run((ctx) =>
                        config.replaceOverrides(
                          batch(settings, [{ id: selected, overrides }]),
                          ctx,
                        ),
                      )
                    ).kind === "done"
                  }
                />
              ) : (
                <>
                  <pre className={styles.code}>
                    {JSON.stringify(removed?.overrides, null, 2)}
                  </pre>
                  <RowList>
                    <ActionRow
                      danger
                      disabled={readOnly || request.pending}
                      label={t("deleteOverrides")}
                      onChoose={async () => {
                        if (
                          (
                            await run((ctx) =>
                              config.replaceOverrides(
                                batch(settings, [
                                  { id: selected, overrides: {} },
                                ]),
                                ctx,
                              ),
                            )
                          ).kind === "done"
                        )
                          close();
                      }}
                    />
                  </RowList>
                </>
              )}
            </div>
          )}
        </RowSheet>
      )}
    </div>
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
  thingPage(self, AxonHub, {
    title: messages.message("title"),
    icon: AxonHubIcon,
    configuration: true,
    views: [],
    make: { component: Make },
    settings: { component: Settings, read },
  });
});

// AxonHub Synapse 标志，改为跟随 Roam 主题的单色版（Apache-2.0.txt）。
// https://github.com/looplj/axonhub/blob/unstable/frontend/src/components/axonhub-logo.tsx
function AxonHubIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 64 64"
      width="1em"
      height="1em"
      fill="currentColor"
    >
      <path
        fill="none"
        stroke="currentColor"
        strokeWidth="3.5"
        d="M32 7V15C32 24 24 32 15 32H7M32 15C32 24 40 32 49 32H57M32 57V49C32 40 24 32 15 32M32 49C32 40 40 32 49 32"
      />
      <circle cx="32" cy="7" r="5.5" />
      <circle cx="32" cy="57" r="5.5" />
      <circle cx="7" cy="32" r="5.5" />
      <circle cx="57" cy="32" r="5.5" />
    </svg>
  );
}
