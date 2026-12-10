from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import Discovery, Location, Species
from ..schemas import (
    DiscoveryOut,
    DiscoveryUpdate,
    ImageOut,
    LocationOut,
)
from ..services import species_service
from ..services import images as images_service

router = APIRouter(prefix="/api", tags=["discoveries"])


def _out(discovery: Discovery, db: Session) -> DiscoveryOut:
    out = DiscoveryOut.model_validate(discovery)
    if discovery.photo_image:
        img = ImageOut.model_validate(discovery.photo_image)
        img.url, img.thumb_url = images_service.url_for(discovery.photo_image)
        out.photo_image = img
    return out


@router.get("/discoveries", response_model=list[dict])
def list_discoveries(
    group: str | None = None,
    country: str | None = None,
    region: str | None = None,
    year: int | None = None,
    rarity: str | None = Query(None, alias="rarity"),
    db: Session = Depends(get_db),
):
    rows = species_service.filter_discoveries(
        db, group=group, country=country, region=region, year=year, rarity=rarity
    )
    image_map = species_service.primary_image_map(db, [sp.id for _d, sp, _l in rows])
    album = []
    for discovery, species, location in rows:
        img = image_map.get(species.id)
        url, thumb = images_service.url_for(img)
        photo = discovery.photo_image
        album.append(
            {
                "id": discovery.id,
                "uuid": discovery.uuid,
                "species_id": species.id,
                "name_es": species.name_es,
                "scientific_name": species.scientific_name,
                "group_id": species.group_id,
                "rarity": species.rarity_category,
                "conservation_status": species.conservation_status,
                "discovered_on": discovery.discovered_on,
                "discovered_time": discovery.discovered_time,
                "count_observed": discovery.count_observed,
                "notes": discovery.notes,
                "location": LocationOut.model_validate(location) if location else None,
                "illustration_url": url,
                "illustration_thumb_url": thumb,
                "photo_url": f"/media/{photo.filename}" if photo else None,
                "photo_thumb_url": (
                    f"/media/{photo.thumb_filename}" if photo and photo.thumb_filename else None
                ),
            }
        )
    return album


@router.get("/discoveries/filters")
def discovery_filters(db: Session = Depends(get_db)):
    from datetime import date

    from sqlalchemy import func, select

    from ..models import AnimalGroup

    countries = [
        r for (r,) in db.execute(
            select(Location.country).where(Location.country.is_not(None)).distinct()
        ).all() if r
    ]
    regions = [
        r for (r,) in db.execute(
            select(Location.region).where(Location.region.is_not(None)).distinct()
        ).all() if r
    ]
    years = sorted(
        {
            y for (y,) in db.execute(
                select(func.extract("year", Discovery.discovered_on)).distinct()
            ).all() if y
        },
        reverse=True,
    )
    return {
        "countries": sorted(countries),
        "regions": sorted(regions),
        "years": [int(y) for y in years],
        "groups": [
            {"slug": g.slug, "name_es": g.name_es}
            for g in db.execute(select(AnimalGroup).order_by(AnimalGroup.sort_order)).scalars()
        ],
        "rarities": ["común", "poco común", "raro", "muy raro", "excepcional"],
    }


@router.patch("/discoveries/{discovery_id}", response_model=DiscoveryOut)
def update_discovery(discovery_id: int, payload: DiscoveryUpdate, db: Session = Depends(get_db)):
    discovery = db.get(Discovery, discovery_id)
    if not discovery:
        raise HTTPException(404, "Descubrimiento no encontrado")
    data = payload.model_dump(exclude_unset=True)
    location_payload = data.pop("location", None)
    if location_payload:
        loc = species_service.resolve_location(db, location_payload)
        if loc:
            discovery.location_id = loc.id
    for key, value in data.items():
        setattr(discovery, key, value)

    species = db.get(Species, discovery.species_id)
    if species:
        # Recalcular la primera fecha si este era el descubrimiento original.
        first = db.query(Discovery).filter(Discovery.species_id == species.id).order_by(
            Discovery.discovered_on
        ).first()
        if first:
            species.first_discovery_date = first.discovered_on
            species.first_discovery_location_id = first.location_id
    db.commit()
    db.refresh(discovery)
    return _out(discovery, db)


@router.delete("/discoveries/{discovery_id}", status_code=204)
def delete_discovery(discovery_id: int, db: Session = Depends(get_db)):
    discovery = db.get(Discovery, discovery_id)
    if not discovery:
        raise HTTPException(404, "Descubrimiento no encontrado")
    species = db.get(Species, discovery.species_id)
    db.delete(discovery)
    db.flush()
    remaining = db.query(Discovery).filter(Discovery.species_id == discovery.species_id).all()
    if species:
        if remaining:
            first = min(remaining, key=lambda d: d.discovered_on)
            species.first_discovery_date = first.discovered_on
            species.first_discovery_location_id = first.location_id
        else:
            species.discovered = False
            species.first_discovery_date = None
            species.first_discovery_location_id = None
    db.commit()
