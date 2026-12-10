# syntax=docker/dockerfile:1
# ---------- Biliscout frontend (React + Vite + PWA) ----------
FROM node:22-alpine AS build

WORKDIR /app

COPY package.json package-lock.json* ./
# Red lenta: npm reintenta con más paciencia que por defecto.
ARG NPM_REGISTRY=https://registry.npmjs.org
RUN npm config set registry "$NPM_REGISTRY" \
    && npm config set fetch-retries 10 \
    && npm config set fetch-retry-maxtimeout 120000 \
    && npm config set fetch-timeout 600000 \
    && (npm ci --no-audit --no-fund || npm install --no-audit --no-fund)

COPY . .
RUN npm run build

# ---------- servidor estático + proxy inverso ----------
FROM nginx:1.27-alpine AS runtime

RUN rm /etc/nginx/conf.d/default.conf
COPY nginx.conf /etc/nginx/conf.d/biliscout.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80

# nginx:alpine incluye busybox con wget: no hace falta instalar nada.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD wget -q --spider http://127.0.0.1/healthz || exit 1

CMD ["nginx", "-g", "daemon off;"]
