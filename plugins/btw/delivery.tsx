import { Button } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState, useSyncExternalStore } from "react";
import { capture } from "./composers.ts";
import { messages } from "./messages.ts";
const results = new Map<string, string>();
const listeners = new Set<() => void>();
function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
export function begin(source: string, topic: string) {
  const append = capture(source);
  return (text: string) => {
    if (!text) return;
    if (append(text)) results.delete(topic);
    else results.set(topic, text);
    listeners.forEach((fn) => fn());
  };
}
export function CopyResult({ topic }: { topic: string }) {
  const value = useSyncExternalStore(subscribe, () => results.get(topic));
  const { t } = useMessages(messages);
  const [copied, setCopied] = useState<string>();
  if (!value) return null;
  return (
    <div>
      <label>
        {t("manual")}
        <textarea
          readOnly
          value={value}
          onFocus={(e) => e.currentTarget.select()}
        />
      </label>
      <Button
        hierarchy="tertiary"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setCopied(value);
          } catch {
            setCopied(undefined);
          }
        }}
      >
        {copied === value ? t("copied") : t("copy")}
      </Button>
    </div>
  );
}
