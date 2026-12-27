import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import {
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

/** @param {import("node:test").TestContext} t */
function fixture(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "roam-dev-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const dir of ["scripts", "plugins", "packages"])
    mkdirSync(join(root, dir));
  const entry = join(root, "scripts/roam-dev.mjs");
  copyFileSync("scripts/roam-dev.mjs", entry);
  const bin = join(root, "host");
  writeFileSync(bin, '#!/bin/sh\nprintf "%s\\n" "$@"\n', { mode: 0o755 });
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
if [ "$1" = server ]; then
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
  /** @param {()=>boolean} ready */
  async function until(ready) {
    for (let i = 0; i < 100; i++) {
      if (ready()) return;
      await wait(50);
    }
    assert.fail("watch timeout");
  }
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
