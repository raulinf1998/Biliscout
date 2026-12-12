"""Tareas periódicas dentro del propio backend.

No hace falta un cron ni un contenedor aparte: al arrancar se lanza una tarea
en segundo plano que, cada hora, comprueba si toca hacer la copia diaria. Así
también funciona en una instalación pequeña (Proxmox + Docker) donde nadie se
acuerda de programar nada.

La copia es **idempotente**: si ya existe la de hoy, no hace otra.
"""
from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone

from ..config import settings
from ..db import SessionLocal
from . import backup as backup_service

log = logging.getLogger("biliscout.scheduler")

CHECK_EVERY_SECONDS = 3600  # se comprueba cada hora
_task: asyncio.Task | None = None


def _due(now: datetime | None = None) -> bool:
    """¿Toca copia? A partir de la hora configurada (UTC)."""
    now = now or datetime.now(timezone.utc)
    return now.hour >= settings.auto_backup_hour_utc


def run_daily_backup_once() -> dict:
    """Hace la copia si toca (y si no hay ya la de hoy). Nunca lanza."""
    db = SessionLocal()
    try:
        result = backup_service.daily_backup(db, keep_days=settings.backup_keep_days)
        log.info("copia diaria: %s", result)
        return result
    except Exception as exc:  # noqa: BLE001 - una copia fallida no debe tumbar la app
        log.warning("no se pudo hacer la copia diaria: %s", exc)
        return {"created": False, "error": str(exc)}
    finally:
        db.close()


async def _loop() -> None:
    # Al arrancar se intenta ya: si el servidor estuvo apagado, la copia de hoy
    # se hace en cuanto vuelve a estar en marcha.
    if _due():
        await asyncio.to_thread(run_daily_backup_once)
    while True:
        await asyncio.sleep(CHECK_EVERY_SECONDS)
        try:
            if _due():
                await asyncio.to_thread(run_daily_backup_once)
        except asyncio.CancelledError:
            raise
        except Exception:  # pragma: no cover
            log.exception("fallo en el bucle de copias")


def start() -> None:
    """Arranca el programador (si está habilitado)."""
    global _task
    if not settings.auto_backup_enabled or _task is not None:
        return
    _task = asyncio.create_task(_loop())
    log.info("copia de seguridad automática activada (diaria, desde las %02d:00 UTC)", settings.auto_backup_hour_utc)


async def stop() -> None:
    global _task
    if _task is None:
        return
    _task.cancel()
    try:
        await _task
    except (asyncio.CancelledError, Exception):  # noqa: BLE001
        pass
    _task = None
