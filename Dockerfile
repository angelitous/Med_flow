# Build dependencies in a disposable Node image; do not ship its shell or package manager.
FROM node:22-trixie-slim AS build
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

# Distroless Node 22 on Debian 13, running as its built-in nonroot user.
FROM gcr.io/distroless/nodejs22-debian13:nonroot AS runtime
ENV NODE_ENV=production
ENV PORT=4173
WORKDIR /app

COPY --from=build --chown=65532:65532 /app/package.json ./package.json
COPY --from=build --chown=65532:65532 /app/node_modules ./node_modules
COPY --from=build --chown=65532:65532 /app/src ./src
COPY --from=build --chown=65532:65532 /app/public ./public
COPY --from=build --chown=65532:65532 /app/contracts ./contracts
COPY --from=build --chown=65532:65532 /app/db ./db
COPY --from=build --chown=65532:65532 /app/scripts ./scripts

EXPOSE 4173

HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD ["/nodejs/bin/node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 4173) + '/healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

CMD ["src/server.js"]
