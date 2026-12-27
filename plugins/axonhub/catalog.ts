import { messages, type CatalogProblem } from "./plugin.ts";
import type { Static } from "@earendil-works/pi-roam/v1";
import { parseCatalog, type Row } from "./models.ts";

export class Catalog {
  rows = new Map<string, Row>();
  refreshedAt: number | null = null;
  snapshot = crypto.randomUUID();
  problem: Static<typeof CatalogProblem> = null;
  #pending?: Promise<void>;
  #generation = 0;
  readonly root: string;
  constructor(root: string) {
    this.root = root;
  }
  reset() {
    this.#generation++;
    this.#pending = undefined;
    this.rows.clear();
    this.refreshedAt = null;
    this.problem = null;
  }
  refresh(key: () => Promise<string>, force = false) {
    if (this.#pending) return this.#pending;
    if (
      !force &&
      this.refreshedAt !== null &&
      Date.now() - this.refreshedAt < 1800000
    )
      return Promise.resolve();
    const generation = this.#generation;
    this.#pending = this.#load(key, generation).finally(() => {
      if (this.#generation === generation) this.#pending = undefined;
    });
    return this.#pending;
  }
  async #load(key: () => Promise<string>, generation: number) {
    try {
      const token = await key();
      if (generation !== this.#generation) return;
      const response = await fetch(this.root + "/v1/models?include=all", {
        headers: { Authorization: `Bearer ${token}` },
        redirect: "error",
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) {
        await response.body?.cancel();
        if (generation === this.#generation)
          this.problem = messages.message("http", response.status);
        return;
      }
      const rows = parseCatalog(await response.json());
      // 网关可能在成功响应的可展示字段中回显凭据；拒绝整次更新，保留旧目录。
      for (const row of rows.values())
        if (row.id.includes(token) || row.automatic.name.includes(token))
          throw Error("Invalid catalog field");
      if (generation !== this.#generation) return;
      this.snapshot = crypto.randomUUID();
      this.rows = rows;
      this.refreshedAt = Date.now();
      this.problem = null;
    } catch {
      if (generation === this.#generation)
        this.problem = messages.message("unreadable");
    }
  }
}
