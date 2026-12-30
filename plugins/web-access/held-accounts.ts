import {
  BACKGROUND_CONTEXT,
  withAbortSignal,
  until,
  type Reference,
} from "@earendil-works/pi-roam/v1";
import {
  ModelProvider,
  SessionModels,
  type ModelId,
  type ProviderId,
} from "@earendil-works/pi-roam/v1/providers";
import type {
  Holding,
  InterfaceHeld,
} from "@earendil-works/pi-roam/v1/worker/harness";
import {
  AccessError,
  modelAuth,
  unsupported,
  type Choice,
} from "./accounts.ts";
export async function heldAccount(
  holding: () => Holding | null | undefined,
  catalog: Reference<typeof SessionModels>,
  choice: Choice,
  signal: AbortSignal,
) {
  const ctx = withAbortSignal(signal, BACKGROUND_CONTEXT);
  const find = () => {
    for (const list of holding()?.things.values() ?? [])
      for (const item of list) {
        if (
          item.thing !== choice.provider ||
          item.implements !== ModelProvider.name ||
          !item.granted.has("use")
        )
          continue;
        // SAFETY: The interface slot, not a built-in provider type, identifies the public contract.
        const { ref } = item as unknown as InterfaceHeld<typeof ModelProvider>;
        if (ref.granted.has("use") && ref.authorize) return ref;
      }
    throw new AccessError(
      "Model provider unavailable. 请检查模型服务的使用授权。",
    );
  };
  try {
    await until(catalog.complete, Boolean, ctx);
    const ref = find();
    if (!catalog.list || !catalog.definition || !ref.authorize)
      throw new AccessError(unsupported);
    // Keep the selected list live only while the route may send. The provider
    // reference and use grant can survive a logout or a catalog change.
    let selected: (() => boolean) | undefined;
    const stillHeld = () => {
      const info = ref.info.value;
      return (
        find() === ref &&
        info.status === "signedIn" &&
        info.catalog.kind === "listed" &&
        catalog.complete.value &&
        catalog.providers.value.some((id) => id === choice.provider) &&
        (selected?.() ?? true)
      );
    };
    const watchSelection = async () => {
      const watch = await ref.models.watch(ctx);
      const row = () =>
        watch.value.rows.find((item) => item.model === choice.model);
      let valid = true;
      const stop = async () => {
        valid = false;
        await watch.stop();
      };
      try {
        const original = row();
        if (!original) throw new AccessError(unsupported);
        // Chord retains the acquisition revision until start, and the last
        // good value on failure. A failed/retired watch invalidates this call.
        watch.start(async (frame) => {
          if (frame.kind !== "value" || frame.retired || row() !== original)
            valid = false;
        });
        void watch.closed.then(() => {
          valid = false;
        });
        selected = () => valid && row() === original;
        return stop;
      } catch (error) {
        await stop();
        throw error;
      }
    };
    const current = async () => {
      if (find() !== ref) throw new AccessError(unsupported);
      const rows = await catalog.list!({}, ctx);
      if (
        !rows.some(
          (r) =>
            r.provider === choice.provider &&
            r.models.some((m) => m.model === choice.model),
        )
      )
        throw new AccessError(unsupported);
      return catalog.definition!(
        {
          provider: choice.provider as ProviderId,
          model: choice.model as ModelId,
        },
        ctx,
      );
    };
    // No public revision is available. Snapshot transport fields before the
    // potentially slow authorization; a later definition cannot redirect it.
    const fingerprint = (d: unknown) => {
      if (!d || typeof d !== "object") throw new AccessError(unsupported);
      const { id, api, baseUrl, headers } = d as Record<string, unknown>;
      return JSON.stringify([id, api, baseUrl, headers]);
    };
    const definition = await current();
    const before = fingerprint(definition);
    const { auth } = await ref.authorize({}, ctx);
    signal.throwIfAborted();
    if (!stillHeld()) throw new AccessError(unsupported);
    const bound = modelAuth(choice, definition, auth);
    const verifyDefinition = async () => {
      if (fingerprint(await current()) !== before || find() !== ref)
        throw new AccessError(unsupported);
    };
    return { ...bound, verifyDefinition, stillHeld, watchSelection };
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof AccessError) throw error;
    if ((error as { code?: string })?.code === "pi.providers.needs-model")
      throw new AccessError(
        "This configured provider requires a private model revision. 此配置需要非公开模型修订号，请改选可直接授权的服务。",
      );
    throw new AccessError(
      "Model authorization failed. 请检查模型选择、登录和使用授权。",
    );
  }
}
