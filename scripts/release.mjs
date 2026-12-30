import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { prepareUpstreams } from "./prepare-upstreams.mjs";
import semver from "semver";
import { checkVersion, publishLocal, registry } from "./release-publish.mjs";

/** @param {string} file */
const json = (file) => JSON.parse(readFileSync(file, "utf8"));
const host = "@earendil-works/pi-roam";
const output = resolve("artifacts/release");
/** @param {string} slug @param {string} version @param {string} dir */
export function candidate(slug, version, dir) {
  assert.match(slug, /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/);
  assert(
    semver.valid(version) === version && !semver.prerelease(version),
    `Expected stable version: ${slug}`,
  );
  const pkg = json(join(dir, "package.json"));
  const manifest = json(join(dir, "plugin.json"));
  const name = `@xzzpig/pi-roam-${slug}`;
  assert.equal(pkg.name, name);
  assert(
    !pkg.private &&
      pkg.type === "module" &&
      pkg.publishConfig?.access === "public",
    `${name}: not public ESM`,
  );
  assert.deepEqual(pkg.publishConfig, { access: "public" });
  assert.equal(pkg.version, version);
  assert.equal(manifest.version, version);
  assert(
    manifest.default === "on" || manifest.default === "off",
    `${name}: expected default on or off`,
  );
  assert.deepEqual(pkg.repository, {
    type: "git",
    url: "git+https://github.com/xzzpig/oh-my-roam.git",
    directory: `plugins/${slug}`,
  });
  assert(pkg.license && pkg.license !== "UNLICENSED");
  assert(
    semver.satisfies(
      json("package.json").devDependencies[host],
      pkg.peerDependencies?.[host],
    ) &&
      pkg.devDependencies?.[host] ===
        json("package.json").devDependencies[host],
    `${slug}: Roam peer/dev`,
  );
  assert(
    readFileSync(join(dir, "CHANGELOG.md"), "utf8")
      .split(/\r?\n/)
      .includes(`## [${version}]`),
    `${slug}: missing changelog`,
  );
  assert(!pkg.bundleDependencies && !pkg.bundledDependencies);
  const workspaces = new Set(
    readdirSync("packages", { withFileTypes: true })
      .filter(
        (d) =>
          d.isDirectory() &&
          !d.name.startsWith(".") &&
          d.name !== "node_modules",
      )
      .map((d) => json(join("packages", d.name, "package.json")).name),
  );
  const dependencies = { ...pkg.dependencies, ...pkg.optionalDependencies };
  for (const [key, range] of Object.entries(dependencies)) {
    assert(
      !workspaces.has(key) &&
        !/^(react(-dom)?|@earendil-works\/(pi-.*|elanor.*|chord.*))$/.test(
          key,
        ) &&
        semver.validRange(range),
      `Invalid runtime dependency: ${key}`,
    );
  }
  assert(Array.isArray(pkg.files) && pkg.files.length > 0);
  return { slug, name, version, dependencies };
}

