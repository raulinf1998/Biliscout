from __future__ import annotations

from fastapi import APIRouter
from sqlalchemy import text

from ..config import settings
from ..db import engine

router = APIRouter(tags=["health"])


@router.get("/api/health/live")
def live():
    return {"status": "alive"}


@router.get("/api/health/ready")
def ready():
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
        return {"status": "ready", "database": "ok"}
    except Exception as exc:  # noqa: BLE001
        return {"status": "not_ready", "database": str(exc)}


@router.get("/api/health/integrations")
def integrations():
    return {
        "gbif": {"enabled": settings.enable_external_lookup, "requires_key": False},
        "wikipedia": {"enabled": settings.enable_external_lookup, "requires_key": False},
        "ebird": {
            "enabled": settings.enable_external_lookup and bool(settings.ebird_api_key),
            "requires_key": True,
            "configured": bool(settings.ebird_api_key),
        },
        "iucn": {
            "enabled": False,
            "requires_key": True,
            "configured": False,
            "note": "IUCN Red List requiere clave y no está integrada en esta versión.",
        },
    }
