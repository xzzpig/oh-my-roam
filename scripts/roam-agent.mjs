// Test-only compatibility for Linux user namespaces. Never edit node_modules.
import { createHash } from "node:crypto";
import { readFileSync, realpathSync, statSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const tests = import.meta.url.endsWith("?tests");
const data = resolve(import.meta.dirname, "../artifacts/roam-agent");
if (!tests) {
  const pinned = process.env.PI_ROAM_PI_DIRS;
  const target =
    pinned && process.send
      ? JSON.parse(pinned).config
      : process.argv.at(-2) === "--dir"
        ? process.argv.at(-1)
        : undefined;
  if (process.env.ROAM_DEV_AGENT !== "1" || target !== data)
    throw new Error("Expected the isolated Agent test directory");
}

if (
  process.env.ROAM_DEV_AGENT === "1" &&
  process.platform === "linux" &&
  statSync("/").uid === 65534 &&
  (!tests || process.env.NODE_TEST_CONTEXT)
) {
  // The CLI uses a bundle; testServer uses the separate config module.
  const dist = realpathSync(
    resolve(
      import.meta.dirname,
      "../node_modules/@earendil-works/pi-roam/dist",
    ),
  );
  const file = pathToFileURL(
    resolve(dist, tests ? "src/config/walk.js" : "main.js"),
  );
  const digest = tests
    ? "609e894ff731bd2da894dbb47800ed93537e06bc89ff9a156660b62365fb2733"
    : "4429c72100bfb265c99b9647a5ac5010fa6e224083353cafc231920889840680";
  const source = readFileSync(file, "utf8");
  if (createHash("sha256").update(source).digest("hex") !== digest)
    throw new Error("Review scripts/roam-agent.mjs for this Pi Roam version");

  // Only tolerate unmapped parents while traversing these paths. Preserve
  // mode checks and the ownership checks on links, config dirs and files.
  const base = tests ? realpathSync(tmpdir()) : resolve(data, "..");
  const ancestors = tests ? ["/"] : ["/", "/etc"];
  for (let dir = base; dir !== "/"; dir = resolve(dir, ".."))
    ancestors.push(dir);
  const scope = tests
    ? `path.startsWith(${JSON.stringify(resolve(base, "pi-roam-test-"))})`
    : "true";
  const folder = `folder.uid===65534 && ${scope} && ${JSON.stringify(ancestors)}.includes(folder.path) ? {...folder,uid:0} : folder`;
  let patched = source.replace(
    /distrust\("traversed",\s*folder,/,
    () => `distrust("traversed",${folder},`,
  );
  // The supervisor starts a fresh Node process on background (re)start.
  if (!tests)
    patched = patched.replace(
      '[...COMMAND,"server"',
      () =>
        `["--import",${JSON.stringify(import.meta.url)},...COMMAND,"server"`,
    );
  registerHooks({
    load(url, context, next) {
      return url === file.href
        ? { format: "module", source: patched, shortCircuit: true }
        : next(url, context);
    },
  });
}
