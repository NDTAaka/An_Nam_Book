FROM node:22-bookworm-slim AS dev
WORKDIR /app
COPY package*.json ./
COPY web/package.json web/
COPY api/package.json api/
RUN npm ci --workspace web --include=dev
COPY web web
FROM dev AS build
RUN npm run build
FROM nginx:stable-alpine
COPY web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/web/dist /usr/share/nginx/html
