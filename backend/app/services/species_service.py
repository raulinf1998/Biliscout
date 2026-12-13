"""Lógica de negocio de especies, descubrimientos y mapas."""
from __future__ import annotations

import logging
from datetime import date, datetime, timezone

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from ..models import (
    AnimalGroup,
    Discovery,
    DistributionData,
    Family,
    ImageAsset,
    Location,
    RarityAssessment,
    Species,
    SpeciesExternalId,
    SpeciesFieldSource,
)
from ..schemas import SpeciesCreate, SpeciesUpdate
from . import images as images_service
from . import rarity as rarity_engine

log = logging.getLogger("biliscout.species")

MANUAL_TRACKED_FIELDS = [
    "scientific_name", "name_es", "name_en", "family_name", "order_name", "class_name",
    "phylum_name", "kingdom_name", "genus", "rank", "description", "physical_traits",
    "habitat", "feeding", "behavior", "reproduction", "migration", "distribution_text",
    "length_cm", "weight_g", "wingspan_cm", "conservation_status", "notes",
]

GROUP_BY_KINGDOM_CLASS = {
    "aves": "aves",
    "mammalia": "mamiferos",
    "reptilia": "reptiles",
    "amphibia": "anfibios",
    "insecta": "insectos",
    "actinopterygii": "peces",
    "chondrichthyes": "peces",
}


def group_id_from_taxonomy(db: Session, class_name: str | None) -> int | None:
    if not class_name:
        return None
    slug = GROUP_BY_KINGDOM_CLASS.get(class_name.strip().lower())
    if not slug:
        return None
    group = db.execute(select(AnimalGroup).where(AnimalGroup.slug == slug)).scalar_one_or_none()
    return group.id if group else None


def resolve_family(db: Session, scientific_name: str | None, group_id: int | None) -> Family | None:
    if not scientific_name:
        return None
    fam = db.execute(
        select(Family).where(func.lower(Family.name_scientific) == scientific_name.strip().lower())
    ).scalar_one_or_none()
    if fam is None:
        fam = Family(name_scientific=scientific_name.strip(), group_id=group_id)
        db.add(fam)
        db.flush()
    elif fam.group_id is None and group_id:
        fam.group_id = group_id
    return fam


def find_field_source(db: Session, species_id: int, field: str) -> SpeciesFieldSource | None:
    """Busca la procedencia de un campo, mirando también objetos pendientes en
    la sesión.

    Motivo: con autoflush=False, una fila añadida pero no volcada no la ve una
    consulta. Si se insertara otra igual, PostgreSQL/SQLite lanzarían
    IntegrityError por la restricción única (species_id, field_name) y la API
    devolvería 500.
    """
    row = db.execute(
        select(SpeciesFieldSource).where(
            SpeciesFieldSource.species_id == species_id,
            SpeciesFieldSource.field_name == field,
        )
    ).scalar_one_or_none()
    if row is not None:
        return row
    for obj in db.new:
        if (
            isinstance(obj, SpeciesFieldSource)
            and obj.species_id == species_id
            and obj.field_name == field
        ):
            return obj
    return None


def mark_manual(db: Session, species: Species, fields: list[str]) -> None:
    """Marca los campos como editados a mano para que los refrescos no los pisen."""
    for f in fields:
        row = find_field_source(db, species.id, f)
        if row is None:
            row = SpeciesFieldSource(species_id=species.id, field_name=f, source="manual")
            db.add(row)
            db.flush()  # garantiza el id y la unicidad de forma inmediata
        row.is_manual = True
        row.source = "manual"
        row.fetched_at = datetime.now(timezone.utc)


def is_manual_field(db: Session, species_id: int, field: str) -> bool:
    row = db.execute(
        select(SpeciesFieldSource).where(
            SpeciesFieldSource.species_id == species_id, SpeciesFieldSource.field_name == field
        )
    ).scalar_one_or_none()
    return bool(row and row.is_manual)


def find_duplicate(db: Session, scientific_name: str, exclude_id: int | None = None) -> Species | None:
    stmt = select(Species).where(func.lower(Species.scientific_name) == scientific_name.strip().lower())
    if exclude_id:
        stmt = stmt.where(Species.id != exclude_id)
    return db.execute(stmt).scalar_one_or_none()


