# Build context is the repo root (see ../docker-compose.yml: context: ..).
FROM node:20-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Vite bakes VITE_* into the bundle at build time (import.meta.env) — these
# must be passed as build args, not runtime env vars, or the container
# builds with isSupabaseConfigured === false (seed-data fallback only).
ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_ANON_KEY
RUN npm run build

FROM caddy:2-alpine
COPY deploy/app/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/dist /srv
