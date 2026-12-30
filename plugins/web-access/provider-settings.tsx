import { useState, useRef } from "react";
import type { InputOf, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { ProviderId, ModelId } from "@earendil-works/pi-roam/v1/providers";
import {
  ModelPicker,
  useSessionModels,
} from "@earendil-works/pi-roam/v1/web/providers";
import {
  useAction,
  useMakeState,
  useWatch,
  useWorkspace,
  ErrorLine,
  type MakeProps,
  type ThingSettingsProps,
} from "@earendil-works/pi-roam/v1/web";
import { service } from "./contract.ts";
import { providers } from "./preferences.ts";
import { useText } from "./locale.ts";
import styles from "./search.module.css";
type Input = InputOf<typeof service>;
function Exa({
  value,
  change,
}: {
  value: Input["exa"];
  change: (v: Input["exa"]) => void;
}) {
  const t = useText();
  return (
    <label>
      {t("Authentication", "认证方式")}
      <select
        value={value ?? ""}
        onChange={(e) => change(e.target.value === "api" ? "api" : "keyless")}
      >
        <option value="keyless">{t("Keyless", "免密钥")}</option>
        <option value="api">{t("API key", "API 密钥")}</option>
      </select>
    </label>
  );
}
export function MakeProvider({ onState, blocked }: MakeProps<Input>) {
  const t = useText();
  const [provider, pick] = useState<Input["provider"]>("exa");
  const [exa, auth] = useState<Input["exa"]>("keyless");
  const [endpoint, set] = useState("");
  const missing = t(
    "Only an owner can set the SearXNG address.",
    "仅所有者可填写 SearXNG 地址。",
  );
  useMakeState(onState, () => {
    if (provider === "searxng" && !endpoint.trim())
      return { kind: "missing", line: missing };
    return {
      kind: "ready",
      name: providers[provider],
      input: {
        provider,
        ...(provider === "exa"
          ? { exa }
          : provider === "searxng"
            ? { endpoint: endpoint.trim() }
            : {}),
      },
    };
  }, [provider, exa, endpoint, missing]);
  return (
    <fieldset className={styles.settings} disabled={blocked}>
      <label>
        {t("Service", "服务商")}
        <select
          value={provider}
          onChange={(e) => pick(e.target.value as Input["provider"])}
        >
          {Object.entries(providers).map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      {provider === "exa" && <Exa value={exa} change={auth} />}
      {provider === "searxng" && (
        <>
          <small>{missing}</small>
          <label>
            {t("Root address", "根地址")}
            <input
              type="url"
              value={endpoint}
              onChange={(e) => set(e.target.value)}
            />
          </label>
        </>
      )}
      <small>
        {t(
          "The service cannot be changed later. Configure keys or a model after creation, then select this instance in Web Access.",
          "创建后不能更改服务商。请在实例设置中配置密钥或模型，再到联网访问中选用。",
        )}
      </small>
    </fieldset>
  );
}
function Picker({
  workspace,
  value,
  change,
}: {
  workspace: WorkspaceId;
  value: Input["model"];
  change: (model: Input["model"]) => void;
}) {
  const scope = useWorkspace(workspace, ["info"]);
  const list = useSessionModels(
    scope.kind === "ready" ? workspace : undefined,
    scope.kind === "ready" &&
      scope.held.data.info?.kind === SessionWorkspace.name
      ? "own"
      : "new",
  );
  return (
    <ModelPicker
      models={list.kind === "ready" ? list.rows : undefined}
      value={
        value
          ? {
              provider: value.provider as ProviderId,
              model: value.model as ModelId,
              thinking: "off",
            }
          : null
      }
      onChange={({ provider, model }) => change({ provider, model })}
      onNone={() => change(undefined)}
    />
  );
}
export function ProviderSettings({
  held,
  readOnly,
  thing,
  workspace,
}: ThingSettingsProps<typeof service>) {
  const t = useText(),
    action = useAction(held),
    test = useAction(held);
  const info = useWatch(held.can.use?.info),
    edit = readOnly ? undefined : held.can.edit;
  const saved = useWatch(edit?.configuration),
    owner = useWatch(edit?.owner);
  const [draft, set] = useState<{
    revision: number;
    values: Input;
    remove?: boolean;
  }>();
  const [status, report] = useState("");
  const key = useRef<HTMLInputElement>(null);
  if (!info)
    return <small>{t("Use permission required.", "需要使用权限。")}</small>;
  const { provider, configured } = info;
  const values = draft?.values ?? { provider, exa: info.exa, ...saved };
  const update = (change: Partial<Input>, remove = false) => {
    report("");
    set({
      revision: draft?.revision ?? info.revision,
      values: { ...values, ...change },
      remove,
    });
  };
  const clear = () => {
    if (key.current) key.current.value = "";
    set(undefined);
  };
  const needsKey =
    provider === "exa"
      ? values.exa === "api"
      : !["duckduckgo", "searxng", "openai"].includes(provider);
  const busy = action.pending || test.pending;
  return (
    <fieldset
      className={styles.settings}
      aria-label={t("Search provider", "搜索服务")}
      disabled={busy}
    >
      <details className={styles.group}>
        <summary>
          <strong>
            {t("Authentication", "认证配置")} · {providers[provider]} ·{" "}
            {thing.slice(-8)}
          </strong>
          <small>
            {draft
              ? t("Unsaved changes", "未保存")
              : configured
                ? t("Configured", "已配置")
                : t("Not configured", "待配置")}
          </small>
        </summary>
        <div className={styles.body}>
          {!edit ? (
            <small>
              {t(
                "Read only. Edit and Use are required to make changes or test.",
                "只读。编辑和测试需要编辑与使用权限。",
              )}
            </small>
          ) : (
            saved && (
              <>
                {provider === "exa" && (
                  <Exa value={values.exa} change={(exa) => update({ exa })} />
                )}
                {provider === "openai" && (
                  <>
                    <Picker
                      workspace={workspace}
                      value={values.model}
                      change={(model) => update({ model })}
                    />
                    <small>
                      {t(
                        "Choose a directly authorized Responses model supporting web_search. Private model revisions are unsupported. Session access is checked at use.",
                        "请选择可直接授权且支持 web_search 的 Responses 模型。不支持需要私有修订号的配置，使用时会重新检查会话权限。",
                      )}
                    </small>
                  </>
                )}
                {provider === "searxng" &&
                  (owner ? (
                    <label>
                      {t("Root address", "根地址")}
                      <input
                        type="url"
                        value={values.endpoint ?? ""}
                        onChange={(e) => update({ endpoint: e.target.value })}
                      />
                    </label>
                  ) : (
                    <small>
                      {t(
                        "Only the owner can edit this address.",
                        "仅所有者可更改地址。",
                      )}
                    </small>
                  ))}
                {needsKey && (
                  <>
                    <label>
                      {t("New API key", "新 API 密钥")}
                      <input
                        type="password"
                        ref={key}
                        autoComplete="new-password"
                        maxLength={8192}
                        onInput={() => update({})}
                      />
                    </label>
                    {configured && (
                      <button
                        type="button"
                        onClick={() => {
                          if (key.current) key.current.value = "";
                          update({}, true);
                        }}
                      >
                        {draft?.remove
                          ? t("Removal pending", "待移除")
                          : t("Remove key", "移除密钥")}
                      </button>
                    )}
                  </>
                )}
                {draft && (
                  <div className={styles.actions}>
                    <button type="button" onClick={clear}>
                      {t("Cancel", "取消")}
                    </button>
                    <button
                      type="button"
                      className={styles.primary}
                      onClick={() =>
                        void action.run(async (ctx) => {
                          const text = key.current?.value.trim();
                          const bytes =
                            needsKey && (text || draft.remove)
                              ? new TextEncoder().encode(text ?? "")
                              : undefined;
                          try {
                            await edit.save(
                              {
                                revision: draft.revision,
                                ...(bytes ? { key: bytes } : {}),
                                ...(values.exa ? { exa: values.exa } : {}),
                                ...(values.model
                                  ? { model: values.model }
                                  : {}),
                                ...(values.endpoint !== undefined
                                  ? { endpoint: values.endpoint.trim() }
                                  : {}),
                              },
                              ctx,
                            );
                            clear();
                          } finally {
                            bytes?.fill(0);
                          }
                        })
                      }
                    >
                      {t("Save", "保存")}
                    </button>
                  </div>
                )}
              </>
            )
          )}
        </div>
      </details>
      {edit && (
        <details className={styles.group}>
          <summary>{t("Connection test", "连接测试")}</summary>
          <div className={styles.body}>
            <small>
              {t(
                "An authorized session will send “IANA example domains” to this service. No pages are fetched. Fees may apply.",
                "通过已授权的活跃会话向此服务发送“IANA example domains”，不抓取网页，可能产生费用。",
              )}
            </small>
            <button
              type="button"
              disabled={!!draft || !configured}
              onClick={() =>
                void test.run(async (ctx) => {
                  report("");
                  const result = await edit.probe({}, ctx);
                  report(
                    result.success
                      ? `${t("Connected", "已连接")} · ${result.ms} ms`
                      : (result.reason ?? t("Failed", "失败")),
                  );
                })
              }
            >
              {test.pending
                ? t("Testing…", "测试中…")
                : t("Test connection", "测试连接")}
            </button>
            <span role="status">{status}</span>
          </div>
        </details>
      )}
      {(test.error || action.error) && (
        <ErrorLine text={test.error || action.error} />
      )}
    </fieldset>
  );
}
