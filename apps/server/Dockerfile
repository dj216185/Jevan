# Multi-stage: build the whole workspace, then ship a lean non-root runtime that
# serves the API *and* the built frontend on one port (same origin, no CORS).
#
# Build from the REPO ROOT:
#   docker build -f apps/server/Dockerfile -t jevan .

FROM node:22-slim AS base
ENV PNPM_HOME=/pnpm
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable && corepack prepare pnpm@9.12.3 --activate
WORKDIR /app

# ── deps: manifests only, so a source-only change reuses this layer ──
FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile

# ── build: shared -> web -> server ──
FROM deps AS build
COPY tsconfig.base.json ./
COPY packages ./packages
COPY apps ./apps
RUN pnpm --filter @jevan/shared build \
 && pnpm --filter @jevan/web build \
 && pnpm --filter @jevan/server build

# ── runtime ──
FROM base AS runtime
ENV NODE_ENV=production
ENV PORT=8787
# The ONNX fallback downloads its model on first use. Mount this as a volume in
# production if you expect the fallback to serve real traffic, or the download
# repeats on every container start.
ENV ONNX_CACHE_DIR=/app/.onnx-cache

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --prod --filter @jevan/server... \
 && pnpm store prune

COPY --from=build /app/packages/shared/dist ./packages/shared/dist
COPY --from=build /app/apps/server/dist ./apps/server/dist
COPY --from=build /app/apps/web/dist ./apps/web/dist

RUN mkdir -p "$ONNX_CACHE_DIR" && chown -R node:node /app
USER node

EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "apps/server/dist/index.js"]
