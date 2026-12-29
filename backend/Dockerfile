# Build the Vite application from the repository root.
FROM node:22-alpine AS frontend
WORKDIR /workspace
COPY package.json ./
RUN npm install --no-audit --no-fund
COPY . .
RUN npm run build

# Run the API and serve the built frontend from the same origin.
FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY backend/package.json ./
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force
COPY backend/migrations ./migrations
COPY backend/src ./src
COPY --from=frontend /workspace/dist ./public
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=15s --retries=3 CMD node -e "fetch('http://127.0.0.1:8080/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "src/server.mjs"]
