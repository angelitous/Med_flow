# Build and run on the same supported musl-based Node LTS runtime.
# The application dependencies are pure JavaScript; no native addon crosses libc boundaries.
FROM node:26.15.1-alpine3.25 AS build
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

# Node 26 is Active LTS; Alpine 3.24 is supported and uses musl rather than the
# vulnerable Debian 13 glibc build. Keep the runtime non-root and remove npm tooling.
FROM node:26.15.1-alpine3.25 AS runtime
ENV NODE_ENV=production
ENV PORT=4173
WORKDIR /app

RUN apk upgrade --no-cache \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
    && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack

COPY --from=build --chown=node:node /app/package.json ./package.json
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/src ./src
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/contracts ./contracts
COPY --from=build --chown=node:node /app/db ./db
COPY --from=build --chown=node:node /app/scripts ./scripts

USER node
EXPOSE 4173

ENTRYPOINT ["node"]
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + (process.env.PORT || 4173) + '/healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]

CMD ["src/server.js"]
