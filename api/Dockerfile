FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package*.json ./
COPY api/package.json api/
COPY web/package.json web/
RUN npm ci --workspace api --omit=dev
COPY api/prisma/package*.json api/prisma/
RUN export PRISMA_SKIP_POSTINSTALL_GENERATE=true; \
    if [ -f api/prisma/package-lock.json ]; then npm ci --prefix api/prisma; else npm install --prefix api/prisma --no-audit; fi
COPY --chown=node:node api api
RUN DATABASE_URL=postgresql://placeholder@localhost/build npm --prefix api/prisma run generate
COPY ai/model.json ai/model.json
COPY scripts scripts
COPY --chown=node:node reports reports
USER node
CMD ["node","api/src/server.js"]
