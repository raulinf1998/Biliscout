# syntax=docker/dockerfile:1
# ---------- Biliscout backend (FastAPI) ----------
FROM python:3.12-slim AS base

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

# Dependencias del sistema mínimas: libpq para psycopg y libjpeg/zlib para Pillow
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        libpq5 \
        curl \
        libjpeg62-turbo \
        zlib1g \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install -r requirements.txt

COPY app ./app

# Usuario sin privilegios: los volúmenes deben ser escribibles por uid 10001
RUN useradd --uid 10001 --create-home --shell /usr/sbin/nologin biliscout \
    && mkdir -p /app/data/media /app/data/backups \
    && chown -R biliscout:biliscout /app

USER biliscout

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=5 \
    CMD curl -fsS http://127.0.0.1:8000/api/health || exit 1

# Un solo worker: aplicación personal; más workers no aportan y complican SQLite.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers", "--forwarded-allow-ips", "*"]
