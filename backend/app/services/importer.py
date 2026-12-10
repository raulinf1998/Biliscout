"""Importación desde fuentes externas.

Garantías:
  * Solo se escriben campos que la fuente ha devuelto realmente.
  * Cada campo escrito queda registrado en `species_field_sources` con su
    origen, URL, licencia y fecha.
  * Un campo marcado como manual NUNCA se sobrescribe.
"""
from __future__ import annotations

import logging
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..models import (
    ConservationStatus,
    DistributionData,
    Species,
    SpeciesExternalId,
    SpeciesFieldSource,
)
from . import external
from . import species_service

log = logging.getLogger("biliscout.importer")

# Campos de identidad taxonómica: un refresco NUNCA los reescribe.
# Si se reescribieran, una especie podría "convertirse" en otra y chocar con la
# restricción única (canonical_name, rank), devolviendo un 500.
IDENTITY_FIELDS = {"scientific_name", "canonical_name", "rank"}

SOURCE_META = {
    "gbif": {
        "name": "GBIF — Global Biodiversity Information Facility",
        "homepage": "https://www.gbif.org",
        "license": "CC BY 4.0 / licencias por dataset",
        "attribution": "Datos de GBIF.org",
        "terms_url": "https://www.gbif.org/terms",
    },
    "ebird": {
        "name": "eBird — Cornell Lab of Ornithology",
        "homepage": "https://ebird.org",
        "license": "eBird Terms of Use",
        "attribution": "eBird Basic Dataset, Cornell Lab of Ornithology",
        "terms_url": "https://www.birds.cornell.edu/home/terms-of-use/",
    },
    "wikipedia": {
        "name": "Wikipedia",
        "homepage": "https://es.wikipedia.org",
        "license": "CC BY-SA 4.0",
        "attribution": "Wikipedia, la enciclopedia libre",
        "terms_url": "https://foundation.wikimedia.org/wiki/Policy:Terms_of_Use",
    },
    "iucn": {
        "name": "IUCN Red List",
        "homepage": "https://www.iucnredlist.org",
        "license": "IUCN Terms of Use",
        "attribution": "The IUCN Red List of Threatened Species",
        "terms_url": "https://www.iucnredlist.org/terms-of-use",
    },
}


def preview_gbif(db: Session, gbif_key: str) -> dict:
    data = external.gbif_species(db, gbif_key)
    fields: dict = {
        "scientific_name": data.get("scientific_name") or data.get("canonical_name"),
        "canonical_name": data.get("canonical_name"),
        "name_es": data.get("name_es"),
        "name_en": data.get("name_en"),
        "family_name": data.get("family"),
        "order_name": data.get("order"),
        "class_name": data.get("class"),
        "phylum_name": data.get("phylum"),
        "kingdom_name": data.get("kingdom"),
        "genus": data.get("genus"),
        "rank": data.get("rank") or "SPECIES",
    }

    warnings: list[str] = []
    missing: list[str] = []

    # Wikipedia como información secundaria (descripción divulgativa).
    # Se prueban varios títulos: el nombre científico y, si falla, el vulgar en
    # español (muchos artículos de es.wikipedia están titulados con él).
    wiki = None
    wiki_error: str | None = None  # se conserva aunque un reintento sí responda
    if settings.enable_external_lookup:
        titles = [t for t in (data.get("scientific_name"), data.get("name_es")) if t]
        for title in titles:
            try:
                wiki = external.wikipedia_summary(db, "es", title, raise_on_error=True)
            except external.ExternalError as exc:
                # Si una consulta falló por red, ese es el motivo útil a mostrar
                # aunque el siguiente título simplemente no tenga artículo.
                wiki = None
                wiki_error = exc.message
            if wiki and wiki.get("text"):
                break
        if wiki and wiki.get("text"):
            fields["description"] = wiki["text"].strip()
            fields["_wiki_url"] = wiki.get("url")
            warnings.append(
                "La descripción proviene de Wikipedia (información secundaria, CC BY-SA). "
                "Revísala antes de guardarla."
            )
        elif wiki_error:
            warnings.append(
                "No se pudo consultar Wikipedia (" + wiki_error + "): la descripción queda vacía. "
                "Puedes escribirla a mano tras importar y no se sobrescribirá."
            )
        else:
            warnings.append(
                "Wikipedia no tiene un artículo introductorio para esta especie: la descripción "
                "queda vacía. Puedes escribirla a mano tras importar."
            )

    if data.get("vernacular_error"):
        warnings.append(
            "No se pudieron consultar los nombres vulgares de GBIF ("
            + data["vernacular_error"]
            + "): si faltan el nombre en español o en inglés, escribe el correcto a mano."
        )

    # Cada campo ausente se avisa UNA sola vez, en el mismo orden.
    for required in ("name_es", "name_en", "description", "family_name"):
        if not fields.get(required) and required not in missing:
            missing.append(required)

    field_sources = []
    for name, value in fields.items():
        if name.startswith("_") or value in (None, ""):
            continue
        src = "wikipedia" if name == "description" else "gbif"
        field_sources.append(
            {
                "field_name": name,
                "source": src,
                "source_url": data.get("url") if src == "gbif" else fields.get("_wiki_url"),
                "license": "CC BY 4.0" if src == "gbif" else "CC BY-SA 4.0",
                "fetched_at": datetime.now(timezone.utc),
                "is_manual": False,
            }
        )
    fields.pop("_wiki_url", None)

    return {
        "source": "gbif",
        "external_id": str(gbif_key),
        "fields": {k: v for k, v in fields.items() if v not in (None, "")},
        "field_sources": field_sources,
        "warnings": warnings
        + [
            "GBIF no aporta textos de hábitat, alimentación o comportamiento: esos campos "
            "quedan vacíos y pueden completarse a mano."
        ],
        "missing": missing,
        "scientific_name": fields.get("scientific_name"),
        "external_ids": [
            {
                "source": "gbif",
                "external_id": str(gbif_key),
                "url": data.get("url"),
            }
        ],
    }


