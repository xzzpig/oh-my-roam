import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { messages } from "./contract.ts";
export function useText() {
  const { locale } = useMessages(messages);
  return (english: string, chinese: string) =>
    locale?.startsWith("zh") ? chinese : english;
}
