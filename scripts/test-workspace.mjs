import { spawnSync } from "node:child_process";

// Limit the preload to the workspace test subprocesses (not the dev CLI).
const env = { ...process.env };
if (env.ROAM_DEV_AGENT === "1" && process.platform === "linux") {
  const hook = new URL("./roam-agent.mjs?tests", import.meta.url);
  env.NODE_OPTIONS = `${env.NODE_OPTIONS ?? ""} --import=${hook}`.trim();
}
const result = spawnSync(
  "pnpm",
  [
    "--filter",
    "./plugins/*",
    "--filter",
    "./packages/*",
    "--if-present",
    "run",
    "test",
  ],
  { env, stdio: "inherit" },
);
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
