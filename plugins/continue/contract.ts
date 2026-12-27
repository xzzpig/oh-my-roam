import {
  bool,
  int,
  method,
  obj,
  opt,
  Session,
  SessionId,
  type Static,
  whileFollowed,
} from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { continuePlugin } from "./plugin.ts";

const Ticket = obj({ conversation: ConversationKey, task: int({ min: 1 }) });
export type Ticket = Static<typeof Ticket>;
export const Continuation = continuePlugin.remote("continuation", {
  version: 1,
  params: { session: SessionId },
  hostAddress: ({ session }) => Session({ session }),
  admission: obj({}),
  state: { current: whileFollowed(obj({ ticket: opt(Ticket) })) },
  methods: { resume: method(Ticket, bool()) },
  ticks: { read: { gives: ["current"] }, send: { gives: ["resume"] } },
});
