// The two privileged jobs run only this module, without installing workspace code.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

/** @typedef {{slug:string,name:string,version:string,filename:string,integrity:string}} Entry */
/** @typedef {{name:string, versions: Record<string,{name:string, version:string, dist:{integrity:string}} >}} Metadata */
/** @param {string} name @returns {Promise<Metadata|null>} */
export async function registry(name) {
  const r = await fetch(
    `https://registry.npmjs.org/${encodeURIComponent(name).replace("%40", "@")}`,
    { redirect: "error", signal: AbortSignal.timeout(30000) },
  );
  if (r.status === 404) return null;
  assert(r.ok, `Registry HTTP ${r.status}: ${name}`);
  const meta = await r.json();
  assert(meta.name === name && meta.versions, `Bad registry response: ${name}`);
  return meta;
}
// Both gates accept only stable x.y.z candidates. Privileged jobs install no dependencies.
/** @param {{name:string,version:string}} item @param {Metadata|null} meta */
export function checkVersion(item, meta) {
  if (!meta) return "pending";
  const existing = meta.versions[item.version];
  if (existing) {
    assert(
      existing.name === item.name && existing.version === item.version,
      `Bad registry response: ${item.name}`,
    );
    return "published";
  }
  const [major, minor, patch] = item.version.split(".").map(Number);
  for (const key of Object.keys(meta.versions)) {
    if (!/^\d+\.\d+\.\d+(?:\+[\w.-]+)?$/.test(key)) continue;
    const [x, y, z] = key.split("+")[0].split(".").map(Number);
    assert(
      major > x || (major === x && (minor > y || (minor === y && patch > z))),
      `Refusing version rollback: ${item.name}`,
    );
  }
  return "pending";
}
/** @param {Entry} item */
function tagName(item) {
  return `pi-roam-${item.slug}@${item.version}`;
}
/** @param {...string} args */
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
/** @param {Entry} item */
function readTag(item) {
  const tag = tagName(item);
  const ref = "refs/tags/" + tag;
  if (!git("tag", "--list", tag)) return null;
  git("merge-base", "--is-ancestor", ref, "HEAD");
  const pkg = JSON.parse(
    git("show", `${ref}:plugins/${item.slug}/package.json`),
  );
  assert(
    pkg.name === item.name && pkg.version === item.version,
    `Tag source conflict: ${tag}`,
  );
  return git("for-each-ref", "--format=%(contents:subject)", ref);
}
/** @param {Entry} item */
function archive(item) {
  const file = resolve("artifacts/release", item.filename);
  assert.equal(
    "sha512-" +
      createHash("sha512").update(readFileSync(file)).digest("base64"),
    item.integrity,
    "Artifact digest mismatch",
  );
  return file;
}
/** @param {Entry} item @param {boolean} provenance */
function publish(item, provenance) {
  execFileSync(
    "npm",
    [
      "publish",
      archive(item),
      "--ignore-scripts",
      "--access=public",
      "--registry=https://registry.npmjs.org",
      ...(provenance ? ["--provenance"] : []),
    ],
    { stdio: "inherit" },
  );
}
/** @param {Entry} item */
function tag(item) {
  const name = tagName(item);
  git(
    "-c",
    "user.name=github-actions[bot]",
    "-c",
    "user.email=41898282+github-actions[bot]@users.noreply.github.com",
    "tag",
    "-a",
    name,
    "-m",
    item.integrity,
    "HEAD",
  );
  git("push", "origin", `refs/tags/${name}`);
}
/** @param {Entry[]} items @param {'publish'|'tag'|'local'} mode
 * @param {{registry:typeof registry,readTag:typeof readTag,publish:typeof publish,tag:typeof tag}} io
 * @param {string[]} accepted */
export async function execute(items, mode, io, accepted = []) {
  const uploads = [];
  const planned = await Promise.all(
    items.map(async (item) => {
      if (mode === "tag") {
        if (!accepted.includes(item.integrity)) return { item, action: "skip" };
        const tagged = io.readTag(item);
        assert(
          tagged === null || tagged === item.integrity,
          `Tag conflict: ${item.name}`,
        );
        return { item, action: tagged === null ? "tag" : "skip" };
      }
      if (checkVersion(item, await io.registry(item.name)) === "published")
        return { item, action: "skip" };
      assert(
        io.readTag(item) === null,
        `Tag without publication: ${item.name}`,
      );
      return { item, action: "publish" };
    }),
  );
  for (const { item, action } of planned) {
    console.log(tagName(item), action);
    if ((mode === "publish" || mode === "local") && action === "publish") {
      io.publish(item, mode === "publish");
      const id = `${item.name}@${item.version}`;
      const meta = await io.registry(item.name).catch(() => undefined);
      if (meta?.versions[item.version]) {
        const visible = meta.versions[item.version];
        assert(
          visible.name === item.name &&
            visible.version === item.version &&
            visible.dist.integrity === item.integrity,
          `npm version conflict: ${id}`,
        );
        console.log(`${id}: npm integrity confirmed`);
      } else {
        console.warn(
          `warning: ${id}: npm publish succeeded; registry confirmation pending (${meta === undefined ? "lookup failed" : "version not visible yet"})`,
        );
      }
      uploads.push(item.integrity);
    }
    if (mode === "tag" && action === "tag") io.tag(item);
  }
  return uploads;
}
/** @param {Entry[]} items */
export async function publishLocal(items) {
  for (const item of items) archive(item);
  await execute(items, "local", { registry, readTag, publish, tag });
}
if (import.meta.main) {
  const mode = process.argv[2];
  const env = process.env;
  assert(mode === "publish" || mode === "tag");
  assert(
    env.GITHUB_ACTIONS === "true" &&
      env.GITHUB_REPOSITORY === "xzzpig/oh-my-roam" &&
      env.GITHUB_REF === "refs/heads/main" &&
      env.GITHUB_SHA === git("rev-parse", "HEAD") &&
      env.NPM_AUTO_PUBLISH === "true" &&
      ["workflow_dispatch", "push"].includes(env.GITHUB_EVENT_NAME ?? ""),
  );
  const versions = JSON.parse(readFileSync("versions.json", "utf8"));
  /** @type {Entry[]} */ const items = JSON.parse(
    readFileSync("artifacts/release/plan.json", "utf8"),
  );
  const slugs = new Set(items.map((x) => x.slug));
  assert.deepEqual(
    items.map((x) => x.slug),
    Object.keys(versions).filter((slug) => slugs.has(slug)),
  );
  for (const item of items) {
    assert.match(item.slug, /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/);
    assert.equal(item.version, versions[item.slug]);
    assert.match(item.version, /^\d+\.\d+\.\d+$/);
    assert.equal(item.name, `@xzzpig/pi-roam-${item.slug}`);
    assert.equal(
      item.filename,
      `xzzpig-pi-roam-${item.slug}-${item.version}.tgz`,
    );
    archive(item);
  }
  const accepted =
    mode === "tag" ? JSON.parse(env.ACCEPTED_UPLOADS ?? "[]") : [];
  assert(Array.isArray(accepted));
  const uploads = await execute(
    items,
    mode,
    { registry, readTag, publish, tag },
    accepted,
  );
  if (mode === "publish" && env.GITHUB_OUTPUT)
    appendFileSync(env.GITHUB_OUTPUT, `uploads=${JSON.stringify(uploads)}\n`);
}
