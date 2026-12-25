import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const root = resolve(fileURLToPath(import.meta.url), "../..");
export const metadataDir = join(root, "subtrees");

/** @param {...string} args @returns {string} */
export function git(...args) {
  return execFileSync("git", args, {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  }).trimEnd();
}

/**
 * @typedef {{path:string, reason:string, state:string}} Debt
 * @typedef {{name:string,prefix:string,remote:string,source:string,ref:string,
 *   upstreamCommit:string,upstreamPath?:string,knownDebt:Debt[],
 *   identity?:{upstreamPluginName:string,pluginName:string,
 *     strategy:"independent"|"replacement"}}} RecordInfo
 */
/** @returns {RecordInfo[]} */
export function records() {
  /** @type {string[]} */
  const names = readdirSync(metadataDir);
  const files = names.filter((file) => file.endsWith(".json"));
  if (!files.length) return [];
  execFileSync(
    "jsonschema-cli",
    [
      "validate",
      "--errors-only",
      "--offline",
      "--assert-format",
      "schemas/subtree-metadata.schema.json",
      "-i",
      ...files.map((f) => join(metadataDir, f)),
    ],
    { cwd: root, stdio: ["ignore", 2, "inherit"] },
  );
  return files.map((file) => {
    /** @type {RecordInfo} */
    const r = JSON.parse(readFileSync(join(metadataDir, file), "utf8"));
    const dir = join(root, r.prefix);
    if (
      file !== `${r.name}.json` ||
      r.remote !== `upstream-${r.name}` ||
      ![`plugins/${r.name}`, `packages/${r.name}`].includes(r.prefix) ||
      realpathSync(dir) !== dir ||
      !statSync(dir).isDirectory()
    ) {
      throw new Error(`${file}: inconsistent name, prefix or remote`);
    }
    if (r.identity) {
      const { strategy, upstreamPluginName, pluginName } = r.identity;
      const expected =
        strategy === "replacement" ? upstreamPluginName : `xzzpig.${r.name}`;
      if (
        pluginName !== expected ||
        (strategy === "independent" && pluginName === upstreamPluginName)
      )
        throw new Error(
          `${file}: inconsistent ${strategy} identity; expected ${expected}, independent IDs must differ from upstream`,
        );
    }
    git("check-ref-format", `refs/heads/${r.ref}`);
    if (new Set(r.knownDebt.map((d) => d.path)).size !== r.knownDebt.length)
      throw new Error(`${file}: duplicate knownDebt path`);
    return r;
  });
}
