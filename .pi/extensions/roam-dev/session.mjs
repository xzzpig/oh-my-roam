import { execFile, spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { promisify } from "node:util";
import { setTimeout as wait } from "node:timers/promises";

const exec = promisify(execFile);
const command = ["exec", ".", "node", "scripts/roam-dev.mjs"];

// Plugin output can contain arbitrary credentials. Keep known events, never
// raw stdout/stderr (not even in tool errors or hidden result details).
const events = new Map([
  ["[roam] Applying workspace changes…", "watch: applying"],
  [
    "[roam] Apply failed. Check the plugin, then run pnpm dev:apply.",
    "watch: apply failed",
  ],
  ["server  server  reloaded", "server reloaded"],
  ["web  web  reloaded", "web reloaded"],
  ["applied", "applied"],
]);

export class RoamSession {
  #running;
  #logs = [];
  constructor(root) {
    this.data = join(root, "artifacts/roam-agent");
    const env = { ...process.env, ROAM_DEV_AGENT: "1" };
    delete env.ROAM_DEV_BIN;
    this.options = { cwd: root, env };
  }

  #record(event) {
    this.#logs.push(`${new Date().toISOString()} ${event}`);
    if (this.#logs.length > 100) this.#logs.shift();
  }

  #owns(run) {
    if (!run || run !== this.#running || !run.child.pid) return false;
    try {
      return (
        readFileSync(join(this.data, ".oh-my-roam-server"), "utf8") ===
        String(run.child.pid)
      );
    } catch {
      return false;
    }
  }

  async stop() {
    const run = this.#running;
    if (!run) return;
    // direnv exec replaces itself with the foreground wrapper. Only signal
    // this live ChildProcess: never use a PID from disk or stop by directory.
    run.child.kill("SIGTERM");
    const done = await Promise.race([
      run.closed,
      wait(15000, false, { ref: false }),
    ]);
    if (!done) throw new Error("Roam 未确认退出，请检查本会话服务。");
  }

  async #start(signal) {
    const child = spawn(
      "direnv",
      [...command, "dev", "--isolated", "--port", "0"],
      { ...this.options, stdio: ["ignore", "pipe", "pipe"] },
    );
    const run = {
      child,
      url: undefined,
      closed: new Promise((resolve) =>
        child.once("close", () => {
          if (this.#running === run) this.#running = undefined;
          this.#record("stopped");
          resolve(true);
        }),
      ),
    };
    this.#running = run;
    this.#record("starting");
    child.on("error", () => this.#record("process error"));
    const banner = `Pi Roam on ${this.data}, port `;
    for (const input of [child.stdout, child.stderr]) {
      createInterface({ input }).on("line", (line) => {
        if (input === child.stdout && line.startsWith(banner) && !run.url) {
          const port = Number(/^\d+/.exec(line.slice(banner.length))?.[0]);
          if (port > 0 && port <= 65535) run.url = `http://127.0.0.1:${port}`;
        }
        const event = events.get(line);
        if (event) this.#record(event);
      });
    }
    try {
      const deadline = AbortSignal.any([signal, AbortSignal.timeout(60000)]);
      while (!run.url && this.#running === run)
        await wait(100, undefined, { signal: deadline });
      if (!this.#owns(run) || !run.url) throw new Error();
      const response = await fetch(run.url, {
        signal: deadline,
        redirect: "manual",
      });
      await response.body?.cancel();
      if (!response.ok || !this.#owns(run)) throw new Error();
      this.#record("ready");
    } catch {
      await this.stop();
      throw new Error(
        "Roam 启动失败或实例已占用。请检查 direnv、依赖和 Agent 实例状态。",
      );
    }
  }

  async execute(action, lines = 30, signal = new AbortController().signal) {
    signal.throwIfAborted();
    if (action === "logs")
      return { logs: this.#logs.slice(-Math.min(100, Math.max(1, lines))) };
    if (action === "stop" || action === "restart") await this.stop();
    signal.throwIfAborted();
    if ((action === "start" || action === "restart") && !this.#running)
      await this.#start(signal);
    const run = this.#running;
    if (!run && ["status", "stop"].includes(action))
      return { status: "stopped" };
    if (!this.#owns(run) || !run.url)
      throw new Error("当前会话没有可管理的 Roam 实例。");
    const status = { status: "running", url: run.url, watch: true };
    if (["status", "start", "restart"].includes(action)) return status;
    if (action !== "plugins" && action !== "apply") throw new Error("未知操作");
    const args =
      action === "plugins" ? ["plugin", "list", "--json"] : ["apply"];
    try {
      const { stdout } = await exec(
        "direnv",
        [...command, ...args, "--isolated"],
        { ...this.options, signal, timeout: 60000 },
      );
      if (!this.#owns(run)) throw new Error();
      if (action === "apply") {
        this.#record("manual apply succeeded");
        return { ...status, applied: true };
      }
      const { plugins } = JSON.parse(stdout);
      return {
        ...status,
        plugins: plugins
          .filter((p) => p.origin === "yours")
          .map(({ name, state }) => ({ name, state })),
      };
    } catch {
      this.#record(`${action} failed`);
      throw new Error(`Roam ${action} 执行失败，请检查实例状态。`);
    }
  }
}
