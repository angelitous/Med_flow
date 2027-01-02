# Build dependencies in a disposable Node image; do not ship its shell or package manager.
FROM node:26-trixie-slim AS build
ENV NODE_ENV=production
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund \
    && npm cache clean --force

COPY src ./src
COPY public ./public
COPY contracts ./contracts
COPY db ./db
COPY scripts ./scripts
COPY simulation/strategic/engine.js ./simulation/strategic/engine.js
COPY simulation/strategic/government/queretaro-config.js ./simulation/strategic/government/queretaro-config.js
COPY simulation/strategic/government/queretaro-reference.js ./simulation/strategic/government/queretaro-reference.js
COPY simulation/strategic/fixtures/synthetic-hospital.json ./simulation/strategic/fixtures/synthetic-hospital.json
RUN mkdir -p /var/lib/medflow-demo-media && chown 65532:65532 /var/lib/medflow-demo-media

# Distroless Node 26 on Debian 13, running as its built-in nonroot user.
FROM gcr.io/distroless/nodejs26-debian13:nonroot AS runtime
ARG MEDFLOW_GIT_COMMIT=not-provided
USER 65532:65532
ENV MEDFLOW_GIT_COMMIT=${MEDFLOW_GIT_COMMIT}
ENV NODE_ENV=production
ENV PORT=4173
ENV LANG=C.UTF-8
ENV LC_ALL=C.UTF-8
WORKDIR /app

COPY --from=build --chown=65532:65532 /app/package.json ./package.json
COPY --from=build --chown=65532:65532 /app/node_modules ./node_modules
COPY --from=build --chown=65532:65532 /app/src ./src
COPY --from=build --chown=65532:65532 /app/public ./public
COPY --from=build --chown=65532:65532 /app/contracts ./contracts
COPY --from=build --chown=65532:65532 /app/db ./db
COPY --from=build --chown=65532:65532 /app/scripts ./scripts
COPY --from=build --chown=65532:65532 /app/simulation/strategic/engine.js ./simulation/strategic/engine.js
COPY --from=build --chown=65532:65532 /app/simulation/strategic/government/queretaro-config.js ./simulation/strategic/government/queretaro-config.js
COPY --from=build --chown=65532:65532 /app/simulation/strategic/government/queretaro-reference.js ./simulation/strategic/government/queretaro-reference.js
COPY --from=build --chown=65532:65532 /app/simulation/strategic/fixtures/synthetic-hospital.json ./simulation/strategic/fixtures/synthetic-hospital.json
COPY --from=build --chown=65532:65532 /var/lib/medflow-demo-media /var/lib/medflow-demo-media

EXPOSE 4173

HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD ["/nodejs/bin/node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 4173) + '/healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

CMD ["src/server.js"]

# A temporary audit image probes whether the shipped runtime can resolve the
# only locale that selects the vulnerable CP1255 conversion path. The probe
# is not copied into the production image.
FROM node:26-trixie-slim AS glibc-locale-probe-build
RUN apt-get update \
    && apt-get install -y --no-install-recommends gcc libc6-dev \
    && rm -rf /var/lib/apt/lists/*
COPY security/glibc-locale-probe.c /tmp/glibc-locale-probe.c
RUN gcc -O2 -Wall -Wextra -Werror \
    -o /usr/local/bin/glibc-locale-probe /tmp/glibc-locale-probe.c

FROM runtime AS glibc-locale-audit
COPY --from=glibc-locale-probe-build /usr/local/bin/glibc-locale-probe /usr/local/bin/glibc-locale-probe
ENTRYPOINT ["/usr/local/bin/glibc-locale-probe"]

# Preserve the production runtime as the default Docker build target.
FROM runtime AS final
