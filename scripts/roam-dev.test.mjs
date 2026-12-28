import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  readdirSync,
  readlinkSync,
  renameSync,
  symlinkSync,
  readFileSync,
  lstatSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { once } from "node:events";
import { setTimeout as wait } from "node:timers/promises";
import { test } from "node:test";

/** @param {()=>boolean} ready */
async function until(ready) {
  for (let i = 0; i < 100; i++) {
    if (ready()) return;
    await wait(50);
  }
  assert.fail("watch timeout");
}

/** @param {import("node:test").TestContext} t */
function fixture(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "roam-dev-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const dir of ["scripts", "plugins", "packages"])
    mkdirSync(join(root, dir));
  execFileSync("git", ["init", "-q", root]);
  const entry = join(root, "scripts/roam-dev.mjs");
  copyFileSync("scripts/roam-dev.mjs", entry);
  const bin = join(root, "host");
  writeFileSync(
    bin,
    '#!/bin/sh\nif [ "$1" = status ]; then echo "not running"; exit 1; fi\nprintf "%s\\n" "$@"\n',
    { mode: 0o755 },
  );
  /** @param {...string} args */
  const run = (...args) =>
    spawnSync(process.execPath, [entry, ...args], {
      env: { ...process.env, ROAM_DEV_BIN: bin, ROAM_DEV_PORT: "0" },
      encoding: "utf8",
      timeout: 5000,
    });
  const data = join(root, ".roam");
  const links = join(data, "plugins");
  const source = join(root, "plugins");
  /** @param {string} name */
  function add(name) {
    const dir = join(source, name);
    mkdirSync(dir);
    writeFileSync(join(dir, "plugin.json"), "{}");
    return dir;
  }
  return { entry, root, data, links, source, run, add };
}

test("workspace routing, plugin discovery and reset stay local", (t) => {
  const { data, links, run, add, source: folder } = fixture(t);
  const link = join(links, "local");
  writeFileSync(join(folder, "AGENTS.md"), "");
  mkdirSync(join(folder, "empty"));
  add("node_modules");
  add(".ignored");
  assert.equal(
    run("dev", "--no-watch").stdout,
    `server\n--port\n0\n--dir\n${data}\n`,
  );
  assert.deepEqual(readdirSync(links), []);
  assert.match(run("plugin", "check", ".").stdout, /skipping/);
  for (const option of ["--pi", "--dir=/other"])
    assert.equal(run("cli", "stop", option).status, 1);
  const source = add("local");
  assert.equal(run("plugin", "check", ".").stdout, "plugin\ncheck\n.\n");
  assert.equal(run("apply").status, 0);
  assert.equal(realpathSync(link), source);
  assert.equal(run("reset").status, 1);
  assert(existsSync(data));
  assert.equal(run("reset", "--confirm").status, 0);
  assert(!existsSync(data));
  assert(existsSync(source));
  mkdirSync(link, { recursive: true });
  assert.match(run("apply").stderr, /Refusing to replace/);
});

test("migrate once, reconcile renames and remove only script-owned links", (t) => {
  const { links, run, add, source } = fixture(t);
  mkdirSync(links, { recursive: true });
  const legacy = join(links, "oh-my-roam");
  symlinkSync("../..", legacy);
  const one = add("one");
  const two = add("two");
  add("manual");
  symlinkSync("../../plugins/manual", join(links, "manual"));
  mkdirSync(join(links, "other"));
  assert.equal(run("dev", "--no-watch").status, 0);
  assert.deepEqual(readdirSync(links).sort(), [
    "manual",
    "one",
    "other",
    "two",
  ]);
  const first = join(links, "one");
  assert.equal(readlinkSync(first), "../../plugins/one");
  const stat = lstatSync(first);
  assert.equal(run("restart").status, 0);
  assert.equal(lstatSync(first).ctimeMs, stat.ctimeMs);
  renameSync(one, join(source, "renamed"));
  rmSync(two, { recursive: true });
  rmSync(join(source, "manual"), { recursive: true });
  assert.equal(run("apply").status, 0);
  assert.deepEqual(readdirSync(links).sort(), ["manual", "other", "renamed"]);
  assert.equal(readlinkSync(join(links, "renamed")), "../../plugins/renamed");
  rmSync(join(source, "renamed"), { recursive: true });
  assert.equal(run("start").status, 0);
  assert.deepEqual(readdirSync(links).sort(), ["manual", "other"]);
});

