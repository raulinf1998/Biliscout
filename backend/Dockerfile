# syntax=docker/dockerfile:1
# ---------- Biliscout backend (FastAPI) ----------
#
# Decisión importante: NO se ejecuta `apt-get` en la imagen.
#   · psycopg[binary] incluye libpq en el wheel.
#   · Pillow incluye libjpeg/zlib en el wheel.
#   · El healthcheck usa Python en lugar de curl.
# Así la construcción depende solo de PyPI (rápida y fiable) y no de que los
# repositorios de Debian respondan.
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

# Red doméstica lenta: sin esto pip aborta a los 15 s y reporta
# "no matching distribution", que parece un error de paquete y no lo es.
ENV PIP_TIMEOUT=120 \
    PIP_RETRIES=10

WORKDIR /app

COPY requirements.txt .
# Posible mirror local (p. ej. si PyPI va mal en tu red):
#   echo 'PIP_INDEX_URL=https://...' >> .env  &&  docker compose build
ARG PIP_INDEX_URL=https://pypi.org/simple
ENV PIP_INDEX_URL=${PIP_INDEX_URL}
# La caché de pip se mantiene entre builds: reconstruir es casi instantáneo.
# --prefer-binary: usa ruedas ya compiladas, más rápido que compilar.
# Si tu LXC tiene IPv6 sin ruta real, pip se cuelga esperando; usa
# PIP_INDEX_URL con un mirror IPv4 o desactiva IPv6 en el contenedor.
RUN --mount=type=cache,target=/root/.cache/pip \
    pip install --timeout 120 --retries 10 --prefer-binary -r requirements.txt

COPY app ./app
COPY docker-entrypoint.py /usr/local/bin/docker-entrypoint.py

# No se usa `useradd` (no siempre está en python:slim y añade un punto de
# fallo): el propietario de los ficheros se fija por uid/gid numéricos y el
# entrypoint baja privilegios con os.setuid/os.setgid.
RUN mkdir -p /app/data/media /app/data/backups \
    && chown -R 10001:10001 /app \
    && chmod +x /usr/local/bin/docker-entrypoint.py

EXPOSE 8000

# Healthcheck sin curl: solo stdlib de Python.
HEALTHCHECK --interval=30s --timeout=8s --start-period=25s --retries=5 \
    CMD ["python", "-c", "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=5).status==200 else 1)"]

# Arranca como root SOLO para corregir el propietario del volumen ./data montado
# desde el host; el entrypoint baja a uid 10001 antes de ejecutar la aplicación.
ENTRYPOINT ["python", "/usr/local/bin/docker-entrypoint.py"]

# Un solo worker: aplicación personal; más workers no aportan y complican SQLite.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers", "--forwarded-allow-ips", "*"]
