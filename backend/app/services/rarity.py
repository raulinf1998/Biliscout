"""Motor de rareza de Biliscout.

La rareza NO se inventa. Se calcula a partir de señales reales:

  Regional (peso 65%)
    · número de registros en GBIF para el país/región de referencia
    · registros del último año (presencia actual, no histórica)
    · nº de meses con registros (residente vs. accidental)
  Global (peso 35%)
    · volumen global de registros en GBIF (abundancia relativa observada)

Reglas de honestidad:
  * Si no hay ninguna señal real -> estado `not_calculable` y categoría NULL.
  * Si solo hay una señal parcial   -> estado `provisional`.
  * El ajuste manual se guarda aparte y NUNCA borra el cálculo.
  * Los umbrales son explícitos y auditables (abajo), no una caja negra.
"""
from __future__ import annotations

import logging
import math
from dataclasses import dataclass, field
from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..models import RarityAssessment, Species, SpeciesExternalId, SpeciesOccurrenceStat
from . import external

log = logging.getLogger("biliscout.rarity")

CATEGORIES = ["común", "poco común", "raro", "muy raro", "excepcional"]

# Umbrales de registros regionales (país de referencia) -> categoría.
# Documentados para que el ajuste sea transparente y revisable.
REGIONAL_THRESHOLDS = [
    (50_000, "común"),
    (5_000, "poco común"),
    (300, "raro"),
    (20, "muy raro"),
    (0, "excepcional"),
]

GLOBAL_THRESHOLDS = [
    (5_000_000, "común"),
    (500_000, "poco común"),
    (50_000, "raro"),
    (2_000, "muy raro"),
    (0, "excepcional"),
]

REGIONAL_WEIGHT = 0.65
GLOBAL_WEIGHT = 0.35


def _bucket(value: int, thresholds: list[tuple[int, str]]) -> str:
    for minimum, label in thresholds:
        if value >= minimum:
            return label
    return thresholds[-1][1]


def _score_from_count(count: int) -> float:
    """Escala logarítmica 0..100: pocas observaciones => rareza alta."""
    if count <= 0:
        return 100.0
    return max(0.0, 100.0 - 20.0 * math.log10(count + 1))


@dataclass
class RarityOutcome:
    regional_category: str | None
    global_category: str | None
    effective_category: str | None
    status: str
    regional_score: float | None
    global_score: float | None
    evidence: dict = field(default_factory=dict)
    explanation: str = ""


def _gbif_key(db: Session, species: Species) -> str | None:
    row = db.execute(
        select(SpeciesExternalId).where(
            SpeciesExternalId.species_id == species.id, SpeciesExternalId.source == "gbif"
        )
    ).scalar_one_or_none()
    return row.external_id if row else None