test("conflicts abort before migration or cleanup, including dangling and replaced links", (t) => {
  const { links, run, add } = fixture(t);
  mkdirSync(links, { recursive: true });
  add("a");
  const z = add("z");
  const legacy = join(links, "oh-my-roam"),
    conflict = join(links, "z");
  symlinkSync("../..", legacy);
  writeFileSync(conflict, "manual");
  assert.match(run("apply").stderr, /Refusing to replace/);
  assert.equal(readFileSync(conflict, "utf8"), "manual");
  rmSync(conflict);
  symlinkSync("elsewhere", conflict);
  assert.match(run("apply").stderr, /Refusing to replace/);
  assert.equal(readlinkSync(conflict), "elsewhere");
  assert.equal(readlinkSync(legacy), "../..");
  assert(!existsSync(join(links, "a")));
  rmSync(conflict);
  assert.equal(run("apply").status, 0);
  rmSync(z, { recursive: true });
  rmSync(conflict);
  symlinkSync("../different", conflict);
  assert.match(run("apply").stderr, /Refusing to replace/);
  assert.equal(readlinkSync(conflict), "../different");
});

test("default workspace host watches additions, renames and deletions before apply", async (t) => {
  const { entry, root, links, source, add } = fixture(t);
  const bin = join(root, "node_modules/.bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(
    join(bin, "pi-roam"),
    `#!/bin/sh
if [ "$1" = status ]; then
  echo "not running"; exit 1
elif [ "$1" = server ]; then
  echo ready > started
  while [ ! -e done ]; do sleep 0.05; done
elif [ "$1" = apply ]; then
  echo .roam/plugins/* >> applied
fi
`,
    { mode: 0o755 },
  );
  const env = { ...process.env };
  delete env.ROAM_DEV_BIN;
  const child = spawn(process.execPath, [entry, "dev"], {
    env,
    stdio: "inherit",
  });
  const exited = once(child, "exit");
  const applied = join(root, "applied");
  /** @param {string} line */
  const seen = (line) =>
    existsSync(applied) &&
    readFileSync(applied, "utf8")
      .split("\n")
      .includes(".roam/plugins/" + line);
  try {
    await until(() => existsSync(join(root, "started")));
    const a = add("a");
    await until(() => seen("a"));
    const b = join(source, "b");
    renameSync(a, b);
    await until(() => seen("b"));
    rmSync(b, { recursive: true });
    await until(() => seen("*"));
    assert.deepEqual(readdirSync(links), []);
  } finally {
    writeFileSync(join(root, "done"), "");
    const [code] = await exited;
    assert.equal(code, 0);
  }
});
test("failed record replacement preserves old data and manual links", (t) => {
  const { entry, root, data, links, add, run } = fixture(t);
  add("first");
  assert.equal(run("apply").status, 0);
  const record = join(data, ".oh-my-roam-links.json");
  const before = readFileSync(record, "utf8");
  assert.deepEqual(JSON.parse(before), ["first"]);
  const manual = add("manual");
  symlinkSync("../../plugins/manual", join(links, "manual"));
  add("second");
  const inject = join(root, "fail.mjs");
  writeFileSync(
    inject,
    `import fs from 'node:fs';import {syncBuiltinESMExports} from 'node:module';fs.renameSync=()=>{throw Error('test rename failure')};syncBuiltinESMExports();`,
  );
  const failure = spawnSync(
    process.execPath,
    ["--import", inject, entry, "apply"],
    {
      encoding: "utf8",
      env: { ...process.env, ROAM_DEV_BIN: join(root, "host") },
    },
  );
  assert.match(failure.stderr, /test rename failure/);
  assert.equal(readFileSync(record, "utf8"), before);
  assert(!readdirSync(data).some((x) => x.endsWith(".tmp")));
  rmSync(manual, { recursive: true });
  assert.equal(run("apply").status, 0);
  assert.equal(readlinkSync(join(links, "manual")), "../../plugins/manual");
});

