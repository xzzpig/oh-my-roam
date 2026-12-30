import { agentTool, type FacetSelf } from "@earendil-works/pi-roam/v1";
import { Components, componentOf } from "@earendil-works/pi-roam/v1/web";
import {
  toolCard,
  AnswerFoot,
  type AnswerFootProps,
  type ItemCall,
  type Label,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { messages, names, kind } from "./contract.ts";
import { safeURL, citations, type CardData } from "./sources.ts";
import { useText } from "./locale.ts";
import styles from "./search.module.css";
const words = {
  web_search: "searched",
  source_check: "checked",
  fetch_content: "readPage",
  get_search_content: "saved",
} as const;
function Preview({
  url,
  title,
  excerpt,
  number,
  status,
}: {
  url: string;
  title?: string;
  excerpt: string;
  number: string;
  status: string;
}) {
  const t = useText();
  const u = safeURL(url);
  if (!u) return null;
  return (
    <details>
      <summary>
        <span className={styles.badge}>{number}</span> {title || u.hostname}{" "}
        <small> · {status}</small>
      </summary>
      {excerpt && <p>{excerpt}</p>}
      <a href={u.href} target="_blank" rel="noopener noreferrer">
        {t("Open", "打开")} {u.hostname} ↗
      </a>
    </details>
  );
}
function Card({ call }: { call: ItemCall }) {
  const t = useText();
  const data = (call.subject ?? call.details) as CardData | undefined;
  if (!data || !Array.isArray(data.rows))
    return (
      <small>
        {call.error ||
          t("Web Access · No preview available", "联网访问 · 无预览")}
      </small>
    );
  return (
    <section className={styles.card} aria-label={t("Web Access", "联网访问")}>
      <div className={styles.line}>
        <strong>{data.label}</strong>
        <small>
          {data.route} · {(data.ms / 1000).toFixed(2)} s
        </small>
      </div>
      <small>
        {!data.ok
          ? t("Request failed · see tool output", "请求失败 · 请查看工具输出")
          : data.count
            ? `${t("Sources", "来源")} · ${data.count}${data.count > data.rows.length ? ` · ${t("Previews", "预览")} ${data.rows.length}` : ""}`
            : t("No source links returned", "未返回来源链接")}
      </small>
      {data.rows.map(([url, title, status, excerpt], i) => (
        <Preview
          key={url}
          number={String(i + 1)}
          url={url}
          title={title}
          status={
            status === "page"
              ? t("Page excerpt", "正文摘录")
              : status === "failed"
                ? t("Fetch failed", "抓取失败")
                : t("Search snippet", "搜索摘要")
          }
          excerpt={excerpt}
        />
      ))}
    </section>
  );
}
function Foot(props: AnswerFootProps) {
  const t = useText();
  const refs = citations(props.answer.markdown);
  return (
    <>
      {refs.length > 0 && (
        <div className={styles.foot} aria-label={t("Sources", "来源")}>
          <small>
            {t("Sources", "来源")} · {refs.length}
          </small>
          {refs.map((ref) => (
            <Preview
              key={ref.url}
              url={ref.url}
              number={ref.number}
              status={
                ref.passage
                  ? t("Text to locate", "定位引文")
                  : t("Source link", "来源链接")
              }
              excerpt={ref.passage}
            />
          ))}
        </div>
      )}
      <props.BuiltIn {...props} />
    </>
  );
}
export function cards(self: FacetSelf) {
  for (const key of names) {
    const label: Label = { kind: "search", verb: messages.message(words[key]) };
    toolCard(self, agentTool(kind.name, key), {
      describe: (call) => {
        const a = call.args.kind === "object" ? call.args.value : {};
        const value = a.query ?? a.url ?? a.claim;
        return typeof value === "string"
          ? { ...label, object: value.slice(0, 100) }
          : label;
      },
      ...(key === "get_search_content"
        ? {}
        : { standalone: true, item: Card, callDetail: Card }),
    });
  }
  self.contribute(Components, [
    componentOf(AnswerFoot, Foot, { replaces: true }),
  ]);
}
