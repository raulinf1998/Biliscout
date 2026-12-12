"""Modelo de datos de Biliscout.

Principios:
  * Los datos procedentes de fuentes externas se guardan en tablas propias
    (provenance / cache) y NUNCA sobrescriben automáticamente un dato editado
    manualmente.
  * Toda información científica lleva su fuente, su fecha de actualización y su
    licencia/atribución.
  * La rareza guarda siempre el cálculo automático, y por separado el ajuste
    manual si existe.
"""
from __future__ import annotations

import uuid
from datetime import date, datetime, time, timezone

from sqlalchemy import (
    JSON,
    Boolean,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    Time,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base


def _uuid() -> str:
    return uuid.uuid4().hex


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def ensure_aware(dt: datetime | None) -> datetime | None:
    """SQLite devuelve datetimes sin tz; se normalizan a UTC para comparar."""
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def iso(dt: datetime | None) -> str | None:
    return dt.isoformat() if dt else None


class TimestampMixin:
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow
    )


# --------------------------------------------------------------------------
# Taxonomía
# --------------------------------------------------------------------------
class AnimalGroup(Base, TimestampMixin):
    __tablename__ = "animal_groups"

    id: Mapped[int] = mapped_column(primary_key=True)
    slug: Mapped[str] = mapped_column(String(40), unique=True)
    name_es: Mapped[str] = mapped_column(String(80))
    name_en: Mapped[str | None] = mapped_column(String(80))
    icon: Mapped[str | None] = mapped_column(String(40))
    sort_order: Mapped[int] = mapped_column(Integer, default=0)
    # Nº aproximado de especies descritas en el grupo; solo se usa para el
    # cálculo de "% de colección" y se declara como estimación en la UI.
    described_species: Mapped[int | None] = mapped_column(Integer)

    families: Mapped[list[Family]] = relationship(back_populates="group")
    species: Mapped[list[Species]] = relationship(back_populates="group")


class Family(Base, TimestampMixin):
    __tablename__ = "families"

    id: Mapped[int] = mapped_column(primary_key=True)
    group_id: Mapped[int | None] = mapped_column(ForeignKey("animal_groups.id", ondelete="SET NULL"))
    name_scientific: Mapped[str] = mapped_column(String(120), unique=True)
    name_es: Mapped[str | None] = mapped_column(String(120))
    name_en: Mapped[str | None] = mapped_column(String(120))
    notes: Mapped[str | None] = mapped_column(Text)

    group: Mapped[AnimalGroup | None] = relationship(back_populates="families")
    species: Mapped[list[Species]] = relationship(back_populates="family")