/** @param {import("node:test").TestContext} t */
function worktrees(t) {
  const { root, data, links, add } = fixture(t);
  const other = join(root, "feature tree");
  execFileSync(
    "git",
    ["worktree", "add", "-q", "--orphan", "-b", "feature", other],
    { cwd: root },
  );
  for (const dir of ["scripts", "plugins/local", "packages"])
    mkdirSync(join(other, dir), { recursive: true });
  copyFileSync(
    join(root, "scripts/roam-dev.mjs"),
    join(other, "scripts/roam-dev.mjs"),
  );
  add("local");
  add("main-only");
  writeFileSync(join(other, "plugins/local/plugin.json"), "{}");
  // Stand in for Pi Roam, including background starts without a watcher.
  for (const cwd of [root, other]) {
    mkdirSync(join(cwd, "node_modules/.bin"), { recursive: true });
    writeFileSync(
      join(cwd, "node_modules/.bin/pi-roam"),
      `#!/bin/sh
command=$1
case "$command" in --help|--version) echo "$command"; exit 0;; esac
while [ $# -gt 0 ]; do
  case "$1" in
    --port) shift; port=$1;;
    --wait) shift; grace=$1;;
    --dir) shift; dir=$1;;
  esac
  shift
done
[ -n "$dir" ] || exit 2
[ "$command" = status ] || echo "$0 $command $dir"
case "$command" in
  status) if [ ! -e "$dir/running" ]; then echo 'not running'; exit 1; fi;;
  server|start|restart)
    if [ "$command" = restart ]; then
      [ "$grace" != invalid ] || exit 2
      echo "$grace" > "$dir/grace"
      rm -f "$dir/running"
      while [ -e "$dir/.oh-my-roam-server" ]; do sleep 0.03; done
    fi
    echo "$PWD:$port" > "$dir/running"
    if [ "$command" = server ]; then
      while [ -e "$dir/running" ]; do sleep 0.03; done
    fi;;
  stop) [ ! -f "$dir/fail-stop" ] || exit 2; touch "$dir/stopped"; rm -f "$dir/running";;
  apply) echo "$PWD" >> "$dir/applied";;
esac
`,
      { mode: 0o755 },
    );
  }
  const env = { ...process.env };
  delete env.ROAM_DEV_BIN;
  delete env.ROAM_DEV_PORT;
  delete env.ROAM_DEV_AGENT;
  /** @param {string} cwd @param {...string} args */
  const call = (cwd, ...args) =>
    spawnSync(process.execPath, ["scripts/roam-dev.mjs", ...args], {
      cwd,
      env,
      encoding: "utf8",
      timeout: 8000,
    });
  /** @param {string} cwd @param {...string} args */
  function launch(cwd, ...args) {
    const child = spawn(
      process.execPath,
      ["scripts/roam-dev.mjs", "dev", ...args],
      { cwd, env, stdio: "inherit" },
    );
    const exited = once(child, "exit");
    t.after(async () => {
      if (child.exitCode === null && child.signalCode === null) {
        call(cwd, "stop", ...args.filter((a) => a === "--isolated"));
        child.kill();
      }
      await exited;
    });
    return exited;
  }
  return { root, other, data, links, call, launch };
}

/** @param {string} path */
const contents = (path) =>
  existsSync(path) ? readFileSync(path, "utf8").trim() : "";

test("shared foreground handoff stops the old watcher and keeps data and link ownership", async (t) => {
  const { root, other, data, links, call, launch } = worktrees(t);
  const server = join(data, "running"),
    link = join(links, "local");
  const first = launch(root);
  await until(() => contents(server) === `${root}:8800`);
  const session = join(data, "session");
  writeFileSync(session, "keep");
  for (const query of ["--help", "--version"]) {
    assert.equal(call(root, "cli", "restart", query).stdout.trim(), query);
    assert.equal(call(other, "dev", "--switch", query).stdout.trim(), query);
    assert.equal(contents(server), `${root}:8800`);
    assert.equal(realpathSync(link), join(root, "plugins/local"));
    assert.ok(existsSync(join(data, ".oh-my-roam-server")));
  }
  assert.match(call(other, "dev").stderr, /--switch/);
  assert.match(call(other, "apply").stderr, /--switch/);
  assert.match(call(other, "cli", "restart", "--wait", "5").stderr, /--switch/);
  for (const argv of [
    ["--wait", "5", "restart"],
    ["--wait=5", "restart"],
    ["--port", "0", "server"],
    ["plugin", "list", "--"],
  ]) {
    const refused = call(other, "cli", ...argv);
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, /command first/);
    assert.equal(refused.stdout, "");
  }
  assert.equal(contents(server), `${root}:8800`);
  assert.equal(call(other, "reset", "--confirm").status, 1);
  writeFileSync(join(data, "fail-stop"), "");
  assert.match(call(other, "dev", "--switch").stderr, /Could not stop/);
  assert.equal(realpathSync(link), join(root, "plugins/local"));
  rmSync(join(data, "fail-stop"));
  const second = launch(other, "--switch");
  await until(() => contents(server) === `${other}:8800`);
  assert.equal((await first)[0], 0);
  assert.equal(contents(session), "keep");
  assert.equal(realpathSync(link), join(other, "plugins/local"));
  assert.deepEqual(readdirSync(links), ["local"]);
  assert.ok(call(root, "status").stdout.includes(`shared source: ${other}`));
  assert.ok(
    call(other, "plugin", "list").stdout.includes(
      `${root}/node_modules/.bin/pi-roam plugin ${data}`,
    ),
  );
  assert.match(call(root, "restart").stderr, /--switch/);
  writeFileSync(join(other, "packages/change"), "");
  await until(() => contents(join(data, "applied")) === other);
  assert.equal(call(root, "stop").status, 0);
  assert.equal((await second)[0], 0);
  rmSync(link);
  symlinkSync("manual", link);
  assert.match(call(root, "dev", "--switch").stderr, /Refusing to replace/);
  assert.equal(readlinkSync(link), "manual");
});

