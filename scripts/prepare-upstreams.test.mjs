import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { prepareUpstreams } from "./prepare-upstreams.mjs";

/** @param {string} cwd @param {...string} args */
function git(cwd, ...args) {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}
const source = "https://github.com/example/sample.git";
test("prepare only absent immutable commits, without remote or checkout changes", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "ask-git-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const repo = join(dir, "repo"),
    upstream = join(dir, "source");
  for (const cwd of [repo, upstream]) {
    git(dir, "init", "-q", cwd);
    writeFileSync(join(cwd, "data"), cwd);
    git(cwd, "add", "data");
    git(
      cwd,
      "-c",
      "user.name=test",
      "-c",
      "user.email=test@example.org",
      "commit",
      "-qm",
      "fixture",
    );
  }
  const current = { source, upstreamCommit: git(repo, "rev-parse", "HEAD") };
  const missing = {
    source,
    upstreamCommit: git(upstream, "rev-parse", "HEAD"),
  };
  const unexpected = () => assert.fail("unexpected fetch");
  prepareUpstreams([], repo, unexpected);
  prepareUpstreams([current], repo, unexpected);
  for (const url of [
    upstream,
    "https://github.com.evil.invalid/a/b",
    "https://user@github.com/a/b",
  ])
    assert.throws(
      () => prepareUpstreams([{ ...missing, source: url }], repo, unexpected),
      /GitHub/,
    );
  assert.throws(
    () =>
      prepareUpstreams([missing], repo, () => {
        throw Error("offline");
      }),
    /offline/,
  );
  assert.throws(() => prepareUpstreams([missing], repo, () => {}), /cat-file/);
  prepareUpstreams([current, missing], repo, (cwd, args) => {
    assert.deepEqual(args, [
      "-c",
      "protocol.file.allow=never",
      "fetch",
      "--no-tags",
      "--no-write-fetch-head",
      source,
      missing.upstreamCommit,
    ]);
    git(
      cwd,
      "fetch",
      "--no-tags",
      "--no-write-fetch-head",
      upstream,
      missing.upstreamCommit,
    );
  });
  prepareUpstreams([current, missing], repo, unexpected);
  assert.equal(git(repo, "remote"), "");
  assert.equal(git(repo, "status", "--porcelain"), "");
  assert.equal(git(repo, "rev-parse", "HEAD"), current.upstreamCommit);
});

import { verifyRelease } from "./release.mjs";
test("release prepares before verification and stops on failure", () => {
  const calls = /** @type {string[]} */ ([]);
  const verify = () => calls.push("verify");
  verifyRelease(() => calls.push("prepare"), verify);
  assert.throws(
    () =>
      verifyRelease(() => {
        throw new Error("missing");
      }, verify),
    /missing/,
  );
  assert.deepEqual(calls, ["prepare", "verify"]);
});
