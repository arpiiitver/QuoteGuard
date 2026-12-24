# One image serves the API and the built site.
FROM node:22-slim AS build
WORKDIR /app
RUN npm install -g pnpm@12.30.1
COPY . .
RUN pnpm install --frozen-lockfile && pnpm build
# Download the embedding model now, so the first request doesn't wait for it.
RUN node packages/db/dist/warm-up.js

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production API_HOST=0.0.0.0 OLLAMA_BASE_URL=""
COPY --from=build --chown=node:node /app .
USER node
EXPOSE 3000
CMD ["sh", "-c", "node packages/db/dist/migrate.js && node apps/api/dist/main.js"]
