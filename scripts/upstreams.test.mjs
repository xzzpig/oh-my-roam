import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

/** @param {import("node:test").TestContext} t */
function fixture(t) {
  const tmp = mkdtempSync(join(tmpdir(), "roam-test-"));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const cwd = join(tmp, "local");
  const source = join(tmp, "source");
  mkdirSync(cwd);
  mkdirSync(source);
  for (const path of ["env", "scripts", "schemas"])
    cpSync(path, join(cwd, path), { recursive: true });
  mkdirSync(join(cwd, "subtrees"));
  const env = {
    ...process.env,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "Test",
    GIT_COMMITTER_NAME: "Test",
    GIT_AUTHOR_EMAIL: "test@example.invalid",
    GIT_COMMITTER_EMAIL: "test@example.invalid",
  };
  /** @param {...string} args */
  const git = (...args) =>
    execFileSync("git", args, {
      cwd,
      env,
      encoding: "utf8",
      stdio: "pipe",
    }).trim();
  git("init", "-b", "main");
  git("-C", source, "init", "-b", "main");
  /** @param {string} name */
  const record = (name) => ({
    name,
    source,
    remote: `upstream-${name}`,
    prefix: `packages/${name}`,
    ref: "main",
    upstreamCommit: "a".repeat(40),
    squash: true,
    lastSyncedAt: new Date().toISOString(),
    knownDebt: [],
    reapplyOnSync: [],
    doNotReintroduce: [],
  });
  /** @param {{name:string} & Record<string,unknown>} r */
  function save(r) {
    writeFileSync(join(cwd, "subtrees", `${r.name}.json`), JSON.stringify(r));
  }
  /** @param {...string} args */
  const run = (...args) =>
    spawnSync(process.execPath, args, { cwd, env, encoding: "utf8" });
  return { cwd, source, git, record, save, run };
}

test("workspace naming, manifest agreement and fork identities", (t) => {
  const { cwd, git, record, save, run } = fixture(t);
  symlinkSync(
    join(process.cwd(), "node_modules"),
    join(cwd, "node_modules"),
    "dir",
  );
  cpSync("package.json", join(cwd, "package.json"));
  const dir = join(cwd, "plugins/session-manager");
  const lib = join(cwd, "packages/ui");
  mkdirSync(dir, { recursive: true });
  mkdirSync(lib, { recursive: true });
  const pkg = { name: "@xzzpig/pi-roam-session-manager", version: "0.1.0" };
  const library = {
    name: "@xzzpig/pi-roam-lib-ui",
    version: "1.0.0-beta.1",
    private: true,
  };
  const manifest = {
    name: "xzzpig.session-manager",
    title: "Session Manager",
    description: "Test",
    version: pkg.version,
    default: "off",
  };
  /** @param {string} file @param {object} value */
  const json = (file, value) => writeFileSync(file, JSON.stringify(value));
  const packageFile = join(dir, "package.json");
  const manifestFile = join(dir, "plugin.json");
  const libFile = join(lib, "package.json");
  const maker = join(dir, "plugin.ts");
  json(packageFile, pkg);
  json(manifestFile, manifest);
  json(libFile, library);
  writeFileSync(join(dir, "server.ts"), "");
  const check = () => run("scripts/check-plugins.mjs");
  const pass = () => {
    const r = check();
    assert.equal(r.status, 0, r.stderr);
  };
  writeFileSync(
    maker,
    'export const sessionManagerPlugin = plugin("xzzpig.session-manager");',
  );
  pass();
  writeFileSync(
    maker,
    'export const sessionManagerPlugin = plugin("other.id");',
  );
  assert.match(check().stderr, /plugin.ts: expected/);
  rmSync(maker);
  json(packageFile, { ...pkg, name: "session-manager" });
  assert.match(check().stderr, /expected @xzzpig\/pi-roam-session-manager/);
  json(packageFile, { ...pkg, version: "01.0.0" });
  assert.match(check().stderr, /SemVer/);
  json(packageFile, pkg);
  json(libFile, { ...library, private: false });
  assert.match(check().stderr, /private/);
  json(libFile, library);
  json(manifestFile, { ...manifest, version: "0.1.1" });
  assert.match(check().stderr, /version must match/);
  json(manifestFile, { ...manifest, default: "on" });
  pass();
  for (const value of [undefined, true, "auto"]) {
    json(manifestFile, { ...manifest, default: value });
    assert.match(check().stderr, /expected default on or off/);
  }
  const upstreamPluginName = "acme.sessions";
  const upstream = { ...manifest, name: upstreamPluginName };
  json(manifestFile, upstream);
  assert.match(check().stderr, /expected xzzpig.session-manager/);
  git("add", "plugins");
  git("commit", "-m", "fixture upstream");
  const fork = {
    ...record("session-manager"),
    prefix: "plugins/session-manager",
    upstreamPath: "plugins/session-manager",
    upstreamCommit: git("rev-parse", "HEAD"),
  };
  save(fork);
  assert.notEqual(run("env/ensure-upstreams.mjs", "--check").status, 0);
  const identity = {
    upstreamPluginName,
    pluginName: manifest.name,
    strategy: "independent",
  };
  save({ ...fork, identity });
  assert.match(check().stderr, /expected xzzpig.session-manager/);
  json(manifestFile, manifest);
  pass();
  save({ ...fork, identity: { ...identity, strategy: "replacement" } });
  assert.match(check().stderr, /inconsistent replacement/);
  save({
    ...fork,
    identity: {
      ...identity,
      strategy: "replacement",
      pluginName: upstreamPluginName,
    },
  });
  json(manifestFile, upstream);
  pass();
  const audit = run("scripts/audit-forks.mjs");
  assert.equal(audit.status, 0, audit.stderr);
  save({
    ...fork,
    identity: { ...identity, upstreamPluginName: "fake.sessions" },
  });
  assert.match(
    run("scripts/audit-forks.mjs").stderr,
    /upstreamPluginName does not match/,
  );
});

