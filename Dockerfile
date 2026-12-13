# GiftCompass production image, built from the REPOSITORY ROOT.
# The application lives in GiftCompass-MVP/. This file lets Railway (or `docker build .` at the repo root)
# build it when the service's Root Directory is left empty. GiftCompass-MVP/Dockerfile is the same image
# for builds whose context is the GiftCompass-MVP folder itself.
FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app
COPY GiftCompass-MVP/package.json GiftCompass-MVP/package-lock.json ./
# --ignore-scripts: onnxruntime-node ships its CPU binaries in the package; its install script only fetches optional GPU builds.
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY GiftCompass-MVP/ ./
# Persistent data (SQLite database, Sentence-BERT model cache) lives on a mounted volume at /data.
# PORT is a default for plain Docker; Railway injects its own PORT, and server.js listens on 0.0.0.0:$PORT.
# GC_DEMO=1: this deployment is the public DEMO (demonstration stock, simulated payments). Set GC_DEMO=0 on the host to run as a real shop.
ENV GC_DB_PATH=/data/giftcompass.db GC_MODEL_DIR=/data/models PORT=8080 GC_DEMO=1
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
