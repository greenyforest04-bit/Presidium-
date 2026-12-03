# syntax=docker/dockerfile:1.7
# Production image for Presidium: browser-facing Next.js + FastAPI gateway +
# Node "argon" runtime in ONE container. Tuwunel (Matrix) and Caddy run as
# sibling services (see docker-compose.yml). Build context = presidium/.
#
#   docker build -f deploy/Dockerfile -t presidium-app .
#
# The browser only ever talks to this container (Next.js), which proxies
# /_matrix/* -> Tuwunel and /api/* /v1/* -> FastAPI. The client uses
# window.location.origin as the Matrix base URL, so single-origin is required.

############################ Stage 1: web + argon ############################
FROM node:24-bookworm-slim AS web
WORKDIR /product/web
COPY web/package.json web/package-lock.json ./
RUN npm ci
COPY web/ ./
COPY argon/ /product/argon/
# build = build:argon (-> /product/presidium/features/argon-runtime.mjs) + typecheck + next build
RUN npm run build

############################ Stage 2: python deps ###########################
FROM python:3.12-slim AS pybuild
WORKDIR /app
RUN apt-get update \
 && apt-get install -y --no-install-recommends build-essential libssl-dev libffi-dev \
 && rm -rf /var/lib/apt/lists/*
RUN pip install --no-cache-dir poetry==2.4.1
COPY pyproject.toml poetry.lock ./
RUN poetry config virtualenvs.create false \
 && poetry install --no-interaction --no-ansi --only main --no-root

############################ Stage 3: runtime ###############################
FROM python:3.12-slim AS runtime
WORKDIR /app

COPY --from=pybuild /usr/local/lib/python3.12/site-packages /usr/local/lib/python3.12/site-packages
COPY --from=pybuild /usr/local/bin /usr/local/bin

# Application code
COPY presidium/ ./presidium/
# Node runtime bundle produced by the web build
COPY --from=web /product/presidium/features/argon-runtime.mjs ./presidium/features/argon-runtime.mjs
# Node binary (used by the argon warm worker pool) + built Next.js app
COPY --from=web /usr/local/bin/node /usr/local/bin/node
COPY --from=web /product/web /app/web

COPY deploy/entrypoint.sh /usr/local/bin/entrypoint.sh

RUN chmod +x /usr/local/bin/entrypoint.sh \
 && useradd --uid 10001 --create-home presidium \
 && mkdir -p /data/presidium/product \
 && chown -R presidium:presidium /app /data/presidium

USER presidium

ENV NODE_ENV=production \
    PRESIDIUM_PRODUCT_DATA_DIR=/data/presidium/product \
    PRESIDIUM_NODE_BIN=/usr/local/bin/node \
    PRESIDIUM_API_PROXY_URL=http://127.0.0.1:8000 \
    NEXT_TELEMETRY_DISABLED=1 \
    PYTHONUNBUFFERED=1

EXPOSE 5173 8000
HEALTHCHECK --interval=20s --timeout=10s --start-period=40s --retries=5 \
  CMD python -c "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/health',timeout=5).status==200 else 1)"

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
