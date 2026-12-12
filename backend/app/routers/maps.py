from __future__ import annotations

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import AnimalGroup
from ..schemas import MapPoint
from ..services import images as images_service
from ..services import species_service

router = APIRouter(prefix="/api/maps", tags=["maps"])


@router.get("/discoveries", response_model=list[MapPoint])
def discovery_map(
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
    ids = [sp.id for _d, sp, _l in rows]
    image_map = species_service.primary_image_map(db, ids)
    groups = {g.id: g.slug for g in db.query(AnimalGroup).all()}
    points: list[MapPoint] = []
    for discovery, species, location in rows:
        if not location or location.latitude is None or location.longitude is None:
            continue
        _url, thumb = images_service.url_for(image_map.get(species.id))
        points.append(
            MapPoint(
                discovery_id=discovery.id,
                species_id=species.id,
                name_es=species.name_es,
                scientific_name=species.scientific_name,
                discovered_on=discovery.discovered_on,
                latitude=location.latitude,
                longitude=location.longitude,
                country=location.country,
                region=location.region,
                locality=location.locality or location.name,
                rarity=species.rarity_category,
                group_slug=groups.get(species.group_id),
                thumb_url=thumb,
            )
        )
    return points


@router.get("/unlocated")
def unlocated_discoveries(db: Session = Depends(get_db)):
    from ..models import Discovery

    rows = (
        db.query(Discovery)
        .outerjoin(Discovery.location)
        .all()
    )
    return {
        "count": sum(1 for d in rows if not d.location or d.location.latitude is None),
        "note": "Descubrimientos sin coordenadas no se muestran en el mapa.",
    }


@router.get("/geocode/reverse")
def geocode_reverse(lat: float, lon: float, db: Session = Depends(get_db)):
    """País / región / provincia / municipio de un punto del mapa.

    Lo llama el formulario de avistamiento al tocar el mapa. Si el servicio no
    responde, devuelve `ok: false` con el motivo: el formulario NO inventa un
    lugar, deja los campos como estaban y avisa.
    """
    from ..services import geocoding

    try:
        return geocoding.reverse(db, lat, lon)
    except geocoding.GeocodeUnavailable as exc:
        return {
            "ok": False,
            "error": f"No se pudo consultar el lugar ahora mismo ({exc}). Puedes escribirlo a mano.",
        }
