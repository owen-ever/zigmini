FROM oven/bun:1

WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production
COPY src ./src
COPY web ./web
COPY test/contract/compat.json ./test/contract/compat.json

# /version 이 보여 주는 빌드 커밋. deploy.sh 가 넘깁니다.
ARG ZGW_BUILD_SHA=
ENV ZGW_BUILD_SHA=$ZGW_BUILD_SHA

ENV ZGW_HOST=0.0.0.0 \
    ZGW_PORT=8700 \
    ZGW_DATA_DIR=/data \
    ZGW_WEB_DIR=/app/web
# compose.yaml mounts the Notion token here and sets no path; the host default (src/runtime/paths.ts) is elsewhere.
ENV ZGW_NOTION_TOKEN_FILE=/run/secrets/notion-token

EXPOSE 8700
USER bun
CMD ["bun", "src/main.ts"]
