# NO VERIFICADO (ver docker-compose.yml).
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production MODELS_DIR=/app/data/models
COPY --from=build /app ./
USER node
EXPOSE 3100
CMD ["sh", "-c", "npm run db:migrate && npx next start -H 0.0.0.0 -p 3100"]
