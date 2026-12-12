"""Copias de seguridad de Biliscout en **un solo archivo** reimportable.

Antes había dos piezas sueltas: un JSON con los datos (`/api/export`) y un ZIP
con las imágenes (`/api/backup/images`). Para restaurar había que juntar los
dos a mano y no existía ninguna forma de importarlos desde la app.

Ahora una copia es **un único `.zip`**:

    manifest.json      → versión, fecha y recuento de lo que contiene
    data.json          → especies, descubrimientos, listas, imágenes, ajustes
    media/<ruta>       → las imágenes, con la misma ruta que en `media_dir`

El ZIP se genera en `backup_dir` y se puede:

  * automatizar (una copia al día, rotación por días),
  * descargar desde Ajustes,
  * subir de vuelta desde Ajustes (`import_backup`) sin perder nada:
    las especies, descubrimientos e imágenes se **insertan o actualizan** por
    su UUID/clave, nunca se borra lo que ya existe.
"""
from __future__ import annotations

import json
import logging
import zipfile
from datetime import date, datetime, time, timezone
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..models import (
    AnimalGroup,
    AppSetting,
    Discovery,
    ImageAsset,
    Location,
    Species,
    TargetList,
    TargetListSpecies,
)

log = logging.getLogger("biliscout.backup")

MANIFEST = "manifest.json"
DATA = "data.json"
MEDIA_PREFIX = "media/"
FORMAT = "biliscout-backup"
FORMAT_VERSION = 1

# Columnas de `species` que se copian (las de la ficha y el estado de colección).
SPECIES_FIELDS = [
    "scientific_name", "canonical_name", "name_es", "name_en", "family_name",
    "order_name", "class_name", "phylum_name", "kingdom_name", "genus", "rank",
    "description", "physical_traits", "habitat", "feeding", "behavior",
    "reproduction", "migration", "distribution_text", "quirks",
    "length_cm", "weight_g", "wingspan_cm",
    "conservation_status", "conservation_source", "conservation_trend",
    "rarity_category", "rarity_global_category", "discovered",
    "first_discovery_date", "is_custom", "notes",
]

# Ajustes que NO se copian: son estado de la app, no datos del usuario.
SKIP_SETTINGS = {"offline_hint_dismissed"}


# ------------------------------------------------------------------ utilidades
def _iso(value: Any) -> Any:
    if isinstance(value, (datetime, date, time)):
        return value.isoformat()
    return value


def _date(value: Any) -> date | None:
    return date.fromisoformat(value) if value else None


def _datetime(value: Any) -> datetime | None:
    if not value:
        return None
    parsed = datetime.fromisoformat(value)
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def backup_dir() -> Path:
    path = Path(settings.backup_dir)
    path.mkdir(parents=True, exist_ok=True)
    return path


