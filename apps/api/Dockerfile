FROM node:22-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/

RUN npm ci --workspace=@madhwa/shared --workspace=@madhwa/api --include-workspace-root

COPY packages/shared packages/shared
COPY apps/api apps/api
COPY legacy-mvp legacy-mvp

RUN npm --workspace=@madhwa/shared run build \
 && npm --workspace=@madhwa/api run prisma:generate \
 && npm --workspace=@madhwa/api run build

WORKDIR /app/apps/api
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=4000
EXPOSE 4000

CMD ["sh", "-c", "npx prisma migrate deploy && node dist/server.js"]
