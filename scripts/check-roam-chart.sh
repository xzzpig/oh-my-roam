#!/usr/bin/env bash
set -euo pipefail
chart=charts/roam
helm lint "$chart"
render() { helm template test "$chart" "$@"; }
expect() {
  local manifest=$1 item
  shift
  for item; do
    grep -Fq -- "$item" <<<"$manifest" || { echo "Missing: $item" >&2; exit 1; }
  done
}
reject() {
  local args=$1 reason=$2 error
  if error=$(render --set "$args" 2>&1); then
    echo "Unexpectedly accepted: $args" >&2
    exit 1
  fi
  # Helm reports schema paths as /service/port or service.port.
  if [[ $reason == /* ]]; then error=${error//./\/}; reason=${reason#/}; fi
  expect "$error" "$reason" "${@:3}"
}
suffix=$(render --set nameOverride=2nd)
full=$(render --set fullnameOverride=test-2nd)
[[ $suffix == "$full" ]]
reject fullnameOverride=2nd /fullnameOverride
defaults=$(render)
expect "$defaults" 'kind: PersistentVolumeClaim' 'kind: ConfigMap' 'type: Recreate' 'type: "ClusterIP"' 'replicas: 1'
if grep -q 'kind: Ingress' <<<"$defaults"; then exit 1; fi
expect "$(render --set config.pi.plugins.updateChecks=false)" 'updateChecks'
expect "$(render --set persistence.storageClass=fast,persistence.size=2Gi)" 'storageClassName: "fast"'
output=$(render -s templates/pvc.yaml -f - <<'YAML'
persistence:
  size: 1073741824
  accessModes: [ReadWriteMany]
YAML
)
expect "$output" 'storage: 1073741824' 'accessModes: ["ReadWriteMany"]'
for key in existingSecret existingConfigMap; do
  output=$(render --set "config.$key=my-config,persistence.existingClaim=my-data")
  expect "$output" '"my-config"' 'claimName: "my-data"'
  if grep -Eq '^kind: (ConfigMap|PersistentVolumeClaim)' <<<"$output"; then exit 1; fi
done
for pair in existingConfigMap=a,config.existingSecret=b pi.port=8799,config.existingSecret=b pi.port=8799,config.existingConfigMap=a; do
  reject "config.$pair" "mutually exclusive"
done
route='ingress.enabled=true,ingress.hosts[0].host=a.example.org,ingress.hosts[0].paths[0].path=/,ingress.hosts[0].paths[0].pathType=Prefix'
output=$(render --set "$route")
expect "$output" 'kind: Ingress' 'host: "a.example.org"' 'path: "/"' 'pathType: "Prefix"'
[[ $output != *'tls:'* ]]
output=$(render -s templates/ingress.yaml --set "$route,ingress.className=traefik,ingress.tls[0].hosts[0]=a.example.org")
expect "$output" 'ingressClassName: "traefik"' 'tls:' '- a.example.org'
[[ $output != *'secretName:'* ]]
optional=$(render -s templates/ingress.yaml --set 'ingress.enabled=true,ingress.annotations.example=custom' \
  --set 'ingress.hosts[0].paths[0].pathType=ImplementationSpecific,ingress.tls[0].secretName=wildcard-tls')
expect "$optional" 'example: custom' 'secretName: wildcard-tls' 'pathType: "ImplementationSpecific"' 'name: http'
[[ $optional != *'host:'* && $optional != *'hosts:'* && $optional != *'path:'* ]]
multi=$(render -s templates/ingress.yaml --set "$route" \
  --set 'ingress.hosts[0].paths[1].path=/status,ingress.hosts[0].paths[1].pathType=Exact' \
  --set 'ingress.hosts[1].host=b.example.org,ingress.hosts[1].paths[0].path=/,ingress.hosts[1].paths[0].pathType=Prefix' \
  --set 'ingress.tls[0].hosts[0]=a.example.org,ingress.tls[0].secretName=a-tls' \
  --set 'ingress.tls[1].hosts[0]=b.example.org,ingress.tls[1].secretName=b-tls')
expect "$multi" 'host: "a.example.org"' 'host: "b.example.org"' 'path: "/status"' 'pathType: "Exact"' \
  'secretName: a-tls' 'secretName: b-tls' '- a.example.org' '- b.example.org'
[[ $(grep -c 'name: "test-roam"' <<<"${multi#*rules:}") == 3 ]]
[[ $(grep -c 'name: http' <<<"$multi") == 3 ]]

expect "$defaults" 'imagePullPolicy: "IfNotPresent"' 'terminationGracePeriodSeconds: 30' \
  'startupProbe:' 'readinessProbe:' 'runAsNonRoot: true' 'runAsUser: 1000' \
  'fsGroup: 1000' 'fsGroupChangePolicy: OnRootMismatch' \
  'RuntimeDefault' 'allowPrivilegeEscalation: false' '- ALL' 'automountServiceAccountToken: false' \
  'helm.sh/resource-policy: keep' 'storage: "10Gi"' 'ReadWriteOnce'
[[ $(grep -c '127.0.0.1:8799' <<<"$defaults") == 2 ]]
expect "$defaults" "containerPort: 8799" "port: 8799" "targetPort: http" "exec:" "= 200"
expect "$(render --set service.port=80)" "port: 80" "targetPort: http"
expect "$(render --set 'env[0].name=ROAM_BIND_HOST,env[0].value=127.0.0.1')" "name: ROAM_BIND_HOST" "value: 127.0.0.1"
if grep -q 'livenessProbe:' <<<"$defaults"; then exit 1; fi
helm lint "$chart" -f docs/roam-production.yaml
prod=$(render -f docs/roam-production.yaml)
expect "$prod" 'cpu: 250m' 'memory: 2Gi' 'ghcr-pull' 'kubernetes.io/os: linux' \
  'roam-config' 'Asia/Shanghai' 'models.json' 'roam-models' 'letsencrypt-prod' 'roam-tls' 'ingressClassName: "nginx"' 'host: "roam.example.org"'
custom=$(render --set 'fullnameOverride=custom,image.tag=test,image.pullPolicy=Always,commonLabels.team=dev,podLabels.role=server,podAnnotations.key=value' \
  --set 'podSecurityContext.fsGroup=1200,podSecurityContext.fsGroupChangePolicy=Always,securityContext.readOnlyRootFilesystem=true,serviceAccountName=sa,priorityClassName=urgent' \
  --set 'envFrom[0].secretRef.name=app-env,tolerations[0].operator=Exists,affinity.nodeAffinity.requiredDuringSchedulingIgnoredDuringExecution.nodeSelectorTerms[0].matchExpressions[0].key=zone,affinity.nodeAffinity.requiredDuringSchedulingIgnoredDuringExecution.nodeSelectorTerms[0].matchExpressions[0].operator=Exists' \
  --set 'service.port=81,service.type=LoadBalancer,service.annotations.provider=example,persistence.enabled=false,livenessProbe.enabled=true,livenessProbe.timeoutSeconds=12')
expect "$custom" 'name: "custom"' 'imagePullPolicy: "Always"' 'team: dev' 'role: server' 'key: value' \
  'fsGroup: 1200' 'fsGroupChangePolicy: Always' 'readOnlyRootFilesystem: true' 'serviceAccountName:' 'urgent' 'app-env' \
  'operator: Exists' 'key: zone' 'port: 81' 'type: "LoadBalancer"' 'provider: example' 'emptyDir: {}' 'livenessProbe:' 'timeoutSeconds: 12'
if grep -q 'kind: PersistentVolumeClaim' <<<"$custom"; then exit 1; fi
checksum() {
  render --set "$1" | grep -E '^[[:space:]]*checksum/config: "[a-f0-9]{64}"$'
}
expect_change() {
  local before after
  before=$(checksum "$1")
  after=$(checksum "$2")
  [[ $before != "$after" ]] || { echo 'Expected config checksum to change' >&2; exit 1; }
}
expect_change config.pi.plugins.updateChecks=false config.pi.plugins.updateChecks=true
expect_change config.existingSecret=a config.existingSecret=b
expect_change config.existingSecret=cfg,config.key=a config.existingSecret=cfg,config.key=b
expect_change config.existingSecret=cfg,config.revision=a config.existingSecret=cfg,config.revision=b
for key in .pi.json -pi.json; do
  output=$(render --set "config.existingSecret=external,config.key=$key")
  expect "$output" "key: \"$key\"" 'path: pi.json'
done
for invalid in service.port=0 service.port=65536 service.port=http service.type=true image.pullPolicy=true ingress.tls=bad \
  startupProbe.periodSeconds=0 readinessProbe.failureThreshold=-1 livenessProbe.timeoutSeconds=0 \
  config.pi=bad config.key=bad/key persistence.enabled=other; do
  field=${invalid%%=*}
  reject "$invalid" "/${field//./\/}"
done
reject persistence.type=pvc persistence type
reject persistence.type=emptyDir,persistence.enabled=true persistence type
reject persistence.enabled=false,persistence.existingClaim=data 'persistence.existingClaim requires persistence.enabled=true'
reject ingres.enabled=true ingres
reject persistence.enbaled=false enbaled
reject ingress.hots=bad hots
reject "$route,ingress.hosts[0].paths[0].backend.service.name=other" backend
for key in host tlsSecret; do
  reject "ingress.$key=old" ingress "$key"
  reject "$route,ingress.$key=old" ingress "$key"
done
reject 'extraVolumes[0].name=data,extraVolumes[0].configMap.name=test' 'reserved or duplicate volume name'
volume='extraVolumes[0].name=x,extraVolumes[0].configMap.name=test,extraVolumeMounts[0].name=x'
expect "$(render --set "$volume,extraVolumeMounts[0].mountPath=/mnt/test")" 'mountPath: /mnt/test'
for path in /home/node/.config /home/node/data/ /opt/roam; do
  reject "$volume,extraVolumeMounts[0].mountPath=$path" 'mount overlaps Roam core path'
done
public=publicUrl.enabled=true,publicUrl.url=https://roam.example.org
source_url=npm:@xzzpig/pi-roam-public-url@0.1.0
[[ $defaults != *"$source_url"* ]]
# A chart-only release must not restart the single replica.
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
cp -R "$chart" "$tmp/roam"
pod_template() {
  helm template test "$1" --set "$public" -s templates/deployment.yaml | sed -n '/^  template:$/,$p'
}
original=$(pod_template "$chart")
expect "$original" 'checksum/config:'
sed -i 's/^version:.*/version: 999.0.0/' "$tmp/roam/Chart.yaml"
updated=$(pod_template "$tmp/roam")
[[ $original == "$updated" ]]
sed -i "s#$source_url#$source_url-r1#" "$tmp/roam/templates/_helpers.tpl"
updated=$(pod_template "$tmp/roam")
before=$(grep 'checksum/config:' <<<"$original")
after=$(grep 'checksum/config:' <<<"$updated")
[[ $before != "$after" ]]
for existing in '' ",config.pi.plugins.sources[1]=$source_url"; do
  output=$(render --set "$public,config.pi.plugins.sources[0]=npm:other$existing")
  expect "$output" 'npm:other' 'https://roam.example.org' "$source_url"
  [[ $(grep -oF "$source_url" <<<"$output" | wc -l) == 1 ]]
done
for key in existingConfigMap existingSecret; do
  output=$(render --set "$public,config.$key=external")
  expect "$output" 'https://roam.example.org' '"external"'
  [[ $output != *'kind: ConfigMap'* && $output != *"$source_url"* ]]
done
idn=publicUrl.enabled=true,publicUrl.url=https://example.xn--p1ai:65535
output=$(render --set "$idn")
expect "$output" 'https://example.xn--p1ai:65535'
for host in example.123 127.0.0.1 example.xn--abc-; do
  reject "publicUrl.enabled=true,publicUrl.url=https://$host" 'publicUrl.url requires a single HTTPS DNS origin'
done
for bad in 'publicUrl.enabled=true' 'publicUrl.enabled=true,publicUrl.url=http://a.test' "$public/path"; do
  reject "$bad" 'publicUrl.url requires a single HTTPS DNS origin'
done
reject "$public:65536" 'invalid publicUrl host or port'
reject "$public,env[0].name=ROAM_PUBLIC_URL" 'use publicUrl instead of env.ROAM_PUBLIC_URL'
reject "$public,config.pi.plugins.sources[0]=npm:@xzzpig/pi-roam-public-url@2" 'conflicting Public URL plugin version'
echo 'Roam chart checks passed'
