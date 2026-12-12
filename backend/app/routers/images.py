from __future__ import annotations

from pathlib import Path

import logging

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..models import ImageAsset, Species
from ..schemas import ImageOut, ImageUpdate
from ..services import images as svc

router = APIRouter(prefix="/api", tags=["images"])
log = logging.getLogger("biliscout.images_api")


def _sex_or_422(value: str | None) -> str | None:
    """Texto de sexo normalizado, o 422 si no cabe."""
    try:
        return svc.validated_sex(value)
    except svc.SexTextTooLong as exc:
        raise HTTPException(422, str(exc)) from exc


def _with_urls(asset: ImageAsset) -> ImageOut:
    out = ImageOut.model_validate(asset)
    out.url, out.thumb_url = svc.url_for(asset)
    return out


@router.post("/species/{species_id}/images", response_model=ImageOut, status_code=201)
async def upload_image(
    species_id: int,
    file: UploadFile = File(...),
    kind: str = Form("personal"),
    caption: str | None = Form(None),
    author: str | None = Form(None),
    license: str | None = Form(None),
    is_primary: bool = Form(False),
    sex: str | None = Form(None),
    db: Session = Depends(get_db),
):
    species = db.get(Species, species_id)
    if not species:
        raise HTTPException(404, "Especie no encontrada")
    if kind not in ("illustration", "personal", "additional"):
        raise HTTPException(422, "Tipo de imagen no válido")
    # El sexo admite texto libre («MACHO y HEMBRA», «macho izq., hembra dcha.»).
    sex = _sex_or_422(sex)

    data = await file.read()
    if len(data) > settings.max_image_mb * 1024 * 1024:
        raise HTTPException(413, f"La imagen supera {settings.max_image_mb} MB")
    try:
        asset = svc.store_image(
            db, species_id, data, file.filename or "imagen",
            kind=kind, sex=sex, caption=caption, author=author, license=license,
            is_primary=is_primary,
        )
    except svc.ImageError as exc:
        raise HTTPException(422, str(exc)) from exc
    db.commit()
    return _with_urls(asset)


@router.post("/species/{species_id}/images/bulk")
async def upload_many(
    species_id: int,
    files: list[UploadFile] = File(...),
    kind: str = Form("personal"),
    sex: str | None = Form(None),
    db: Session = Depends(get_db),
):
    """Sube varias imágenes de una vez.

    Devuelve 207 como máximo, con el resultado de CADA archivo: así una foto
    dañada no impide que se guarden las demás (antes se perdía todo el lote).
    """
    species = db.get(Species, species_id)
    if not species:
        raise HTTPException(404, "Especie no encontrada")
    if kind not in ("illustration", "personal", "additional"):
        raise HTTPException(422, "Tipo de imagen no válido")
    sex = _sex_or_422(sex)
    if not files:
        raise HTTPException(422, "No se ha enviado ninguna imagen")
    if len(files) > 40:
        raise HTTPException(422, "Demasiadas imágenes de golpe (máximo 40)")

    results = []
    for up in files:
        name = up.filename or "imagen"
        try:
            data = await up.read()
            if not data:
                raise svc.ImageError("El archivo está vacío.")
            if len(data) > settings.max_image_mb * 1024 * 1024:
                raise svc.ImageError(f"Supera el límite de {settings.max_image_mb} MB.")
            asset = svc.store_image(
                db,
                species_id,
                data,
                name,
                kind=kind,
                sex=sex or None,
                is_primary=False,
            )
            db.flush()
            results.append({"filename": name, "ok": True, "id": asset.id})
        except svc.ImageError as exc:
            results.append({"filename": name, "ok": False, "error": str(exc)})
        except Exception:  # noqa: BLE001 - un archivo roto no debe tumbar el lote
            log.exception("fallo subiendo %s", name)
            db.rollback()
            results.append(
                {"filename": name, "ok": False, "error": "No se pudo procesar la imagen."}
            )
    db.commit()
    saved = sum(1 for r in results if r["ok"])
    return {
        "saved": saved,
        "failed": len(results) - saved,
        "results": results,
    }


@router.get("/species/{species_id}/images", response_model=list[ImageOut])
def list_images(species_id: int, db: Session = Depends(get_db)):
    assets = (
        db.query(ImageAsset)
        .filter(ImageAsset.species_id == species_id)
        .order_by(ImageAsset.kind.asc(), ImageAsset.sort_order, ImageAsset.id)
        .all()
    )
    return [_with_urls(a) for a in assets]


@router.patch("/images/{image_id}", response_model=ImageOut)
def update_image(image_id: int, payload: ImageUpdate, db: Session = Depends(get_db)):
    asset = db.get(ImageAsset, image_id)
    if not asset:
        raise HTTPException(404, "Imagen no encontrada")
    data = payload.model_dump(exclude_unset=True)
    if "sex" in data and asset.kind != "illustration":
        raise HTTPException(422, "El sexo solo se aplica a las ilustraciones")
    if "sex" in data:
        # Texto libre: se guarda tal cual (recortado), no se valida contra una lista.
        data["sex"] = _sex_or_422(data["sex"])
    for key, value in data.items():
        if key == "is_primary":
            continue
        setattr(asset, key, value)
    if data.get("is_primary"):
        svc.set_primary(db, asset)
    db.commit()
    return _with_urls(asset)


@router.post("/images/{image_id}/primary", response_model=ImageOut)
def make_primary(image_id: int, db: Session = Depends(get_db)):
    asset = db.get(ImageAsset, image_id)
    if not asset:
        raise HTTPException(404, "Imagen no encontrada")
    svc.set_primary(db, asset)
    db.commit()
    return _with_urls(asset)


@router.delete("/images/{image_id}", status_code=204)
def remove_image(image_id: int, db: Session = Depends(get_db)):
    asset = db.get(ImageAsset, image_id)
    if not asset:
        raise HTTPException(404, "Imagen no encontrada")
    svc.delete_image(db, asset)
    db.commit()
