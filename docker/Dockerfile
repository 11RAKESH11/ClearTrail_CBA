FROM node:22-bookworm-slim AS dependencies
WORKDIR /opt/cleartrail
COPY package.json package-lock.json ./
COPY packages/core/package.json ./packages/core/
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
RUN npm ci --no-audit --no-fund

FROM dependencies AS api
ENV NODE_ENV=production
COPY tsconfig.base.json ./
COPY packages/core ./packages/core
COPY apps/api ./apps/api
COPY --chmod=755 docker/demo/run-with-db.sh ./docker/demo/run-with-db.sh
COPY --chmod=755 docker/demo/bootstrap.sh ./docker/demo/bootstrap.sh
COPY docker/demo/db-url.mjs docker/demo/provision-role.mjs docker/demo/role-grants.sql ./docker/demo/
USER node
ENTRYPOINT ["/opt/cleartrail/docker/demo/run-with-db.sh"]
CMD ["npm", "run", "start", "-w", "@cleartrail/api"]

FROM dependencies AS web-build
COPY tsconfig.base.json ./
COPY packages/core ./packages/core
COPY apps/web ./apps/web
RUN npm run build -w @cleartrail/web

FROM caddy:2-alpine AS proxy
COPY docker/demo/Caddyfile /etc/caddy/Caddyfile
COPY --from=web-build /opt/cleartrail/apps/web/dist /srv
