import { spawn } from "node:child_process";
import {
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  watch,
} from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const data = join(root, ".roam");
const plugins = join(data, "plugins");
const managed = join(data, ".oh-my-roam-links.json");
const bin = process.env.ROAM_DEV_BIN || join(root, "node_modules/.bin/pi-roam");

function checkDirectories() {
  for (const path of [data, plugins]) {
    if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink())
      throw new Error(`Refusing linked directory: ${path}`);
  }
}

const slug = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
function workspacePlugins() {
  const source = join(root, "plugins");
  return new Set(
    readdirSync(source, { withFileTypes: true })
      .filter(
        (entry) =>
          entry.isDirectory() &&
          slug.test(entry.name) &&
          lstatSync(join(source, entry.name, "plugin.json"), {
            throwIfNoEntry: false,
          })?.isFile(),
      )
      .map((entry) => entry.name),
  );
}

// Keep the host outside each Chord repository. Track only links we created:
// an existing link can have the right target without belonging to this script.
function syncLinks() {
  checkDirectories();
  mkdirSync(plugins, { recursive: true, mode: 0o700 });
  const state = lstatSync(managed, { throwIfNoEntry: false });
  if (state && (!state.isFile() || state.nlink !== 1))
    throw new Error(`Invalid link record: ${managed}`);
  const names = state ? JSON.parse(readFileSync(managed, "utf8")) : [];
  if (
    !Array.isArray(names) ||
    names.some((n) => typeof n !== "string" || !slug.test(n))
  )
    throw new Error(`Invalid link record: ${managed}`);
  const owned = new Set(names);
  const wanted = workspacePlugins();
  const legacy = "oh-my-roam";
  const remove = [],
    create = [];
  // Preflight the whole migration before removing the legacy repository.
  for (const name of new Set([legacy, ...owned, ...wanted])) {
    const path = join(plugins, name);
    const entry = lstatSync(path, { throwIfNoEntry: false });
    const target = entry?.isSymbolicLink() ? readlinkSync(path) : undefined;
    const expected = `../../plugins/${name}`;
    const old = name === legacy && target === "../..";
    if (entry && !old && target !== expected)
      throw new Error(`Refusing to replace ${path}`);
    if (old || (entry && owned.has(name) && !wanted.has(name)))
      remove.push(path);
    if (!wanted.has(name)) owned.delete(name);
    else if (!entry || old) {
      create.push({ path, expected });
      owned.add(name);
    }
  }
  for (const path of remove) unlinkSync(path);
  for (const { path, expected } of create) symlinkSync(expected, path, "dir");
  const next = JSON.stringify([...owned]);
  if (next === JSON.stringify(names)) return;
  const temporary = `${managed}.${crypto.randomUUID()}.tmp`;
  try {
    writeFileSync(temporary, next, { mode: 0o600, flag: "wx" });
    renameSync(temporary, managed);
  } finally {
    rmSync(temporary, { force: true });
  }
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
      syncLinks();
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
    if (action !== "cli" && workspacePlugins().size === 0) {
      console.log("No workspace plugins; skipping official plugin check.");
      return 0;
    }
    return run(args);
  }
  checkDirectories();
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
    syncLinks();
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
