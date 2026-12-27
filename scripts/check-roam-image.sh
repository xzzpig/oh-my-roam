#!/usr/bin/env bash
set -euo pipefail
image=${1:?image}
version=${2:?appVersion}
owner_link() { [[ $1 == *'/_pi-roam/sign-in/owner/#'* ]]; }
if owner_link 'Documentation: https://example.org/docs'; then exit 1; fi
owner_link 'Open http://localhost:8799/_pi-roam/sign-in/owner/#synthetic'
echo 'Owner link and ordinary URL checks passed'
volume=$(docker volume create)
id=''
cleanup() {
  if [[ -n $id ]]; then docker rm -f "$id" >/dev/null; fi
  docker volume rm "$volume" >/dev/null
}
trap cleanup EXIT
start() {
  id=$(docker run -d --health-interval=2s --health-start-period=1s --health-retries=2 -v "$volume:/home/node/data" "$@" "$image")
  for _ in {1..90}; do
    [[ $(docker inspect -f '{{.State.Health.Status}}' "$id") == healthy ]] && { echo "Container healthy"; return 0; }
    sleep 2
  done
  return 1
}
stop() {
  docker stop -t 30 "$id" >/dev/null
  [[ $(docker inspect -f '{{.State.ExitCode}}' "$id") == 0 ]]
  echo "Stopped with exit code 0"
  logs=$(docker logs "$id" 2>&1)
  if owner_link "$logs"; then echo "Owner link in logs" >&2; exit 1; fi
  echo "No login URL in logs"
  docker rm "$id" >/dev/null
  id=''
}
# The healthcheck must reach Roam even with a broken outbound proxy.
start -e http_proxy=http://127.0.0.1:1 -e NO_PROXY= -e no_proxy=
[[ $(docker exec "$id" pi-roam --version) == "${version%-r*}" ]]
docker exec "$id" sh -ec 'for tool in git ssh curl ps xz unzip tini; do command -v "$tool"; done; test -s /etc/ssl/certs/ca-certificates.crt; test "$(id -u)" = 1000'
status() {
  docker exec "$id" curl --noproxy '*' -s -w '%{http_code}' --max-time 5 -o /dev/null "http://$1:8799/"
}
container_ip() {
  docker inspect -f '{{.NetworkSettings.Networks.bridge.IPAddress}}' "$id"
}
[[ $(status 127.0.0.1) == 200 ]]
[[ $(status "$(container_ip)") == 403 ]]
echo 'Loopback HTTP 200; unapproved container IP Host HTTP 403'
docker exec "$id" touch /home/node/data/marker
stop
start -e ROAM_BIND_HOST=127.0.0.1
[[ $(status 127.0.0.1) == 200 ]]
if status "$(container_ip)" >/dev/null; then exit 1; else [[ $? == 7 ]]; fi
echo 'Loopback-only: HTTP 200 locally, non-loopback connection refused'
docker exec "$id" test -f /home/node/data/marker
echo "Data marker preserved after recreation"
stop
id=$(docker run -d --health-start-period=1s --health-interval=1s --health-retries=1 "$image" node -e 'require("http").createServer((q,r)=>r.writeHead(403).end()).listen(8799)')
for _ in {1..15}; do
  [[ $(docker inspect -f '{{.State.Health.Status}}' "$id") == unhealthy ]] && break
  sleep 1
done
[[ $(docker exec "$id" curl -sS -o /dev/null -w '%{http_code}' http://127.0.0.1:8799/) == 403 ]]
[[ $(docker inspect -f '{{.State.Health.Status}}' "$id") == unhealthy ]]
echo 'HTTP 403 correctly reported unhealthy'
