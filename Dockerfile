FROM node:22-alpine AS deps
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
COPY package.json package-lock.json ./
COPY apps/backend/package.json apps/backend/
COPY apps/web/package.json apps/web/
COPY tests/package.json tests/
COPY load/package.json load/
RUN npm ci

# api, worker, migrate and tools
FROM deps AS backend
COPY apps/backend apps/backend
COPY tests tests
COPY load load
RUN npm run build -w apps/backend

FROM deps AS web
COPY apps/web apps/web
RUN npm run build -w apps/web
WORKDIR /app/apps/web
CMD ["node", "/app/node_modules/next/dist/bin/next", "start", "-p", "3000"]
