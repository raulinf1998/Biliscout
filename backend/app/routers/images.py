from __future__ import annotations

from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from sqlalchemy.orm import Session

from ..config import settings
from ..db import get_db
from ..models import ImageAsset, Species
from ..schemas import ImageOut, ImageUpdate
from ..services import images as svc

router = APIRouter(prefix="/api", tags=["images"])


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
    db: Session = Depends(get_db),
):
    species = db.get(Species, species_id)
    if not species:
        raise HTTPException(404, "Especie no encontrada")
    if kind not in ("illustration", "personal", "additional"):
        raise HTTPException(422, "Tipo de imagen no válido")

    data = await file.read()
    if len(data) > settings.max_image_mb * 1024 * 1024:
        raise HTTPException(413, f"La imagen supera {settings.max_image_mb} MB")
    try:
        asset = svc.store_image(
            db, species_id, data, file.filename or "imagen",
            kind=kind, caption=caption, author=author, license=license  ,
            is_primary=is_primary,
        )
    except svc.ImageError as exc:
        raise HTTPException(422, str(exc)) from exc
    db.commit()
    return _with_urls(asset)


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
    if data.get("is_primary"):
        svc.set_primary(db, asset)
        data.pop("is_primary")
    for key, value in data.items():
        setattr(asset, key, value)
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
