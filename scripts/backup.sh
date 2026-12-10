#!/bin/sh
# Copia de seguridad automática de PostgreSQL + imágenes.
# Se ejecuta dentro del contenedor `backup` (ver docker-compose.yml).
set -eu

KEEP_DAYS="${BACKUP_KEEP_DAYS:-30}"
DIR="/backups"
STAMP="$(date +%Y%m%d-%H%M%S)"

echo "[backup] $(date -Iseconds) — inicio"

# 1) Volcado lógico de la base de datos
pg_dump --no-owner --no-privileges --format=custom \
    --file="${DIR}/biliscout-db-${STAMP}.dump" \
    && echo "[backup] base de datos: biliscout-db-${STAMP}.dump"

# 2) Rotación: elimina copias más antiguas que KEEP_DAYS
find "${DIR}" -name 'biliscout-db-*.dump' -type f -mtime "+${KEEP_DAYS}" -print -delete || true

# 3) Bucle: una copia cada 24 h (el contenedor se mantiene vivo)
echo "[backup] próxima copia en 24 h"
sleep 86400
exec "$0"
