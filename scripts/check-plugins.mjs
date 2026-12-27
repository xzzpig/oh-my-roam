import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import semver from "semver";
import ts from "typescript";
import { records } from "../env/subtree-metadata.mjs";

const root = JSON.parse(readFileSync("package.json", "utf8"));
assert.deepEqual(
  root.chord?.plugins,
  ["plugins/*"],
  "Expected chord.plugins: plugins/*",
);

/** @param {unknown} name */
function validName(name) {
  return (
    typeof name === "string" &&
    name.length <= 128 &&
    !/^(pi$|mcp(?:\.|$))/.test(name) &&
    name.split(".").every((part) => /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(part))
  );
}

const identities = new Map(records().map((r) => [r.prefix, r.identity]));
const packages = new Set([root.name]);
const names = new Set();
const shortName = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

/** @param {"plugins" | "packages"} group */
function* workspace(group) {
  for (const entry of readdirSync(group, { withFileTypes: true })) {
    const slug = entry.name;
    if (slug.startsWith(".") || slug === "node_modules") continue;
    const dir = join(group, slug);
    if (group === "packages" && entry.isFile()) continue;
    if (group === "plugins" && slug === "AGENTS.md" && entry.isFile()) continue;
    assert(
      entry.isDirectory() && shortName.test(slug),
      dir + ": expected kebab-case directory",
    );
    const file = join(dir, "package.json");
    const pkg = JSON.parse(readFileSync(file, "utf8"));
    const expected =
      group === "plugins"
        ? `@xzzpig/pi-roam-${slug}`
        : `@xzzpig/pi-roam-lib-${slug}`;
    assert.equal(pkg.name, expected, `${file}: expected ${expected}`);
    assert(!packages.has(pkg.name), file + ": duplicate npm name " + pkg.name);
    packages.add(pkg.name);
    assert(
      typeof pkg.version === "string" &&
        semver.valid(pkg.version) &&
        !pkg.version.startsWith("v") &&
        pkg.version.trim() === pkg.version,
      file + ": expected SemVer",
    );
    if (pkg.repository?.directory !== undefined)
      assert.equal(
        pkg.repository.directory,
        dir,
        file + ": wrong repository.directory",
      );
    if (group === "packages")
      assert.equal(
        pkg.private,
        true,
        file + ": shared libraries must be private",
      );
    yield { dir, slug, pkg };
  }
}

/** @param {string} dir @param {string} name */
function checkMaker(dir, name) {
  const file = join(dir, "plugin.ts");
  if (!existsSync(file)) return;
  const source = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
  );
  const ids = [];
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const { initializer: call } of statement.declarationList
      .declarations) {
      if (
        !call ||
        !ts.isCallExpression(call) ||
        !ts.isIdentifier(call.expression) ||
        call.expression.text !== "plugin"
      )
        continue;
      const [id] = call.arguments;
      assert(
        call.arguments.length === 1 && id && ts.isStringLiteral(id),
        file + ": expected literal plugin ID",
      );
      ids.push(id.text);
    }
  }
  assert.deepEqual(ids, [name], `${file}: expected plugin("${name}")`);
}

const libraries = [...workspace("packages")];
for (const { dir, slug, pkg } of workspace("plugins")) {
  const file = join(dir, "plugin.json");
  const bytes = readFileSync(file);
  assert(bytes.length <= 16384, file + ": exceeds 16 KiB");
  const manifest = JSON.parse(bytes.toString("utf8"));
  const { name, requires = [] } = manifest;
  assert(
    validName(name) && !/^(pi|earendil)(\.|$)/.test(name),
    file + ": invalid or reserved name",
  );
  assert(!names.has(name), file + ": duplicate name " + name);
  names.add(name);
  const expected = identities.get(dir)?.pluginName ?? `xzzpig.${slug}`;
  assert.equal(name, expected, `${file}: expected ${expected}`);
  assert.equal(
    manifest.version,
    pkg.version,
    file + ": version must match package.json",
  );
  checkMaker(dir, name);
  for (const [key, max] of Object.entries({
    title: 200,
    description: 600,
    version: 256,
  })) {
    const field = manifest[key];
    assert(
      typeof field === "string" && field.trim() && [...field].length <= max,
      file + ": invalid " + key,
    );
  }
  assert(
    manifest.default === "on" || manifest.default === "off",
    `${file}: expected default on or off`,
  );
  assert(
    Array.isArray(requires) &&
      requires.every(validName) &&
      new Set(requires).size === requires.length,
    file + ": invalid requires",
  );
  const facets = new Set();
  for (const item of readdirSync(dir, { withFileTypes: true })) {
    const match = /^(server|worker|web)\.(ts|tsx|js|mjs)$/.exec(item.name);
    if (!match) continue;
    assert(
      item.isFile() && !facets.has(match[1]),
      dir + ": invalid or duplicate facet " + match[1],
    );
    facets.add(match[1]);
  }
  assert(facets.size, dir + ": missing top-level facet");
}
console.log("Checked plugins:", names.size, "libraries:", libraries.length);
