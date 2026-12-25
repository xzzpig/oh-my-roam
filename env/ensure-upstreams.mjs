import { spawnSync } from "node:child_process";
import { git, metadataDir, records, root } from "./subtree-metadata.mjs";

/** @param {string} key @param {string} expected */
function matches(key, expected) {
  const result = spawnSync("git", ["config", "--get-all", key], {
    cwd: root,
    encoding: "utf8",
  });
  if (result.status === 1) return false;
  if (result.status !== 0 || result.stdout !== `${expected}\n`)
    throw new Error(
      `${key} conflicts with subtree metadata; refusing to overwrite`,
    );
  return true;
}

const entries = records();
if (entries.length && git("rev-parse", "--show-toplevel") !== root)
  throw new Error("Expected project Git root");

// Preflight every record before adding even the first missing remote.
const pending = entries.map((r) => {
  const key = `remote.${r.remote}.roam-ref`;
  const urlExists = matches(`remote.${r.remote}.url`, r.source);
  const refExists = matches(key, r.ref);
  return { r, key, urlExists, refExists };
});

/** @param {string} key @param {string} value */
function emit(key, value) {
  console.log(
    `export ROAM_UPSTREAM_${key}='${value.replaceAll("'", "'\\''")}'`,
  );
}

if (process.argv.includes("--check")) {
  console.log("Checked upstreams:", entries.length);
} else {
  emit("METADATA_DIR", metadataDir);
  emit("NAMES", entries.map((r) => r.name).join(" "));
  for (const { r, key, urlExists, refExists } of pending) {
    if (!urlExists) git("remote", "add", r.remote, r.source);
    if (!refExists) git("config", "--local", key, r.ref);
    const prefix = `${r.name.toUpperCase().replaceAll("-", "_")}_`;
    for (const [field, value] of Object.entries({
      SOURCE: r.source,
      REMOTE: r.remote,
      REF: r.ref,
      COMMIT: r.upstreamCommit,
      PREFIX: r.prefix,
      PATH: r.upstreamPath ?? "",
    }))
      emit(prefix + field, value);
  }
}