test("isolated and shared instances run concurrently and management stays on target", async (t) => {
  const { root, other, data, call, launch } = worktrees(t);
  const solo = join(other, ".roam");
  const shared = launch(root);
  const separate = launch(other, "--isolated");
  await until(
    () =>
      contents(join(data, "running")) === `${root}:8800` &&
      contents(join(solo, "running")) === `${other}:0`,
  );
  assert.equal(
    realpathSync(join(solo, "plugins/local")),
    join(other, "plugins/local"),
  );
  assert.equal(
    realpathSync(join(data, "plugins/local")),
    join(root, "plugins/local"),
  );
  assert.ok(
    call(other, "status", "--isolated").stdout.includes(
      `isolated source: ${other}`,
    ),
  );
  assert.ok(
    call(other, "cli", "plugin", "list", "--isolated").stdout.includes(
      `${other}/node_modules/.bin/pi-roam plugin ${solo}`,
    ),
  );
  assert.equal(call(other, "apply", "--isolated").status, 0);
  assert.equal(contents(join(solo, "applied")), other);
  assert(!existsSync(join(data, "applied")));
  assert.equal(call(other, "dev", "--switch", "--isolated").status, 1);
  assert.equal(call(other, "stop", "--isolated").status, 0);
  assert.equal((await separate)[0], 0);
  assert.equal(
    call(other, "restart", "--isolated", "--port", "9301").status,
    0,
  );
  assert.equal(contents(join(solo, "running")), `${other}:9301`);
  assert.equal(call(other, "reset", "--isolated", "--confirm").status, 0);
  assert(!existsSync(solo));
  assert.equal(call(root, "cli", "start", "--isolated").status, 0);
  assert.equal(
    contents(join(root, "artifacts/roam-isolated/running")),
    `${root}:0`,
  );
  assert.equal(call(root, "reset", "--isolated", "--confirm").status, 0);
  assert.equal(contents(join(data, "running")), `${root}:8800`);
  assert.equal(call(other, "stop").status, 0);
  assert.equal((await shared)[0], 0);
});

test("background occupancy blocks a new foreground, stopped sources can switch back", async (t) => {
  const { root, other, links, call, launch } = worktrees(t);
  assert.equal(call(root, "cli", "start").status, 0);
  assert.match(call(other, "dev").stderr, /--switch/);
  assert.equal(realpathSync(join(links, "local")), join(root, "plugins/local"));
  const child = launch(other, "--switch");
  await until(() => contents(join(root, ".roam/running")) === `${other}:8800`);
  assert.equal(call(root, "reset", "--confirm").status, 1);
  assert.equal(call(other, "stop").status, 0);
  assert.equal((await child)[0], 0);
  const next = launch(root);
  await until(() => contents(join(root, ".roam/running")) === `${root}:8800`);
  assert.equal(realpathSync(join(links, "local")), join(root, "plugins/local"));
  assert.equal(call(root, "stop").status, 0);
  assert.equal((await next)[0], 0);
});

test("foreground restart leaves validation and shutdown grace to the host", async (t) => {
  const { root, data, call, launch } = worktrees(t);
  const child = launch(root);
  const server = join(data, "running");
  await until(() => contents(server) === `${root}:8800`);
  assert.equal(call(root, "cli", "restart", "--wait", "invalid").status, 2);
  assert.equal(contents(server), `${root}:8800`);
  assert.equal(call(root, "cli", "restart", "--wait", "60").status, 0);
  assert.equal((await child)[0], 0);
  assert.equal(contents(join(data, "grace")), "60");
  assert(!existsSync(join(data, "stopped")));
  assert.equal(contents(server), `${root}:8800`);
  assert.equal(call(root, "stop").status, 0);
});

