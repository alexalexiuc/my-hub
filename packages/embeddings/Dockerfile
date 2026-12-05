# Debian (glibc), not Alpine: the model runs on onnxruntime-node, which ships glibc-only native binaries. Keep builder
# and runner on the same libc so installed native deps match. Only this image carries the model and its runtime;
# mcp-server reaches it over the internal network (EMBEDDINGS_URL).
FROM node:26-bookworm-slim AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
# Node 25+ no longer bundles Corepack; install it to keep pnpm pinned by package.json "packageManager".
RUN npm install -g corepack@0.36.0 && corepack enable

FROM base AS fetcher
WORKDIR /app
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
  pnpm fetch

FROM fetcher AS builder
WORKDIR /app
ENV CI=true
COPY . .
# Debian, so BuildKit cannot reuse the Alpine images' install/build prefix: this image runs its own, and installs only
# what it builds (embeddings and its workspace deps), not the whole monorepo.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
  pnpm install --filter @my-hub/embeddings...

RUN pnpm --filter @my-hub/shared build
RUN pnpm --filter @my-hub/embeddings build

RUN pnpm --filter @my-hub/embeddings deploy --prod --legacy /prod/embeddings

FROM base AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV EMBEDDINGS_HOST=0.0.0.0
ENV EMBEDDINGS_CACHE_DIR=/app/data/model-cache

# Before the COPY lines, which change on every build, so these layers stay cached.
# ca-certificates: the first start downloads the model from huggingface.co.
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates \
  && rm -rf /var/lib/apt/lists/*
# Owned by `node` so a fresh named volume mounted here is writable.
RUN mkdir -p /app/data/model-cache && chown node:node /app/data/model-cache

COPY --from=builder /prod/embeddings/dist ./dist
COPY --from=builder /prod/embeddings/node_modules ./node_modules
COPY --from=builder /prod/embeddings/package.json ./package.json

EXPOSE 3002
USER node
# Healthy once the model is loaded (the first start downloads ~120 MB).
HEALTHCHECK --interval=10s --timeout=5s --start-period=180s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3002/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "dist/main.js"]