/** @param {string[]} files @param {string[]} required */
export function checkFiles(files, required) {
  for (const file of files)
    assert(
      /^(?:tsconfig\.json|package\.json|plugin\.json|README\.md|CHANGELOG\.md|LICENSE(?:\.\w+)?|NOTICE(?:\.txt)?|Apache-2\.0\.txt|(?:[a-zA-Z][\w-]*-)?contract\.web\.ts|[a-zA-Z][\w-]*(?:\.module\.css|\.tsx?|\.m?js))$/.test(
        file,
      ),
      `Unexpected packed file: ${file}`,
    );
  for (const file of [
    "package.json",
    "plugin.json",
    "README.md",
    "CHANGELOG.md",
    ...required,
  ])
    assert(files.includes(file), `Missing packed file: ${file}`);
  assert(
    files.some((f) => /^(?:LICENSE\b|Apache-2\.0\.txt$)/.test(f)),
    "License missing",
  );
}
/** @param {string} [base] */
export function gate(base = "openspec/changes") {
  const active = readdirSync(base, { withFileTypes: true })
    .filter((e) => e.name !== "archive" && !e.isFile())
    .map((e) => e.name);
  assert.equal(
    active.length,
    0,
    `Active OpenSpec changes: ${active.join(", ")}`,
  );
}
/** @param {ReturnType<typeof candidate>} item */
async function pack(item) {
  const dir = resolve("plugins", item.slug);
  const [result] = JSON.parse(
    execFileSync(
      "npm",
      ["pack", "--json", "--ignore-scripts", "--pack-destination", output],
      { cwd: dir, encoding: "utf8" },
    ),
  );
  const path = join(output, result.filename);
  const entries = execFileSync("tar", ["-tzf", path], { encoding: "utf8" })
    .trimEnd()
    .split("\n");
  const sources = readdirSync(dir).filter((f) => /\.(tsx?|m?js|css)$/.test(f));
  checkFiles(
    entries.map((f) => {
      assert(f.startsWith("package/"));
      return f.slice(8);
    }),
    sources,
  );
  const temp = mkdtempSync(join(tmpdir(), "roam-pack-"));
  try {
    execFileSync("tar", ["-xzf", path, "-C", temp]);
    const unpacked = join(temp, "package");
    assert.deepEqual(candidate(item.slug, item.version, unpacked), item);
    execFileSync(
      resolve("node_modules/.bin/pi-roam"),
      ["plugin", "check", unpacked],
      { stdio: "inherit" },
    );
    if (sources.some((f) => /^worker\./.test(f))) {
      const { workerScripts } = await import(
        "@earendil-works/pi-roam/v1/testing"
      );
      const { BACKGROUND_CONTEXT } = await import("@earendil-works/pi-roam/v1");
      const [worker] = await workerScripts(temp, BACKGROUND_CONTEXT);
      assert.equal(
        worker?.built.kind,
        "script",
        `${item.name}: worker discovery/build failed`,
      );
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
  const integrity =
    "sha512-" +
    createHash("sha512").update(readFileSync(path)).digest("base64");
  assert.equal(result.integrity, integrity);
  return { ...item, filename: result.filename, integrity };
}
/** @param {ReturnType<typeof candidate>} item @param {(name:string)=>Promise<import("./release-publish.mjs").Metadata|null>} lookup */
export async function checkRegistry(item, lookup) {
  for (const [name, range] of Object.entries(item.dependencies)) {
    const dep = await lookup(name);
    assert(
      dep && semver.maxSatisfying(Object.keys(dep.versions), range),
      `No published dependency: ${name}@${range}`,
    );
  }
  const meta = await lookup(item.name);
  checkVersion(item, meta);
  return meta?.versions[item.version] ? "published" : "pending";
}
/** @param {string[]} args @param {string[]} slugs */
export function selectPlugins(args, slugs) {
  if (!args.length) return slugs;
  assert(
    args.length === 2 && args[0] === "--only",
    "Expected --only <plugin-slug>",
  );
  const slug = args[1];
  assert(slugs.includes(slug), `Unknown plugin in versions.json: ${slug}`);
  return [slug];
}
/** @param {string[]} args */
function plan(args) {
  execFileSync(process.execPath, ["scripts/check-plugins.mjs"], {
    stdio: "inherit",
  });
  const versions = json("versions.json");
  assert(versions && !Array.isArray(versions));
  const items = selectPlugins(args, Object.keys(versions)).map((slug) => {
    const v = versions[slug];
    assert(typeof v === "string");
    return candidate(slug, v, join("plugins", slug));
  });
  assert(items.length, "Empty versions.json");
  return items;
}
/** @param {() => void} [prepare] @param {() => void} [verify] */
export function verifyRelease(
  prepare = () => prepareUpstreams(),
  verify = () => execFileSync("pnpm", ["verify"], { stdio: "inherit" }),
) {
  prepare();
  verify();
}

if (import.meta.main) {
  const [mode, ...args] = process.argv.slice(2);
  assert(["check", "pack", "publish"].includes(mode));
  const items = plan(args);
  if (mode === "check" || mode === "publish") {
    execFileSync("openspec", ["validate", "--all", "--strict"], {
      stdio: "inherit",
    });
    gate();
    const statuses = await Promise.all(
      items.map(async (item) => ({
        name: item.name,
        version: item.version,
        status: await checkRegistry(item, registry),
      })),
    );
    console.table(statuses);
  } else console.table(items);
  if (mode === "publish") verifyRelease();
  if (mode === "pack" || mode === "publish") {
    mkdirSync(output, { recursive: true });
    const file = join(output, "plan.json");
    rmSync(file, { force: true });
    const packed = await Promise.all(items.map(pack));
    writeFileSync(file, JSON.stringify(packed, null, 2) + "\n");
    console.log("Verified:", packed);
    if (mode === "publish") await publishLocal(packed);
  }
}
