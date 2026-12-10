# Build context: repo root (see infra/docker-compose.yml).
FROM node:24-alpine AS build
RUN npm install -g pnpm@12.6.0
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY packages/plan-schema/package.json packages/plan-schema/
COPY packages/geometry/package.json packages/geometry/
COPY packages/ha-card/package.json packages/ha-card/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --filter @floorplan/api...
COPY packages packages
COPY apps/api apps/api
RUN pnpm --filter @floorplan/api... build \
 && pnpm --filter @floorplan/api deploy --prod /out

FROM node:24-alpine
ENV NODE_ENV=production
# Inside the container only. Publish the port on loopback only (compose does: 127.0.0.1:3000:3000);
# never `-p 3000:3000`, which would let the network read the HA token (docs/ha-connect.md).
ENV HOST=0.0.0.0
WORKDIR /app
COPY --from=build --chown=node:node /out/package.json ./
COPY --from=build --chown=node:node /out/node_modules ./node_modules
COPY --from=build --chown=node:node /out/dist ./dist
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=5 \
  CMD wget -qO- http://127.0.0.1:3000/api/health >/dev/null || exit 1
CMD ["node", "dist/main.js"]
