# Step 1: Base Image
FROM node:20-alpine AS base

# Set working directory
WORKDIR /usr/src/app

# Copy dependency manifests
COPY package*.json ./

# Install production dependencies only
RUN npm ci --omit=dev

# Copy application source code
COPY src/ ./src

# Set environment variable
ENV NODE_ENV=production

# Use non-root node user for container security
USER node

# Expose API Port
EXPOSE 5000

# Container health check (works for both API /health on 5000 and worker / on 10000)
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "const p=process.env.PORT||5000;require('http').get('http://127.0.0.1:'+p+(p==5000?'/health':'/'),r=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))"

# Default command (runs API server; worker overrides CMD in Render or docker-compose)
CMD ["node", "src/server.js"]