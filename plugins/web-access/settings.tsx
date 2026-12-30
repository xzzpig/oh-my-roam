import { useEffect, useState } from "react";
import {
  useAction,
  useThings,
  useWatch,
  ErrorLine,
  type ThingSettingsProps,
} from "@earendil-works/pi-roam/v1/web";
import type { Static } from "@earendil-works/pi-roam/v1";
import type { kind, resolved, layer, fields } from "./contract.ts";
import { messages, service } from "./contract.ts";
import { useMessages } from "@earendil-works/pi-roam/v1/web";

import { useText } from "./locale.ts";
import styles from "./search.module.css";
type Field = Static<typeof fields>;
type Local = Static<typeof layer>;
export function Settings({ held, readOnly, workspace }: ThingSettingsProps) {
  const t = useText();
  // SAFETY: switchesPage erases the kind, but web.tsx registers this only for Web Access.
  const { can } = held as unknown as ThingSettingsProps<typeof kind>["held"];
  const read = can.read,
    edit = readOnly ? undefined : can.edit;
  const labels = useMessages(messages);
  const toolOverrides = useWatch(read?.overridden);
  const saved = useWatch(read?.localSettings),
    global = useWatch(read?.globalScope),
    owner = useWatch(read?.owner);
  const list = useThings(workspace, { kind: service });
  const action = useAction(held),
    load = useAction(held);
  const [effective, show] = useState<Static<typeof resolved>>();
  const [draft, set] = useState<Local>();
  const { overlap } = load;
  useEffect(() => {
    let current = true;
    if (read && saved)
      void overlap((ctx) => read.effective({}, ctx)).then((result) => {
        if (current) show(result.kind === "done" ? result.value : undefined);
      });
    return () => {
      current = false;
    };
  }, [saved, read, overlap]);
  if (!saved || !effective)
    return load.error ? (
      <ErrorLine text={load.error} />
    ) : (
      <small>{t("Checking policy…", "正在检查策略…")}</small>
    );
  const local = draft ?? saved;
  const explicit = local.explicit;
  const values = { ...effective.routing };
  const overrides = { ...local.routing };
  for (const key of explicit) Object.assign(values, { [key]: overrides[key] });
  const change = (key: Field, value: string | number | boolean | string[]) => {
    set({
      ...local,
      routing: { ...local.routing, [key]: value },
      explicit: [...new Set([...explicit, key])],
    });
  };
  const inherit = t("Inherit", "继承");
  const row = (key: Field, label: string, choices?: Record<string, string>) => (
    <div key={key} className={styles.line}>
      <label>
        <span>{label}</span>
        {choices ? (
          <select
            value={String(values[key])}
            onChange={(e) => change(key, e.target.value)}
          >
            {Object.entries(choices).map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </select>
        ) : key === "fetchPages" ? (
          <input
            type="checkbox"
            checked={values.fetchPages}
            onChange={(e) => change(key, e.target.checked)}
          />
        ) : (
          <input
            type="number"
            min={key === "count" ? 1 : 5}
            max={key === "count" ? 20 : 180}
            value={Number(values[key]) || ""}
            onChange={(e) => change(key, Number(e.target.value))}
          />
        )}
      </label>
      {edit && explicit.includes(key) && (
        <button
          type="button"
          className={styles.reset}
          aria-label={`${global ? t("Reset", "重置") : inherit} · ${label}`}
          onClick={() =>
            set({ ...local, explicit: explicit.filter((k) => k !== key) })
          }
        >
          {global ? t("Reset", "重置") : inherit}
        </button>
      )}
    </div>
  );
  const savePolicy = (policy: Local["policy"]) =>
    action.run((ctx) => edit!.restrict(policy, ctx));
  const policy = saved.policy;
  const instances = new Map<string, string>();
  if (list.kind === "ready")
    for (const r of list.rows)
      instances.set(
        r.thing,
        `${r.name} · ${r.from?.slice(-8) ?? t("Here", "本级")} · ${r.thing.slice(-8)}`,
      );
  const unavailable = (id: string) =>
    `${t("Unavailable · select again", "不可用 · 请重选")} · ${id.slice(-8)}`;
  const choices = (id: string) =>
    Object.fromEntries([
      ["", t("Not selected", "未选择")],
      ...(id ? [[id, unavailable(id)]] : []),
      ...values.selected.map((v) => [v, instances.get(v) ?? unavailable(v)]),
    ]);
  return (
    <fieldset
      className={styles.settings}
      aria-label={t("Web Access settings", "联网访问设置")}
      disabled={!edit || action.pending}
    >
      <details className={styles.group}>
        <summary>
          <span>{t("Web Access policy", "联网策略")}</span>
          <span className={styles.badge}>
            {!effective.use
              ? t("Blocked", "已禁用")
              : effective.fetch
                ? t("Search & fetch", "搜索与抓取")
                : t("Search only", "仅搜索")}
          </span>
          <small>
            {t(
              `Providers: ${effective.routing.selected.length}`,
              `${effective.routing.selected.length} 个服务`,
            )}
          </small>
        </summary>
        <div className={styles.body}>
          <small>
            {t(
              "Agents also need native Use. Ask an administrator to change restrictions. Projects and sessions cannot override a denial.",
              "Agent 还需原生使用权限。请联系管理员调整限制，项目和会话不能覆盖上级禁令。",
            )}
          </small>
          {edit && (!global || owner) && (
            <>
              <strong>
                {t(
                  "Scope restrictions · applies immediately",
                  "本级限制 · 即时生效",
                )}
              </strong>
              {(["use", "fetch"] as const).map((k) => (
                <label key={k}>
                  {k === "use" ? t("Use", "使用") : t("Fetch", "主动抓取")}
                  <select
                    value={policy[k]}
                    onChange={(e) =>
                      void savePolicy({ ...policy, [k]: e.target.value })
                    }
                  >
                    <option value="inherit">
                      {global ? t("Default", "默认") : inherit}
                    </option>
                    <option value="deny">{t("Deny", "禁止")}</option>
                    {global && (
                      <option value="allow">{t("Allow", "允许")}</option>
                    )}
                  </select>
                </label>
              ))}
            </>
          )}
          {edit && !!toolOverrides?.length && (
            <div className={styles.actions}>
              {toolOverrides.map((tool) => (
                <button
                  key={tool}
                  type="button"
                  onClick={() =>
                    void action.run((ctx) => edit.inheritTool({ tool }, ctx))
                  }
                >
                  {tool === "manage" ? t("Manage", "管理") : labels.t(tool)} ·{" "}
                  {global ? t("Reset", "重置") : inherit}
                </button>
              ))}
            </div>
          )}
        </div>
      </details>
      <details className={styles.group}>
        <summary>
          <span>{t("Selected instances", "已选服务")}</span>
          <small>
            {values.selected.length
              ? t(
                  `Selected: ${values.selected.length}`,
                  `已选 ${values.selected.length} 个`,
                )
              : t("Create and select a provider", "请创建并选择服务")}
          </small>
        </summary>
        <div className={styles.body}>
          <small>
            {t(
              "Queries go to selected services. Fetch contacts public pages directly. Fees may apply.",
              "查询发送至所选服务，正文从公网目标直接获取，可能产生费用。",
            )}
          </small>
          {!instances.size && (
            <small>
              {t("Create a Search Provider first.", "请先创建搜索服务实例。")}
            </small>
          )}
          {[...new Set([...instances.keys(), ...values.selected])].map((id) => (
            <label className={styles.instance} key={id}>
              {instances.get(id) ?? unavailable(id)}
              <input
                type="checkbox"
                checked={values.selected.includes(id)}
                onChange={(e) =>
                  change(
                    "selected",
                    e.target.checked
                      ? [...values.selected, id]
                      : values.selected.filter((v) => v !== id),
                  )
                }
              />
            </label>
          ))}
          {edit && explicit.includes("selected") && (
            <button
              type="button"
              onClick={() =>
                set({
                  ...local,
                  explicit: explicit.filter((k) => k !== "selected"),
                })
              }
            >
              {global
                ? t("Reset selection", "重置选择")
                : t("Inherit selection", "继承选择")}
            </button>
          )}
        </div>
      </details>
      <section className={styles.group}>
        <header>
          <strong>{t("Search preferences", "搜索偏好")}</strong>
          <small>
            {draft
              ? t("Unsaved changes", "未保存")
              : global
                ? t("Global", "全局")
                : t("Inherits unless overridden", "未修改项继承上级")}
          </small>
        </header>
        {row("strategy", t("Routing", "路由"), {
          fast: t("Primary only", "仅主服务"),
          auto: t("Retry on failure or empty results", "失败或无结果时回退"),
          deep: t("Query both providers", "同时查询两家"),
          manual: t("Require explicit provider", "必须指定服务"),
        })}
        {["fast", "auto", "deep"].includes(values.strategy) &&
          row("primary", t("Primary", "主服务"), choices(values.primary))}
        {["auto", "deep"].includes(values.strategy) &&
          row(
            "fallback",
            values.strategy === "deep"
              ? t("Second provider", "第二服务")
              : t("Fallback", "备用服务"),
            choices(values.fallback),
          )}
        {row("count", t("Results (1–20)", "结果数（1–20）"))}
        {row("timeout", t("Timeout (5–180 s)", "超时（5–180 秒）"))}
        {row("fetchPages", t("Fetch by default", "默认抓取正文"))}
        {!effective.fetch && (
          <small className={styles.hint}>
            {t(
              "Policy blocks page fetching. Requests for page content will be refused.",
              "当前策略不允许抓取正文，开启后相关请求会被拒绝。",
            )}
          </small>
        )}
      </section>
      {edit && (draft || explicit.length > 0) && (
        <div className={styles.actions}>
          {explicit.length > 0 && (
            <button
              type="button"
              onClick={() => set({ ...local, explicit: [] })}
            >
              {t("Reset preferences", "清除本级偏好")}
            </button>
          )}
          {draft && (
            <>
              {" "}
              <button type="button" onClick={() => set(undefined)}>
                {t("Cancel", "取消")}
              </button>
              <button
                type="button"
                className={styles.primary}
                onClick={() =>
                  void action.run(async (ctx) => {
                    await edit.configure(
                      {
                        routing: local.routing,
                        explicit,
                      },
                      ctx,
                    );
                    set(undefined);
                  })
                }
              >
                {t("Save preferences", "保存偏好")}
              </button>
            </>
          )}
        </div>
      )}
      {action.error && <ErrorLine text={action.error} />}
    </fieldset>
  );
}
