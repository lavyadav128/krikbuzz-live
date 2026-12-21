# Stage 1: Build React + Vite PWA frontend
FROM node:20-alpine AS client-builder
WORKDIR /app/client
COPY client/package*.json ./
RUN npm ci --no-audit --no-fund || npm install --no-audit --no-fund
COPY client/ ./
RUN npm run build

# Stage 2: Production server serving API + WebSocket + built SPA on one origin
FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production

COPY server/package*.json ./server/
RUN cd server && (npm ci --omit=dev --no-audit --no-fund || npm install --omit=dev --no-audit --no-fund)

COPY server/src ./server/src
COPY --from=client-builder /app/client/dist ./client/dist

EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://localhost:${PORT:-3000}/api/health | grep -q '"status":"ok"' || exit 1

CMD ["node", "server/src/index.js"]
