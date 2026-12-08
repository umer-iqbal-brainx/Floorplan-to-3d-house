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
RUN pnpm install --frozen-lockfile --filter @floorplan/web...
COPY packages packages
COPY apps/web apps/web
RUN pnpm --filter @floorplan/web... build

FROM nginxinc/nginx-unprivileged:1.29-alpine
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /repo/apps/web/dist /usr/share/nginx/html
EXPOSE 8080
