# Padrão LOG20 (Node + Vite): build do frontend num estágio, imagem final só com o necessário.
FROM node:22-trixie-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-trixie-slim
# TZ na imagem: datas dos termos em horário de Brasília mesmo se o portal não enviar a variável.
ENV NODE_ENV=production PORT=8080 UPLOADS_DIR=/app/uploads TZ=America/Sao_Paulo
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY server ./server
COPY migrations ./migrations
COPY scripts ./scripts
RUN mkdir -p /app/uploads && chown node /app/uploads
USER node
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["sh", "-c", "node scripts/migrate.js && exec node server/index.js"]
