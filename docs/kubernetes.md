# 在 Kubernetes 上部署 Pi Roam

每个 Helm release 部署一个单用户实例，默认使用单副本 Deployment、ClusterIP Service 和 10Gi ReadWriteOnce PVC。

## 安装

以下命令使用 release `my` 和命名空间 `roam`。准备默认 StorageClass，或在安装时指定 `--set persistence.storageClass=fast`（替换为实际名称）。复用已有卷请指定 `--set persistence.existingClaim=roam-data`。仅临时试用可选 `--set persistence.enabled=false`，**Pod 被替换时数据会丢失**。

### 从 GHCR 安装

安装前运行 `kubectl config current-context` 核对目标集群。Chart 发布后可用 Helm 3.8+ 安装。私有包需要先让 Helm 登录 GHCR，并通过 `imagePullSecrets` 或 ServiceAccount 授予集群镜像拉取权限。

```sh
chart=oci://ghcr.io/xzzpig/oh-my-roam/charts/roam
helm install my "$chart" --version 0.1.3 -n roam --create-namespace --wait --timeout 10m
```

### 从源码在 kind 试用

在仓库根目录使用独立的临时 kubeconfig：

```sh
docker build --build-arg APP_VERSION=1.11.0 -t roam:local docker
export KUBECONFIG=$(mktemp -d)/config
kind create cluster --name roam-demo
kubectl config current-context # 确认输出 kind-roam-demo
kind load docker-image roam:local --name roam-demo
helm install my charts/roam -n roam --create-namespace --wait \
  --set image.repository=roam,image.tag=local
```

## 首次登录

使用 kind 示例时，换终端后请先指定原临时 `KUBECONFIG` 并核对集群。

先选一种登录方式：

