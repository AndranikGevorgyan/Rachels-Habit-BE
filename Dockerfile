FROM node:22-slim AS builder

WORKDIR /app

# Install dependencies
COPY package*.json ./
# Force IPv4 to prevent ECONNRESET during npm install in Docker
ENV NODE_OPTIONS="--dns-result-order=ipv4first"
RUN npm install --include=dev --no-audit --no-fund --fetch-retries=5 --fetch-retry-maxtimeout=120000

# Copy source code and build
COPY . .
RUN npm run build

# Remove dev dependencies so we can safely copy node_modules to prod
RUN npm prune --omit=dev

# Production image
FROM node:22-slim

WORKDIR /app

# Install curl for Coolify / Docker health checks
RUN apt-get update && apt-get install -y --no-install-recommends curl && rm -rf /var/lib/apt/lists/*

# Copy package config
COPY package*.json ./

# Copy dependencies and built artifacts directly from builder
COPY --from=builder /app/node_modules ./node_modules

# Copy built artifacts, migrations, and openapi schemas from builder
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/drizzle ./drizzle
COPY --from=builder /app/openapi.yaml ./openapi.yaml
COPY --from=builder /app/openapi.latest.yaml ./openapi.latest.yaml

# Set production environment
ENV NODE_ENV=production

# Expose port
EXPOSE 3000

# Healthcheck for Coolify / Docker
HEALTHCHECK --interval=10s --timeout=5s --start-period=20s --retries=3 \
  CMD curl -f http://localhost:3000/health || exit 1

# Run pending database migrations automatically, then start the server
CMD ["sh", "-c", "node dist/db/migrate.js && node dist/server.js"]
