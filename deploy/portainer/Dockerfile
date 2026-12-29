FROM node:20-bookworm-slim@sha256:2cf067cfed83d5ea958367df9f966191a942351a2df77d6f0193e162b5febfc0 AS canvas-deps
WORKDIR /deps
COPY studio/headless/package.json studio/headless/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

FROM python:3.12-slim-bookworm@sha256:44cf1793efa7c7a476bb0f2cff81443f4a072c90c1cb127e2924933daa3e8c64

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1

RUN apt-get update \
    && apt-get install -y --no-install-recommends ffmpeg=7:5.1.9-0+deb12u1 nodejs=18.20.4+dfsg-1~deb12u3 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY deploy/distribution/linux.lock ./
RUN python -m pip install --no-cache-dir --only-binary=:all: --require-hashes -r linux.lock && python -m pip check

COPY LICENSE VERSION ./
COPY studio/ ./studio/
COPY --from=canvas-deps /deps/node_modules ./studio/headless/node_modules
COPY svg_generator/ ./svg_generator/
COPY examples/public/cactus.png ./examples/public/cactus.png

RUN useradd --create-home --uid 10001 --shell /usr/sbin/nologin trazostudio
USER trazostudio
RUN node -e "require('./studio/headless/node_modules/@napi-rs/canvas').createCanvas(4,4)"
LABEL org.opencontainers.image.version="0.2.0-rc.1"

EXPOSE 8765
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
    CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8765/api/product', timeout=4).close()" || exit 1

CMD ["python", "-m", "uvicorn", "studio.app:app", "--host", "0.0.0.0", "--port", "8765", "--workers", "1"]
