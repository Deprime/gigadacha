FROM oven/bun:1.4.2 AS base
WORKDIR /app
COPY package.json bun.lock ./
COPY design/mining/catalog.v2.json ./design/mining/catalog.v2.json

FROM base AS client
RUN ["bun", "install", "--frozen-lockfile"]
COPY index.html vite.config.ts ./
COPY src ./src
RUN ["bun", "run", "build"]

FROM base AS runtime
RUN ["bun", "install", "--production", "--frozen-lockfile"]
COPY --from=client /app/dist ./dist
COPY drizzle ./drizzle
COPY src ./src
COPY scripts/migrate.ts scripts/pilot-report.ts scripts/container.ts ./scripts/
ENV NODE_ENV=production PORT=8080
USER bun
EXPOSE 8080
ENTRYPOINT ["bun", "scripts/container.ts"]
