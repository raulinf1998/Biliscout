from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from ..db import get_db
from ..models import Species, TargetList, TargetListSpecies
from ..schemas import (
    SpeciesSummary,
    TargetItemIn,
    TargetItemOut,
    TargetListCreate,
    TargetListOut,
    TargetListUpdate,
)
from ..services import images as images_service
from ..services import species_service

router = APIRouter(prefix="/api/target-lists", tags=["targets"])


def _serialize(db: Session, tl: TargetList) -> TargetListOut:
    items = sorted(tl.items, key=lambda i: (i.completed_on is not None, i.id))
    image_map = species_service.primary_image_map(db, [i.species_id for i in items])
    rarity_map = species_service.latest_rarity_map(db, [i.species_id for i in items])
    out_items = []
    for item in items:
        sp = db.get(Species, item.species_id)
        species_out = None
        if sp:
            species_out = SpeciesSummary(
                **species_service.summary_dict(sp, image_map.get(sp.id), rarity_map.get(sp.id))
            )
        out_items.append(
            TargetItemOut(
                id=item.id, species_id=item.species_id, completed_on=item.completed_on,
                note=item.note, species=species_out,
            )
        )
    total = len(out_items)
    completed = sum(1 for i in out_items if i.completed_on)
    return TargetListOut(
        id=tl.id, name=tl.name, description=tl.description, color=tl.color,
        is_archived=tl.is_archived, items=out_items, total=total, completed=completed,
        progress=round(100 * completed / total, 1) if total else 0,
    )


@router.get("", response_model=list[TargetListOut])
def list_targets(db: Session = Depends(get_db)):
    lists = db.execute(
        select(TargetList).options(selectinload(TargetList.items)).order_by(TargetList.created_at)
    ).scalars().all()
    return [_serialize(db, tl) for tl in lists]


@router.post("", response_model=TargetListOut, status_code=201)
def create_target(payload: TargetListCreate, db: Session = Depends(get_db)):
    tl = TargetList(**payload.model_dump())
    db.add(tl)
    db.commit()
    db.refresh(tl)
    return _serialize(db, tl)


@router.patch("/{list_id}", response_model=TargetListOut)
def update_target(list_id: int, payload: TargetListUpdate, db: Session = Depends(get_db)):
    tl = db.get(TargetList, list_id)
    if not tl:
        raise HTTPException(404, "Lista no encontrada")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(tl, k, v)
    db.commit()
    return _serialize(db, tl)


@router.delete("/{list_id}", status_code=204)
def delete_target(list_id: int, db: Session = Depends(get_db)):
    tl = db.get(TargetList, list_id)
    if not tl:
        raise HTTPException(404, "Lista no encontrada")
    db.delete(tl)
    db.commit()


@router.post("/{list_id}/items", response_model=TargetListOut, status_code=201)
def add_item(list_id: int, payload: TargetItemIn, db: Session = Depends(get_db)):
    tl = db.get(TargetList, list_id)
    if not tl:
        raise HTTPException(404, "Lista no encontrada")

    species_id = payload.species_id
    if not species_id and payload.scientific_name:
        existing = species_service.find_duplicate(db, payload.scientific_name)
        if existing:
            species_id = existing.id
        else:
            # Se crea la especie como objetivo pendiente, sin datos inventados.
            sp = species_service.create_species(
                db, __import__("app.schemas", fromlist=["SpeciesCreate"]).SpeciesCreate(
                    scientific_name=payload.scientific_name
                ), is_custom=True,
            )
            species_id = sp.id
    if not species_id:
        raise HTTPException(422, "Debes indicar una especie")
    if not db.get(Species, species_id):
        raise HTTPException(404, "Especie no encontrada")

    dupe = db.execute(
        select(TargetListSpecies).where(
            TargetListSpecies.target_list_id == list_id,
            TargetListSpecies.species_id == species_id,
        )
    ).scalar_one_or_none()
    if dupe:
        return _serialize(db, tl)

    species = db.get(Species, species_id)
    db.add(
        TargetListSpecies(
            target_list_id=list_id,
            species_id=species_id,
            note=payload.note,
            completed_on=species.first_discovery_date if species and species.discovered else None,
        )
    )
    db.commit()
    db.refresh(tl)
    return _serialize(db, tl)


@router.delete("/{list_id}/items/{item_id}", response_model=TargetListOut)
def remove_item(list_id: int, item_id: int, db: Session = Depends(get_db)):
    tl = db.get(TargetList, list_id)
    if not tl:
        raise HTTPException(404, "Lista no encontrada")
    item = db.get(TargetListSpecies, item_id)
    if not item or item.target_list_id != list_id:
        raise HTTPException(404, "Elemento no encontrado")
    db.delete(item)
    db.commit()
    db.refresh(tl)
    return _serialize(db, tl)


@router.get("/suggest/{list_id}")
def suggest_for_list(list_id: int, db: Session = Depends(get_db)):
    """Sugiere especies del catálogo local sin descubrir y sin estar ya en la lista."""
    tl = db.get(TargetList, list_id)
    if not tl:
        raise HTTPException(404, "Lista no encontrada")
    in_list = {i.species_id for i in tl.items}
    rows = db.execute(
        select(Species).where(Species.discovered.is_(False)).order_by(
            func.coalesce(Species.name_es, Species.scientific_name)
        ).limit(50)
    ).scalars().all()
    image_map = species_service.primary_image_map(db, [s.id for s in rows])
    return [
        species_service.summary_dict(s, image_map.get(s.id))
        for s in rows
        if s.id not in in_list
    ][:20]
