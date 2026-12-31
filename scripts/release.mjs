import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  lstatSync,
  realpathSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve, sep } from "node:path";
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
  const artifacts = runtimeArtifacts(
    pkg.roamRuntimeArtifacts,
    pkg.scripts?.build,
  );
  return {
    slug,
    name,
    version,
    dependencies,
    ...(artifacts.length ? { artifacts } : {}),
  };
}

/** @param {unknown} declaration @param {unknown} build @returns {string[]} */
export function runtimeArtifacts(declaration, build) {
  if (declaration === undefined) return [];
  assert(
    Array.isArray(declaration) && declaration.length,
    "Expected nonempty roamRuntimeArtifacts",
  );
  assert(typeof build === "string" && build.trim(), "Expected scripts.build");
  const paths = new Set();
  for (const path of declaration) {
    assert(
      typeof path === "string" &&
        /^(?:[a-zA-Z][\w-]*\/)*[a-zA-Z][\w-]*\.(?:cjs|mjs|js)$/.test(path),
      "Invalid runtime artifact",
    );
    assert(
      !/(?:^|\/)(?:node_modules|tests?|fixtures?|coverage|artifacts|logs?|data|state|cache|tmp|secrets?|credentials?|roam)\//i.test(
        path,
      ),
      "Forbidden artifact directory",
    );
    assert(!paths.has(path), "Duplicate runtime artifact");
    paths.add(path);
  }
  return declaration;
}
const sourceFile =
  /^(?:tsconfig\.json|package\.json|plugin\.json|README\.md|CHANGELOG\.md|LICENSE(?:\.\w+)?|NOTICE(?:\.txt)?|Apache-2\.0\.txt|(?:[a-zA-Z][\w-]*-)?contract\.web\.ts|[a-zA-Z][\w-]*(?:\.module\.css|\.tsx?|\.m?js))$/;
/** @param {string} dir @param {string[]} artifacts */
export function prepareFiles(dir, artifacts) {
  const baseline = artifacts.length
    ? new Set(
        execFileSync("git", ["ls-files", "-z", "--", "."], {
          cwd: dir,
          encoding: "utf8",
        })
          .split("\0")
          .filter((path) => sourceFile.test(path)),
      )
    : undefined;
  const sources = [...(baseline ?? readdirSync(dir))].filter((f) =>
    /\.(tsx?|m?js|css)$/.test(f),
  );
  if (baseline) {
    const root = realpathSync(dir);
    execFileSync("pnpm", ["run", "build"], { cwd: dir, stdio: "inherit" });
    for (const file of artifacts) {
      let current = root;
      for (const part of file.split("/")) {
        current = join(current, part);
        assert(
          !lstatSync(current).isSymbolicLink(),
          `Symlink in runtime artifact: ${file}`,
        );
      }
      assert(
        realpathSync(current).startsWith(root + sep) &&
          lstatSync(current).isFile(),
        `Invalid runtime artifact: ${file}`,
      );
    }
  }
  return { baseline, sources, artifacts };
}
/** @param {string[]} files @param {string[]} required @param {ReturnType<typeof prepareFiles>} [prepared] */
export function checkFiles(files, required, prepared) {
  const artifacts = prepared?.artifacts ?? [];
  for (const file of files)
    assert(
      artifacts.includes(file) ||
        (sourceFile.test(file) &&
          (!prepared?.baseline || prepared.baseline.has(file))),
      `Unexpected packed file: ${file}`,
    );
  for (const file of [
    "package.json",
    "plugin.json",
    "README.md",
    "CHANGELOG.md",
    ...required,
    ...artifacts,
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
  const prepared = prepareFiles(dir, item.artifacts ?? []);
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
  const { sources } = prepared;
  checkFiles(
    entries.map((f) => {
      assert(f.startsWith("package/"));
      return f.slice(8);
    }),
    sources,
    prepared,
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
  const status = checkVersion(item, await lookup(item.name));
  if (status === "published") return status;
  for (const [name, range] of Object.entries(item.dependencies)) {
    const dep = await lookup(name);
    assert(
      dep && semver.maxSatisfying(Object.keys(dep.versions), range),
      `No published dependency: ${name}@${range}`,
    );
  }
  return status;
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
  assert(["check", "pack", "prepare", "publish"].includes(mode));
  let items = plan(args);
  if (mode !== "pack") {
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
    const tags = new Set(
      execFileSync("git", ["tag", "--list", "pi-roam-*@*"], {
        encoding: "utf8",
      }).split("\n"),
    );
    items = items.filter((item, i) => {
      if (statuses[i].status === "pending") return true;
      const tag = `pi-roam-${item.slug}@${item.version}`;
      if (!tags.has(tag))
        console.warn(
          `warning: ${tag}: already published; missing local Git tag, not backfilling`,
        );
      return false;
    });
  } else console.table(items);
  if (mode === "publish" && items.length) verifyRelease();
  if (mode !== "check") {
    mkdirSync(output, { recursive: true });
    const file = join(output, "plan.json");
    rmSync(file, { force: true });
    const packed = await Promise.all(items.map(pack));
    writeFileSync(file, JSON.stringify(packed, null, 2) + "\n");
    console.log("Verified:", packed);
    if (mode === "publish" && packed.length) await publishLocal(packed);
  }
}
