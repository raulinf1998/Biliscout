from __future__ import annotations

import logging

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError as integrity_error
from sqlalchemy.orm import Session, selectinload

from ..config import settings
from ..db import get_db
from ..models import (
    AnimalGroup,
    ConservationStatus,
    DistributionData,
    Discovery,
    Family,
    ImageAsset,
    RarityAssessment,
    Species,
    SpeciesExternalId,
    SpeciesFieldSource,
)
from ..schemas import (
    DiscoveryIn,
    DiscoveryOut,
    ExternalSearchResult,
    FamilyCreate,
    FamilyOut,
    GroupOut,
    ImportPreview,
    RarityManualIn,
    RarityOut,
    SpeciesCreate,
    SpeciesDetail,
    SpeciesPage,
    SpeciesSummary,
    SpeciesUpdate,
)
from ..services import external, importer, rarity, species_service
from ..services import images as images_service

log = logging.getLogger("biliscout.species_api")
router = APIRouter(prefix="/api", tags=["species"])

RARITY_ORDER = ["común", "poco común", "raro", "muy raro", "excepcional"]


def _detail(db: Session, species: Species) -> SpeciesDetail:
    images = list(species.images)
    summary = species_service.summary_dict(species, images_service.main_image(images))
    assessment = db.execute(
        select(RarityAssessment)
        .where(RarityAssessment.species_id == species.id)
        .order_by(RarityAssessment.computed_at.desc())
    ).scalars().first()

    group = db.get(AnimalGroup, species.group_id) if species.group_id else None
    cons = db.execute(
        select(ConservationStatus)
        .where(ConservationStatus.species_id == species.id)
        .order_by(ConservationStatus.updated_at.desc())
    ).scalars().all()

    detail = SpeciesDetail(
        **summary,
        description=species.description,
        physical_traits=species.physical_traits,
        habitat=species.habitat,
        feeding=species.feeding,
        behavior=species.behavior,
        reproduction=species.reproduction,
        migration=species.migration,
        distribution_text=species.distribution_text,
        length_cm=species.length_cm,
        weight_g=species.weight_g,
        wingspan_cm=species.wingspan_cm,
        quirks=species.quirks,
        notes=species.notes,
        tags=species.tags or [],
        rank=species.rank,
        genus=species.genus,
        class_name=species.class_name,
        phylum_name=species.phylum_name,
        kingdom_name=species.kingdom_name,
        family_id=species.family_id,
        group_slug=group.slug if group else None,
        group_name=group.name_es if group else None,
        conservation_trend=species.conservation_trend,
        conservation_source=species.conservation_source,
        conservation_updated_at=species.conservation_updated_at,
        images=[
            ImageOutFactory(a)
            for a in sorted(
                images,
                key=lambda i: (
                    # Ilustraciones primero, macho antes que hembra.
                    i.kind != "illustration",
                    {"macho": 0, "hembra": 1, "ambos": 2}.get(i.sex or "", 3),
                    i.sort_order,
                    i.id,
                ),
            )
        ],
        discoveries=[
            DiscoveryOut.model_validate(d) for d in sorted(species.discoveries, key=lambda d: d.discovered_on, reverse=True)
        ],
        rarity=RarityOut.model_validate(assessment) if assessment else None,
        external_ids=[dict(source=e.source, external_id=e.external_id, url=e.url) for e in species.external_ids],
        field_sources=[dict(
            field_name=f.field_name, source=f.source, source_url=f.source_url,
            license=f.license, fetched_at=f.fetched_at, is_manual=f.is_manual,
        ) for f in species.field_sources],
        distributions=species.distributions,
        conservation_records=cons,
        completeness=species_service.compute_completeness(species),
    )
    if assessment:
        detail.rarity_status = assessment.status
        detail.rarity_is_manual = assessment.is_manual
    return detail


def ImageOutFactory(asset: ImageAsset):
    from ..schemas import ImageOut

    out = ImageOut.model_validate(asset)
    # Filas antiguas pueden traer nulos en columnas con valor por defecto; una
    # imagen mal formada nunca debe tumbar la ficha entera (era un 500).
    out.mime = asset.mime or "image/jpeg"
    out.url, out.thumb_url = images_service.url_for(asset)
    return out


