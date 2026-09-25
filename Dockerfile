FROM oven/bun:1

WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production
COPY src ./src
COPY web ./web

ENV ZGW_HOST=0.0.0.0 \
    ZGW_PORT=8700 \
    ZGW_DATA_DIR=/data \
    ZGW_WEB_DIR=/app/web

EXPOSE 8700
USER bun
CMD ["bun", "src/main.ts"]
