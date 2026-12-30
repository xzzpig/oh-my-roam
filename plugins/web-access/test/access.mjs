import { defaults } from "../preferences.ts";
export const access =
  (routing = defaults) =>
  async () => ({ routing, use: true, fetch: true, disabled: [] });