class Species(Base, TimestampMixin):
    __tablename__ = "species"

    id: Mapped[int] = mapped_column(primary_key=True)
    uuid: Mapped[str] = mapped_column(String(32), unique=True, default=_uuid)

    # Identidad
    scientific_name: Mapped[str] = mapped_column(String(200), index=True)
    canonical_name: Mapped[str | None] = mapped_column(String(200), index=True)
    name_es: Mapped[str | None] = mapped_column(String(200), index=True)
    name_en: Mapped[str | None] = mapped_column(String(200))

    # Taxonomía
    group_id: Mapped[int | None] = mapped_column(ForeignKey("animal_groups.id", ondelete="SET NULL"))
    family_id: Mapped[int | None] = mapped_column(ForeignKey("families.id", ondelete="SET NULL"))
    family_name: Mapped[str | None] = mapped_column(String(120), index=True)
    order_name: Mapped[str | None] = mapped_column(String(120))
    class_name: Mapped[str | None] = mapped_column(String(120))
    phylum_name: Mapped[str | None] = mapped_column(String(120))
    kingdom_name: Mapped[str | None] = mapped_column(String(80))
    genus: Mapped[str | None] = mapped_column(String(120))
    rank: Mapped[str] = mapped_column(String(32), default="SPECIES")
    parent_species_id: Mapped[int | None] = mapped_column(ForeignKey("species.id", ondelete="SET NULL"))

    # Ficha divulgativa
    description: Mapped[str | None] = mapped_column(Text)
    physical_traits: Mapped[str | None] = mapped_column(Text)
    habitat: Mapped[str | None] = mapped_column(Text)
    feeding: Mapped[str | None] = mapped_column(Text)
    behavior: Mapped[str | None] = mapped_column(Text)
    reproduction: Mapped[str | None] = mapped_column(Text)
    migration: Mapped[str | None] = mapped_column(Text)
    distribution_text: Mapped[str | None] = mapped_column(Text)
    length_cm: Mapped[float | None] = mapped_column(Float)
    weight_g: Mapped[float | None] = mapped_column(Float)
    wingspan_cm: Mapped[float | None] = mapped_column(Float)
    quirks: Mapped[str | None] = mapped_column(Text)

    # Conservación (denormalizado desde ConservationStatus para lecturas rápidas)
    conservation_status: Mapped[str | None] = mapped_column(String(40))
    conservation_source: Mapped[str | None] = mapped_column(String(80))
    conservation_trend: Mapped[str | None] = mapped_column(String(40))
    conservation_updated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    # Rareza (valor vigente)
    rarity_category: Mapped[str | None] = mapped_column(String(20), index=True)
    rarity_global_category: Mapped[str | None] = mapped_column(String(20))

    # Estado de colección
    discovered: Mapped[bool] = mapped_column(Boolean, default=False, index=True)
    first_discovery_date: Mapped[date | None] = mapped_column(Date)
    first_discovery_location_id: Mapped[int | None] = mapped_column(
        ForeignKey("locations.id", ondelete="SET NULL")
    )
    # Dónde se dibuja la especie en el árbol de la colección:
    # copa | ramas | suelo | agua | fondo | NULL (sin elegir → se decide por grupo).
    tree_zone: Mapped[str | None] = mapped_column(String(20))
    is_custom: Mapped[bool] = mapped_column(Boolean, default=False)  # creada a mano
    notes: Mapped[str | None] = mapped_column(Text)
    tags: Mapped[list | None] = mapped_column(JSON, default=list)

    group: Mapped[AnimalGroup | None] = relationship(back_populates="species")
    family: Mapped[Family | None] = relationship(back_populates="species")
    images: Mapped[list[ImageAsset]] = relationship(
        back_populates="species", cascade="all, delete-orphan", order_by="ImageAsset.sort_order"
    )
    discoveries: Mapped[list[Discovery]] = relationship(
        back_populates="species", cascade="all, delete-orphan"
    )
    external_ids: Mapped[list[SpeciesExternalId]] = relationship(
        back_populates="species", cascade="all, delete-orphan"
    )
    field_sources: Mapped[list[SpeciesFieldSource]] = relationship(
        back_populates="species", cascade="all, delete-orphan"
    )
    distributions: Mapped[list[DistributionData]] = relationship(
        back_populates="species", cascade="all, delete-orphan"
    )
    rarity_assessments: Mapped[list[RarityAssessment]] = relationship(
        back_populates="species", cascade="all, delete-orphan", order_by="RarityAssessment.computed_at"
    )

    __table_args__ = (
        UniqueConstraint("canonical_name", "rank", name="uq_species_canonical_rank"),
        Index("ix_species_search", "name_es", "scientific_name"),
    )


class SpeciesExternalId(Base, TimestampMixin):
    """Identificadores en fuentes externas (GBIF, eBird, IUCN, Wikidata...)."""

    __tablename__ = "species_external_ids"

    id: Mapped[int] = mapped_column(primary_key=True)
    species_id: Mapped[int] = mapped_column(ForeignKey("species.id", ondelete="CASCADE"), index=True)
    source: Mapped[str] = mapped_column(String(40))
    external_id: Mapped[str] = mapped_column(String(120))
    url: Mapped[str | None] = mapped_column(String(500))

    species: Mapped[Species] = relationship(back_populates="external_ids")

    __table_args__ = (UniqueConstraint("species_id", "source", name="uq_species_source"),)


class SpeciesFieldSource(Base, TimestampMixin):
    """Procedencia campo a campo: origen, fecha y si fue editado a mano.

    Si `is_manual` es True, un refresco de APIs NO vuelve a escribir ese campo.
    """

    __tablename__ = "species_field_sources"

    id: Mapped[int] = mapped_column(primary_key=True)
    species_id: Mapped[int] = mapped_column(ForeignKey("species.id", ondelete="CASCADE"), index=True)
    field_name: Mapped[str] = mapped_column(String(80))
    source: Mapped[str] = mapped_column(String(40))
    source_url: Mapped[str | None] = mapped_column(String(500))
    license: Mapped[str | None] = mapped_column(String(120))
    fetched_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    is_manual: Mapped[bool] = mapped_column(Boolean, default=False)

    species: Mapped[Species] = relationship(back_populates="field_sources")

    __table_args__ = (UniqueConstraint("species_id", "field_name", name="uq_field_source"),)


