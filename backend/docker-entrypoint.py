#!/usr/bin/env python3
"""Entrypoint del backend Biliscout.

Problema que resuelve: el volumen `./data` se monta desde el host y normalmente
pertenece a root, mientras que la aplicación corre sin privilegios (uid 10001).
Sin ajustar el propietario, subir imágenes o exportar falla con
"Permission denied" en el primer arranque.

Estrategia:
  1. Crea los directorios necesarios.
  2. Si se arranca como root, cede la propiedad a uid/gid 10001 (mejor esfuerzo).
  3. Baja privilegios a 10001 SIEMPRE antes de lanzar la aplicación.
  4. exec() al comando final: uvicorn recibe las señales directamente.

No requiere `gosu`, `su` ni `apt`: solo la stdlib de Python.
"""
from __future__ import annotations

import os
import sys

RUN_UID = 10001
RUN_GID = 10001


def _target_dirs() -> list[str]:
    data_dir = os.environ.get("DATA_DIR", "/app/data")
    media = os.environ.get("MEDIA_DIR", os.path.join(data_dir, "media"))
    backups = os.environ.get("BACKUP_DIR", os.path.join(data_dir, "backups"))
    return [data_dir, media, backups]


def _ensure_dirs(paths: list[str]) -> None:
    for path in paths:
        try:
            os.makedirs(path, exist_ok=True)
        except PermissionError:
            print(f"[entrypoint] AVISO: no se puede crear {path}", file=sys.stderr)


def _chown_tree(root: str, uid: int, gid: int) -> None:
    """Cambia el propietario de root y su contenido. Mejor esfuerzo."""
    failures = 0
    try:
        os.chown(root, uid, gid)
    except (PermissionError, OSError):
        failures += 1
    for dirpath, dirnames, filenames in os.walk(root):
        for name in dirnames + filenames:
            try:
                os.chown(os.path.join(dirpath, name), uid, gid, follow_symlinks=False)
            except (PermissionError, OSError):
                failures += 1
    if failures:
        print(
            f"[entrypoint] AVISO: {failures} elemento(s) de {root} no se pudieron reasignar.\n"
            "[entrypoint] Si falla la subida de imágenes, ejecuta en el host:\n"
            f"[entrypoint]   sudo chown -R {uid}:{gid} ./data",
            file=sys.stderr,
        )


def main() -> None:
    paths = _target_dirs()
    _ensure_dirs(paths)

    if os.geteuid() == 0:
        data_dir = os.environ.get("DATA_DIR", "/app/data")
        try:
            current_owner = os.stat(data_dir).st_uid
        except OSError:
            current_owner = -1
        # Solo se recorre el árbol si realmente hace falta (evita miles de stats
        # en cada reinicio cuando ya está correcto).
        if current_owner != RUN_UID:
            print(f"[entrypoint] ajustando propietario de {data_dir} a {RUN_UID}:{RUN_GID}")
            _chown_tree(data_dir, RUN_UID, RUN_GID)

        os.setgroups([])
        os.setgid(RUN_GID)
        os.setuid(RUN_UID)
        os.environ["HOME"] = os.environ.get("HOME", "/tmp")
    elif os.geteuid() != RUN_UID:
        print(
            f"[entrypoint] AVISO: ejecutando como uid {os.geteuid()} en lugar de {RUN_UID}",
            file=sys.stderr,
        )

    command = sys.argv[1:]
    if not command:
        print("[entrypoint] ERROR: falta el comando a ejecutar", file=sys.stderr)
        sys.exit(2)

    os.execvp(command[0], command)


if __name__ == "__main__":
    main()