test("empty, invalid, idempotent and conflicting upstream metadata", /** @param {import("node:test").TestContext} t */ (t) => {
  const { cwd, git, record, save, run } = fixture(t);
  const ensure = "env/ensure-upstreams.mjs";
  assert.match(run(ensure).stdout, /ROAM_UPSTREAM_NAMES=''/);
  const r = record("z");
  mkdirSync(join(cwd, r.prefix), { recursive: true });
  save({ ...r, upstreamPath: "../outside" });
  assert.notEqual(run(ensure).status, 0);
  save({ ...r, upstreamCommit: "not-a-sha" });
  assert.notEqual(run(ensure).status, 0);
  save(r);
  assert.equal(run(ensure, "--check").status, 0);
  assert.equal(git("remote"), "");
  const first = run(ensure);
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /ROAM_UPSTREAM_Z_REF='main'/);
  const config = () => readFileSync(join(cwd, ".git/config"), "utf8");
  const before = config();
  assert.deepEqual(run(ensure).stdout, first.stdout);
  assert.equal(config(), before);
  const a = record("a");
  mkdirSync(join(cwd, a.prefix));
  save(a);
  for (const conflict of [
    { ...r, ref: "next" },
    { ...r, source: "/other" },
  ]) {
    save(conflict);
    const result = run(ensure);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /refusing to overwrite/);
    assert.equal(config(), before);
  }
});

for (const nested of [false, true]) {
  test(`squash import, update and audit: ${nested ? "subdirectory" : "whole repository"}`, /** @param {import("node:test").TestContext} t */ (t) => {
    const { cwd, source, git, record, save, run } = fixture(t);
    const r = record("lib");
    const upstreamPath = nested ? "libs/lib" : undefined;
    const folder = join(source, upstreamPath ?? "");
    mkdirSync(folder, { recursive: true });
    if (nested) writeFileSync(join(source, "other"), "unrelated");
    git("add", ".");
    git("commit", "-m", "initial");
    git("remote", "add", r.remote, source);
    const audit = () => run("scripts/audit-forks.mjs");
    for (const version of ["first", "second"]) {
      writeFileSync(join(folder, "file"), version);
      git("-C", source, "add", ".");
      git("-C", source, "commit", "-m", version);
      git("fetch", r.remote, "main");
      const upstreamCommit = git("rev-parse", "FETCH_HEAD^{commit}");
      const target = upstreamPath
        ? git("subtree", "split", "--prefix", upstreamPath, upstreamCommit)
        : upstreamCommit;
      git(
        "subtree",
        version === "first" ? "add" : "merge",
        "--prefix",
        r.prefix,
        "--squash",
        target,
      );
      r.upstreamCommit = upstreamCommit;
      save({ ...r, upstreamPath });
      git("add", "subtrees");
      git("commit", "-m", "record source");
      assert.equal(readFileSync(join(cwd, r.prefix, "file"), "utf8"), version);
      const result = audit();
      assert.equal(result.status, 0, result.stderr);
    }
    const file = join(cwd, r.prefix, "file");
    writeFileSync(file, "local");
    const changed = audit();
    assert.notEqual(changed.status, 0);
    assert.match(changed.stderr, /undeclared change/);
    const state = `100644:${git("hash-object", file)}`;
    save({
      ...r,
      upstreamPath,
      knownDebt: [{ path: "file", state, reason: "local adaptation" }],
    });
    assert.equal(audit().status, 0);
    writeFileSync(file, "different");
    assert.notEqual(audit().status, 0);
    rmSync(file);
    assert.match(audit().stderr, /deleted/);
    writeFileSync(file, "second");
    assert.match(audit().stderr, /stale knownDebt/);
    save({ ...r, upstreamPath });
    writeFileSync(join(cwd, r.prefix, "addition"), "new");
    assert.match(audit().stderr, /undeclared change.*addition/);
  });
}