# ------------------------------------------------------------------ exportar
def build_payload(db: Session) -> dict:
    """Todo lo que hace falta para reconstruir la colección, en un dict."""
    group_slug = {g.id: g.slug for g in db.execute(select(AnimalGroup)).scalars()}
    species_rows = db.execute(select(Species)).scalars().all()
    by_id = {s.id: s for s in species_rows}
    images = db.execute(select(ImageAsset)).scalars().all()
    image_uuid = {i.id: i.uuid for i in images}

    return {
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "version": settings.app_version,
        "species": [
            {
                "uuid": s.uuid,
                "group_slug": group_slug.get(s.group_id),
                **{f: _iso(getattr(s, f)) for f in SPECIES_FIELDS},
            }
            for s in species_rows
        ],
        "discoveries": [
            {
                "uuid": d.uuid,
                "client_uuid": d.client_uuid,
                "species_uuid": by_id[d.species_id].uuid if d.species_id in by_id else None,
                "discovered_on": _iso(d.discovered_on),
                "discovered_time": _iso(d.discovered_time),
                "count_observed": d.count_observed,
                "sex": d.sex,
                "age_plumage": d.age_plumage,
                "notes": d.notes,
                "is_first": d.is_first,
                "rarity_at_discovery": d.rarity_at_discovery,
                "photo_uuid": image_uuid.get(d.photo_image_id or 0),
                "location": _location_dict(d.location),
            }
            for d in db.execute(select(Discovery)).scalars()
        ],
        "images": [
            {
                "uuid": img.uuid,
                "species_uuid": by_id[img.species_id].uuid if img.species_id in by_id else None,
                "kind": img.kind,
                "sex": img.sex,
                "filename": img.filename,
                "thumb_filename": img.thumb_filename,
                "mime": img.mime,
                "width": img.width,
                "height": img.height,
                "size_bytes": img.size_bytes,
                "is_primary": img.is_primary,
                "sort_order": img.sort_order,
                "caption": img.caption,
                "author": img.author,
                "license": img.license,
                "taken_at": _iso(img.taken_at),
            }
            for img in images
        ],
        "target_lists": [
            {
                "name": tl.name,
                "description": tl.description,
                "color": tl.color,
                "is_archived": tl.is_archived,
                "items": [
                    {
                        "species_uuid": by_id[i.species_id].uuid if i.species_id in by_id else None,
                        "note": i.note,
                        "completed_on": _iso(i.completed_on),
                    }
                    for i in tl.items
                ],
            }
            for tl in db.execute(select(TargetList)).scalars()
        ],
        "settings": {
            row.key: row.value
            for row in db.execute(select(AppSetting)).scalars()
            if row.key not in SKIP_SETTINGS
        },
    }


def _location_dict(loc: Location | None) -> dict | None:
    if not loc:
        return None
    return {
        "name": loc.name,
        "latitude": loc.latitude,
        "longitude": loc.longitude,
        "country": loc.country,
        "region": loc.region,
        "locality": loc.locality,
        "notes": loc.notes,
        "source": loc.source,
    }


# ------------------------------------------------------------------ copia
def create_backup(db: Session, *, path: Path | None = None) -> Path:
    """Crea un `.zip` con datos + imágenes y devuelve su ruta."""
    payload = build_payload(db)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    target = path or (backup_dir() / f"biliscout-{stamp}.zip")

    media = Path(settings.media_dir)
    files = 0
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
        zf.writestr(DATA, json.dumps(payload, ensure_ascii=False, indent=1))
        if media.exists():
            for file in media.rglob("*"):
                if file.is_file():
                    zf.write(file, f"{MEDIA_PREFIX}{file.relative_to(media).as_posix()}")
                    files += 1
        manifest = {
            "format": FORMAT,
            "format_version": FORMAT_VERSION,
            "app_version": settings.app_version,
            "created_at": datetime.now(timezone.utc).isoformat(),
            "species": len(payload["species"]),
            "discoveries": len(payload["discoveries"]),
            "images": len(payload["images"]),
            "media_files": files,
        }
        zf.writestr(MANIFEST, json.dumps(manifest, ensure_ascii=False, indent=1))
    log.info("copia creada: %s (%s imágenes)", target.name, files)
    return target


def prune_backups(keep_days: int = 30) -> list[str]:
    """Borra copias automáticas más antiguas que `keep_days`. Devuelve las borradas."""
    removed: list[str] = []
    if keep_days <= 0:
        return removed
    cutoff = datetime.now(timezone.utc).timestamp() - keep_days * 86400
    for file in backup_dir().glob("biliscout-*.zip"):
        try:
            if file.stat().st_mtime < cutoff:
                file.unlink()
                removed.append(file.name)
        except OSError:  # pragma: no cover
            log.warning("no se pudo borrar la copia %s", file)
    return removed


def daily_backup(db: Session, keep_days: int = 30) -> dict:
    """Una copia al día (idempotente: si ya hay una de hoy, no hace otra)."""
    today = datetime.now(timezone.utc).strftime("%Y%m%d")
    for file in backup_dir().glob(f"biliscout-{today}-*.zip"):
        return {"created": False, "path": str(file), "reason": "ya había una copia de hoy"}
    path = create_backup(db)
    removed = prune_backups(keep_days)
    return {"created": True, "path": str(path), "removed": removed}


