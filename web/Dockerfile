FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
COPY web/package.json web/
COPY api/package.json api/
RUN npm ci --workspace web --include=dev
COPY web web
RUN npm run build
FROM nginx:stable-alpine
COPY web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/web/dist /usr/share/nginx/html
