FROM node:26-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates curl git openssh-client procps tini xz-utils unzip \
    && rm -rf /var/lib/apt/lists/*

FROM base AS install
ARG APP_VERSION=1.11.0
ARG TARGETARCH
WORKDIR /opt/roam
RUN set -eu; \
    node -e 'if (!/^\d+\.\d+\.\d+(-r[1-9]\d*)?$/.test(process.env.APP_VERSION)) process.exit(1)'; \
    case "$TARGETARCH" in amd64) cpu=x64;; arm64) cpu=arm64;; *) exit 1;; esac; \
    test "$(node -p process.arch)" = "$cpu"; \
    version="${APP_VERSION%-r*}"; \
    npm install --engine-strict --ignore-scripts --no-audit --no-fund "@earendil-works/pi-roam@$version"; \
    test "$(node_modules/.bin/pi-roam --version)" = "$version"; \
    node_modules/@esbuild/linux-$cpu/bin/esbuild --version

COPY patch-roam.mjs /tmp/patch-roam.mjs
RUN node /tmp/patch-roam.mjs && node --check node_modules/@earendil-works/pi-roam/dist/main.js

FROM base
ARG APP_VERSION=1.11.0
ARG VCS_REF=unknown
LABEL org.opencontainers.image.source="https://github.com/xzzpig/oh-my-roam" \
      org.opencontainers.image.version="$APP_VERSION" \
      org.opencontainers.image.revision="$VCS_REF"
COPY --from=install /opt/roam /opt/roam
ENV PATH="/opt/roam/node_modules/.bin:$PATH" XDG_DATA_HOME=/home/node/data
ENV ROAM_BIND_HOST=0.0.0.0
USER node
WORKDIR /home/node/data
WORKDIR /home/node
EXPOSE 8799
HEALTHCHECK --start-period=90s --interval=15s --timeout=5s --retries=4 \
    CMD test "$(curl --noproxy '*' -sS --max-time 4 -o /dev/null -w '%{http_code}' -H 'Host: 127.0.0.1:8799' http://127.0.0.1:8799/)" = 200
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["pi-roam", "server", "--port", "8799"]