@router.get("/groups", response_model=list[GroupOut])
def list_groups(db: Session = Depends(get_db)):
    from ..services.progress import groups_overview

    return groups_overview(db)


@router.get("/families", response_model=list[FamilyOut])
def list_families(group: str | None = None, db: Session = Depends(get_db)):
    stmt = select(Family).order_by(Family.name_scientific)
    if group:
        stmt = stmt.join(AnimalGroup, Family.group_id == AnimalGroup.id).where(AnimalGroup.slug == group)
    fams = db.execute(stmt).scalars().all()
    counts = dict(
        db.execute(
            select(Species.family_id, func.count(Species.id)).group_by(Species.family_id)
        ).all()
    )
    discovered = dict(
        db.execute(
            select(Species.family_id, func.count(Species.id))
            .where(Species.discovered.is_(True))
            .group_by(Species.family_id)
        ).all()
    )
    out = []
    for fam in fams:
        item = FamilyOut.model_validate(fam)
        item.species_count = counts.get(fam.id, 0)
        item.discovered_count = discovered.get(fam.id, 0)
        out.append(item)
    return out


@router.post("/families", response_model=FamilyOut, status_code=201)
def create_family(payload: FamilyCreate, db: Session = Depends(get_db)):
    existing = db.execute(
        select(Family).where(func.lower(Family.name_scientific) == payload.name_scientific.lower())
    ).scalar_one_or_none()
    if existing:
        return FamilyOut.model_validate(existing)
    fam = Family(**payload.model_dump())
    db.add(fam)
    db.commit()
    return FamilyOut.model_validate(fam)


@router.get("/species", response_model=SpeciesPage)
def list_species(
    q: str | None = None,
    group: str | None = None,
    family: str | None = None,
    status: str | None = Query(None, pattern="^(discovered|undiscovered)$"),
    rarity_filter: str | None = Query(None, alias="rarity"),
    conservation: str | None = None,
    sort: str = "name",
    only_with_image: bool = False,
    page: int = Query(1, ge=1),
    page_size: int = Query(24, ge=1, le=120),
    db: Session = Depends(get_db),
):
    stmt = species_service.species_query(
        db, q=q, group=group, family=family, status=status, rarity=rarity_filter,
        conservation=conservation, sort=sort, only_with_image=only_with_image,
    )
    total = db.execute(select(func.count()).select_from(stmt.subquery())).scalar() or 0
    species = db.execute(stmt.offset((page - 1) * page_size).limit(page_size)).scalars().all()
    image_map = species_service.primary_image_map(db, [s.id for s in species])
    rarity_map = species_service.latest_rarity_map(db, [s.id for s in species])
    items = [
        SpeciesSummary(
            **species_service.summary_dict(s, image_map.get(s.id), rarity_map.get(s.id))
        )
        for s in species
    ]
    return SpeciesPage(items=items, total=total, page=page, page_size=page_size)


@router.get("/species/{species_id}", response_model=SpeciesDetail)
def get_species(species_id: int, db: Session = Depends(get_db)):
    species = db.execute(
        select(Species)
        .options(
            selectinload(Species.images),
            selectinload(Species.discoveries).selectinload(Discovery.location),
            selectinload(Species.external_ids),
            selectinload(Species.field_sources),
            selectinload(Species.distributions),
        )
        .where(Species.id == species_id)
    ).scalar_one_or_none()
    if not species:
        raise HTTPException(404, "Especie no encontrada")
    return _detail(db, species)