class ExternalSource(Base, TimestampMixin):
    """Catálogo de fuentes con su licencia y condiciones de uso."""

    __tablename__ = "external_sources"

    id: Mapped[int] = mapped_column(primary_key=True)
    slug: Mapped[str] = mapped_column(String(40), unique=True)
    name: Mapped[str] = mapped_column(String(120))
    homepage: Mapped[str | None] = mapped_column(String(300))
    license: Mapped[str | None] = mapped_column(String(200))
    attribution: Mapped[str | None] = mapped_column(Text)
    terms_url: Mapped[str | None] = mapped_column(String(300))
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    last_sync_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    notes: Mapped[str | None] = mapped_column(Text)


class ExternalCache(Base):
    """Caché de respuestas externas para uso offline y respeto de límites."""

    __tablename__ = "external_cache"

    key: Mapped[str] = mapped_column(String(400), primary_key=True)
    source: Mapped[str] = mapped_column(String(40), index=True)
    payload: Mapped[dict] = mapped_column(JSON)
    fetched_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


# --------------------------------------------------------------------------
# Imágenes
# --------------------------------------------------------------------------
class ImageAsset(Base, TimestampMixin):
    __tablename__ = "images"

    id: Mapped[int] = mapped_column(primary_key=True)
    uuid: Mapped[str] = mapped_column(String(32), unique=True, default=_uuid)
    species_id: Mapped[int] = mapped_column(ForeignKey("species.id", ondelete="CASCADE"), index=True)
    # illustration | personal | additional
    kind: Mapped[str] = mapped_column(String(20), default="personal")
    # Para ilustraciones: macho | hembra | ambos, o el texto que escriba el
    # usuario («macho a la izquierda, hembra a la derecha»). None = no aplica.
    sex: Mapped[str | None] = mapped_column(String(60))
    filename: Mapped[str] = mapped_column(String(300))
    thumb_filename: Mapped[str | None] = mapped_column(String(300))
    mime: Mapped[str] = mapped_column(String(80), default="image/jpeg")
    width: Mapped[int | None] = mapped_column(Integer)
    height: Mapped[int | None] = mapped_column(Integer)
    size_bytes: Mapped[int | None] = mapped_column(Integer)
    is_primary: Mapped[bool] = mapped_column(Boolean, default=False)
    caption: Mapped[str | None] = mapped_column(String(300))
    author: Mapped[str | None] = mapped_column(String(200))
    license: Mapped[str | None] = mapped_column(String(120))
    taken_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    sort_order: Mapped[int] = mapped_column(Integer, default=0)

    species: Mapped[Species] = relationship(back_populates="images")


# --------------------------------------------------------------------------
# Descubrimientos
# --------------------------------------------------------------------------
class Location(Base, TimestampMixin):
    __tablename__ = "locations"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str | None] = mapped_column(String(200))
    latitude: Mapped[float | None] = mapped_column(Float)
    longitude: Mapped[float | None] = mapped_column(Float)
    country: Mapped[str | None] = mapped_column(String(80))
    region: Mapped[str | None] = mapped_column(String(120))
    locality: Mapped[str | None] = mapped_column(String(200))
    notes: Mapped[str | None] = mapped_column(Text)
    source: Mapped[str | None] = mapped_column(String(40))  # gps | map | manual


