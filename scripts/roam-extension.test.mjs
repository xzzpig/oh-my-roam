import assert from "node:assert/strict";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";

// CI has no Pi installation. Substitute only the schema helpers Pi supplies;
// load the real extension in a temporary project with a loopback test server.
test("roam_dev gates startup, owns one foreground service, filters output and cleans up", async (t) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "roam session-")));
  const dir = join(root, ".pi/extensions/roam-dev");
  const data = join(root, "artifacts/roam-agent");
  const marker = join(data, ".oh-my-roam-server");
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(dir, { recursive: true });
  mkdirSync(join(root, "scripts"));
  for (const file of ["index.ts", "session.mjs"])
    copyFileSync(join(".pi/extensions/roam-dev", file), join(dir, file));
  writeFileSync(
    join(root, "direnv"),
    `#!/bin/sh
[ "$1" = exec ] && [ "$2" = . ] || exit 1
shift 2
exec "$@"
`,
    { mode: 0o755 },
  );
  writeFileSync(
    join(root, "scripts/roam-dev.mjs"),
    `
import {createServer} from 'node:http';
import {mkdirSync,writeFileSync,unlinkSync} from 'node:fs';
import {resolve} from 'node:path';
const args=process.argv.slice(2);
if(process.env.ROAM_DEV_AGENT!=='1'||!args.includes('--isolated')||process.env.ROAM_DEV_BIN)process.exit(1);
const data=resolve('artifacts/roam-agent'), file=data+'/.oh-my-roam-server';
if(args[0]==='dev'){
  mkdirSync(data,{recursive:true});
  writeFileSync(file,String(process.pid),{flag:'wx'});
  const server=createServer((req,res)=>res.end('ready'));
  server.listen(0,'127.0.0.1',()=>{
    console.log('Pi Roam on '+data+', port '+server.address().port);
    console.log('http://127.0.0.1/#login-secret');
    console.error('Authorization: Bearer test-secret');
    console.log('[roam] Applying workspace changes…');
    console.log('applied');
  });
  process.on('SIGTERM',()=>{unlinkSync(file);server.close()});
}else if(args[0]==='plugin')console.log(JSON.stringify({plugins:[{origin:'yours',name:'test.example',state:'loaded',description:'test-secret'}]}));
else if(args[0]!=='apply')process.exit(1);
`,
  );
  const schema = registerHooks({
    resolve(name, ctx, next) {
      if (name === "typebox" || name === "@earendil-works/pi-ai")
        return {
          shortCircuit: true,
          url: "data:text/javascript,export const StringEnum=x=>x,Type={Object:StringEnum,Optional:StringEnum,Integer:StringEnum}",
        };
      return next(name, ctx);
    },
  });
  const { default: activate } = await import(
    pathToFileURL(join(dir, "index.ts")).href
  );
  schema.deregister();
  let allowed = false,
    prompts = 0;
  const ctx = {
    cwd: root,
    isProjectTrusted: () => true,
    hasUI: false,
    ui: {
      confirm: async (
        /** @type {string} */ title,
        /** @type {string} */ message,
      ) => {
        assert.match(message, /宿主机用户权限/);
        assert.ok(message.includes(root));
        prompts++;
        return allowed;
      },
    },
  };
  function load() {
    const tools = new Map(),
      events = new Map();
    const path = process.env.PATH;
    process.env.PATH = `${root}:${path}`;
    try {
      activate({
        registerTool: (/** @type {{name:string}} */ def) =>
          tools.set(def.name, def),
        on: events.set.bind(events),
      });
    } finally {
      process.env.PATH = path;
    }
    assert.deepEqual([...tools.keys()], ["roam_dev"]);
    const close = () => events.get("session_shutdown")();
    t.after(close);
    /** @param {string} action @param {number} [lines] */
    const call = async (action, lines) => {
      const result = await tools
        .get("roam_dev")
        .execute("id", { action, lines }, undefined, undefined, ctx);
      assert.doesNotMatch(JSON.stringify(result), /secret|Bearer/);
      return result.details;
    };
    return { call, close };
  }
  const a = load();
  try {
    await assert.rejects(a.call("start"), /授权/);
    assert.equal(prompts, 0);
    ctx.hasUI = true;
    await assert.rejects(a.call("restart"), /授权/);
    assert(!existsSync(data));
    allowed = true;
    ctx.isProjectTrusted = () => false;
    await assert.rejects(a.call("start"), /信任/);
    ctx.isProjectTrusted = () => true;
    const first = await a.call("start");
    assert.equal((await fetch(first.url)).status, 200);
    assert.deepEqual(await a.call("start"), first);
    assert.deepEqual(await a.call("status"), first);
    assert.equal(prompts, 2);
    assert.deepEqual((await a.call("plugins")).plugins, [
      { name: "test.example", state: "loaded" },
    ]);
    assert.equal((await a.call("apply")).applied, true);
    assert.equal((await a.call("logs", 2)).logs.length, 2);
    assert.match(JSON.stringify(await a.call("logs")), /watch: applying/);
    const b = load();
    await assert.rejects(b.call("start"), /占用/);
    await b.call("stop");
    await b.close();
    assert.equal((await fetch(first.url)).status, 200);
    assert.equal((await a.call("stop")).status, "stopped");
    assert(!existsSync(marker));
    await a.call("start");
    const next = await a.call("restart");
    assert.equal(prompts, 3);
    assert.equal((await fetch(next.url)).status, 200);
    await a.close();
    await assert.rejects(fetch(next.url));
    assert(!existsSync(marker));
    assert(existsSync(data));
  } finally {
    await a.close();
  }
});
