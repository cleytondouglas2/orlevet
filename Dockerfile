FROM node:24-bookworm-slim AS tico-runtime
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl \
    && rm -rf /var/lib/apt/lists/*
COPY scripts/install-tico-runtime.sh /usr/local/bin/install-tico-runtime
RUN sh /usr/local/bin/install-tico-runtime /opt/tico

FROM node:24-bookworm-slim
ENV NODE_ENV=production PORT=3000 DATABASE_PATH=/app/data/orlevet.sqlite TICO_RUNTIME_ROOT=/opt/tico
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends libcurl4 libgomp1 util-linux espeak-ng \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /app/data && chown node:node /app/data
COPY --from=tico-runtime /opt/tico /opt/tico
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY --chown=node:node src ./src
COPY --chown=node:node public ./public
COPY --chown=node:node migrations ./migrations
USER node
EXPOSE 3000
VOLUME ["/app/data"]
HEALTHCHECK --interval=30s --timeout=4s CMD node -e "fetch('http://127.0.0.1:3000/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node","src/server.js"]
