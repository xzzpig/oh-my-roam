import { execFileSync } from "node:child_process";
import { symlinkSync } from "node:fs";
import { prepareFiles, runtimeArtifacts } from "./release.mjs";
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
import {
  candidate,
  checkFiles,
  checkRegistry,
  gate,
  selectPlugins,
} from "./release.mjs";
import { checkVersion, execute } from "./release-publish.mjs";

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
    "contract.web.ts",
    "answer-foot-contract.web.ts",
    "Apache-2.0.txt",
  ];
  checkFiles(files, ["worker.ts"]);
  for (const extra of [
    ".env",
    ".npmrc",
    "test/data.json",
    "test/contract.web.ts",
    "contract.test.ts",
    "other.web.ts",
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
  assert.equal(await checkRegistry(entry, async () => null), "pending");
  assert.equal(await checkRegistry(entry, async () => published), "published");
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
test("only the successful upload can create a tag, including tag retries", async (t) => {
  gate(temp(t));
  const io = fixture();
  const uploads = await execute([item], "publish", io);
  assert.deepEqual(io.calls, { published: 1, tagged: 0 });
  await execute([item], "publish", io);
  await execute([item], "tag", io, uploads);
  await execute([item], "tag", io, uploads);
  await execute([item], "publish", io);
  await execute([item], "tag", io);
  assert.deepEqual(io.calls, { published: 1, tagged: 1 });
});
test("failed upload cannot cause tagging", async () => {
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
  await execute([item], "tag", io);
  assert.equal(io.calls.tagged, 0);
});
test("published versions skip dependencies, historical digests and tags even on retry", async () => {
  const existing = {
    ...item,
    integrity: "different",
    dependencies: { missing: "^1" },
  };
  assert.equal(
    await checkRegistry(existing, async (key) => {
      assert.equal(key, name);
      return published;
    }),
    "published",
  );
  for (const mode of /** @type {const} */ (["local", "publish", "tag"])) {
    const io = fixture();
    assert.deepEqual(
      await execute([existing], mode, {
        ...io,
        registry: async () => {
          assert.notEqual(mode, "tag");
          return published;
        },
        readTag: () => assert.fail("historical tag read"),
      }),
      [],
    );
    assert.deepEqual(io.calls, { published: 0, tagged: 0 });
  }
});
test("unpublished version with an existing tag blocks all uploads", async () => {
  const io = fixture();
  await assert.rejects(
    execute([{ ...item, slug: "first", name: "first" }, item], "publish", {
      ...io,
      readTag: (entry) => (entry === item ? "existing" : null),
    }),
    /Tag without/,
  );
  assert.equal(io.calls.published, 0);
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
  assert.equal(checkVersion(item, both), "published");
  assert.equal(checkVersion({ ...item, version: "0.10.1" }, newer), "pending");
  assert.equal(
    checkVersion(item, {
      name,
      versions: { "1.0.0-beta.1": published.versions[version] },
    }),
    "pending",
  );
});

test("only accepts one exact release slug, never falls back to all on bad arguments", () => {
  const slugs = ["sample", "other"];
  assert.deepEqual(selectPlugins([], slugs), slugs);
  assert.deepEqual(selectPlugins(["--only", "other"], slugs), ["other"]);
  for (const args of [
    ["--only"],
    ["--only", ""],
    ["--only", "missing"],
    ["--only", "../sample"],
    ["--only", "sample", "--only", "other"],
    ["--dry-run"],
    ["--force"],
    ["sample"],
  ])
    assert.throws(() => selectPlugins(args, slugs));
});

test("local publish skips OIDC and tags, confirms integrity and is idempotent", async () => {
  const io = fixture();
  await execute([item], "local", {
    ...io,
    publish: (candidate, provenance) => {
      assert.equal(candidate, item);
      assert.equal(provenance, false);
      io.publish();
    },
  });
  await execute([item], "local", io);
  assert.deepEqual(io.calls, { published: 1, tagged: 0 });
  const ci = fixture();
  await execute([item], "publish", {
    ...ci,
    publish: (_, provenance) => {
      assert.equal(provenance, true);
      ci.publish();
    },
  });
});

test("local batch skips already published packages and uploads only pending ones", async () => {
  const io = fixture();
  const next = {
    ...item,
    name: "next",
    slug: "next",
    integrity: "sha512-next",
  };
  const uploads = await execute(
    [{ ...item, integrity: "different" }, next],
    "local",
    {
      ...io,
      registry: async (key) =>
        key === name
          ? published
          : io.calls.published
            ? {
                name: key,
                versions: {
                  [version]: {
                    name: key,
                    version,
                    dist: { integrity: next.integrity },
                  },
                },
              }
            : null,
    },
  );
  assert.deepEqual(uploads, [next.integrity]);
  assert.deepEqual(io.calls, { published: 1, tagged: 0 });
});

test("accepted uploads warn once without polling and continue the batch", async (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  const second = {
    ...item,
    name: "second",
    slug: "second",
    integrity: "sha512-second",
  };
  for (const mode of /** @type {const} */ (["local", "publish"])) {
    const io = fixture();
    let reads = 0;
    const uploads = await execute([item, second], mode, {
      ...io,
      registry: async (name) => {
        reads++;
        if (io.calls.published && name === second.name) throw Error("offline");
        return null;
      },
    });
    assert.equal(reads, 4);
    assert.deepEqual(io.calls, { published: 2, tagged: 0 });
    assert.deepEqual(uploads, [item.integrity, second.integrity]);
    await execute(
      [item, second],
      "tag",
      { ...io, registry: async () => null },
      uploads,
    );
    assert.equal(io.calls.tagged, 2);
  }
  assert.equal(warn.mock.callCount(), 4);
  for (const call of warn.mock.calls)
    assert.match(String(call.arguments[0]), /registry confirmation pending/);
});
test("only accepted artifacts bypass delayed registry reads, not conflicting tags", async () => {
  const io = fixture();
  await execute([item], "tag", io, ["other"]);
  await assert.rejects(
    execute([item], "tag", { ...io, readTag: () => "different" }, [
      item.integrity,
    ]),
    /Tag conflict/,
  );
  await assert.rejects(
    execute([item], "local", {
      ...io,
      registry: async () => {
        throw Error("offline");
      },
    }),
    /offline/,
  );
  assert.deepEqual(io.calls, { published: 0, tagged: 0 });
});
test("visible digest conflict after upload stops the batch", async () => {
  const io = fixture();
  await assert.rejects(
    execute(
      [
        { ...item, integrity: "different" },
        { ...item, name: "second" },
      ],
      "publish",
      io,
    ),
    /version conflict/,
  );
  assert.deepEqual(io.calls, { published: 1, tagged: 0 });
});

test("artifact declarations are exact relative runtime paths and require a build", () => {
  const file = "generated/core.cjs";
  assert.deepEqual(runtimeArtifacts(undefined, undefined), []);
  assert.deepEqual(
    runtimeArtifacts([file, "dist/sub/module.js", "esm.mjs"], "build"),
    [file, "dist/sub/module.js", "esm.mjs"],
  );
  for (const bad of [
    null,
    [],
    file,
    [file, file],
    [1],
    ...[
      "/abs.js",
      "../outside.js",
      "a/../b.js",
      "./a.js",
      "a//b.js",
      "a\\b.js",
      "*.js",
      "foo/.hidden/x.js",
      "node_modules/a.js",
      "test/x.js",
      "foo/state/log.js",
      "generated/key.json",
      "foo.ts",
    ].map((x) => [x]),
  ])
    assert.throws(() => runtimeArtifacts(bad, "build"));
  assert.throws(() => runtimeArtifacts([file], undefined), /scripts.build/);
});
test("declared builds freeze tracked sources before build; undeclared builds do not run", (t) => {
  const dir = temp(t),
    file = "generated/core.cjs";
  const files = [
    "package.json",
    "plugin.json",
    "LICENSE",
    "README.md",
    "CHANGELOG.md",
    "worker.ts",
  ];
  for (const f of files) writeFileSync(join(dir, f), "");
  const script = (code = "") =>
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify({
        name: "fixture",
        version,
        scripts: { build: `node -e "${code}"` },
      }),
    );
  script("process.exit(1)");
  assert.equal(prepareFiles(dir, []).baseline, undefined);
  /** @param {string[]} args */
  const git = (...args) => execFileSync("git", args, { cwd: dir });
  git("init", "-q");
  git("add", "--", ...files);
  assert.throws(() => prepareFiles(dir, [file]));
  writeFileSync(join(dir, "stale.js"), "");
  script(
    `const fs=require('node:fs');fs.mkdirSync('generated',{recursive:true});fs.writeFileSync('${file}','');fs.writeFileSync('debug.js','')`,
  );
  const inputs = prepareFiles(dir, [file]);
  /** @param {string[]} extra */
  const check = (...extra) =>
    checkFiles([...files, ...extra], inputs.sources, inputs);
  check(file);
  assert.throws(() => check(), /Missing packed file/);
  for (const extra of ["debug.js", "stale.js", "generated/other.cjs"])
    assert.throws(() => check(file, extra), /Unexpected/);
  assert.throws(
    () => checkFiles([...files, file], ["worker.ts"]),
    /Unexpected/,
  );
  assert.throws(
    () => checkFiles([...files.slice(0, -1), file], inputs.sources, inputs),
    /worker.ts/,
  );
  script("process.exit(0)");
  rmSync(join(dir, file));
  assert.throws(() => prepareFiles(dir, [file]), /ENOENT/);
  symlinkSync("../worker.ts", join(dir, file));
  assert.throws(() => prepareFiles(dir, [file]), /Symlink/);
  symlinkSync("generated", join(dir, "alias"));
  assert.throws(() => prepareFiles(dir, ["alias/core.cjs"]), /Symlink/);
  mkdirSync(join(dir, "dir.js"));
  assert.throws(() => prepareFiles(dir, ["dir.js"]), /Invalid/);
});
