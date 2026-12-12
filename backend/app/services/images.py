"""Gestión de imágenes: guardado en volumen persistente + miniaturas.

Reglas:
  * Nada se guarda en servicios externos.
  * Solo se aceptan imágenes reales (validación por Pillow, no por extensión).
  * Se generan miniaturas WebP para rendimiento.
  * Borrar una imagen borra también su miniatura del disco.
"""
from __future__ import annotations

import io
import logging
import uuid
from pathlib import Path

from PIL import Image, ImageOps, UnidentifiedImageError
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..models import ImageAsset

log = logging.getLogger("biliscout.images")

ALLOWED = {"image/jpeg", "image/png", "image/webp", "image/gif", "image/avif", "image/tiff"}
EXT = {"JPEG": ".jpg", "PNG": ".png", "WEBP": ".webp", "GIF": ".gif", "AVIF": ".avif", "TIFF": ".tiff"}


class ImageError(Exception):
    pass


def media_root() -> Path:
    root = Path(settings.media_dir)
    root.mkdir(parents=True, exist_ok=True)
    return root


def _save_file(data: bytes, filename: str) -> None:
    path = media_root() / filename
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)


def store_image(
    db: Session,
    species_id: int,
    data: bytes,
    original_name: str,
    *,
    kind: str = "personal",
    sex: str | None = None,
    caption: str | None = None,
    author: str | None = None,
    license: str | None = None,
    is_primary: bool = False,
    taken_at=None,
) -> ImageAsset:
    if not data:
        raise ImageError("El archivo está vacío.")
    if len(data) > settings.max_image_mb * 1024 * 1024:
        raise ImageError(f"La imagen supera el límite de {settings.max_image_mb} MB.")

    try:
        with Image.open(io.BytesIO(data)) as probe:
            probe.verify()
        with Image.open(io.BytesIO(data)) as img:
            img_format = (img.format or "JPEG").upper()
            img = ImageOps.exif_transpose(img)
            width, height = img.size
            if width * height > 80_000_000:
                raise ImageError("Imagen demasiado grande (más de 80 megapíxeles).")

            has_alpha = img.mode in ("RGBA", "LA", "PA") or (
                img.mode == "P" and "transparency" in img.info
            )
            ext = EXT.get(img_format, ".jpg")
            # Una ilustración con fondo transparente se guarda TAL CUAL (PNG/WebP)
            # para que encaje sin recuadro; pasarla a JPEG la rellenaría de negro
            # o de blanco y perdería el recorte.
            keep_lossless = has_alpha and ext in (".png", ".webp", ".gif")

            stem = uuid.uuid4().hex
            subdir = f"species/{species_id}"
            main_name = f"{subdir}/{stem}{ext}"
            thumb_name = f"{subdir}/{stem}_thumb.webp"

            if keep_lossless:
                _save_file(data, main_name)
                mime = f"image/{ext.lstrip('.')}"
            elif img_format in ("JPEG", "WEBP") and ext in (".jpg", ".webp"):
                out = img if img.mode in ("RGB", "L") else img.convert("RGB")
                buf = io.BytesIO()
                out.save(
                    buf,
                    format="JPEG" if ext == ".jpg" else "WEBP",
                    quality=92,
                    optimize=True,
                )
                _save_file(buf.getvalue(), main_name)
                mime = "image/jpeg" if ext == ".jpg" else "image/webp"
            else:
                _save_file(data, main_name)
                mime = f"image/{ext.lstrip('.')}"

            thumb = img.copy()
            thumb.thumbnail((settings.thumbnail_size, settings.thumbnail_size), Image.LANCZOS)
            if not has_alpha and thumb.mode not in ("RGB", "RGBA"):
                thumb = thumb.convert("RGB")
            tbuf = io.BytesIO()
            thumb.save(tbuf, format="WEBP", quality=82, method=4)
            _save_file(tbuf.getvalue(), thumb_name)
    except UnidentifiedImageError as exc:
        raise ImageError("El archivo no es una imagen válida.") from exc
    except ImageError:
        raise
    except Exception as exc:  # pragma: no cover
        log.exception("fallo procesando imagen")
        raise ImageError("No se pudo procesar la imagen.") from exc

    asset = ImageAsset(
        species_id=species_id,
        kind=kind,
        sex=clean_sex(sex) if kind == "illustration" else None,
        filename=main_name,
        thumb_filename=thumb_name,
        mime=mime,
        width=width,
        height=height,
        size_bytes=len(data),
        caption=caption,
        author=author,
        license=license,
        taken_at=taken_at,
        is_primary=is_primary,
    )
    db.add(asset)
    db.flush()

    if kind == "illustration":
        _enforce_illustration_rules(db, asset)
        # La ilustración que ya estaba marcada manda: si el usuario eligió que se
        # vea la hembra en la Pokédex, subir el macho no debe cambiarla.
        already_chosen = db.execute(
            select(ImageAsset).where(
                ImageAsset.species_id == species_id,
                ImageAsset.kind == "illustration",
                ImageAsset.is_primary.is_(True),
                ImageAsset.id != asset.id,
            )
        ).scalars().first()
        if already_chosen is None:
            asset.is_primary = True
        else:
            asset.is_primary = False
    elif is_primary:
        for other in db.execute(
            select(ImageAsset).where(
                ImageAsset.species_id == species_id,
                ImageAsset.kind.in_(("personal", "additional")),
                ImageAsset.id != asset.id,
            )
        ).scalars():
            other.is_primary = False
    db.flush()
    return asset


