# 用 Docker 运行 Pi Roam

使用 Kubernetes 时请看 [Helm 安装指南](kubernetes.md)。以下示例从仓库根目录构建镜像，通过已有的 HTTPS 反向代理访问 Roam。

## 准备与启动

1. 将代理接入私有网络 `my-private-network`，配置 DNS 和证书。上游指向 `http://my-roam:8799`，保留原始 Host，启用 WebSocket。
2. 在当前目录的 `pi.json` 中加入 [Public URL 插件来源](../plugins/public-url/README.md)，确保容器可访问对应 npm 包。
3. 检查挂载权限：容器内 `pi.json` 的属主为 UID 0 或 1000，UID 1000 可读，组和其他用户不可写。数据卷须允许 UID 1000 写入。

将示例网络和域名替换为自己的配置：

```sh
docker build --build-arg APP_VERSION=1.11.0 -t roam:local docker
docker run -d --name my-roam --network my-private-network \
  -v roam-data:/home/node/data \
  -v "$PWD/pi.json:/home/node/.config/pi/server/default/pi.json:ro" \
  -e ROAM_PUBLIC_URL=https://roam.example.org roam:local
docker inspect --format '{{.State.Health.Status}}' my-roam
```

状态为 `starting` 时稍后再查。等到 `healthy` 后运行 `docker exec my-roam pi-roam plugin list`，确认 `xzzpig.public-url` 为 `on`。核对 HTTPS 证书、代理目标和域名访问后，在可信终端运行 `docker exec my-roam pi-roam` 获取所有者链接。

打开前，只将 `http://127.0.0.1:8799` 替换为已核实的 HTTPS 地址，保留路径、`#` 和后面的全部内容。链接仅限本人使用，请勿分享或记录。链接 10 分钟内有效，使用一次或重新生成后失效。

`roam-data` 保存 `/home/node/data`。升级前备份数据卷和 `pi.json`，停止旧容器后再挂载同一卷。

## 监听与旧版迁移

`tini` 直接启动 `pi-roam server --port 8799`。启动参数优先于 `pi.json` 的端口设置。主服务默认监听 `0.0.0.0:8799`。

- 升级时同步更新镜像和 Chart，使用新镜像标签。旧端口映射 `8799:8080` 改为 `8799:8799`，反向代理的上游端口改为 `8799`。Kubernetes Service 默认端口也为 `8799`；沿用 `80` 请设置 `service.port=80`。
- Roam 按接收连接的接口、Host 和端口识别本机访问。Docker 映射到宿主机 `127.0.0.1` 仍可能返回 403。容器外访问请使用已授权域名和保留原始 Host 的代理。
- 仅供容器内访问时，加 `-e ROAM_BIND_HOST=127.0.0.1`（Helm 使用 `env`）。此时容器内探针仍可通过，但端口映射、Service 和 Ingress 无法连接。默认健康检查要求回环接口 `127.0.0.1:8799` 返回 HTTP 200。

## 镜像内容与 Pi Browser

镜像基于 Node 26 Bookworm slim，包含 Git、SSH 客户端、curl、CA 证书、ps、xz、unzip 和 tini。需要 Python、编译工具链或浏览器时请另行安装。

访问 Roam 网页只需客户端浏览器。在容器中运行 Pi Browser 需准备 Chromium 和[系统依赖](https://packages.debian.org/bookworm/chromium)。请核对安装器对目标架构（尤其是 arm64）的支持，在目标运行时验证[沙箱兼容性](https://github.com/forge-z/pi-roam-docker/blob/fe784a8ffa2b63ae2dca388044b5a87b357238f3/security/README.md)，保留非 root 和浏览器沙箱设置。

## 维护：构建、发布与验证

使用支持目标架构的构建器，分别指定 `--platform linux/amd64` 和 `--platform linux/arm64` 及不同镜像标签。用 `--build-arg VCS_REF="$(git rev-parse HEAD)"` 记录提交。

[构建补丁](../docker/patch-roam.mjs) 修改镜像内 `@earendil-works/pi-roam` 的 `dist/main.js`，让主服务读取 `ROAM_BIND_HOST`，所有者链接改由 CLI 按需生成。

升级时先检查上游是否已提供等价的原生选项。否则复核新版本 CLI 的实际入口、主监听器和启动输出，确认其他服务不受影响，再更新匹配上下文和**未修改产物**的 SHA-256。两处均须唯一匹配，摘要变化或语法检查失败会中止构建；不要只更新摘要跳过审查。重建两种架构并运行 `bash scripts/check-roam-image.sh roam:local 1.11.0`（替换为目标镜像和版本），复测绑定范围、授权域名、未知 Host、按需登录、WebSocket 和升级持久化。

相关 PR 对比目标分支的基线 SHA，即使版本未变也在原生 amd64 和 arm64 Runner 上运行镜像冒烟测试，不推送。正式镜像发布时，两架构通过后才由发布任务合并镜像并发布 Chart。

推送到 main 并修改 `charts/roam/Chart.yaml` 后，[工作流](../.github/workflows/roam.yml) 比较推送前后的版本，需要 GitHub Actions 有 `packages: write` 权限：

- 首次加入 Chart 或同时更新两个版本：先发布 `ghcr.io/xzzpig/oh-my-roam/roam:<appVersion>` 的 amd64 和 arm64 镜像，再发布 OCI Chart。
- 只递增 `version`：确认对应的正式镜像可用后，仅发布 Chart。版本未变：不发布。修改 `appVersion` 却没有递增 `version`：检查失败。
- `version` 用 `X.Y.Z`。只修订镜像时也要更新两个字段，例如 `appVersion: "1.11.0-r1"` 和 `version: 0.1.1`，仍安装上游 `1.11.0`。

`appVersion` 不可回退；同一上游版本按数字修订号递增（无后缀视为 0，`-r10` 晚于 `-r9`）。已有正式镜像标签不重新发布，无法确认标签不存在时停止。

本地运行 `bash scripts/check-roam-chart.sh`、`bash scripts/roam-release.sh --test` 和 `actionlint .github/workflows/roam.yml`。在临时集群验证持久化时，可用 `kubectl -n roam exec deploy/my-roam -- touch /home/node/data/probe` 写入标记，升级后删除该实例的 Pod，等新 Pod 就绪，再用 `kubectl -n roam exec deploy/my-roam -- test -f /home/node/data/probe` 验证。