def create_species(db: Session, payload: SpeciesCreate, *, is_custom: bool = True) -> Species:
    dup = find_duplicate(db, payload.scientific_name)
    if dup:
        raise ValueError(f"La especie «{payload.scientific_name}» ya existe en la Pokédex.")

    data = payload.model_dump(exclude_unset=True, exclude={"discovery", "rarity_manual"})
    data = {k: v for k, v in data.items() if k in MANUAL_TRACKED_FIELDS or k in ("group_id", "family_id", "tags")}
    data["scientific_name"] = payload.scientific_name.strip()
    data["canonical_name"] = data["scientific_name"]
    data.setdefault("rank", "SPECIES")
    species = Species(is_custom=is_custom, **data)

    group_id = species.group_id or group_id_from_taxonomy(db, species.class_name)
    if group_id:
        species.group_id = group_id
    family = None
    if species.family_id:
        family = db.get(Family, species.family_id)
    elif species.family_name:
        family = resolve_family(db, species.family_name, species.group_id)
    if family:
        species.family_id = family.id
        species.family_name = family.name_scientific
        if not species.group_id and family.group_id:
            species.group_id = family.group_id
    db.add(species)
    db.flush()
    # Solo las especies escritas a mano llevan sus campos marcados como manuales.
    # Una especie importada NO debe marcarse: su procedencia la escribe
    # `importer.apply_import` con la fuente real (GBIF, eBird, Wikipedia) y, si
    # se marcara aquí, el refresco posterior no podría actualizarla nunca.
    if is_custom:
        mark_manual(
            db, species, [f for f in MANUAL_TRACKED_FIELDS if getattr(species, f, None) is not None]
        )

    if payload.rarity_manual and payload.rarity_manual.category:
        rarity_engine.set_manual_rarity(
            db, species, payload.rarity_manual.category, payload.rarity_manual.note
        )
    return species


def update_species(db: Session, species: Species, payload: SpeciesUpdate) -> Species:
    changes = payload.model_dump(exclude_unset=True)
    if "scientific_name" in changes and changes["scientific_name"]:
        dup = find_duplicate(db, changes["scientific_name"], exclude_id=species.id)
        if dup:
            raise ValueError(f"Ya existe otra especie con el nombre «{changes['scientific_name']}».")
    touched: list[str] = []
    for field, value in changes.items():
        if not hasattr(species, field):
            continue
        setattr(species, field, value)
        if field in MANUAL_TRACKED_FIELDS:
            touched.append(field)
    if changes.get("family_name"):
        fam = resolve_family(db, changes["family_name"], species.group_id)
        if fam:
            species.family_id = fam.id
    if changes.get("class_name") and not changes.get("group_id"):
        gid = group_id_from_taxonomy(db, changes["class_name"])
        if gid:
            species.group_id = gid
    mark_manual(db, species, touched)
    db.flush()
    return species


def resolve_location(db: Session, data) -> Location | None:
    if data is None:
        return None
    payload = data.model_dump() if hasattr(data, "model_dump") else dict(data)
    if not any(v not in (None, "") for v in payload.values()):
        return None
    loc = Location(**payload)
    db.add(loc)
    db.flush()
    return loc


def register_discovery(
    db: Session,
    species: Species,
    *,
    discovered_on: date,
    discovered_time=None,
    location: Location | None = None,
    count_observed: int | None = None,
    sex: str | None = None,
    age_plumage: str | None = None,
    notes: str | None = None,
    photo_image_id: int | None = None,
    client_uuid: str | None = None,
) -> Discovery:
    is_first = not species.discovered
    discovery = Discovery(
        species_id=species.id,
        discovered_on=discovered_on,
        discovered_time=discovered_time,
        location_id=location.id if location else None,
        count_observed=count_observed,
        sex=sex,
        age_plumage=age_plumage,
        notes=notes,
        photo_image_id=photo_image_id,
        client_uuid=client_uuid,
        is_first=is_first,
    )
    db.add(discovery)
    db.flush()

    # La PRIMERA fecha/ubicación se conserva siempre, aunque se editen otros datos.
    if is_first or species.first_discovery_date is None or discovered_on < species.first_discovery_date:
        species.first_discovery_date = discovered_on
        species.first_discovery_location_id = location.id if location else None
    species.discovered = True
    if discovery.rarity_at_discovery is None:
        discovery.rarity_at_discovery = species.rarity_category

    # Las listas de objetivos se completan automáticamente.
    from ..models import TargetListSpecies

    for item in db.execute(
        select(TargetListSpecies).where(
            TargetListSpecies.species_id == species.id, TargetListSpecies.completed_on.is_(None)
        )
    ).scalars():
        item.completed_on = discovered_on
    db.flush()
    return discovery


def compute_completeness(species: Species) -> int:
    """% de ficha científica rellenada con datos reales (no inventados)."""
    checks = [
        species.name_es, species.name_en, species.scientific_name, species.family_name,
        species.order_name, species.class_name, species.description, species.physical_traits,
        species.habitat, species.feeding, species.behavior, species.reproduction,
        species.migration, species.distribution_text, species.conservation_status,
        species.length_cm, species.weight_g, species.wingspan_cm,
    ]
    filled = sum(1 for c in checks if c not in (None, "", []))
    return round(100 * filled / len(checks))


DISCOVERY_FILTER_FIELDS = ("group", "country", "region", "year", "rarity")