@router.post("/species", response_model=SpeciesDetail, status_code=201)
def create_species(payload: SpeciesCreate, db: Session = Depends(get_db)):
    try:
        species = species_service.create_species(db, payload, is_custom=True)
    except ValueError as exc:
        raise HTTPException(409, str(exc)) from exc
    except integrity_error as exc:
        db.rollback()
        raise HTTPException(
            409,
            "Ya existe una especie con ese nombre científico o esa combinación de datos.",
        ) from exc

    if payload.discovery:
        loc = species_service.resolve_location(db, payload.discovery.location)
        species_service.register_discovery(
            db, species,
            discovered_on=payload.discovery.discovered_on,
            discovered_time=payload.discovery.discovered_time,
            location=loc,
            count_observed=payload.discovery.count_observed,
            sex=payload.discovery.sex,
            age_plumage=payload.discovery.age_plumage,
            notes=payload.discovery.notes,
            photo_image_id=payload.discovery.photo_image_id,
            client_uuid=payload.discovery.client_uuid,
        )

    if not species.rarity_category and not payload.rarity_manual:
        # Intento de cálculo automático si hay identificador externo; si no, queda sin rareza.
        if species.external_ids:
            outcome = rarity.compute_rarity(db, species)
            rarity.apply_rarity(db, species, outcome)

    from ..services.progress import refresh_achievements

    refresh_achievements(db)
    db.commit()
    return get_species(species.id, db)


@router.patch("/species/{species_id}", response_model=SpeciesDetail)
def update_species(species_id: int, payload: SpeciesUpdate, db: Session = Depends(get_db)):
    species = db.get(Species, species_id)
    if not species:
        raise HTTPException(404, "Especie no encontrada")
    try:
        species_service.update_species(db, species, payload)
    except ValueError as exc:
        raise HTTPException(409, str(exc)) from exc
    db.commit()
    return get_species(species_id, db)


@router.post("/species/{species_id}/tree-zone", response_model=SpeciesDetail)
def set_tree_zone(species_id: int, payload: dict, db: Session = Depends(get_db)):
    """Elige a mano dónde se dibuja la especie en el árbol de la colección.

    Antes se decidía solo por el grupo (aves → árbol, resto → suelo). Ahora el
    usuario manda: copa, ramas, suelo, superficie del agua o debajo del agua.
    `{"tree_zone": null}` vuelve a la decisión automática por grupo.
    """
    from ..schemas import TreeZoneIn

    species = db.get(Species, species_id)
    if not species:
        raise HTTPException(404, "Especie no encontrada")
    try:
        data = TreeZoneIn.model_validate(payload)
    except ValueError as exc:  # zona desconocida (p. ej. «nube»)
        raise HTTPException(422, f"Zona del árbol no válida: {exc}") from exc
    species.tree_zone = data.tree_zone
    db.commit()
    return get_species(species_id, db)


@router.delete("/species/{species_id}", status_code=204)
def delete_species(species_id: int, db: Session = Depends(get_db)):
    species = db.get(Species, species_id)
    if not species:
        raise HTTPException(404, "Especie no encontrada")
    for asset in list(species.images):
        images_service.delete_image(db, asset)
    db.delete(species)
    db.commit()


# ------------------------------------------------------------------ rareza
@router.post("/species/{species_id}/rarity/compute", response_model=RarityOut)
def compute_rarity(species_id: int, db: Session = Depends(get_db)):
    species = db.get(Species, species_id)
    if not species:
        raise HTTPException(404, "Especie no encontrada")
    outcome = rarity.compute_rarity(db, species)
    assessment = rarity.apply_rarity(db, species, outcome)
    from ..services.progress import refresh_achievements

    refresh_achievements(db)
    db.commit()
    return RarityOut.model_validate(assessment)


@router.put("/species/{species_id}/rarity/manual", response_model=RarityOut)
def set_manual_rarity(species_id: int, payload: RarityManualIn, db: Session = Depends(get_db)):
    species = db.get(Species, species_id)
    if not species:
        raise HTTPException(404, "Especie no encontrada")
    if payload.category and payload.category not in RARITY_ORDER:
        raise HTTPException(422, "Categoría de rareza no válida")
    assessment = rarity.set_manual_rarity(db, species, payload.category, payload.note)
    from ..services.progress import refresh_achievements

    refresh_achievements(db)
    db.commit()
    return RarityOut.model_validate(assessment)


