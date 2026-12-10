# syntax=docker/dockerfile:1
# ---------- Biliscout backend (FastAPI) ----------
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

# Dependencias del sistema: libpq para psycopg, libs de Pillow, curl para el
# healthcheck y gosu para bajar privilegios tras ajustar permisos del volumen.
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        libpq5 \
        curl \
        libjpeg62-turbo \
        zlib1g \
        gosu \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .
RUN pip install -r requirements.txt

COPY app ./app
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh

RUN chmod +x /usr/local/bin/docker-entrypoint.sh \
    && useradd --uid 10001 --create-home --shell /usr/sbin/nologin biliscout \
    && mkdir -p /app/data/media /app/data/backups \
    && chown -R biliscout:biliscout /app

# El contenedor arranca como root únicamente para corregir el propietario del
# volumen montado; el entrypoint cambia a `biliscout` (uid 10001) antes de
# lanzar la aplicación.
USER root

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=5 \
    CMD curl -fsS http://127.0.0.1:8000/api/health || exit 1

ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]

# Un solo worker: aplicación personal; más workers no aportan y complican SQLite.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers", "--forwarded-allow-ips", "*"]
