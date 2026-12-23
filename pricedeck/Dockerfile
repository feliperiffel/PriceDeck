FROM node:24.22.1-alpine

ARG BUILD_VERSION=dev
ARG BUILD_ARCH=amd64
LABEL \
  io.hass.version="${BUILD_VERSION}" \
  io.hass.type="app" \
  io.hass.arch="${BUILD_ARCH}"

ENV NODE_ENV=production
WORKDIR /app
COPY dist/ ./

CMD ["node", "server.mjs"]
