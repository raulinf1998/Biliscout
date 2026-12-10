#!/bin/sh
# Arranque del backend.
#
# El volumen ./data se monta desde el host y suele pertenecer a root, pero el
# proceso corre sin privilegios (uid 10001). Sin este ajuste, subir imágenes o
# exportar fallaría con "Permission denied" en el primer arranque.
set -eu

DATA_DIR="${DATA_DIR:-/app/data}"

mkdir -p "$DATA_DIR/media" "$DATA_DIR/backups"

if [ "$(id -u)" = "0" ]; then
    # Solo cambia el propietario si hace falta: en reinicios no toca miles de ficheros.
    if [ "$(stat -c '%u' "$DATA_DIR")" != "10001" ]; then
        echo "[entrypoint] ajustando permisos de $DATA_DIR a uid 10001"
        chown -R biliscout:biliscout "$DATA_DIR" || \
            echo "[entrypoint] AVISO: no se pudo cambiar el propietario de $DATA_DIR"
    fi
    exec gosu biliscout "$@"
fi

exec "$@"
