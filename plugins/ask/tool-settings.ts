import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { askPlugin } from "./plugin.ts";

// Roam adds the management switch and seeds the global entry with both switches on.
export const ASK_SWITCHES = ["ask"] as const;
export const ASK_SEED = "Ask";
export const AskTools = askPlugin.thing("tools", toolSwitches(ASK_SWITCHES, ASK_SEED));
