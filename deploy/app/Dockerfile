# Build context is the repo root (see ../docker-compose.yml: context: ..).
FROM node:20-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM caddy:2-alpine
COPY deploy/app/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/dist /srv