- **本机登录**：适合首次安装和手动添加域名。
- **域名登录**：先完成[域名授权](#域名访问)，核实自己控制的 HTTPS 域名、证书和代理目标，确认页面可访问。使用插件时，运行 `kubectl -n roam exec deploy/my-roam -- pi-roam plugin list`，检查 `xzzpig.public-url` 为 `on`。

限制 `pods/exec` 权限。Pod 就绪后获取所有者链接，**仅限本人使用，请勿分享或记录**。链接有效期 10 分钟，只能使用一次，重新生成会使旧链接失效。

```sh
kubectl -n roam exec deploy/my-roam -- pi-roam
```

**本机登录**：在同一终端启动转发，连接就绪后打开原链接。

```sh
kubectl -n roam port-forward service/my-roam 8799:8799
```

**域名登录**：打开链接前，仅将 `http://127.0.0.1:8799` 换成已核实的 HTTPS 地址，保留路径、`#` 及其后的全部内容。已在本机登录时也可使用“登录另一台设备”。

## 域名访问

配置 DNS 和 Ingress 控制器，确保代理支持 WebSocket 并保留原始 Host。在 `ingress.hosts` 中填写域名，推荐使用路径 `/` 和 `pathType: Prefix`。

按证书来源配置 `ingress.tls`：

- **Traefik 默认证书**：只填 `hosts` 即可。
- **已有证书**：用 `secretName` 引用同命名空间的 Secret。
- **cert-manager 自动签发**：参照[生产示例](roam-production.yaml)填写 `hosts` 和 `secretName`。

在 Roam 中授权对外域名：

- **手动授权**：首次安装先关闭 Ingress。本机登录后在 Settings → Public address 添加域名，再启用 Ingress。
- **Public URL 插件**：适用于单个 HTTPS 域名。确认 Pod 能从 npm 获取下列版本，在 values 中单独启用 `publicUrl`，填写与 Ingress 对应的 HTTPS 地址：

```yaml
publicUrl:
  enabled: true
  url: https://roam.example.org
```

使用 `config.pi` 时，Chart 自动加入下列来源并去重，指定其他版本会报冲突。使用外部 Secret 或 ConfigMap 时，请自行把来源合入 `pi.json`，启用和停用时自行维护该列表。

```json
{
  "plugins": { "sources": ["npm:@xzzpig/pi-roam-public-url@0.1.0"] }
}
```

已有手动授权？请按[域名迁移步骤](../plugins/public-url/README.md#从手动授权迁移)核对邀请和设备链接。

## 生产配置示例

编辑[生产示例](roam-production.yaml)，按集群调整存储类、域名、证书签发器、镜像拉取 Secret 和资源配额。以下命令使用本地 Chart 和修改后的示例文件。

在 `roam` 命名空间准备 `roam-config` Secret（键 `pi.json`）。自定义模型时另建 `roam-models` Secret（键 `models.json`，最小内容 `{"providers":{}}`）；否则移除示例中的 `extraVolumes` 和 `extraVolumeMounts`。

使用插件时，先配置 `roam-config` 中的来源和 values 中的 `publicUrl`，首次安装即可启用 Ingress。下例采用手动授权，先关闭 Ingress：

```sh
helm install my charts/roam -n roam -f docs/roam-production.yaml --set ingress.enabled=false --wait
```

完成本机登录并添加域名后，结束端口转发，再启用 Ingress：

```sh
helm upgrade my charts/roam -n roam -f docs/roam-production.yaml --wait
```

### 常用参数

- `persistence.size` 设置存储容量，支持 `10Gi` 等容量字符串或整数字节数。
- `image.repository`、`image.tag`、`image.pullPolicy` 控制镜像。默认使用 appVersion 和 IfNotPresent。`nameOverride` 替换名称后缀，`fullnameOverride` 替换完整名称。本文命令使用默认的 `my-roam`，覆盖名称或 `service.port` 后请以 `helm get notes my -n roam` 为准。
- `commonLabels`、`podLabels`、`podAnnotations` 用于接入集群管理工具，内置选择器不随自定义标签改变。`resources`、`nodeSelector`、`tolerations`、`affinity`、`priorityClassName` 均按 Kubernetes 原生格式填写，默认不设资源限制和调度偏好。
- `podSecurityContext` 和 `securityContext` 分别控制 Pod 与容器。默认 UID/GID 1000、非 root、RuntimeDefault、移除所有 capabilities、禁止提权。可指定已有 `serviceAccountName`，不自动挂载 API Token。默认根文件系统可写，启用只读前需为运行时写入路径准备卷。
- `startupProbe`、`readinessProbe` 默认开启，`livenessProbe` 默认关闭。可调 `enabled`、`periodSeconds`、`timeoutSeconds` 和 `failureThreshold`。探针通过 `exec` 在容器内用 curl 访问 `http://127.0.0.1:8799/`，仅接受 HTTP 200。`terminationGracePeriodSeconds` 默认 30 秒。
- `env`、`envFrom` 和额外卷使用原生格式。敏感信息使用 Secret 引用。不要覆盖 Roam 数据目录、`pi.json` 或应用安装路径。`service.type` 支持 ClusterIP、NodePort、LoadBalancer，`service.annotations` 与 `ingress.annotations` 分别配置；对外暴露前先确认访问控制和 TLS。

## 从 Chart 0.1.0 升级到 0.1.1

升级前在完整的 release values 中替换旧键，移除旧字段后再执行下节的升级命令。不要用 `--reuse-values` 合并旧配置。

| 原配置                       | 新配置                                                                                     |
| ---------------------------- | ------------------------------------------------------------------------------------------ |
| `persistence.type: pvc`      | `persistence.enabled: true`（默认），保留原有卷和存储参数                                  |
| `persistence.type: emptyDir` | `persistence.enabled: false`，移除 `existingClaim`                                         |
| `ingress.host`               | `ingress.hosts[0].host`，并配置下列 `paths`                                                |
| `ingress.tlsSecret`          | `ingress.tls[0].secretName`，在同一项的 `hosts` 列出证书域名；不用 TLS 时保留 `tls: []`    |
| Service 默认端口 `80`        | 默认改为 `8799`。已有客户端需要 `80` 时显式设置 `service.port: 80`，端口转发使用 `8799:80` |

例如，将原单域名和证书配置改为：

```yaml
ingress:
  enabled: true
  hosts:
    - host: roam.example.org
      paths:
        - path: /
          pathType: Prefix
  tls:
    - secretName: roam-tls
      hosts: [roam.example.org]
```

## 配置与升级

升级前准备完整的 `values.yaml`，保留安装时通过 `--set` 指定的镜像、拉取凭据引用、存储等参数。变更存储时需另行迁移数据。参见[默认值](../charts/roam/values.yaml)。

- **Chart 生成配置**：将下列 `config.pi` 片段合入完整文件。Chart 根据内容生成 `pi.json`，变更后自动替换 Pod。只安装可信插件，凭据放在 Secret 中。
- **外部配置**：改用同命名空间的 `config.existingSecret` 或 `config.existingConfigMap`，通过 `config.key` 指定键（默认 `pi.json`）。外部文件通过 `subPath` 挂载，更新后请递增 `config.revision`（如 `"1"` 改为 `"2"`）再升级。
- **切换来源**：从完整文件中移除旧来源，避免用 `--reuse-values` 合并旧配置。

```yaml
config:
  pi:
    plugins:
      sources: [] # 例如在对应版本已发布时填入 ["npm:@xzzpig/pi-roam-axonhub@0.1.0"]
      "on": []
      "off": []
      updateChecks: false
```

将版本替换为目标版本。Deployment 使用 Recreate，替换 Pod 时服务会短暂中断。

```sh
helm upgrade my "$chart" --version 0.1.3 -n roam -f values.yaml --wait
kubectl -n roam exec deploy/my-roam -- pi-roam config check
```

本地 Chart 用 `helm upgrade my charts/roam -n roam -f values.yaml --wait`。

**回滚**：先确认数据格式兼容。运行 `helm history my -n roam` 查找历史修订，再执行 `helm rollback my <修订号> -n roam --wait`。也可在完整 values 中指定兼容的已发布 `image.tag`。

### 恢复已有 PVC 的密钥权限

从 Chart 0.1.3 起，`podSecurityContext.fsGroupChangePolicy` 默认为 `OnRootMismatch`。在由 kubelet 管理卷权限的存储上，卷根目录的属组和权限符合要求时，重新挂载会跳过递归改权。

如果旧卷上的密钥目录和 `key` 已变成 `2770` 和 `0660`，升级后在默认实例执行一次：

```sh
kubectl -n roam exec deploy/my-roam -- sh -ec '
  for dir in /home/node/data/pi/pis/.default.secrets-key-*; do
    [ -d "$dir" ] && [ ! -L "$dir" ] || continue
    [ -f "$dir/key" ] && [ ! -L "$dir/key" ] || continue
    chmod 00700 "$dir"
    if [ "$(stat -c %a "$dir/key")" = 660 ]; then chmod 0600 "$dir/key"; fi
    stat -c "%F %a" "$dir" "$dir/key"
  done
'
```

确认目录为 `700`、文件为 `600` 或 `400`，然后重试保存凭据。

## 持久化工作区

在同一命名空间创建 UID 1000 可写的 `roam-workspace` PVC。挂载后将会话工作路径设为 `/home/node/workspace`。

**Helm 会整体替换列表。** 若已有 `models.json` 等挂载，请先将[工作区示例](roam-workspace.yaml)中的 `extraVolumes` 和 `extraVolumeMounts` 分别合入完整 values，按上节升级。

仅在本地 Chart 版本相同、配置来源不变且没有其他额外挂载时，直接执行：

```sh
helm upgrade my charts/roam -n roam --reuse-values -f docs/roam-workspace.yaml --wait
```

## 卸载与恢复

`helm uninstall my -n roam` 保留 Chart 默认创建的 `my-roam` PVC。它保存 `/home/node/data` 下的登录状态、会话和插件副本。其他路径请单独备份。重新安装时加 `--set persistence.existingClaim=my-roam`，确保同一卷只有一个实例写入。

删除 PVC、命名空间或集群前先备份数据。仅清理上述临时 kind 示例时执行 `kind delete cluster --name roam-demo`。

镜像端口迁移、Pi Browser 和发布流程见 [Docker 指南](docker.md)。
