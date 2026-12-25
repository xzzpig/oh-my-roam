import { spawn } from "node:child_process";
import {
  lstatSync,
  mkdirSync,
  readdirSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  watch,
} from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const data = join(root, ".roam");
const plugins = join(data, "plugins");
const link = join(plugins, "oh-my-roam");
const bin = process.env.ROAM_DEV_BIN || join(root, "node_modules/.bin/pi-roam");

function populated() {
  return readdirSync(join(root, "plugins"), { withFileTypes: true }).some(
    (entry) => !entry.name.startsWith(".") && entry.isDirectory(),
  );
}

// Chord discovers repositories under the instance's own plugin root. A folder
// source install would refuse the workspace because it contains that root.
function syncLink() {
  mkdirSync(plugins, { recursive: true, mode: 0o700 });
  const existing = lstatSync(link, { throwIfNoEntry: false });
  if (
    existing &&
    (!existing.isSymbolicLink() || readlinkSync(link) !== "../..")
  ) {
    throw new Error(`Refusing to replace ${link}`);
  }
  if (populated()) {
    if (!existing) symlinkSync("../..", link, "dir");
  } else if (existing) unlinkSync(link);
}

/** @param {string[]} args */
function run(args) {
  const child = spawn(bin, args, { cwd: root, stdio: "inherit" });
  const interrupt = () => child.kill("SIGINT");
  const terminate = () => child.kill("SIGTERM");
  process.on("SIGINT", interrupt);
  process.on("SIGTERM", terminate);
  return new Promise(
    /** @param {(code:number)=>void} done */ (done, reject) => {
      child.once("error", reject);
      child.once("close", (code, signal) => {
        process.off("SIGINT", interrupt);
        process.off("SIGTERM", terminate);
        done(code ?? (signal === "SIGINT" ? 130 : 1));
      });
    },
  );
}

function watchSources() {
  let applying = false;
  let pending = false;
  let closed = false;
  /** @type {NodeJS.Timeout | undefined} */
  let timer;
  async function apply() {
    if (closed) return;
    if (applying) {
      pending = true;
      return;
    }
    applying = true;
    try {
      syncLink();
      console.log("[roam] Applying workspace changes…");
      if (await run(["apply", "--dir", data])) {
        console.error(
          "[roam] Apply failed. Check the plugin, then run pnpm dev:apply.",
        );
      }
    } catch (error) {
      console.error(error);
    } finally {
      applying = false;
      if (pending) {
        pending = false;
        void apply();
      }
    }
  }
  const watchers = ["plugins", "packages"].map((dir) =>
    watch(join(root, dir), { recursive: true }, (_, file) => {
      if (
        file
          ?.split("/")
          .some((part) =>
            ["node_modules", "dist", "coverage", ".git"].includes(part),
          )
      )
        return;
      if (file?.endsWith("package.json"))
        console.warn(
          "[roam] Dependency changes may need pnpm install and a restart.",
        );
      clearTimeout(timer);
      timer = setTimeout(apply, 350);
    }),
  );
  return () => {
    closed = true;
    clearTimeout(timer);
    for (const watcher of watchers) watcher.close();
  };
}

async function main() {
  const [action, ...rest] = process.argv.slice(2);
  const args = action === "cli" ? rest : [action, ...rest];
  if (args.some((arg) => /^--(dir|pi)(=|$)/.test(arg)))
    throw new Error("This command targets .roam/ only");
  if (args[0] === "plugin" && args[1] === "check") {
    // Offline check does not accept --dir.
    if (action !== "cli" && !populated()) {
      console.log("No workspace plugins; skipping official plugin check.");
      return 0;
    }
    return run(args);
  }
  for (const path of [data, plugins]) {
    if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink())
      throw new Error(`Refusing linked directory: ${path}`);
  }
  if (action === "reset") {
    if (rest.length !== 1 || rest[0] !== "--confirm")
      throw new Error(
        "Deletes .roam/ including sessions. Run pnpm dev:reset --confirm to proceed.",
      );
    const result = await run(["stop", "--dir", data]);
    if (result === 0) rmSync(data, { recursive: true, force: true });
    return result;
  }
  const dev = action === "dev";
  if (dev)
    args.splice(
      0,
      args.length,
      "server",
      ...rest.filter((arg) => arg !== "--no-watch"),
    );
  if (
    ["server", "start", "restart", "apply"].includes(args[0]) ||
    !args.length
  ) {
    syncLink();
    if (args[0] !== "apply" && !args.includes("--port"))
      args.push("--port", process.env.ROAM_DEV_PORT || "8800");
  }
  const close =
    dev && !rest.includes("--no-watch") ? watchSources() : undefined;
  try {
    return await run([...args, "--dir", data]);
  } finally {
    close?.();
  }
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
