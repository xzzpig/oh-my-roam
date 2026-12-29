import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { StringEnum } from "@earendil-works/pi-ai";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { RoamSession } from "./host-session.mjs";

export default function roamDev(pi: ExtensionAPI) {
  const root = realpathSync(
    fileURLToPath(new URL("../../../", import.meta.url)),
  );
  const session = new RoamSession(root);
  let authorized: string | undefined;
  const closing = new AbortController();

  pi.registerTool({
    name: "roam_dev",
    label: "Roam 开发实例",
    description:
      "管理当前会话的独立 Roam 联调实例。start 默认 official，增强插件用 host: enhanced。切换前先 stop。按宿主授权，以宿主权限运行工作树代码；logs 仅返回安全的运行事件。",
    executionMode: "sequential",
    parameters: Type.Object(
      {
        action: StringEnum([
          "start",
          "status",
          "plugins",
          "apply",
          "logs",
          "restart",
          "stop",
        ] as const),
        host: Type.Optional(StringEnum(["official", "enhanced"] as const)),
        lines: Type.Optional(Type.Integer({ minimum: 1, maximum: 100 })),
      },
      { additionalProperties: false },
    ),
    async execute(_id, { action, host, lines }, signal, _update, ctx) {
      if (!ctx.isProjectTrusted() || realpathSync(ctx.cwd) !== root)
        throw new Error("请从受信任的当前工作树根目录启动 Pi。");
      const abort = signal
        ? AbortSignal.any([signal, closing.signal])
        : closing.signal;
      abort.throwIfAborted();
      const selected = session.selectHost(host);
      if (
        (action === "start" || action === "restart") &&
        authorized !== selected
      ) {
        if (
          !ctx.hasUI ||
          (await ctx.ui.confirm(
            "授权本会话启动 Roam 测试实例？",
            `${root}\n宿主：${selected}\n${session.hostPath(selected)}\n宿主、开发脚本、插件代码及后续热加载的改动将以宿主机用户权限执行，不受 Bash 沙箱限制。仅在信任这些代码时允许。`,
            { signal: abort },
          )) !== true
        )
          throw new Error("没有本会话的启动授权，未启动服务。");
        abort.throwIfAborted();
        authorized = selected;
      }
      const result = await session.execute(action, lines, abort, selected);
      return {
        content: [{ type: "text", text: JSON.stringify(result) }],
        details: result,
      };
    },
  });
  pi.on("session_shutdown", async () => {
    closing.abort();
    authorized = undefined;
    await session.stop();
  });
}
