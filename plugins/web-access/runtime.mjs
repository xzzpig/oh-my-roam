import { AsyncLocalStorage } from "node:async_hooks";
import { randomUUID } from "node:crypto";

// Upstream storage helpers have no host parameter. Scope every access to this call.
const calls = new AsyncLocalStorage();
export function withCall(state, execute) {
  return calls.run(state, execute);
}
export const generateId = randomUUID;
export function storeResult(id, data) {
  const { results } = calls.getStore();
  results.set(id, data);
  if (results.size > 50) results.delete(results.keys().next().value);
}
export function getResult(id) {
  return calls.getStore().results.get(id) ?? null;
}
export function deleteResult(id) {
  return calls.getStore().results.delete(id);
}
export function fetchAllContent(urls, signal) {
  const { fetchPages } = calls.getStore();
  if (!fetchPages) throw new Error("Web Access requires Fetch permission.");
  return fetchPages(urls, signal);
}
