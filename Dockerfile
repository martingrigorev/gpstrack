# gpstrack — Multi-stage build for ARM64 & AMD64 (Docker & Synology NAS)
FROM node:22-slim AS builder

WORKDIR /app
COPY package.json ./
RUN npm install --legacy-peer-deps --no-audit --no-fund

COPY . .
RUN if [ ! -f vite.config.ts ] && [ ! -f vite.config.js ] && [ ! -f vite.config.mjs ]; then \
      printf "import tailwindcss from '@tailwindcss/vite';\nimport react from '@vitejs/plugin-react';\nimport { defineConfig } from 'vite';\nexport default defineConfig({ plugins: [react(), tailwindcss()] });\n" > vite.config.mjs; \
    fi && \
    mkdir -p /app/public/downloads && \
    npm run build

FROM node:22-alpine AS runtime

ENV NODE_ENV=production \
    PORT=3029 \
    DB_PATH=/data/tracker.db

WORKDIR /app

RUN apk add --no-cache su-exec && \
    npm install --no-save --no-audit --no-fund express@^4.21.2 dotenv@^17.2.3 && \
    npm cache clean --force

COPY package.json ./
COPY server.ts ./
COPY server ./server
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/public/downloads ./public/downloads
COPY docker-entrypoint.sh /docker-entrypoint.sh

RUN chmod +x /docker-entrypoint.sh && \
    mkdir -p /data /data/backups /app/public/downloads && \
    chown -R node:node /app /data

EXPOSE 3029

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3029) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

ENTRYPOINT ["/docker-entrypoint.sh"]
CMD ["node", "--experimental-sqlite", "--experimental-strip-types", "server.ts"]
