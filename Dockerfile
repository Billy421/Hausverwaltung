ARG BUILD_FROM=node:24-alpine

FROM node:24-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY shared/package.json ./shared/
COPY server/package.json ./server/
COPY client/package.json ./client/
COPY mobile/package.json ./mobile/

RUN npm ci

COPY shared ./shared
COPY server ./server
COPY client ./client
COPY mobile ./mobile
COPY scripts ./scripts

RUN npm run build

FROM node:24-alpine AS prod-deps
WORKDIR /app

COPY package.json package-lock.json ./
COPY shared/package.json ./shared/
COPY server/package.json ./server/
COPY client/package.json ./client/
COPY mobile/package.json ./mobile/

RUN npm ci --omit=dev --workspace=@hausverwaltung/shared --workspace=@hausverwaltung/server

FROM ${BUILD_FROM}

RUN apk add --no-cache tzdata jq wget

WORKDIR /app

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/shared/package.json ./shared/package.json
COPY --from=builder /app/shared/dist ./shared/dist
COPY --from=builder /app/server/package.json ./server/package.json
COPY --from=builder /app/server/dist ./server/dist
COPY --from=builder /app/client/dist ./client/dist
COPY --from=builder /app/mobile/ota-dist ./mobile/ota-dist
COPY --from=prod-deps /app/node_modules ./node_modules

COPY hausverwaltung/rootfs/usr/bin/run-hausverwaltung.sh /usr/bin/run-hausverwaltung.sh
RUN sed -i 's/\r$//' /usr/bin/run-hausverwaltung.sh && chmod a+x /usr/bin/run-hausverwaltung.sh

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    DB_PATH=/data/hausverwaltung.db \
    DOCUMENTS_DIR=/data/documents \
    SAFETY_BACKUPS_DIR=/data/pre-restore-backups \
    MOBILE_OTA_DIR=/app/mobile/ota-dist \
    NO_BROWSER=1 \
    NO_PAUSE=1 \
    TZ=Europe/Berlin

EXPOSE 3000
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:${PORT:-3000}/api/health || exit 1

CMD ["/usr/bin/run-hausverwaltung.sh"]