MAX_ILLUSTRATIONS = 2


MAX_SEX_TEXT = 60


def clean_sex(value: str | None) -> str | None:
    """Normaliza el texto de sexo: ``None`` si está vacío, recortado a 60.

    Vale tanto «macho»/«hembra»/«ambos» como un texto libre del usuario
    («MACHO izquierda, HEMBRA derecha»): se guarda tal cual.
    """
    if value is None:
        return None
    text = " ".join(str(value).split())
    return text[:MAX_SEX_TEXT] or None


class SexTextTooLong(ValueError):
    """El texto de sexo no cabe en la ficha."""


def validated_sex(value: str | None) -> str | None:
    """Como :func:`clean_sex`, pero avisa si el texto es demasiado largo."""
    if value is not None and len(" ".join(str(value).split())) > MAX_SEX_TEXT:
        raise SexTextTooLong(f"El texto del sexo no puede pasar de {MAX_SEX_TEXT} caracteres")
    return clean_sex(value)


def _is_pair(value: str | None) -> bool:
    """¿Es una ilustración de los dos sexos (sustituye a las demás)?"""
    low = (value or "").strip().lower()
    return low in ("ambos", "ambas")


def _enforce_illustration_rules(db: Session, asset: ImageAsset) -> None:
    """Como máximo dos ilustraciones (macho y hembra) o una sola de ambos.

    Si se sube una tercera sin sexo, se borra la más antigua que no sea macho ni
    hembra: nunca se acumulan ilustraciones sin sentido.
    """
    same = list(
        db.execute(
            select(ImageAsset)
            .where(
                ImageAsset.species_id == asset.species_id,
                ImageAsset.kind == "illustration",
            )
            .order_by(ImageAsset.id.asc())
        ).scalars()
    )
    if _is_pair(asset.sex):
        for other in same:
            if other.id != asset.id:
                delete_image(db, other)
        return
    while len(same) > MAX_ILLUSTRATIONS:
        # Nunca se descarta la ilustración elegida para el árbol si hay otra
        # que se pueda quitar en su lugar.
        victim = next((o for o in same if o.id != asset.id and not o.is_primary), None)
        if victim is None:
            victim = next((o for o in same if o.id != asset.id), None)
        if victim is None:
            break
        delete_image(db, victim)
        same.remove(victim)


def delete_image(db: Session, asset: ImageAsset) -> None:
    for name in (asset.filename, asset.thumb_filename):
        if not name:
            continue
        path = media_root() / name
        try:
            if path.exists():
                path.unlink()
        except OSError:  # pragma: no cover
            log.warning("no se pudo borrar %s", path)
    db.delete(asset)
    db.flush()


def set_primary(db: Session, asset: ImageAsset) -> None:
    asset.is_primary = True
    if asset.kind == "illustration":
        condition = ImageAsset.kind == "illustration"
    else:
        condition = ImageAsset.kind.in_(("personal", "additional"))
    for other in db.execute(
        select(ImageAsset).where(
            ImageAsset.species_id == asset.species_id, condition, ImageAsset.id != asset.id
        )
    ).scalars():
        other.is_primary = False
    db.flush()


def url_for(asset: ImageAsset | None) -> tuple[str | None, str | None]:
    if not asset:
        return None, None
    return f"/media/{asset.filename}", (f"/media/{asset.thumb_filename}" if asset.thumb_filename else None)


def illustrations(images: list[ImageAsset]) -> list[ImageAsset]:
    """Ilustraciones en orden de presentación: macho, hembra, luego el resto."""
    order = {"macho": 0, "hembra": 1}
    ill = [i for i in images if i.kind == "illustration"]
    return sorted(
        ill,
        key=lambda i: (
            order.get((i.sex or "").strip().lower(), 2),
            i.sort_order or 0,
            i.id,
        ),
    )


def main_image(images: list[ImageAsset]) -> ImageAsset | None:
    """Ilustración principal si existe; si no, foto principal; si no, la primera."""
    illustrations = [i for i in images if i.kind == "illustration"]
    if illustrations:
        return next((i for i in illustrations if i.is_primary), illustrations[0])
    photos = [i for i in images if i.kind != "illustration"]
    if photos:
        return next((i for i in photos if i.is_primary), photos[0])
    return images[0] if images else None
