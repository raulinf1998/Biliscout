from __future__ import annotations

import json
import shutil
import zipfile
from datetime import datetime, timezone
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..models import (
    AppSetting,
    Discovery,
    ExternalSource,
    ImageAsset,
    Location,
    Species,
    TargetList,
    TargetListSpecies,
)
from ..schemas import ExportPayload
from ..services import backup as backup_service

router = APIRouter(prefix="/api", tags=["settings"])


def _key_hint(key: str | None) -> str | None:
    """Muestra solo el final de la clave: nunca se devuelve entera al navegador."""
    if not key:
        return None
    return "…" + key[-4:] if len(key) > 8 else "…"


@router.post("/settings/check/{source}")
def check_source(source: str):
    """Comprueba de verdad si una fuente externa responde y si la clave vale."""
    from ..services import external

    if source == "ebird":
        problem = external.ebird_taxonomy_failure(db=None)
        return {"source": "ebird", "ok": problem is None, "message": problem}
    if source == "ebird-detalle":
        info = external.ebird_diagnose(db=None)
        return {"source": "ebird", "ok": not info.get("error"), "message": info.get("error"), "detail": info}
    if source == "gbif":
        try:
            external.fetch_json(None, "gbif", f"{settings.gbif_api_url}/species/suggest", {"q": "picus", "limit": 1})
            return {"source": "gbif", "ok": True, "message": None}
        except external.ExternalError as exc:
            return {"source": "gbif", "ok": False, "message": exc.message}
        except Exception:  # noqa: BLE001
            return {"source": "gbif", "ok": False, "message": "respuesta inesperada de GBIF"}
    if source == "wikipedia":
        try:
            external.wikipedia_summary(None, "es", "Ave", raise_on_error=True)
            return {"source": "wikipedia", "ok": True, "message": None}
        except external.ExternalError as exc:
            return {"source": "wikipedia", "ok": False, "message": exc.message}
        except Exception:  # noqa: BLE001
            return {"source": "wikipedia", "ok": False, "message": "respuesta inesperada de Wikipedia"}
    raise HTTPException(404, "Fuente no soportada")


@router.get("/settings")
def get_settings_payload(db: Session = Depends(get_db)):
    sources = []
    for s in db.execute(select(ExternalSource)).scalars():
        sources.append(
            {
                "slug": s.slug,
                "name": s.name,
                "homepage": s.homepage,
                "license": s.license,
                "attribution": s.attribution,
                "terms_url": s.terms_url,
                "enabled": s.enabled,
                "last_sync_at": s.last_sync_at,
            }
        )
    return {
        "app": {"name": settings.app_name, "version": settings.app_version},
        "region": {
            "region": settings.home_region,
            "country": settings.home_country,
            "lat": settings.home_lat,
            "lon": settings.home_lon,
        },
        "integrations": {
            "external_lookup": settings.enable_external_lookup,
            "ebird_configured": bool(settings.ebird_api_key),
            "ebird_key_hint": _key_hint(settings.ebird_api_key),
            "gbif": True,
            "wikipedia": True,
            "iucn": False,
        },
        "api_protected": bool(settings.api_token),
        "sources": sources,
        "data_dir": str(settings.data_dir),
        "backup_dir": str(settings.backup_dir),
    }


@router.put("/settings/preferences")
def set_preference(payload: dict, db: Session = Depends(get_db)):
    allowed = {
        "theme", "default_group", "map_center", "map_zoom",
        "show_undiscovered", "offline_hint_dismissed",
    }
    saved = {}
    for key, value in payload.items():
        if key not in allowed:
            continue
        row = db.get(AppSetting, key)
        if row is None:
            row = AppSetting(key=key, value=value)
            db.add(row)
        else:
            row.value = value
        saved[key] = value
    db.commit()
    return saved


@router.get("/settings/preferences")
def get_preferences(db: Session = Depends(get_db)):
    return {row.key: row.value for row in db.execute(select(AppSetting)).scalars()}


