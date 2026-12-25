import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("workspace routing, plugin discovery and reset stay local", (t) => {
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
  const link = join(data, "plugins/oh-my-roam");
  assert.equal(
    run("dev", "--no-watch").stdout,
    `server\n--port\n0\n--dir\n${data}\n`,
  );
  assert(!existsSync(link));
  assert.match(run("plugin", "check", ".").stdout, /skipping/);
  for (const option of ["--pi", "--dir=/other"])
    assert.equal(run("cli", "stop", option).status, 1);
  const source = join(root, "plugins/local");
  mkdirSync(source);
  assert.equal(run("plugin", "check", ".").stdout, "plugin\ncheck\n.\n");
  assert.equal(run("apply").status, 0);
  assert.equal(realpathSync(link), root);
  assert.equal(run("reset").status, 1);
  assert(existsSync(data));
  assert.equal(run("reset", "--confirm").status, 0);
  assert(!existsSync(data));
  assert(existsSync(source));
  mkdirSync(link, { recursive: true });
  assert.match(run("apply").stderr, /Refusing to replace/);
});
