FROM node:24-bookworm-slim AS build
WORKDIR /workspace
RUN corepack enable
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY packages/core/package.json packages/core/package.json
COPY packages/ai/package.json packages/ai/package.json
COPY packages/browser/package.json packages/browser/package.json
COPY apps/server/package.json apps/server/package.json
COPY apps/web/package.json apps/web/package.json
COPY apps/worker/package.json apps/worker/package.json
COPY apps/example-app/package.json apps/example-app/package.json
RUN pnpm install --frozen-lockfile
COPY packages ./packages
COPY apps ./apps
RUN pnpm build

FROM node:24-bookworm-slim AS server
WORKDIR /workspace
COPY --from=build /workspace /workspace
RUN mkdir -p /data && chown -R node:node /data
ENV NODE_ENV=production HOST=0.0.0.0 PORT=43123 TESTMANIA_DATA_DIR=/data
USER node
CMD ["node", "apps/server/dist/index.js"]

FROM node:24-bookworm-slim AS worker
WORKDIR /workspace
COPY --from=build /workspace /workspace
ENV NODE_ENV=production PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
RUN ./packages/browser/node_modules/.bin/playwright install --with-deps chromium \
    && chmod -R a+rX /ms-playwright
USER node
CMD ["node", "apps/worker/dist/index.js"]

FROM node:24-bookworm-slim AS example-app
WORKDIR /workspace
COPY --from=build /workspace /workspace
ENV NODE_ENV=production HOST=0.0.0.0 EXAMPLE_APP_PORT=43199
USER node
CMD ["node", "apps/example-app/dist/index.js"]

FROM nginx:alpine AS web
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /workspace/apps/web/dist /usr/share/nginx/html
