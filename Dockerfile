FROM node:24-bookworm-slim AS build
WORKDIR /workspace
RUN corepack enable
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/server/package.json apps/server/package.json
COPY apps/web/package.json apps/web/package.json
COPY apps/worker/package.json apps/worker/package.json
RUN pnpm install --frozen-lockfile
COPY apps ./apps
RUN pnpm build

FROM node:24-bookworm-slim AS server
WORKDIR /workspace
COPY --from=build /workspace /workspace
ENV NODE_ENV=production HOST=0.0.0.0
USER node
CMD ["node", "apps/server/dist/index.js"]

FROM node:24-bookworm-slim AS worker
WORKDIR /workspace
COPY --from=build /workspace /workspace
ENV NODE_ENV=production
USER node
CMD ["node", "apps/worker/dist/index.js"]

FROM nginx:alpine AS web
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /workspace/apps/web/dist /usr/share/nginx/html
