import { execFileSync } from "node:child_process";
import { lstatSync, readlinkSync } from "node:fs";
import { join } from "node:path";
import { git, records, root } from "../env/subtree-metadata.mjs";

/** @param {string} path */
function state(path) {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat || stat.isDirectory()) return "deleted";
  if (stat.isSymbolicLink()) {
    const id = execFileSync("git", ["hash-object", "--stdin"], {
      input: readlinkSync(path, { encoding: "buffer" }),
      encoding: "utf8",
    }).trim();
    return `120000:${id}`;
  }
  if (!stat.isFile()) throw new Error(`Unsupported file: ${path}`);
  const mode = stat.mode & 0o100 ? "100755" : "100644";
  return `${mode}:${git("hash-object", "--no-filters", "--", path)}`;
}

const entries = records();
for (const r of entries) {
  // Use the original source commit even when a subtree split was imported.
  const tree = `${r.upstreamCommit}:${r.upstreamPath ?? ""}`;
  git("cat-file", "-e", `${r.upstreamCommit}^{commit}`);
  if (r.identity) {
    const path = r.upstreamPath
      ? `${r.upstreamPath}/plugin.json`
      : "plugin.json";
    const original = JSON.parse(git("show", `${r.upstreamCommit}:${path}`));
    if (original.name !== r.identity.upstreamPluginName)
      throw new Error(
        `${r.name}: upstreamPluginName does not match ${path} at ${r.upstreamCommit}`,
      );
  }
  /** @type {Map<string,string>} */
  const baseline = new Map();
  for (const row of git("ls-tree", "-rz", tree).split("\0")) {
    if (!row) continue;
    const tab = row.indexOf("\t");
    const [mode, type, id] = row.slice(0, tab).split(" ");
    if (type !== "blob") throw new Error(`Unsupported upstream entry: ${row}`);
    baseline.set(row.slice(tab + 1), `${mode}:${id}`);
  }
  // Include additions (also untracked, non-ignored files) and missing originals.
  const local = git(
    "ls-files",
    "-z",
    "--cached",
    "--others",
    "--exclude-standard",
    "--",
    r.prefix,
  )
    .split("\0")
    .filter(Boolean);
  const paths = new Set([
    ...baseline.keys(),
    ...local.map((path) => path.slice(r.prefix.length + 1)),
  ]);
  const accepted = new Map(r.knownDebt.map((d) => [d.path, d.state]));
  for (const path of paths) {
    const current = state(join(root, r.prefix, path));
    if (current === (baseline.get(path) ?? "deleted")) continue;
    if (accepted.get(path) !== current) {
      console.error(
        `${r.name}: undeclared change ${JSON.stringify({ path, state: current })}`,
      );
      process.exitCode = 1;
    }
    accepted.delete(path);
  }
  for (const path of accepted.keys()) {
    console.error(`${r.name}: stale knownDebt: ${path}`);
    process.exitCode = 1;
  }
}
console.log("Audited forks:", entries.length);
