FROM node:22-slim AS builder

WORKDIR /app

# Install dependencies
COPY package*.json ./
# Force IPv4 to prevent ECONNRESET during npm ci in Docker
ENV NODE_OPTIONS="--dns-result-order=ipv4first"
RUN npm ci --include=dev --fetch-retries=5 --fetch-retry-maxtimeout=120000 --foreground-scripts

# Copy source code and build
COPY . .
RUN npm run build

# Production image
FROM node:22-slim

WORKDIR /app

# Install only production dependencies
COPY package*.json ./
# Force IPv4 to prevent ECONNRESET during npm ci in Docker
ENV NODE_OPTIONS="--dns-result-order=ipv4first"
RUN npm ci --omit=dev --foreground-scripts --fetch-retries=5 --fetch-retry-maxtimeout=120000

# Copy built artifacts from builder
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/openapi.yaml ./openapi.yaml

# Expose port
EXPOSE 3000

# Start the application
CMD ["npm", "run", "start"]
