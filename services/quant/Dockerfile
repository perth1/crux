# Crux quant service — production image for Railway.
# Build context: services/quant

FROM ghcr.io/astral-sh/uv:python3.12-bookworm-slim AS builder
ENV UV_COMPILE_BYTECODE=1 UV_LINK_MODE=copy UV_PYTHON_DOWNLOADS=0
WORKDIR /app
COPY pyproject.toml uv.lock .python-version ./
# No BuildKit cache mount: Railway rejects cache mounts without its service-specific id.
RUN uv sync --locked --no-dev --no-install-project
COPY app ./app

FROM python:3.12-slim-bookworm
RUN useradd --create-home --uid 10001 crux
WORKDIR /app
COPY --from=builder --chown=crux:crux /app /app
ENV PATH="/app/.venv/bin:$PATH" PYTHONUNBUFFERED=1 PORT=8000
USER crux
EXPOSE 8000
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT} --proxy-headers --forwarded-allow-ips='*'"]