def preview_ebird(db: Session, species_code: str) -> dict:
    """Vista previa a partir del código eBird (p. ej. "grnwoo").

    `ebird_taxonomy` busca por nombre, así que un código no lo encontraría:
    aquí se resuelve el código exacto en la lista de especies.
    """
    if not external.ebird_enabled():
        raise external.SourceAvailable("ebird")
    payload = external.fetch_json(
        db,
        "ebird",
        f"{settings.ebird_api_url}/ref/taxonomy/ebird",
        {"fmt": "json", "locale": "es", "species": "all"},
        headers={"X-eBirdApiToken": settings.ebird_api_key or ""},
    )
    rec = next(
        (sp for sp in payload or [] if sp.get("speciesCode") == species_code),
        None,
    )
    if rec is None:
        raise external.ExternalError("ebird", f"código de especie «{species_code}» no encontrado")

    try:
        names_en = external.ebird_common_names(db, "en")
    except (external.ExternalError, external.SourceAvailable):
        names_en = {}

    fields = {
        "scientific_name": rec.get("sciName"),
        "name_es": rec.get("comName"),
        "name_en": names_en.get(species_code),
        "family_name": rec.get("familyComName") or rec.get("familySciName"),
        "order_name": rec.get("order"),
        "class_name": "Aves",
        "rank": "SPECIES",
    }
    url = f"https://ebird.org/species/{species_code}"

    # eBird no aporta textos: la descripción (secundaria) se pide a Wikipedia.
    warnings = ["eBird aporta taxonomía y nombres; la descripción se toma de Wikipedia (CC BY-SA)."]
    wiki = None
    if settings.enable_external_lookup:
        for title in (rec.get("sciName"), rec.get("comName")):
            if not title:
                continue
            try:
                wiki = external.wikipedia_summary(db, "es", title, raise_on_error=True)
            except external.ExternalError as exc:
                warnings.append(
                    "No se pudo consultar Wikipedia ("
                    + exc.message
                    + "): escribe la descripción a mano tras importar."
                )
                break
            if wiki and wiki.get("text"):
                break
        if wiki and wiki.get("text"):
            fields["description"] = wiki["text"].strip()
        else:
            warnings.append("Wikipedia no tiene artículo introductorio: la descripción queda vacía.")

    # Procedencia: cada campo de su fuente real (nunca se atribuye a eBird lo que
    # viene de Wikipedia).
    field_sources = [
        {
            "field_name": k,
            "source": "ebird",
            "source_url": url,
            "license": external.EBIRD_LICENSE,
            "fetched_at": datetime.now(timezone.utc),
            "is_manual": False,
        }
        for k, v in fields.items()
        if k != "description" and v not in (None, "")
    ]
    if fields.get("description"):
        field_sources.append(
            {
                "field_name": "description",
                "source": "wikipedia",
                "source_url": (wiki or {}).get("url"),
                "license": "CC BY-SA 4.0",
                "fetched_at": datetime.now(timezone.utc),
                "is_manual": False,
            }
        )

    return {
        "source": "ebird",
        "external_id": species_code,
        "fields": {k: v for k, v in fields.items() if v not in (None, "")},
        "field_sources": field_sources,
        "warnings": warnings,
        "missing": [f for f in ("description", "name_en") if not fields.get(f)],
        "scientific_name": fields.get("scientific_name"),
        "external_ids": [{"source": "ebird", "external_id": species_code, "url": url}],
    }