def filter_discoveries(
    db: Session,
    *,
    group: str | None = None,
    country: str | None = None,
    region: str | None = None,
    year: int | None = None,
    rarity: str | None = None,
    species_id: int | None = None,
):
    stmt = (
        select(Discovery, Species, Location)
        .join(Species, Discovery.species_id == Species.id)
        .outerjoin(Location, Discovery.location_id == Location.id)
    )
    if species_id:
        stmt = stmt.where(Discovery.species_id == species_id)
    if group:
        stmt = stmt.join(AnimalGroup, Species.group_id == AnimalGroup.id).where(
            AnimalGroup.slug == group
        )
    if country:
        stmt = stmt.where(func.lower(Location.country) == country.lower())
    if region:
        stmt = stmt.where(func.lower(Location.region) == region.lower())
    if year:
        stmt = stmt.where(func.extract("year", Discovery.discovered_on) == year)
    if rarity:
        stmt = stmt.where(Species.rarity_category == rarity)
    return db.execute(stmt.order_by(Discovery.discovered_on.desc())).all()


def species_query(
    db: Session,
    *,
    q: str | None = None,
    group: str | None = None,
    family: str | None = None,
    status: str | None = None,
    rarity: str | None = None,
    conservation: str | None = None,
    sort: str = "name",
    only_with_image: bool = False,
):
    stmt = select(Species)
    if q:
        needle = f"%{q.strip().lower()}%"
        stmt = stmt.where(
            or_(
                func.lower(Species.name_es).like(needle),
                func.lower(Species.scientific_name).like(needle),
                func.lower(Species.name_en).like(needle),
                func.lower(Species.family_name).like(needle),
            )
        )
    if group:
        stmt = stmt.join(AnimalGroup, Species.group_id == AnimalGroup.id).where(
            AnimalGroup.slug == group
        )
    if family:
        stmt = stmt.where(func.lower(Species.family_name) == family.lower())
    if status == "discovered":
        stmt = stmt.where(Species.discovered.is_(True))
    elif status == "undiscovered":
        stmt = stmt.where(Species.discovered.is_(False))
    if rarity:
        stmt = stmt.where(Species.rarity_category == rarity)
    if conservation:
        stmt = stmt.where(Species.conservation_status == conservation)
    if only_with_image:
        stmt = stmt.where(Species.id.in_(select(ImageAsset.species_id)))
    if sort == "recent":
        stmt = stmt.order_by(Species.first_discovery_date.desc().nullslast())
    elif sort == "rarity":
        stmt = stmt.order_by(Species.rarity_category.asc().nullslast())
    elif sort == "scientific":
        stmt = stmt.order_by(Species.scientific_name)
    else:
        stmt = stmt.order_by(func.coalesce(Species.name_es, Species.scientific_name))
    return stmt


def primary_image_map(db: Session, species_ids: list[int]) -> dict[int, ImageAsset]:
    if not species_ids:
        return {}
    assets = db.execute(
        select(ImageAsset).where(ImageAsset.species_id.in_(species_ids))
    ).scalars().all()
    grouped: dict[int, list[ImageAsset]] = {}
    for a in assets:
        grouped.setdefault(a.species_id, []).append(a)
    return {sid: img for sid, imgs in grouped.items() if (img := images_service.main_image(imgs))}


def latest_rarity_map(db: Session, species_ids: list[int]) -> dict[int, RarityAssessment]:
    """Última evaluación de rareza por especie (para mostrar manual/provisional)."""
    if not species_ids:
        return {}
    rows = db.execute(
        select(RarityAssessment)
        .where(RarityAssessment.species_id.in_(species_ids))
        .order_by(RarityAssessment.computed_at.desc(), RarityAssessment.id.desc())
    ).scalars().all()
    out: dict[int, RarityAssessment] = {}
    for row in rows:
        out.setdefault(row.species_id, row)
    return out


def summary_dict(species: Species, image: ImageAsset | None, assessment=None) -> dict:
    url, thumb = images_service.url_for(image)
    return {
        "id": species.id,
        "uuid": species.uuid,
        "scientific_name": species.scientific_name,
        "canonical_name": species.canonical_name,
        "name_es": species.name_es,
        "name_en": species.name_en,
        "group_id": species.group_id,
        "family_name": species.family_name,
        "order_name": species.order_name,
        "conservation_status": species.conservation_status,
        "rarity_category": species.rarity_category,
        "rarity_status": assessment.status if assessment else None,
        "rarity_is_manual": bool(assessment.is_manual) if assessment else False,
        "discovered": species.discovered,
        "first_discovery_date": species.first_discovery_date,
        "is_custom": species.is_custom,
        "tree_zone": species.tree_zone,
        "primary_image_url": url,
        "primary_thumb_url": thumb,
        "primary_image_kind": image.kind if image else None,
    }
