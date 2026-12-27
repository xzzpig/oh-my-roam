import assert from "node:assert/strict";
import { test } from "node:test";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { candidate, checkFiles, checkRegistry, gate } from "./release.mjs";
import { decide, execute } from "./release-publish.mjs";

/** @param {import('node:test').TestContext} t */
function temp(t) {
  const dir = mkdtempSync(join(tmpdir(), "roam-release-"));
  t.after(() => rmSync(dir, { force: true, recursive: true }));
  return dir;
}
const slug = "sample",
  name = "@xzzpig/pi-roam-sample",
  version = "0.1.0";
const item = {
  slug,
  name,
  version,
  integrity: "sha512-sample",
  filename: "sample.tgz",
};
const published = {
  name,
  versions: {
    [version]: { name, version, dist: { integrity: item.integrity } },
  },
};
test("only an explicitly named public Roam plugin with matching metadata is eligible", (t) => {
  const dir = temp(t);
  const file = join(dir, "package.json");
  const pkg = {
    ...JSON.parse(readFileSync("plugins/axonhub/package.json", "utf8")),
    name,
    version,
  };
  pkg.repository.directory = "plugins/sample";
  const manifest = join(dir, "plugin.json");
  writeFileSync(manifest, JSON.stringify({ version, default: "off" }));
  writeFileSync(join(dir, "CHANGELOG.md"), "## [0.1.0]\n");
  writeFileSync(file, JSON.stringify(pkg));
  assert.equal(candidate(slug, version, dir).name, name);
  writeFileSync(manifest, JSON.stringify({ version, default: "on" }));
  assert.equal(candidate(slug, version, dir).name, name);
  for (const value of [undefined, true, "auto"]) {
    writeFileSync(manifest, JSON.stringify({ version, default: value }));
    assert.throws(
      () => candidate(slug, version, dir),
      /expected default on or off/,
    );
  }
  writeFileSync(manifest, JSON.stringify({ version, default: "off" }));
  assert.throws(() => candidate("../packages/demo", version, dir));
  assert.throws(() => candidate(slug, "0.2.0", dir));
  for (const bad of [
    { private: true },
    { name: "oh-my-roam" },
    { name: "@xzzpig/pi-roam-lib-sample" },
    { peerDependencies: {} },
    { dependencies: { react: "^19" } },
    { dependencies: { other: "workspace:*" } },
    { license: "UNLICENSED" },
  ]) {
    writeFileSync(file, JSON.stringify({ ...pkg, ...bad }));
    assert.throws(() => candidate(slug, version, dir));
  }
  writeFileSync(file, JSON.stringify(pkg));
  writeFileSync(manifest, JSON.stringify({ version: "0.2.0", default: "off" }));
  assert.throws(() => candidate(slug, version, dir));
});
test("tarball rejects credentials, development files, missing runtime sources and missing license", () => {
  const files = [
    "README.md",
    "plugin.json",
    "package.json",
    "CHANGELOG.md",
    "worker.ts",
    "Apache-2.0.txt",
  ];
  checkFiles(files, ["worker.ts"]);
  for (const extra of [
    ".env",
    ".npmrc",
    "test/data.json",
    "../secret",
    "credentials.json",
    "node_modules/pkg/index.js",
    ".roam/state",
    "AGENTS.md",
  ])
    assert.throws(() => checkFiles([...files, extra], []));
  assert.throws(() => checkFiles(files, ["web.tsx"]));
  assert.throws(() => checkFiles(files.slice(0, -1), []));
});
test("archived changes pass, active change blocks even before its first task", (t) => {
  const dir = temp(t);
  mkdirSync(join(dir, "archive", "old"), { recursive: true });
  gate(dir);
  mkdirSync(join(dir, "new"));
  assert.throws(() => gate(dir), /Active OpenSpec changes: new/);
});
test("registry gate fails closed on errors, missing dependencies and rollback", async () => {
  const entry = { ...item, dependencies: {} };
  await checkRegistry(entry, async () => null);
  await assert.rejects(
    checkRegistry(entry, async () => {
      throw Error("HTTP 503");
    }),
    /503/,
  );
  await assert.rejects(
    checkRegistry(
      { ...entry, dependencies: { missing: "^1" } },
      async () => null,
    ),
    /dependency/,
  );
  await assert.rejects(
    checkRegistry({ ...entry, version: "0.0.9" }, async () => published),
    /rollback/,
  );
});
function fixture() {
  const calls = { published: 0, tagged: 0 };
  return {
    calls,
    registry: async () => (calls.published ? published : null),
    readTag: () => (calls.tagged ? item.integrity : null),
    publish: () => {
      calls.published++;
    },
    tag: () => {
      calls.tagged++;
    },
  };
}
test("normal release, retry after missing tag, idempotent replay", async (t) => {
  gate(temp(t));
  const io = fixture();
  await execute([item], "publish", io);
  assert.deepEqual(io.calls, { published: 1, tagged: 0 });
  await execute([item], "publish", io);
  await execute([item], "tag", io);
  await execute([item], "publish", io);
  await execute([item], "tag", io);
  assert.deepEqual(io.calls, { published: 1, tagged: 1 });
});
test("failed or unconfirmed upload cannot cause tagging", async () => {
  const io = fixture();
  await assert.rejects(
    execute([item], "publish", {
      ...io,
      publish: () => {
        throw Error("refused");
      },
    }),
    /refused/,
  );
  await assert.rejects(
    execute([item], "publish", { ...io, publish: () => {} }),
    /not confirmed/,
  );
  await assert.rejects(execute([item], "tag", io), /Missing npm/);
  assert.equal(io.calls.tagged, 0);
});
test("preflight rejects conflicting versions and tags before writing any package", async () => {
  const io = fixture();
  assert.throws(() => decide(item, null, "existing"), /Tag without/);
  assert.throws(() => decide(item, published, "other"), /Tag conflict/);
  const first = { ...item, name: "@xzzpig/pi-roam-first", slug: "first" };
  await assert.rejects(
    execute([first, { ...item, integrity: "bad" }], "publish", {
      ...io,
      registry: async (key) => (key === item.name ? published : null),
    }),
    /version conflict/,
  );
  assert.deepEqual(io.calls, { published: 0, tagged: 0 });
});
test("a missing later publication prevents all tag writes", async () => {
  const io = fixture();
  const missing = { ...item, slug: "other", name: "@xzzpig/pi-roam-other" };
  await assert.rejects(
    execute([item, missing], "tag", {
      ...io,
      registry: async (name) => (name === item.name ? published : null),
    }),
    /Missing npm release/,
  );
  assert.deepEqual(io.calls, { published: 0, tagged: 0 });
});
test("retry checks current stable versions for the whole batch before uploading", async () => {
  const io = fixture();
  const first = { ...item, name: "first", slug: "first" };
  const newer = {
    name,
    versions: {
      "0.10.0": { ...published.versions[version], version: "0.10.0" },
    },
  };
  await assert.rejects(
    execute([first, { ...item, version: "0.9.0" }], "publish", {
      ...io,
      registry: async (key) => (key === name ? newer : null),
    }),
    /rollback/,
  );
  assert.deepEqual(io.calls, { published: 0, tagged: 0 });
  const both = { name, versions: { ...newer.versions, ...published.versions } };
  assert.equal(decide(item, both, null), "tag");
  assert.equal(decide(item, both, item.integrity), "skip");
  assert.equal(decide({ ...item, version: "0.10.1" }, newer, null), "publish");
  assert.equal(
    decide(
      item,
      { name, versions: { "1.0.0-beta.1": published.versions[version] } },
      null,
    ),
    "publish",
  );
});
