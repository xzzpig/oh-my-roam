# Public URL

为 Pi Roam 注册一个允许访问的 HTTPS 域名，并将它作为公开地址。用户仍需登录。

## 安装与配置

使用 Helm 时，按 [Kubernetes 指南](../../docs/kubernetes.md#域名访问) 配置 `publicUrl`。手动安装步骤如下：

1. 为自己控制的域名配置 DNS、TLS 和反向代理，保留原始 Host 并支持 WebSocket。
2. 确认实例能从 npm 获取 `npm:@xzzpig/pi-roam-public-url@0.1.0`，将该来源加入 `pi.json` 的 `plugins.sources`。插件默认启用。
3. 设置服务进程的环境变量 `ROAM_PUBLIC_URL=https://roam.example.org`，重启服务。修改或移除变量后也需重启。

`ROAM_PUBLIC_URL` 接受单个 HTTPS 域名，例如 `https://roam.example.org:8443/`，端口和末尾 `/` 可省略。国际化域名请用 Punycode（如 `https://example.xn--p1ai`）。

变量未设置或留空时，插件跳过授权。通过 Helm 启用 `publicUrl` 时必须填写地址。

## 从手动授权迁移

手动授权与插件授权可以并存。Roam 1.11.0 采用首个注册的同类公开地址。

1. 保留本机登录入口，在 Settings → Public address 核对已有域名。
2. 启用插件并测试新域名。从本机页面生成邀请和设备登录链接，检查其中的域名。
3. 按需手动移除旧域名，再次检查链接。