def apply_import(
    db: Session,
    species: Species,
    fields: dict,
    field_sources: list[dict],
    external_ids: list[dict],
) -> list[str]:
    """Escribe en la especie los campos importados que NO estén editados a mano."""
    skipped: list[str] = []
    for name, value in fields.items():
        if value in (None, ""):
            continue
        if not hasattr(species, name):
            continue
        if name in IDENTITY_FIELDS:
            # La identidad se fijó al crear la especie: no se toca al refrescar.
            skipped.append(name)
            continue
        if species_service.is_manual_field(db, species.id, name):
            skipped.append(name)
            continue
        setattr(species, name, value)

    if fields.get("class_name") and not species.group_id:
        gid = species_service.group_id_from_taxonomy(db, fields["class_name"])
        if gid:
            species.group_id = gid
    if fields.get("family_name"):
        fam = species_service.resolve_family(db, fields["family_name"], species.group_id)
        if fam:
            species.family_id = fam.id

    for src in field_sources:
        if src["field_name"] in IDENTITY_FIELDS:
            continue
        row = species_service.find_field_source(db, species.id, src["field_name"])
        if row is None:
            db.add(SpeciesFieldSource(species_id=species.id, **src))
        elif not row.is_manual:
            for k, v in src.items():
                setattr(row, k, v)
        db.flush()  # evita duplicados con autoflush desactivado

    for ext in external_ids:
        row = db.execute(
            select(SpeciesExternalId).where(
                SpeciesExternalId.species_id == species.id,
                SpeciesExternalId.source == ext["source"],
            )
        ).scalar_one_or_none()
        if row is None:
            db.add(SpeciesExternalId(species_id=species.id, **ext))
        else:
            row.external_id = ext["external_id"]
            row.url = ext.get("url")
    db.flush()
    return skipped


def refresh_external_data(db: Session, species: Species) -> dict:
    """Re-descarga datos externos respetando los campos manuales."""
    gbif_row = db.execute(
        select(SpeciesExternalId).where(
            SpeciesExternalId.species_id == species.id, SpeciesExternalId.source == "gbif"
        )
    ).scalar_one_or_none()
    result = {"updated_fields": [], "skipped_manual": [], "errors": []}
    if gbif_row:
        try:
            preview = preview_gbif(db, gbif_row.external_id)
            skipped = apply_import(
                db, species, preview["fields"], preview["field_sources"], preview["external_ids"]
            )
            result["updated_fields"] = [
                k for k in preview["fields"] if k not in skipped
            ]
            result["skipped_manual"] = skipped
        except external.ExternalError as exc:
            result["errors"].append({"source": "gbif", "message": exc.message})
        except Exception:  # noqa: BLE001 - datos externos impredecibles
            log.exception("fallo refrescando datos de %s", species.id)
            db.rollback()
            result["errors"].append(
                {
                    "source": "gbif",
                    "message": "GBIF devolvió datos que no se pudieron interpretar; "
                    "tus datos actuales no se han modificado.",
                }
            )
    else:
        result["errors"].append(
            {"source": "gbif", "message": "La especie no tiene identificador GBIF asociado."}
        )

    # Distribución: puntos de observación reales (nunca polígonos inventados)
    if gbif_row:
        try:
            import json

            fc = external.gbif_occurrence_points(db, gbif_row.external_id, country="ES")
            if fc and fc.get("features"):
                existing = db.execute(
                    select(DistributionData).where(
                        DistributionData.species_id == species.id,
                        DistributionData.kind == "occurrence_points",
                        DistributionData.source == "gbif",
                    )
                ).scalar_one_or_none()
                if existing:
                    existing.geometry = fc
                    existing.fetched_at = datetime.now(timezone.utc)
                else:
                    db.add(
                        DistributionData(
                            species_id=species.id,
                            source="gbif",
                            kind="occurrence_points",
                            geometry=fc,
                            source_url=fc.get("source_url"),
                            license=fc.get("license"),
                            is_occurrence_points=True,
                            description="Puntos de observación de GBIF (no es el área de distribución).",
                        )
                    )
        except external.ExternalError as exc:
            result["errors"].append({"source": "gbif", "message": exc.message})
    db.flush()
    return result
