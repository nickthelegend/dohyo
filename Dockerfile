# One image, one port: the app, the fee relay, the keeper and the house bots.
FROM node:24-slim
RUN corepack enable && corepack prepare pnpm@10.29.2 --activate
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/sdk/package.json packages/sdk/
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
ENV PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1
RUN pnpm install --frozen-lockfile
COPY packages packages
COPY apps apps
COPY scripts/start.ts scripts/lib.ts scripts/
COPY deployments deployments
RUN pnpm --filter @agon/sdk run build && pnpm --filter @agon/web run build
# The bots' testnet keys, names, chat and half-signed squad votes live here. Keep the volume.
RUN mkdir -p /data && chown node:node /data
USER node
ENV AGON_DATA=/data/agon.json AGON_KEYS=/data/keys.json AGON_WEB_DIST=/app/apps/web/dist AGON_SERVER_PORT=5190
VOLUME /data
EXPOSE 5190
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s CMD node -e "fetch('http://127.0.0.1:5190/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "--import", "tsx", "apps/server/src/main.ts"]