def list_backups() -> list[dict]:
    out = []
    for file in sorted(backup_dir().glob("biliscout-*.zip"), reverse=True):
        stat = file.stat()
        out.append(
            {
                "name": file.name,
                "size_bytes": stat.st_size,
                "created_at": datetime.fromtimestamp(stat.st_mtime, timezone.utc).isoformat(),
            }
        )
    return out


def latest_backup() -> Path | None:
    files = sorted(backup_dir().glob("biliscout-*.zip"), reverse=True)
    return files[0] if files else None


# ------------------------------------------------------------------ importar
class BackupError(ValueError):
    """El archivo no es una copia de Biliscout o está dañada."""


def read_backup(path: Path) -> dict:
    """Lee y valida una copia. No escribe nada."""
    try:
        with zipfile.ZipFile(path) as zf:
            names = set(zf.namelist())
            if DATA not in names:
                raise BackupError(
                    "El archivo no contiene data.json: no parece una copia de Biliscout."
                )
            payload = json.loads(zf.read(DATA).decode("utf-8"))
    except zipfile.BadZipFile as exc:
        raise BackupError("El archivo no es un ZIP válido.") from exc
    if not isinstance(payload, dict) or "species" not in payload:
        raise BackupError("La copia no tiene especies: está incompleta o es de otra app.")
    return payload