# ------------------------------------------------------------------ descubrimientos
@router.post("/species/{species_id}/discoveries", response_model=DiscoveryOut, status_code=201)
def add_discovery(species_id: int, payload: DiscoveryIn, db: Session = Depends(get_db)):
    species = db.get(Species, species_id)
    if not species:
        raise HTTPException(404, "Especie no encontrada")
    location = None
    if payload.location_id:
        from ..models import Location

        location = db.get(Location, payload.location_id)
        if not location:
            raise HTTPException(404, "Ubicación no encontrada")
    elif payload.location:
        location = species_service.resolve_location(db, payload.location)

    discovery = species_service.register_discovery(
        db, species,
        discovered_on=payload.discovered_on,
        discovered_time=payload.discovered_time,
        location=location,
        count_observed=payload.count_observed,
        sex=payload.sex,
        age_plumage=payload.age_plumage,
        notes=payload.notes,
        photo_image_id=payload.photo_image_id,
        client_uuid=payload.client_uuid,
    )
    from ..services.progress import refresh_achievements

    refresh_achievements(db)
    db.commit()
    db.refresh(discovery)
    return DiscoveryOut.model_validate(discovery)


# ------------------------------------------------------------------ búsqueda externa
@router.get("/external/search", response_model=ExternalSearchResult)
def external_search(q: str = Query(min_length=2), db: Session = Depends(get_db)):
    candidates: list[dict] = []
    errors: list[dict] = []
    sources: list[str] = []
    from_cache = False

    if q.strip().isdigit():
        try:
            data = external.gbif_species(db, q.strip())
            candidates.append(
                {
                    "source": "gbif",
                    "external_id": q.strip(),
                    "scientific_name": data.get("scientific_name"),
                    "name_es": data.get("name_es"),
                    "name_en": data.get("name_en"),
                    "family": data.get("family"),
                    "order": data.get("order"),
                    "rank": data.get("rank"),
                    "url": data.get("url"),
                    "license": "CC BY 4.0",
                    "already_in_collection": False,
                }
            )
            sources.append("gbif")
        except external.ExternalError as exc:
            errors.append({"source": "gbif", "message": exc.message})

    ebird_on = external.ebird_enabled()
    if settings.enable_external_lookup and not q.strip().isdigit():
        try:
            candidates.extend(external.gbif_suggest(db, q))
            sources.append("gbif")
        except external.ExternalError as exc:
            errors.append({"source": "gbif", "message": exc.message})
        except Exception as exc:  # noqa: BLE001 - respuesta con forma inesperada
            log.exception("fallo consultando GBIF para %r", q)
            errors.append(
                {
                    "source": "gbif",
                    "message": f"Respuesta inesperada de GBIF: {exc}. Puedes crear la especie a mano.",
                }
            )
        if external.ebird_enabled():
            try:
                candidates.extend(external.ebird_taxonomy(db, q))
                sources.append("ebird")
            except external.ExternalError as exc:
                errors.append({"source": "ebird", "message": exc.message})
            except Exception as exc:  # noqa: BLE001
                log.exception("fallo consultando eBird para %r", q)
                errors.append({"source": "ebird", "message": f"Respuesta inesperada de eBird: {exc}"})
    elif not settings.enable_external_lookup:
        errors.append(
            {"source": "config", "message": "La búsqueda externa está desactivada en Ajustes."}
        )

    # marcar duplicados
    existing = {
        (s or "").lower()
        for (s,) in db.execute(select(Species.scientific_name)).all()
    }
    for cand in candidates:
        cand["already_in_collection"] = (cand.get("scientific_name") or "").lower() in existing

    # dedupe por nombre científico
    seen: set[str] = set()
    unique = []
    for cand in candidates:
        key = (cand.get("scientific_name") or "").lower()
        if key and key in seen:
            continue
        seen.add(key)
        unique.append(cand)

    if not ebird_on:
        errors.append(
            {
                "source": "ebird",
                "message": "Sin clave de eBird: no se consulta. Añádela en .env (EBIRD_API_KEY) "
                "y compruébala en Ajustes → Fuentes científicas.",
            }
        )

    return ExternalSearchResult(
        query=q,
        candidates=unique[:30],
        sources=sources,
        errors=errors,
        from_cache=from_cache,
        ebird_enabled=ebird_on,
    )


