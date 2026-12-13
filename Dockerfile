# Server induk mode cloud (juga bisa dipakai untuk mini server Linux).
# Tahap 1: pasang dependensi, cek tipe + jalankan semua tes, lalu build tampilan. Build gagal bila ada tes gagal.
FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build:app

# Tahap 2: server tidak punya dependensi npm (hanya modul bawaan Node), jadi image kecil.
FROM node:24-slim AS runtime
ENV NODE_ENV=production APOTEK_MODE=cloud DATA_DIR=/data PORT=8080 HOST=0.0.0.0 LOG_LEVEL=info
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/server ./server
COPY --from=build /app/shared ./shared
COPY --from=build /app/dist-app ./dist-app
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--disable-warning=ExperimentalWarning", "server/cli.mjs"]