class Discovery(Base, TimestampMixin):
    __tablename__ = "discoveries"

    id: Mapped[int] = mapped_column(primary_key=True)
    uuid: Mapped[str] = mapped_column(String(32), unique=True, default=_uuid)
    client_uuid: Mapped[str | None] = mapped_column(String(64), unique=True, index=True)
    species_id: Mapped[int] = mapped_column(ForeignKey("species.id", ondelete="CASCADE"), index=True)
    discovered_on: Mapped[date] = mapped_column(Date, index=True)
    discovered_time: Mapped[time | None] = mapped_column(Time)
    location_id: Mapped[int | None] = mapped_column(ForeignKey("locations.id", ondelete="SET NULL"))
    count_observed: Mapped[int | None] = mapped_column(Integer)
    sex: Mapped[str | None] = mapped_column(String(20))
    age_plumage: Mapped[str | None] = mapped_column(String(80))
    notes: Mapped[str | None] = mapped_column(Text)
    photo_image_id: Mapped[int | None] = mapped_column(ForeignKey("images.id", ondelete="SET NULL"))
    is_first: Mapped[bool] = mapped_column(Boolean, default=True)
    rarity_at_discovery: Mapped[str | None] = mapped_column(String(20))

    species: Mapped[Species] = relationship(back_populates="discoveries")
    location: Mapped[Location | None] = relationship()
    photo_image: Mapped[ImageAsset | None] = relationship(foreign_keys=[photo_image_id])


# --------------------------------------------------------------------------
# Distribución y conservación
# --------------------------------------------------------------------------
class DistributionData(Base, TimestampMixin):
    __tablename__ = "distribution_data"

    id: Mapped[int] = mapped_column(primary_key=True)
    species_id: Mapped[int] = mapped_column(ForeignKey("species.id", ondelete="CASCADE"), index=True)
    source: Mapped[str] = mapped_column(String(40))
    # year_round | breeding | wintering | migration | occasional | occurrence_points
    kind: Mapped[str] = mapped_column(String(30), index=True)
    season: Mapped[str | None] = mapped_column(String(20))
    geometry: Mapped[dict | None] = mapped_column(JSON)  # GeoJSON válido de la fuente
    source_url: Mapped[str | None] = mapped_column(String(500))
    license: Mapped[str | None] = mapped_column(String(120))
    fetched_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    # Los puntos de observación NUNCA se etiquetan como área de distribución.
    is_occurrence_points: Mapped[bool] = mapped_column(Boolean, default=False)
    description: Mapped[str | None] = mapped_column(Text)

    species: Mapped[Species] = relationship(back_populates="distributions")


class ConservationStatus(Base, TimestampMixin):
    __tablename__ = "conservation_status"

    id: Mapped[int] = mapped_column(primary_key=True)
    species_id: Mapped[int] = mapped_column(ForeignKey("species.id", ondelete="CASCADE"), index=True)
    source: Mapped[str] = mapped_column(String(40), default="IUCN")
    category: Mapped[str] = mapped_column(String(40))
    trend: Mapped[str | None] = mapped_column(String(40))
    population_note: Mapped[str | None] = mapped_column(Text)
    source_url: Mapped[str | None] = mapped_column(String(500))
    year: Mapped[int | None] = mapped_column(Integer)
    updated_at_source: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


# --------------------------------------------------------------------------
# Rareza
# --------------------------------------------------------------------------
class RarityAssessment(Base, TimestampMixin):
    """Evaluación de rareza. Conserva SIEMPRE el cálculo automático."""

    __tablename__ = "rarity_assessments"

    id: Mapped[int] = mapped_column(primary_key=True)
    species_id: Mapped[int] = mapped_column(ForeignKey("species.id", ondelete="CASCADE"), index=True)
    region: Mapped[str] = mapped_column(String(120), default="Asturias")
    country: Mapped[str | None] = mapped_column(String(80))

    regional_category: Mapped[str | None] = mapped_column(String(20))
    global_category: Mapped[str | None] = mapped_column(String(20))
    effective_category: Mapped[str | None] = mapped_column(String(20), index=True)

    # calculated | provisional | not_calculable
    status: Mapped[str] = mapped_column(String(24), default="not_calculable")
    regional_score: Mapped[float | None] = mapped_column(Float)
    global_score: Mapped[float | None] = mapped_column(Float)
    evidence: Mapped[dict | None] = mapped_column(JSON)
    explanation: Mapped[str | None] = mapped_column(Text)

    # Ajuste manual: no destruye el cálculo
    is_manual: Mapped[bool] = mapped_column(Boolean, default=False)
    manual_category: Mapped[str | None] = mapped_column(String(20))
    manual_note: Mapped[str | None] = mapped_column(Text)

    computed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    species: Mapped[Species] = relationship(back_populates="rarity_assessments")