@router.get("/external/preview/{source}/{external_id}", response_model=ImportPreview)
def external_preview(source: str, external_id: str, db: Session = Depends(get_db)):
    try:
        if source == "gbif":
            return importer.preview_gbif(db, external_id)
        if source == "ebird":
            return importer.preview_ebird(db, external_id)
    except external.SourceAvailable as exc:
        raise HTTPException(503, f"La fuente {exc} no está configurada (falta la clave API).") from exc
    except external.ExternalError as exc:
        raise HTTPException(502, f"{exc.source}: {exc.message}") from exc
    raise HTTPException(404, "Fuente no soportada")


@router.post("/external/import/{source}/{external_id}", response_model=SpeciesDetail, status_code=201)
def external_import(source: str, external_id: str, db: Session = Depends(get_db)):
    try:
        preview = (
            importer.preview_gbif(db, external_id)
            if source == "gbif"
            else importer.preview_ebird(db, external_id)
            if source == "ebird"
            else None
        )
    except external.SourceAvailable as exc:
        raise HTTPException(503, f"La fuente {exc} no está configurada.") from exc
    except external.ExternalError as exc:
        raise HTTPException(502, f"{exc.source}: {exc.message}") from exc
    if preview is None:
        raise HTTPException(404, "Fuente no soportada")

    fields = preview["fields"]
    if not fields.get("scientific_name"):
        raise HTTPException(422, "La fuente no ha devuelto un nombre científico utilizable.")

    existing = species_service.find_duplicate(db, fields["scientific_name"])
    if existing:
        raise HTTPException(
            409,
            f"«{fields['scientific_name']}» ya está en la Pokédex (id {existing.id}). "
            "Puedes actualizar sus datos externos desde su ficha.",
        )

    try:
        species = species_service.create_species(
            db,
            SpeciesCreate(
                scientific_name=fields["scientific_name"],
                name_es=fields.get("name_es"),
                name_en=fields.get("name_en"),
                family_name=fields.get("family_name"),
                order_name=fields.get("order_name"),
                class_name=fields.get("class_name"),
                phylum_name=fields.get("phylum_name"),
                kingdom_name=fields.get("kingdom_name"),
                genus=fields.get("genus"),
                rank=fields.get("rank") or "SPECIES",
                description=fields.get("description"),
            ),
            is_custom=False,
        )
        importer.apply_import(
            db, species, fields, preview["field_sources"], preview["external_ids"]
        )
    except integrity_error:
        db.rollback()
        raise HTTPException(
            409,
            "No se pudo importar la especie: ya existe un registro con ese nombre "
            "científico. Búscala en tu Pokédex y actualízala desde su ficha.",
        ) from integrity_error
    except Exception as exc:  # noqa: BLE001 - la fuente puede devolver datos raros
        db.rollback()
        log.exception("fallo importando %s/%s", source, external_id)
        raise HTTPException(
            502,
            "La fuente externa devolvió datos que no se pudieron interpretar. "
            "Puedes crear la especie a mano desde «Creación manual».",
        ) from exc
    outcome = rarity.compute_rarity(db, species)
    rarity.apply_rarity(db, species, outcome)
    from ..services.progress import refresh_achievements

    refresh_achievements(db)
    db.commit()
    return get_species(species.id, db)


@router.post("/species/{species_id}/refresh-external")
def refresh_external(species_id: int, db: Session = Depends(get_db)):
    species = db.get(Species, species_id)
    if not species:
        raise HTTPException(404, "Especie no encontrada")
    result = importer.refresh_external_data(db, species)
    db.commit()
    return result


@router.get("/species/{species_id}/distribution", response_model=list[dict])
def get_distribution(species_id: int, db: Session = Depends(get_db)):
    species = db.get(Species, species_id)
    if not species:
        raise HTTPException(404, "Especie no encontrada")
    rows = db.query(DistributionData).filter(DistributionData.species_id == species_id).all()
    if not rows:
        return []
    return [
        {
            "id": r.id,
            "source": r.source,
            "kind": r.kind,
            "season": r.season,
            "geometry": r.geometry,
            "source_url": r.source_url,
            "license": r.license,
            "fetched_at": r.fetched_at,
            "is_occurrence_points": r.is_occurrence_points,
            "description": r.description,
        }
        for r in rows
    ]
