import { execFileSync, spawn, spawnSync } from "node:child_process";
import {
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  rmdirSync,
  symlinkSync,
  unlinkSync,
  watch,
} from "node:fs";
import {
  setImmediate as yieldToSignals,
  setTimeout as wait,
} from "node:timers/promises";
import { isAbsolute, join, relative, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const [action, ...options] = process.argv.slice(2);
const isolated = options.includes("--isolated");
const rest = options.filter((arg) => arg !== "--isolated");
const dev = action === "dev";
const switching = dev && rest.includes("--switch");
const args = action === "cli" ? rest : [action, ...rest];
if (dev)
  args.splice(
    0,
    args.length,
    "server",
    ...rest.filter((arg) => arg !== "--switch" && arg !== "--no-watch"),
  );
const offline = args[0] === "plugin" && args[1] === "check";
const primary = execFileSync("git", ["worktree", "list", "--porcelain", "-z"], {
  cwd: root,
  encoding: "utf8",
})
  .split("\0")[0]
  .slice("worktree ".length);
if (!isAbsolute(primary)) throw new Error("Cannot locate primary worktree");
const home = isolated ? root : primary;
// Linked worktrees can reuse their old local instance. Keep the primary's
// optional second instance (and its sibling key) under ignored artifacts/.
const agent = isolated && !offline && process.env.ROAM_DEV_AGENT === "1";
const local = isolated && (root === primary || agent);
const data = local
  ? join(root, agent ? "artifacts/roam-agent" : "artifacts/roam-isolated")
  : join(home, ".roam");
const lock = join(data, ".oh-my-roam-lock");
const foreground = join(data, ".oh-my-roam-server");
const plugins = join(data, "plugins");
const managed = join(data, ".oh-my-roam-links.json");
const agentCli =
  agent &&
  !process.env.ROAM_DEV_BIN &&
  !args.some((arg) => arg === "--help" || arg === "--version");
const prefix = agentCli
  ? [
      "--import",
      new URL("./roam-agent.mjs", import.meta.url).href,
      join(root, "node_modules/@earendil-works/pi-roam/dist/pi-roam.js"),
    ]
  : [];
const bin = agentCli
  ? process.execPath
  : process.env.ROAM_DEV_BIN ||
    join(offline ? root : home, "node_modules/.bin/pi-roam");

function checkDirectories() {
  for (const path of [
    ...(local ? [join(root, "artifacts")] : []),
    data,
    plugins,
  ]) {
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
function readLinks() {
  const state = lstatSync(managed, { throwIfNoEntry: false });
  if (state && (!state.isFile() || state.nlink !== 1))
    throw new Error(`Invalid link record: ${managed}`);
  const record = state ? JSON.parse(readFileSync(managed, "utf8")) : [];
  // The original array format always pointed into the instance's own tree.
  const { source, names } = Array.isArray(record)
    ? { source: home, names: record }
    : record;

  if (
    typeof source !== "string" ||
    !isAbsolute(source) ||
    !Array.isArray(names) ||
    names.some(
      (/** @type {unknown} */ n) => typeof n !== "string" || !slug.test(n),
    )
  )
    throw new Error(`Invalid link record: ${managed}`);
  return { source, names: /** @type {string[]} */ (names) };
}

function syncLinks() {
  checkDirectories();
  mkdirSync(plugins, { recursive: true, mode: 0o700 });
  const { source, names } = readLinks();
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
    const expected = relative(plugins, join(root, "plugins", name));
    const previous = relative(plugins, join(source, "plugins", name));
    const old = name === legacy && target === "../..";
    if (entry && !old && target !== (owned.has(name) ? previous : expected))
      throw new Error(`Refusing to replace ${path}`);
    const replace = entry && owned.has(name) && target !== expected;
    if (old || replace || (entry && owned.has(name) && !wanted.has(name)))
      remove.push(path);
    if (!wanted.has(name)) owned.delete(name);
    else if (!entry || old || replace) {
      create.push({ path, expected });
      owned.add(name);
    }
  }
  for (const path of remove) unlinkSync(path);
  for (const { path, expected } of create) symlinkSync(expected, path, "dir");
  if (
    source === root &&
    owned.size === names.length &&
    names.every((name) => owned.has(name))
  )
    return;
  const next = JSON.stringify(
    root === home ? [...owned] : { source: root, names: [...owned] },
  );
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
  const child = spawn(bin, [...prefix, ...args], {
    cwd: root,
    stdio: "inherit",
  });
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
  return async () => {
    closed = true;
    clearTimeout(timer);
    for (const watcher of watchers) watcher.close();
    while (applying) await wait(50);
  };
}

const busy = isolated
  ? "Isolated instance in use. Run pnpm dev:stop --isolated first."
  : "Instance in use. Run pnpm dev --switch or pnpm dev --isolated.";

function hasForeground() {
  return !!lstatSync(foreground, { throwIfNoEntry: false });
}

// A background start (or a pre-upgrade server) has no foreground marker.
function requireStopped() {
  if (hasForeground()) throw new Error(busy);
  const status = spawnSync(bin, [...prefix, "status", "--dir", data], {
    cwd: root,
    encoding: "utf8",
  });
  if (status.error) throw status.error;
  if (status.status === 0) throw new Error(busy);
  if (status.status !== 1 || !/^not running\r?\n/.test(status.stdout))
    throw new Error(`Cannot determine instance status: ${status.stderr}`);
}

async function stop() {
  const code = await run([
    ...(args[0] === "stop" ? args : ["stop"]),
    "--dir",
    data,
  ]);
  if (code) throw new Error("Could not stop instance");
  for (let i = 0; i < 100 && hasForeground(); i++) await wait(50);
  if (hasForeground())
    throw new Error(`Still waiting for ${foreground}; not switching`);
}

async function main() {
  if (switching && isolated)
    throw new Error("Use --switch or --isolated, not both");
  // Like Pi Roam, answer queries before performing any lifecycle action.
  if (args.includes("--help")) return run(["--help"]);
  if (args.includes("--version")) return run(["--version"]);
  // Require command-first so dispatch cannot bypass the source guard or
  // hide our appended --dir.
  if (args[0]?.startsWith("-") || args.includes("--"))
    throw new Error(
      "Put the Roam command first, e.g. pnpm roam restart --wait 5. Do not use --.",
    );
  if (args.some((arg) => /^--(dir|pi)(=|$)/.test(arg)))
    throw new Error("This command targets the development instance only");
  if (offline) {
    // Offline check does not accept --dir.
    if (action !== "cli" && workspacePlugins().size === 0) {
      console.log("No workspace plugins; skipping official plugin check.");
      return 0;
    }
    return run(args);
  }
  checkDirectories();
  const command = args[0] ?? "start";
  if (command === "status")
    console.log(
      `[roam] ${agent ? "agent" : isolated ? "isolated" : "shared"} source: ${readLinks().source}`,
    );
  if (
    action !== "reset" &&
    !["server", "start", "restart", "apply", "stop"].includes(command)
  )
    return run([...args, "--dir", data]);
  if (action === "reset") {
    if (!isolated && root !== primary)
      throw new Error("Reset shared data from the primary worktree only");
    if (rest.length !== 1 || rest[0] !== "--confirm")
      throw new Error(
        `Deletes ${data} including sessions. Pass --confirm to proceed.`,
      );
  }

  // Serialize handoff, link changes and background starts. Foreground servers
  // release this short lock after claiming their marker so stop can run.
  mkdirSync(data, { recursive: true, mode: 0o700 });
  // Session shutdown may arrive during the synchronous status probe, before
  // run() has a child to forward signals to. Keep finally reachable throughout.
  let cancelled = false;
  const cancel = () => {
    cancelled = true;
  };
  process.on("SIGTERM", cancel);
  process.on("SIGINT", cancel);
  let locked = false;
  try {
    mkdirSync(lock);
    locked = true;
    if (action === "reset" && !isolated && readLinks().source !== root)
      throw new Error(
        "Switch to the primary source before resetting shared data",
      );
    if (command === "stop" || action === "reset") {
      await stop();
      if (action === "reset") {
        rmSync(data, { recursive: true, force: true });
        locked = false;
      }
      return 0;
    }
    const { source } = readLinks();
    if (!dev && source !== root)
      throw new Error(
        `Source is ${source}. Run pnpm dev --switch to change it.`,
      );
    // Leave restart preflight and --wait handling to the official CLI.
    if (switching) await stop();
    if (command === "server") {
      requireStopped();
      // Drain pending signals before mounting plugins or starting the host.
      await yieldToSignals();
      if (cancelled) return 130;
    }
    syncLinks();
    if (command !== "apply" && !args.some((arg) => /^--port(=|$)/.test(arg)))
      args.push(
        "--port",
        process.env.ROAM_DEV_PORT || (isolated ? "0" : "8800"),
      );
    args.push("--dir", data);
    if (command !== "server") return await run(args);
    writeFileSync(foreground, String(process.pid), { flag: "wx" });
    let close;
    try {
      if (dev && !rest.includes("--no-watch")) close = watchSources();
      rmdirSync(lock);
      locked = false;
      return await run(args);
    } finally {
      await close?.();
      unlinkSync(foreground);
    }
  } finally {
    if (locked) rmdirSync(lock);
    process.off("SIGTERM", cancel);
    process.off("SIGINT", cancel);
  }
}

try {
  process.exitCode = await main();
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
