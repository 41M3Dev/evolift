# KORVYXA — image unique : API Express + PWA compilée, servies sur le port 4000.
# Les migrations s'exécutent automatiquement au démarrage.

FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci --ignore-scripts
COPY tsconfig.base.json ./
COPY shared shared
COPY client client
RUN npm run build -w client

FROM node:24-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/
# Uniquement les dépendances de production du serveur (et du paquet partagé).
RUN npm ci --omit=dev --ignore-scripts -w server -w shared --include-workspace-root=false \
  && npm cache clean --force
COPY shared shared
COPY server/src server/src
COPY --from=build /app/client/dist client/dist
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD wget -qO- http://127.0.0.1:4000/api/health || exit 1
CMD ["node", "server/src/index.ts"]