def compute_rarity(db: Session, species: Species, *, region: str | None = None,
                   country: str | None = None, allow_network: bool = True) -> RarityOutcome:
    region = region or settings.home_region
    country = country or settings.home_country
    evidence: dict = {"region": region, "country": country, "signals": {}}

    gbif_key = _gbif_key(db, species)
    if not gbif_key:
        return RarityOutcome(
            None, None, None, "not_calculable", None, None,
            evidence,
            "No hay identificador GBIF para esta especie: no existe una base objetiva "
            "para calcular la rareza. Se puede asignar manualmente.",
        )

    country_code = {"España": "ES", "Espana": "ES", "Spain": "ES"}.get(country, country)

    def _stats_for(reg: str) -> SpeciesOccurrenceStat | None:
        return db.execute(
            select(SpeciesOccurrenceStat).where(
                SpeciesOccurrenceStat.species_id == species.id,
                SpeciesOccurrenceStat.source == "gbif",
                SpeciesOccurrenceStat.region == reg,
            )
        ).scalar_one_or_none()

    regional_stat = _stats_for(f"{country_code}:{region}")
    global_stat = _stats_for("global")

    if allow_network and settings.enable_external_lookup:
        if regional_stat is not None and regional_stat.record_count is None:
            regional_stat = None
        if regional_stat is None:
            try:
                count = external.gbif_occurrence_count(db, gbif_key, country=country_code)
                if count is not None:
                    yearly = external.gbif_occurrence_year_count(
                        db, gbif_key, datetime.now(timezone.utc).year, country=country_code
                    )
                    monthly = external.gbif_monthly_presence(db, gbif_key, country=country_code)
                    regional_stat = SpeciesOccurrenceStat(
                        species_id=species.id,
                        source="gbif",
                        region=f"{country_code}:{region}",
                        record_count=count,
                        last_year_records=yearly,
                        monthly_presence=monthly,
                        raw={"country": country_code},
                    )
                    db.add(regional_stat)
                    db.flush()
            except external.ExternalError as exc:
                evidence["signals"]["regional_error"] = exc.message
        if global_stat is None:
            try:
                gcount = external.gbif_occurrence_count(db, gbif_key)
                if gcount is not None:
                    global_stat = SpeciesOccurrenceStat(
                        species_id=species.id,
                        source="gbif",
                        region="global",
                        record_count=gcount,
                    )
                    db.add(global_stat)
                    db.flush()
            except external.ExternalError as exc:
                evidence["signals"]["global_error"] = exc.message

    # ---- señales regionales
    regional_cat = None
    regional_score = None
    if regional_stat and regional_stat.record_count is not None:
        regional_cat = _bucket(regional_stat.record_count, REGIONAL_THRESHOLDS)
        regional_score = _score_from_count(regional_stat.record_count)
        evidence["signals"]["regional_records"] = regional_stat.record_count
        if regional_stat.last_year_records is not None:
            evidence["signals"]["regional_records_last_year"] = regional_stat.last_year_records
            # Sin registros recientes: presencia histórica/accidental -> se agrava un nivel.
            if regional_stat.last_year_records == 0 and regional_stat.record_count > 0:
                idx = CATEGORIES.index(regional_cat)
                regional_cat = CATEGORIES[min(idx + 1, len(CATEGORIES) - 1)]
                evidence["signals"]["escalated"] = "sin registros en el último año"
        if regional_stat.monthly_presence:
            months = sum(1 for m in regional_stat.monthly_presence if m > 0)
            evidence["signals"]["months_present"] = months
            if months and months <= 2:
                idx = CATEGORIES.index(regional_cat)
                regional_cat = CATEGORIES[min(idx + 1, len(CATEGORIES) - 1)]
                evidence["signals"]["escalated_seasonal"] = f"presencia en solo {months} mes(es)"

    # ---- señales globales
    global_cat = None
    global_score = None
    if global_stat and global_stat.record_count is not None:
        global_cat = _bucket(global_stat.record_count, GLOBAL_THRESHOLDS)
        global_score = _score_from_count(global_stat.record_count)
        evidence["signals"]["global_records"] = global_stat.record_count

    # ---- combinar (regional manda)
    if regional_cat and global_cat:
        idx = round(
            CATEGORIES.index(regional_cat) * REGIONAL_WEIGHT
            + CATEGORIES.index(global_cat) * GLOBAL_WEIGHT
        )
        effective = CATEGORIES[max(0, min(idx, len(CATEGORIES) - 1))]
        status = "calculated"
        explanation = (
            f"Cálculo automático con datos de GBIF: {regional_stat.record_count:,} registros en "
            f"{region} ({country}) y {global_stat.record_count:,} registros globales. "
            f"La rareza regional pondera un {int(REGIONAL_WEIGHT * 100)} %."
        ).replace(",", ".")
    elif regional_cat:
        effective = regional_cat
        status = "provisional"
        explanation = (
            f"Cálculo provisional: solo hay datos regionales ({regional_stat.record_count:,} registros "
            f"en {region}). Falta el dato global de GBIF."
        ).replace(",", ".")
    elif global_cat:
        effective = None
        status = "provisional"
        explanation = (
            "Cálculo provisional: solo hay datos globales. Sin datos regionales no se puede "
            "determinar la rareza en tu zona, por lo que no se asigna categoría."
        )
    else:
        effective = None
        status = "not_calculable"
        explanation = (
            "No se han podido obtener datos de GBIF (sin conexión o sin registros). "
            "La rareza no se calcula para no inventar información."
        )

    return RarityOutcome(
        regional_cat, global_cat, effective, status, regional_score, global_score,
        evidence, explanation,
    )


def apply_rarity(db: Session, species: Species, outcome: RarityOutcome,
                 *, region: str | None = None, country: str | None = None) -> RarityAssessment:
    """Guarda una nueva evaluación conservando el ajuste manual previo."""
    region = region or settings.home_region
    country = country or settings.home_country

    previous = db.execute(
        select(RarityAssessment)
        .where(RarityAssessment.species_id == species.id, RarityAssessment.region == region)
        .order_by(RarityAssessment.computed_at.desc())
    ).scalars().first()

    manual_category = previous.manual_category if previous and previous.is_manual else None
    manual_note = previous.manual_note if previous and previous.is_manual else None

    assessment = RarityAssessment(
        species_id=species.id,
        region=region,
        country=country,
        regional_category=outcome.regional_category,
        global_category=outcome.global_category,
        effective_category=manual_category or outcome.effective_category,
        status=outcome.status,
        regional_score=outcome.regional_score,
        global_score=outcome.global_score,
        evidence=outcome.evidence,
        explanation=outcome.explanation,
        is_manual=bool(manual_category),
        manual_category=manual_category,
        manual_note=manual_note,
        computed_at=datetime.now(timezone.utc),
    )
    db.add(assessment)
    species.rarity_category = assessment.effective_category
    species.rarity_global_category = outcome.global_category
    db.flush()
    return assessment


def set_manual_rarity(db: Session, species: Species, category: str | None, note: str | None,
                      *, region: str | None = None) -> RarityAssessment | None:
    region = region or settings.home_region
    assessment = db.execute(
        select(RarityAssessment)
        .where(RarityAssessment.species_id == species.id, RarityAssessment.region == region)
        .order_by(RarityAssessment.computed_at.desc())
    ).scalars().first()

    if assessment is None:
        # Sin cálculo previo: se crea una evaluación manual con estado no_calculable.
        assessment = RarityAssessment(
            species_id=species.id, region=region, country=settings.home_country,
            status="not_calculable",
            explanation="Rareza asignada manualmente; no hay cálculo automático disponible.",
            effective_category=category,
            is_manual=bool(category), manual_category=category, manual_note=note,
            computed_at=datetime.now(timezone.utc),
        )
        db.add(assessment)
    else:
        assessment.is_manual = bool(category)
        assessment.manual_category = category
        assessment.manual_note = note
        assessment.effective_category = category or assessment.regional_category
    species.rarity_category = assessment.effective_category
    db.flush()
    return assessment
