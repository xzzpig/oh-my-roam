import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { Http, PublicAddresses } from "@earendil-works/pi-roam/v1/server";
import { publicUrlPlugin } from "./plugin.ts";
import { configuredOrigin } from "./origin.ts";

export default defineFacet((host) => {
  const url = configuredOrigin(process.env.ROAM_PUBLIC_URL);
  if (!url) return;
  contribute(host, publicUrlPlugin.id("origin"), (self) => {
    self.contribute(Http, { hosts: [url.host] });
    self.contribute(PublicAddresses, { kind: "host", origin: url.origin });
  });
});