# ----------------------------------------------------------------- exportación
@router.get("/export")
def export_data(db: Session = Depends(get_db)):
    """Exportación completa en JSON (datos y metadatos de imágenes)."""
    species_rows = db.execute(select(Species)).scalars().all()
    payload = {
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "version": settings.app_version,
        "species": [
            {
                "uuid": s.uuid,
                "scientific_name": s.scientific_name,
                "name_es": s.name_es,
                "name_en": s.name_en,
                "family_name": s.family_name,
                "order_name": s.order_name,
                "class_name": s.class_name,
                "description": s.description,
                "habitat": s.habitat,
                "feeding": s.feeding,
                "behavior": s.behavior,
                "reproduction": s.reproduction,
                "migration": s.migration,
                "conservation_status": s.conservation_status,
                "rarity_category": s.rarity_category,
                "discovered": s.discovered,
                "first_discovery_date": s.first_discovery_date.isoformat()
                if s.first_discovery_date else None,
                "notes": s.notes,
            }
            for s in species_rows
        ],
        "discoveries": [
            {
                "uuid": d.uuid,
                "species_uuid": next((s.uuid for s in species_rows if s.id == d.species_id), None),
                "discovered_on": d.discovered_on.isoformat(),
                "count_observed": d.count_observed,
                "notes": d.notes,
                "location": (
                    {
                        "name": d.location.name,
                        "latitude": d.location.latitude,
                        "longitude": d.location.longitude,
                        "country": d.location.country,
                        "region": d.location.region,
                        "locality": d.location.locality,
                    }
                    if d.location else None
                ),
            }
            for d in db.execute(select(Discovery)).scalars().all()
        ],
        "target_lists": [
            {
                "name": tl.name,
                "description": tl.description,
                "items": [
                    {
                        "species_uuid": db.get(Species, i.species_id).uuid,
                        "note": i.note,
                        "completed_on": i.completed_on.isoformat() if i.completed_on else None,
                    }
                    for i in tl.items
                ],
            }
            for tl in db.execute(select(TargetList)).scalars().all()
        ],
        "images": [
            {
                "species_uuid": db.get(Species, img.species_id).uuid,
                "kind": img.kind,
                "filename": img.filename,
                "caption": img.caption,
                "author": img.author,
                "license": img.license,
                "is_primary": img.is_primary,
            }
            for img in db.execute(select(ImageAsset)).scalars().all()
        ],
    }
    out_dir = Path(settings.backup_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    path = out_dir / f"biliscout-export-{stamp}.json"
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return FileResponse(path, media_type="application/json", filename=path.name)


# ------------------------------------------------------ copias reimportables
@router.get("/backup")
def backup_status(db: Session = Depends(get_db)):
    """Qué copias hay en el servidor y cuál es la última."""
    items = backup_service.list_backups()
    return {
        "backup_dir": str(settings.backup_dir),
        "count": len(items),
        "latest": items[0] if items else None,
        "backups": items,
        "automatic": _auto_backup_state(),
    }


@router.post("/backup", status_code=201)
def backup_now(db: Session = Depends(get_db)):
    """Crea una copia al momento (un solo .zip con datos e imágenes)."""
    path = backup_service.create_backup(db)
    return {
        "name": path.name,
        "path": str(path),
        "size_bytes": path.stat().st_size,
        "download": f"/api/backup/{path.name}",
    }


@router.get("/backup/latest")
def backup_latest_download():
    """Descarga la copia más reciente (o 404 si aún no hay ninguna)."""
    path = backup_service.latest_backup()
    if path is None:
        raise HTTPException(404, "Todavía no hay ninguna copia de seguridad")
    return FileResponse(path, media_type="application/zip", filename=path.name)


@router.get("/backup/{name}")
def backup_download(name: str):
    """Descarga una copia concreta. Nunca sale de `backup_dir`."""
    safe = Path(name).name
    path = Path(settings.backup_dir) / safe
    if not path.is_file() or not safe.startswith("biliscout-") or not safe.endswith(".zip"):
        raise HTTPException(404, "Copia no encontrada")
    return FileResponse(path, media_type="application/zip", filename=safe)


@router.post("/backup/import")
async def backup_import(file: UploadFile = File(...), db: Session = Depends(get_db)):
    """Restaura una copia subida desde el navegador, sin borrar nada."""
    data = await file.read()
    if not data:
        raise HTTPException(422, "El archivo está vacío")
    if len(data) > 2 * 1024 * 1024 * 1024:
        raise HTTPException(413, "La copia supera 2 GB")
    tmp_dir = Path(settings.data_dir) / "tmp"
    tmp_dir.mkdir(parents=True, exist_ok=True)
    tmp = tmp_dir / f"import-{datetime.now(timezone.utc).strftime('%Y%m%d-%H%M%S')}.zip"
    tmp.write_bytes(data)
    try:
        report = backup_service.import_backup(db, tmp)
    except backup_service.BackupError as exc:
        raise HTTPException(422, str(exc)) from exc
    finally:
        tmp.unlink(missing_ok=True)
    return {"ok": True, "report": report}


def _auto_backup_state() -> dict:
    return {
        "enabled": settings.auto_backup_enabled,
        "keep_days": settings.backup_keep_days,
        "hour_utc": settings.auto_backup_hour_utc,
    }


@router.get("/backup/images")
def backup_images(db: Session = Depends(get_db)):  # noqa: ARG001
    """Empaqueta las imágenes en un ZIP descargable."""
    media = Path(settings.media_dir)
    out_dir = Path(settings.backup_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    path = out_dir / f"biliscout-media-{stamp}.zip"
    with zipfile.ZipFile(path, "w", zipfile.ZIP_STORED) as zf:
        for file in media.rglob("*"):
            if file.is_file():
                zf.write(file, file.relative_to(media))
    return FileResponse(path, media_type="application/zip", filename=path.name)


@router.get("/backup/database")
def backup_database_info(db: Session = Depends(get_db)):
    """Indica la ruta de la BD y los comandos de copia recomendados (pg_dump)."""
    return {
        "database_url_scheme": settings.sqlalchemy_url.split(":", 1)[0],
        "instructions": {
            "postgres": (
                "docker compose exec -T db pg_dump -U biliscout biliscout > "
                "backup/biliscout-$(date +%F).sql"
            ),
            "restore": (
                "docker compose exec -T db psql -U biliscout -d biliscout < backup/biliscout.sql"
            ),
            "images": "Copia el volumen ./data/media (rsync -a data/media/ /backup/media/)",
        },
        "note": "Los datos nunca salen de tu servidor salvo que tú copies los ficheros.",
    }
