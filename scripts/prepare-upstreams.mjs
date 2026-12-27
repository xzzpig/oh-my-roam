import { execFileSync, spawnSync } from "node:child_process";
import { records, root } from "../env/subtree-metadata.mjs";

/** @param {string} cwd @param {string[]} args */
function fetchCommit(cwd, args) {
  execFileSync("git", args, { cwd, stdio: "inherit" });
}

/** @param {{source:string,upstreamCommit:string}[]} [entries] */
export function prepareUpstreams(
  entries = records(),
  cwd = root,
  fetchGit = fetchCommit,
) {
  for (const { source, upstreamCommit: sha } of entries) {
    if (!/^[a-f0-9]{40}$/.test(sha))
      throw new Error(`Invalid upstream commit: ${sha}`);
    const check = ["cat-file", "-e", `${sha}^{commit}`];
    if (spawnSync("git", check, { cwd, stdio: "ignore" }).status === 0)
      continue;
    if (!/^https:\/\/github\.com\/[\w-]+\/[\w.-]+$/.test(source))
      throw new Error(`Expected a public GitHub repository for ${sha}`);
    fetchGit(cwd, [
      "-c",
      "protocol.file.allow=never",
      "fetch",
      "--no-tags",
      "--no-write-fetch-head",
      source,
      sha,
    ]);
    execFileSync("git", check, { cwd, stdio: "pipe" });
  }
}
if (import.meta.main) prepareUpstreams();
