import {
  bool,
  int,
  method,
  obj,
  opt,
  Server,
  Session,
  SessionId,
  str,
  type IdOf,
} from "@earendil-works/pi-roam/v1";
import { kind, serviceConfig, providerName, resolved } from "./contract.ts";
import { search } from "./plugin.ts";
// A worker holds Presence while it is running. Only the server can request a
// test. The worker-only Presence channel supplies a per-call provider grant.
export const grant = obj({
  ...serviceConfig,
  provider: providerName,
  revision: int(),
  apiKey: opt(str()),
});
export const Presence = search.remote("presence", {
  version: 2,
  params: {},
  hostAddress: () => Server(),
  admission: obj({ session: SessionId }),
  state: {},
  methods: {
    access: method(obj({ thing: str<IdOf<typeof kind>>() }), resolved),
    connection: method(
      obj({
        thing: str<IdOf<typeof kind>>(),
        provider: str({ min: 1, max: 80 }),
        ticket: opt(str()),
      }),
      grant,
    ),
  },
});
export const Check = search.remote("check", {
  version: 2,
  params: { session: SessionId },
  hostAddress: ({ session }) => Session({ session }),
  admission: obj({}),
  state: {},
  methods: {
    probe: method(
      obj({ provider: str(), ticket: str() }),
      obj({ eligible: bool(), success: bool(), ms: int(), reason: opt(str()) }),
    ),
  },
});
