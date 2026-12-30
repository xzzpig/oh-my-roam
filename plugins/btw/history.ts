import type { SideChat } from "./contract.ts";
export const topicKey = (session: string, main: string) =>
  `xzzpig.btw/${session}/${main}`;
export function remembered(
  chats: readonly SideChat[],
  main: string,
  last: string | null,
) {
  const own = chats.filter((chat) => chat.from === main);
  return (own.find((chat) => chat.conversation === last) ?? own[0])
    ?.conversation;
}
export function remember(key: string, conversation: string) {
  try {
    localStorage.setItem(key, conversation);
  } catch {
    /* Storage disabled: newest topic remains available. */
  }
}
export function recent(key: string) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
export const draftKey = (session: string, main: string, independent: boolean) =>
  `${topicKey(session, main)}/${independent ? "independent" : "snapshot"}`;

// A loading list is not an empty history. Do not open a draft until it resolves.
export function resumeTarget(
  chats: readonly SideChat[] | undefined,
  main: string,
  last: string | null,
) {
  return chats && (remembered(chats, main, last) ?? "new");
}