def import_backup(db: Session, path: Path, *, restore_media: bool = True) -> dict:
    """Restaura una copia **sin borrar nada** de lo que ya existe.

    - Especies: por UUID (si no existe, se crea).
    - Descubrimientos e imágenes: por UUID; se actualizan los campos.
    - Imágenes: se vuelcan sus ficheros en `media_dir` si no están.
    - Listas y ajustes: se recrean/actualizan por nombre y clave.
    """
    payload = read_backup(path)
    report = {
        "species_created": 0,
        "species_updated": 0,
        "discoveries_created": 0,
        "images_created": 0,
        "media_restored": 0,
        "settings_restored": 0,
        "lists_created": 0,
        "warnings": [],
    }

    # --- grupos (por slug; nunca se crean grupos nuevos)
    groups = {g.slug: g for g in db.execute(select(AnimalGroup)).scalars()}

    # --- especies
    uuid_to_species: dict[str, Species] = {}
    for row in payload.get("species", []):
        uuid = row.get("uuid")
        if not uuid:
            continue
        species = db.execute(select(Species).where(Species.uuid == uuid)).scalars().first()
        if species is None:
            species = Species(uuid=uuid, scientific_name=row.get("scientific_name") or "Sin nombre")
            db.add(species)
            report["species_created"] += 1
        else:
            report["species_updated"] += 1
        for field in SPECIES_FIELDS:
            if field not in row:
                continue
            value = row[field]
            if field == "first_discovery_date":
                value = _date(value)
            setattr(species, field, value)
        group = groups.get(row.get("group_slug") or "")
        if group is not None:
            species.group_id = group.id
        uuid_to_species[uuid] = species
    db.flush()

    # --- imágenes (primero los metadatos: un descubrimiento puede apuntar a una)
    uuid_to_image: dict[str, ImageAsset] = {}
    for row in payload.get("images", []):
        species = uuid_to_species.get(row.get("species_uuid") or "")
        if species is None:
            continue
        img = db.execute(
            select(ImageAsset).where(ImageAsset.uuid == row.get("uuid"))
        ).scalars().first()
        if img is None:
            img = ImageAsset(uuid=row["uuid"], species_id=species.id, filename=row["filename"])
            db.add(img)
            report["images_created"] += 1
        img.species_id = species.id
        for field in (
            "kind", "sex", "filename", "thumb_filename", "mime", "width", "height",
            "size_bytes", "is_primary", "sort_order", "caption", "author", "license",
        ):
            if field in row:
                setattr(img, field, row[field])
        img.taken_at = _datetime(row.get("taken_at"))
        uuid_to_image[row["uuid"]] = img
    db.flush()

    # --- ubicaciones y descubrimientos
    for row in payload.get("discoveries", []):
        species = uuid_to_species.get(row.get("species_uuid") or "")
        if species is None:
            report["warnings"].append(f"descubrimiento sin especie: {row.get('uuid')}")
            continue
        disc = db.execute(
            select(Discovery).where(Discovery.uuid == row.get("uuid"))
        ).scalars().first()
        if disc is None:
            disc = Discovery(
                uuid=row["uuid"],
                species_id=species.id,
                discovered_on=_date(row.get("discovered_on")) or date.today(),
            )
            db.add(disc)
            report["discoveries_created"] += 1
        disc.species_id = species.id
        disc.client_uuid = row.get("client_uuid")
        disc.discovered_on = _date(row.get("discovered_on")) or disc.discovered_on
        disc.count_observed = row.get("count_observed")
        disc.sex = row.get("sex")
        disc.age_plumage = row.get("age_plumage")
        disc.notes = row.get("notes")
        disc.rarity_at_discovery = row.get("rarity_at_discovery")
        if row.get("is_first") is not None:
            disc.is_first = row["is_first"]
        photo = uuid_to_image.get(row.get("photo_uuid") or "")
        if photo is not None:
            disc.photo_image_id = photo.id
        loc = row.get("location")
        if loc:
            disc.location = Location(
                name=loc.get("name"),
                latitude=loc.get("latitude"),
                longitude=loc.get("longitude"),
                country=loc.get("country"),
                region=loc.get("region"),
                locality=loc.get("locality"),
                notes=loc.get("notes"),
                source=loc.get("source"),
            )
    db.flush()

    # --- listas de objetivos
    for row in payload.get("target_lists", []):
        name = row.get("name")
        if not name:
            continue
        tl = db.execute(select(TargetList).where(TargetList.name == name)).scalars().first()
        if tl is None:
            tl = TargetList(name=name)
            db.add(tl)
            report["lists_created"] += 1
        tl.description = row.get("description")
        tl.color = row.get("color")
        if row.get("is_archived") is not None:
            tl.is_archived = row["is_archived"]
        db.flush()
        existing = {
            i.species_id for i in db.execute(
                select(TargetListSpecies).where(TargetListSpecies.target_list_id == tl.id)
            ).scalars()
        }
        for item in row.get("items", []):
            species = uuid_to_species.get(item.get("species_uuid") or "")
            if species is None or species.id in existing:
                continue
            db.add(
                TargetListSpecies(
                    target_list_id=tl.id,
                    species_id=species.id,
                    note=item.get("note"),
                    completed_on=_date(item.get("completed_on")),
                )
            )

    # --- ajustes
    for key, value in (payload.get("settings") or {}).items():
        if key in SKIP_SETTINGS:
            continue
        row = db.get(AppSetting, key)
        if row is None:
            db.add(AppSetting(key=key, value=value))
        else:
            row.value = value
        report["settings_restored"] += 1

    # --- ficheros de las imágenes (al final: si algo falla antes, no hay basura)
    if restore_media:
        report["media_restored"] = _restore_media(path)

    db.commit()
    return report


def _restore_media(path: Path) -> int:
    """Copia los ficheros del ZIP que falten en `media_dir`. Nunca sobrescribe."""
    media = Path(settings.media_dir)
    media.mkdir(parents=True, exist_ok=True)
    restored = 0
    with zipfile.ZipFile(path) as zf:
        for name in zf.namelist():
            if not name.startswith(MEDIA_PREFIX) or name.endswith("/"):
                continue
            relative = name[len(MEDIA_PREFIX):]
            target = (media / relative).resolve()
            # Seguridad: nunca escribir fuera de media_dir (rutas con «..»).
            if not str(target).startswith(str(media.resolve())):
                continue
            if target.exists():
                continue
            target.parent.mkdir(parents=True, exist_ok=True)
            with zf.open(name) as src, open(target, "wb") as dst:
                dst.write(src.read())
            restored += 1
    return restored