class SpeciesOccurrenceStat(Base, TimestampMixin):
    """Agregados de observaciones por región (caché de GBIF/eBird)."""

    __tablename__ = "species_occurrence_stats"

    id: Mapped[int] = mapped_column(primary_key=True)
    species_id: Mapped[int] = mapped_column(ForeignKey("species.id", ondelete="CASCADE"), index=True)
    source: Mapped[str] = mapped_column(String(40))
    region: Mapped[str] = mapped_column(String(120), default="global")
    record_count: Mapped[int | None] = mapped_column(Integer)
    last_year_records: Mapped[int | None] = mapped_column(Integer)
    monthly_presence: Mapped[list | None] = mapped_column(JSON)
    is_native_expected: Mapped[bool | None] = mapped_column(Boolean)
    raw: Mapped[dict | None] = mapped_column(JSON)
    fetched_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    __table_args__ = (UniqueConstraint("species_id", "source", "region", name="uq_occ_stat"),)


# --------------------------------------------------------------------------
# Objetivos y logros
# --------------------------------------------------------------------------
class TargetList(Base, TimestampMixin):
    __tablename__ = "target_lists"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(160))
    description: Mapped[str | None] = mapped_column(Text)
    color: Mapped[str | None] = mapped_column(String(20))
    is_archived: Mapped[bool] = mapped_column(Boolean, default=False)

    items: Mapped[list[TargetListSpecies]] = relationship(
        back_populates="target_list", cascade="all, delete-orphan"
    )


class TargetListSpecies(Base, TimestampMixin):
    __tablename__ = "target_list_species"

    id: Mapped[int] = mapped_column(primary_key=True)
    target_list_id: Mapped[int] = mapped_column(
        ForeignKey("target_lists.id", ondelete="CASCADE"), index=True
    )
    species_id: Mapped[int] = mapped_column(ForeignKey("species.id", ondelete="CASCADE"))
    note: Mapped[str | None] = mapped_column(Text)
    completed_on: Mapped[date | None] = mapped_column(Date)

    target_list: Mapped[TargetList] = relationship(back_populates="items")
    species: Mapped[Species] = relationship()

    __table_args__ = (
        UniqueConstraint("target_list_id", "species_id", name="uq_target_species"),
    )


class Achievement(Base, TimestampMixin):
    __tablename__ = "achievements"

    id: Mapped[int] = mapped_column(primary_key=True)
    slug: Mapped[str] = mapped_column(String(60), unique=True)
    title: Mapped[str] = mapped_column(String(160))
    description: Mapped[str] = mapped_column(Text)
    icon: Mapped[str | None] = mapped_column(String(40))
    # JSON con la regla: {"metric": "discovered_total", "threshold": 10}
    rule: Mapped[dict] = mapped_column(JSON)
    sort_order: Mapped[int] = mapped_column(Integer, default=0)


class UserProgress(Base, TimestampMixin):
    __tablename__ = "user_progress"

    id: Mapped[int] = mapped_column(primary_key=True)
    achievement_id: Mapped[int] = mapped_column(
        ForeignKey("achievements.id", ondelete="CASCADE"), unique=True
    )
    current: Mapped[float] = mapped_column(Float, default=0)
    target: Mapped[float] = mapped_column(Float, default=1)
    unlocked: Mapped[bool] = mapped_column(Boolean, default=False)
    unlocked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    achievement: Mapped[Achievement] = relationship()


# --------------------------------------------------------------------------
# Sincronización offline
# --------------------------------------------------------------------------
class SyncQueue(Base, TimestampMixin):
    """Registro idempotente de operaciones enviadas desde el cliente."""

    __tablename__ = "sync_queue"

    id: Mapped[int] = mapped_column(primary_key=True)
    operation_id: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    entity: Mapped[str] = mapped_column(String(40))
    action: Mapped[str] = mapped_column(String(20))
    status: Mapped[str] = mapped_column(String(20), default="applied")  # applied | failed
    payload: Mapped[dict | None] = mapped_column(JSON)
    result: Mapped[dict | None] = mapped_column(JSON)
    error: Mapped[str | None] = mapped_column(Text)
    client_timestamp: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class AppSetting(Base, TimestampMixin):
    __tablename__ = "app_settings"

    key: Mapped[str] = mapped_column(String(80), primary_key=True)
    value: Mapped[dict | None] = mapped_column(JSON)
