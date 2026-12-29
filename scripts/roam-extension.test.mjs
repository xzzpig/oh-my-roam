import assert from "node:assert/strict";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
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
  for (const file of ["index.ts", "host-session.mjs"])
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
import {mkdirSync,writeFileSync,unlinkSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
const args=process.argv.slice(2);
if(process.env.ROAM_DEV_AGENT!=='1'||!args.includes('--isolated'))process.exit(1);
const enhanced=existsSync('expect-enhanced');
if(process.env.ROAM_DEV_BIN!==(enhanced?resolve('artifacts/roam-host/node_modules/.bin/pi-roam'):undefined))process.exit(1);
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
}else if(args[0]==='plugin')console.log(JSON.stringify({plugins:[{origin:'yours',name:enhanced?'xzzpig.vibeguard':'test.example',state:enhanced?'off':'loaded',description:'test-secret'}]}));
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
  const bin = join(root, "artifacts/roam-host/node_modules/.bin/pi-roam");
  const expected = join(root, "expect-enhanced");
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
        assert.match(title, /授权/);
        assert.match(message, /宿主机用户权限/);
        assert.ok(message.includes(root));
        if (existsSync(expected)) {
          assert.match(message, /enhanced/);
          assert(message.includes(bin));
        } else {
          assert.match(message, /official/);
          assert(
            message.includes(
              join(
                root,
                "node_modules/@earendil-works/pi-roam/dist/pi-roam.js",
              ),
            ),
          );
        }
        prompts++;
        return allowed;
      },
    },
  };
  function load() {
    const tools = new Map(),
      events = new Map();
    const path = process.env.PATH;
    const inherited = process.env.ROAM_DEV_BIN;
    process.env.ROAM_DEV_BIN = "/untrusted-host";
    process.env.PATH = `${root}:${path}`;
    try {
      activate({
        registerTool: (/** @type {{name:string}} */ def) =>
          tools.set(def.name, def),
        on: events.set.bind(events),
      });
    } finally {
      process.env.PATH = path;
      if (inherited === undefined) delete process.env.ROAM_DEV_BIN;
      else process.env.ROAM_DEV_BIN = inherited;
    }
    assert.deepEqual([...tools.keys()], ["roam_dev"]);
    const close = () => events.get("session_shutdown")();
    t.after(close);
    /** @param {string} action @param {string} [host] @param {number} [lines] */
    const call = async (action, host, lines) => {
      const result = await tools
        .get("roam_dev")
        .execute("id", { action, host, lines }, undefined, undefined, ctx);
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
    await assert.rejects(a.call("start", "/tmp/host"), /official 或 enhanced/);
    const first = await a.call("start");
    assert.equal(first.host, "official");
    await assert.rejects(a.call("restart", "enhanced"), /先 stop/);
    assert.equal((await fetch(first.url)).status, 200);
    assert.deepEqual(await a.call("start"), first);
    assert.deepEqual(await a.call("status"), first);
    assert.equal(prompts, 2);
    assert.deepEqual((await a.call("plugins")).plugins, [
      { name: "test.example", state: "loaded" },
    ]);
    assert.equal((await a.call("apply")).applied, true);
    assert.equal((await a.call("logs", undefined, 2)).logs.length, 2);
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
    await a.call("stop");
    await assert.rejects(fetch(next.url));
    writeFileSync(expected, "");
    allowed = false;
    await assert.rejects(a.call("start", "enhanced"), /授权/);
    assert(!existsSync(marker));
    allowed = true;
    await assert.rejects(
      a.call("start", "enhanced"),
      /安装到 artifacts\/roam-host/,
    );
    assert(!existsSync(marker));
    mkdirSync(dirname(bin), { recursive: true });
    symlinkSync(process.execPath, bin);
    await assert.rejects(a.call("start", "enhanced"), /安装/);
    rmSync(bin);
    const cli = join(dirname(bin), "../cli");
    writeFileSync(cli, "#!/bin/sh\nexit 0\n", { mode: 0o600 });
    symlinkSync("../cli", bin);
    await assert.rejects(a.call("start", "enhanced"), /安装/);
    chmodSync(cli, 0o755);
    const enhanced = await a.call("start", "enhanced");
    assert.equal(enhanced.host, "enhanced");
    assert.deepEqual(await a.call("start"), enhanced);
    await assert.rejects(a.call("start", "official"), /先 stop/);
    assert.deepEqual(await a.call("status"), enhanced);
    assert.deepEqual((await a.call("plugins")).plugins, [
      { name: "xzzpig.vibeguard", state: "off" },
    ]);
    assert.equal((await a.call("apply")).host, "enhanced");
    const restarted = await a.call("restart");
    assert.equal(restarted.host, "enhanced");
    assert.equal((await fetch(restarted.url)).status, 200);
    await a.call("stop");
    rmSync(expected);
    const back = await a.call("start", "official");
    assert.equal(back.host, "official");
    await a.close();
    await assert.rejects(fetch(back.url));
    assert(!existsSync(marker));
    assert(existsSync(data));
  } finally {
    await a.close();
  }
});
