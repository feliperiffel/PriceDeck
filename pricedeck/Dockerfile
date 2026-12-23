FROM node:24.22.1-alpine

ARG BUILD_VERSION=dev
LABEL \
  io.hass.version="${BUILD_VERSION}" \
  io.hass.type="app" \
  io.hass.arch="aarch64|amd64" \
  org.opencontainers.image.source="https://github.com/feliperiffel/PriceDeck" \
  org.opencontainers.image.licenses="GPL-3.0-only"

ENV NODE_ENV=production
WORKDIR /app
COPY dist/ ./

CMD ["node", "server.mjs"]
