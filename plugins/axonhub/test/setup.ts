import serverFacet from "../server.ts";
import { createServer, type RequestListener } from "node:http";
import { once } from "node:events";
import type { TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { flowOf } from "@earendil-works/pi-roam/v1/auth";
import { CredentialSignIns } from "@earendil-works/pi-roam/v1/server/auth";
import { Things, makeThing } from "@earendil-works/pi-roam/v1/server";
import {
  kindServer,
  pluginFacet,
  builtInPlugin,
  ids,
} from "@earendil-works/pi-roam/v1/testing";
import { AxonHub } from "../plugin.ts";
export async function setup(t: TestContext) {
  const mock = {
    status: 200,
    data: [
      { id: "b", type: "chat" },
      { id: "a", type: "chat" },
    ],
    calls: 0,
    requests: 0,
    rejected: [] as string[],
    inference: ((req, res) => {
      let body = "";
      req.on("data", (chunk) => (body += chunk));
      req.on("end", () => {
        if (JSON.parse(body).model !== "b") {
          mock.rejected.push(JSON.parse(body).model);
          res.writeHead(403);
          res.end("denied");
          return;
        }
        res.writeHead(200, { "content-type": "text/event-stream" });
        res.end(
          'data: {"id":"reply","choices":[{"index":0,"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
        );
      });
    }) as RequestListener,
    wait: async () => {},
  };
  const http = createServer(async (req, res) => {
    if (req.method === "POST") {
      mock.requests++;
      return mock.inference(req, res);
    }
    await mock.wait();
    mock.calls++;
    res.writeHead(mock.status, { "content-type": "application/json" });
    res.end(
      JSON.stringify(
        mock.status === 200
          ? { data: mock.data }
          : { error: req.headers.authorization },
      ),
    );
  });
  http.listen(0, "127.0.0.1");
  await once(http, "listening");
  t.after(() => {
    http.closeAllConnections();
    http.close();
  });
  const address = http.address();
  if (!address || typeof address === "string") throw Error();
  const root = `http://127.0.0.1:${address.port}`;
  const server = await kindServer(
    {
      name: "xzzpig.axonhub",
      root: new URL("../", import.meta.url).pathname,
      server: serverFacet,
    },
    AxonHub,
    context,
    [
      { name: "pi.secrets", facet: memorySecrets },
      ...(await Promise.all(
        ["auth", "providers"].map((name) =>
          pluginFacet(builtInPlugin(name), "server", context),
        ),
      )),
    ],
  );
  t.after(() => server.close());
  const { host } = server;
  const session = ids.session("test-session");
  const workspace = await server.workspace(session);
  const agent = { kind: "worker" as const, session: sessionOf(workspace) };
  await server.role(
    workspace,
    workspace,
    { kind: "agent", session: agent.session },
    "editor",
  );
  const maker = await server.person("创建者", workspace);
  const reader = await server.person("读者", workspace);
  const outsider = await server.person(
    "其他",
    await server.workspace(ids.session("outside")),
  );
  const connect = (credential: string, where = workspace) =>
    host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const by = { kind: "person" as const, person: maker.person };
      const attempt = await (
        await ctx.get(CredentialSignIns, { person: maker.person })
      ).hold({ flow: flowOf(AxonHub), credential }, ctx);
      return (
        await makeThing(
          things,
          AxonHub,
          { workspace: where, name: "AxonHub", input: { root, attempt }, by },
          ctx,
        )
      ).thing;
    }, context);
  return {
    host,
    workspace,
    provider: await connect("mock-private-key"),
    connect,
    maker,
    reader,
    outsider,
    agent,
    Kind: AxonHub,
    mock,
    server,
    root,
  };
}
import { defineFacet, sessionOf } from "@earendil-works/pi-roam/v1";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
// 只在测试中替代需要操作系统密钥库的存储端，登录和授权仍由宿主处理。
const memorySecrets = defineFacet((host) => {
  const values = new Map<string, Uint8Array>();
  const unused = async (): Promise<never> => {
    throw Error("测试未接入此密钥操作");
  };
  host.serve(Secrets, () => ({
    put: async ({ thing, value }) => {
      const token = crypto.randomUUID();
      values.set(thing + token, Uint8Array.from(value));
      return token;
    },
    get: async ({ thing, token }) => values.get(thing + token)!.slice(),
    remove: async ({ thing, token }) => {
      values.delete(thing + token);
      return null;
    },
    keepOnly: async () => null,
    replace: unused,
    seal: unused,
    unseal: unused,
    stageRecoveryKey: unused,
    unstageRecoveryKey: unused,
  }));
});
