// On the server: the questions' request type. The tool raises them, and Pi wakes its call when one is settled.

import { defineFacet } from "@earendil-works/pi-roam/v1";
import { serveRequestTypes } from "@earendil-works/pi-roam/v1/server";
import { Ask } from "./contract.ts";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { askPlugin } from "./plugin.ts";
import { ASK_SWITCHES, AskTools } from "./tool-settings.ts";

const Switches = askPlugin.thingValue(AskTools, "switches", switchesValue(ASK_SWITCHES));

export default defineFacet((host, self) => {
	serveRequestTypes(self, [Ask]);
	serveToolSwitches(host, AskTools, ASK_SWITCHES, Switches);
});