test("Agent mode requires both switches and isolates management and reset", (t) => {
  const { root, other, data } = worktrees(t);
  for (const cwd of [root, other]) {
    const agent = join(cwd, "artifacts/roam-agent");
    const personal =
      cwd === root
        ? join(root, "artifacts/roam-isolated")
        : join(other, ".roam");
    const env = {
      ...process.env,
      ROAM_DEV_BIN: join(root, "host"),
      ROAM_DEV_AGENT: "1",
    };
    /** @param {...string} args */
    const run = (...args) =>
      spawnSync(process.execPath, ["scripts/roam-dev.mjs", ...args], {
        cwd,
        encoding: "utf8",
        env,
      });
    assert.ok(run("plugin", "list").stdout.endsWith(`${data}\n`));
    env.ROAM_DEV_AGENT = "0";
    assert.ok(
      run("plugin", "list", "--isolated").stdout.endsWith(`${personal}\n`),
    );
    env.ROAM_DEV_AGENT = "1";
    for (const args of [
      ["dev", "--no-watch"],
      ["apply"],
      ["plugin", "list"],
      ["cli", "paths"],
      ["restart"],
      ["stop"],
    ]) {
      const result = run(...args, "--isolated");
      assert.equal(result.status, 0, result.stderr);
      assert.ok(result.stdout.endsWith(`${agent}\n`));
    }
    assert.equal(
      realpathSync(join(agent, "plugins/local")),
      join(cwd, "plugins/local"),
    );
    assert.equal(run("reset", "--isolated", "--confirm").status, 0);
    assert(!existsSync(agent));
    symlinkSync(personal, agent);
    assert.match(
      run("plugin", "list", "--isolated").stderr,
      /Refusing linked directory/,
    );
  }
});

test("locked Agent CLI accepts private test config but rejects world-writable config", (t) => {
  if (process.platform !== "linux") return t.skip("Linux user namespaces only");
  const { root, entry } = fixture(t);
  copyFileSync("scripts/roam-agent.mjs", join(root, "scripts/roam-agent.mjs"));
  symlinkSync(realpathSync("node_modules"), join(root, "node_modules"), "dir");
  const data = join(root, "artifacts/roam-agent");
  mkdirSync(data, { recursive: true, mode: 0o700 });
  const config = join(data, "pi.json");
  writeFileSync(config, "{}", { mode: 0o600 });
  const env = { ...process.env };
  env.ROAM_DEV_AGENT = "1";
  delete env.ROAM_DEV_BIN;
  const check = () =>
    spawnSync(
      process.execPath,
      [entry, "cli", "config", "check", "--isolated"],
      { cwd: root, env, encoding: "utf8", timeout: 10000 },
    );
  const ok = check();
  assert.equal(ok.status, 0, ok.stderr + ok.stdout);
  assert.ok(ok.stdout.includes(config));
  chmodSync(config, 0o666);
  const rejected = check();
  assert.equal(rejected.status, 1);
  assert.match(rejected.stdout + rejected.stderr, /may write it/);
});

test("Agent shutdown during status preflight releases only its own lock", async (t) => {
  const { root, entry } = fixture(t);
  const data = join(root, "artifacts/roam-agent");
  const lock = join(data, ".oh-my-roam-lock");
  const marker = join(data, ".oh-my-roam-server");
  const bin = join(root, "host");
  writeFileSync(
    bin,
    `#!/bin/sh
if [ "$1" = status ]; then
  if [ ! -f checking ]; then touch checking; sleep 0.5; fi
  echo 'not running'; exit 1
fi
echo started > started
`,
  );
  const env = { ...process.env, ROAM_DEV_AGENT: "1", ROAM_DEV_BIN: bin };
  const args = [entry, "dev", "--isolated"];
  const child = spawn(process.execPath, args, { env });
  const closed = once(child, "close");
  await until(() => existsSync(join(root, "checking")));
  assert(existsSync(lock));
  child.kill("SIGTERM");
  await closed;
  assert(!existsSync(lock));
  assert(!existsSync(marker));
  assert(!existsSync(join(root, "started")));
  const start = () =>
    spawnSync(process.execPath, args, { env, encoding: "utf8", timeout: 5000 });
  const fresh = start();
  assert.equal(fresh.status, 0, fresh.stderr);
  assert(existsSync(join(root, "started")));
  mkdirSync(lock);
  assert.equal(start().status, 1);
  assert(existsSync(lock));
});
