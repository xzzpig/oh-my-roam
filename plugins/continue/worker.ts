import {
  type Context,
  defineFacet,
  type FollowObserver,
  type NativeWatchable,
} from "@earendil-works/pi-roam/v1";
import { conversationId } from "@earendil-works/pi-roam/v1/harness";
import {
  admitBySessionAccess,
  LiveDoc,
} from "@earendil-works/pi-roam/v1/worker";
import {
  type OpenHarness,
  SessionHarness,
  SessionSettings,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { StopsDoc } from "@earendil-works/pi-roam/v1/worker/sessions";
import { Continuation, type Ticket } from "./contract.ts";
import { eligibleTask } from "./eligibility.ts";

type Settings = NativeWatchable<SessionSettings | null | undefined>;
type Current = { ticket?: Ticket };
export function main(open: OpenHarness, settings: Settings) {
  const state = settings.value;
  return !open.closing && state?.known && !state.ended ? state.main : undefined;
}

export async function observe(
  open: OpenHarness,
  settings: Settings,
  observer: FollowObserver<Current>,
  ctx: Context,
) {
  await open.ready(ctx);
  const watch = await settings.watch(ctx);
  let active = true;
  let dirty = false;
  let reading = false;
  let previous: Current = {};
  async function refresh() {
    dirty = true;
    if (reading || !active) return;
    reading = true;
    try {
      while (active && dirty) {
        dirty = false;
        const conversation = main(open, settings);
        const task =
          conversation &&
          (await open.durable.commit(async (tx) => {
            const id = conversationId(conversation);
            if (await tx.conversation(id)) return eligibleTask(tx, id);
          }, ctx));
        if (!active || dirty || conversation !== main(open, settings)) continue;
        const value: Current =
          conversation && task ? { ticket: { conversation, task } } : {};
        if (
          value.ticket?.conversation === previous.ticket?.conversation &&
          value.ticket?.task === previous.ticket?.task
        )
          continue;
        previous = value;
        observer.advance(
          { kind: "value", value, ops: [["r", value]], retired: false },
          ctx,
        );
      }
    } catch {
      if (active)
        observer.end({
          kind: "failed",
          error: new Error("Continue state unavailable"),
        });
    } finally {
      reading = false;
    }
  }
  const observation = open.durable.observeCommits({
    advance({ changes }) {
      const key = main(open, settings);
      if (!key) return;
      const id = conversationId(key);
      if (
        changes.some((c) =>
          c.type === "document"
            ? c.conversationId === id &&
              (c.record.kind === LiveDoc.definition.kind ||
                c.record.kind === StopsDoc.definition.kind)
            : (c.type === "entry" || c.type === "task") &&
              c.value.conversationId === id,
        )
      )
        void refresh();
    },
    end(end) {
      if (active) observer.end(end);
    },
  });
  watch.start(refresh);
  void refresh();
  return {
    value: {} as Current,
    detach() {
      active = false;
      observation.detach();
      void watch.stop();
    },
  };
}

export default defineFacet((host) => {
  host.serve(
    Continuation,
    (_params, _principal, _admitted, self) => {
      const harness = self.registry(SessionHarness);
      const settings = self.registry(SessionSettings);
      self.retryOn(harness);
      return {
        current: () =>
          self.follow(harness, (open: OpenHarness, observer, ctx) =>
            observe(open, settings, observer, ctx),
          ),
        resume: async (ticket, ctx) => {
          const open = harness.value;
          if (
            ctx.principal?.kind !== "person" ||
            !open ||
            main(open, settings) !== ticket.conversation
          )
            return false;
          await open.ready(ctx);
          const conversation = await open.durable.conversation(
            conversationId(ticket.conversation),
            ctx,
          );
          if (!conversation) return false;
          return conversation.commit(async (tx) => {
            const task = await eligibleTask(tx, conversation.id);
            if (
              task !== ticket.task ||
              harness.value !== open ||
              main(open, settings) !== ticket.conversation
            )
              return false;
            await conversation.admit(tx, { type: "continue" });
            return true;
          }, ctx);
        },
      };
    },
    { admit: admitBySessionAccess(Continuation) },
  );
});
