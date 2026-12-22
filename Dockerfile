FROM node:22-bookworm-slim

ENV NODE_ENV=production
ENV PORT=4173
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund     && npm cache clean --force

COPY src ./src
COPY public ./public
COPY contracts ./contracts
COPY db ./db
COPY scripts ./scripts

USER node
EXPOSE 4173

HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 4173) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "src/server.js"]
