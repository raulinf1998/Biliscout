from __future__ import annotations

from datetime import date, datetime, time
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

RarityCategory = Literal["común", "poco común", "raro", "muy raro", "excepcional"]
RarityStatus = Literal["calculated", "provisional", "not_calculable"]


class ORMModel(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ---------------------------------------------------------------- grupos/familias
class GroupOut(ORMModel):
    id: int
    slug: str
    name_es: str
    name_en: str | None = None
    icon: str | None = None
    sort_order: int = 0
    described_species: int | None = None
    family_count: int | None = None
    species_count: int | None = None
    discovered_count: int | None = None


class FamilyOut(ORMModel):
    id: int
    name_scientific: str
    name_es: str | None = None
    name_en: str | None = None
    group_id: int | None = None
    species_count: int | None = None
    discovered_count: int | None = None


class FamilyCreate(BaseModel):
    name_scientific: str = Field(min_length=2, max_length=120)
    name_es: str | None = None
    name_en: str | None = None
    group_id: int | None = None


# ---------------------------------------------------------------- imágenes
class ImageOut(ORMModel):
    id: int
    uuid: str
    species_id: int
    kind: str
    sex: str | None = None
    filename: str
    thumb_filename: str | None = None
    mime: str = "image/jpeg"
    width: int | None = None
    height: int | None = None
    size_bytes: int | None = None
    is_primary: bool = False
    caption: str | None = None
    author: str | None = None
    license: str | None = None
    taken_at: datetime | None = None
    sort_order: int = 0
    url: str | None = None
    thumb_url: str | None = None


class ImageUpdate(BaseModel):
    caption: str | None = None
    author: str | None = None
    license: str | None = None
    is_primary: bool | None = None
    kind: Literal["illustration", "personal", "additional"] | None = None
    # En ilustraciones: macho / hembra / ambos o un texto propio («MACHO y
    # HEMBRA»). None = no aplica (fotos).
    sex: str | None = None

    @field_validator("sex", mode="before")
    @classmethod
    def _clean_sex(cls, value):
        """Mismo texto valido al subir y al editar: sin espacios de sobra."""
        text = (value or "").strip()
        return text[:60] or None


# ---------------------------------------------------------------- localización
class LocationIn(BaseModel):
    name: str | None = None
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    country: str | None = None
    region: str | None = None
    locality: str | None = None
    notes: str | None = None
    source: str | None = None


class LocationOut(ORMModel):
    id: int
    name: str | None = None
    latitude: float | None = None
    longitude: float | None = None
    country: str | None = None
    region: str | None = None
    locality: str | None = None
    notes: str | None = None
    source: str | None = None


# ---------------------------------------------------------------- rareza
class RarityOut(ORMModel):
    id: int
    region: str
    country: str | None = None
    regional_category: str | None = None
    global_category: str | None = None
    effective_category: str | None = None
    status: str
    regional_score: float | None = None
    global_score: float | None = None
    evidence: dict | None = None
    explanation: str | None = None
    is_manual: bool = False
    manual_category: str | None = None
    manual_note: str | None = None
    computed_at: datetime | None = None


class RarityManualIn(BaseModel):
    category: RarityCategory | None = None
    note: str | None = None


# ---------------------------------------------------------------- descubrimientos
class DiscoveryIn(BaseModel):
    discovered_on: date
    discovered_time: time | None = None
    location: LocationIn | None = None
    location_id: int | None = None
    count_observed: int | None = Field(default=None, ge=0)
    sex: str | None = None
    age_plumage: str | None = None
    notes: str | None = None
    photo_image_id: int | None = None
    client_uuid: str | None = Field(default=None, max_length=64)


class DiscoveryUpdate(BaseModel):
    discovered_on: date | None = None
    discovered_time: time | None = None
    location: LocationIn | None = None
    count_observed: int | None = None
    sex: str | None = None
    age_plumage: str | None = None
    notes: str | None = None
    photo_image_id: int | None = None


class DiscoveryOut(ORMModel):
    id: int
    uuid: str
    species_id: int
    discovered_on: date
    discovered_time: time | None = None
    count_observed: int | None = None
    sex: str | None = None
    age_plumage: str | None = None
    notes: str | None = None
    is_first: bool = True
    rarity_at_discovery: str | None = None
    location: LocationOut | None = None
    photo_image: ImageOut | None = None
    created_at: datetime | None = None


# ---------------------------------------------------------------- especies
class FieldSourceOut(ORMModel):
    field_name: str
    source: str
    source_url: str | None = None
    license: str | None = None
    fetched_at: datetime | None = None
    is_manual: bool = False


class ExternalIdOut(ORMModel):
    source: str
    external_id: str
    url: str | None = None


class DistributionOut(ORMModel):
    id: int
    source: str
    kind: str
    season: str | None = None
    geometry: dict | None = None
    source_url: str | None = None
    license: str | None = None
    fetched_at: datetime | None = None
    is_occurrence_points: bool = False
    description: str | None = None


class ConservationOut(ORMModel):
    id: int
    source: str
    category: str
    trend: str | None = None
    population_note: str | None = None
    source_url: str | None = None
    year: int | None = None
    updated_at_source: datetime | None = None


class SpeciesBase(BaseModel):
    scientific_name: str | None = None
    name_es: str | None = None
    name_en: str | None = None
    group_id: int | None = None
    family_id: int | None = None
    family_name: str | None = None
    order_name: str | None = None
    class_name: str | None = None
    phylum_name: str | None = None
    kingdom_name: str | None = None
    genus: str | None = None
    rank: str | None = None
    description: str | None = None
    physical_traits: str | None = None
    habitat: str | None = None
    feeding: str | None = None
    behavior: str | None = None
    reproduction: str | None = None
    migration: str | None = None
    distribution_text: str | None = None
    length_cm: float | None = None
    weight_g: float | None = None
    wingspan_cm: float | None = None
    quirks: str | None = None
    conservation_status: str | None = None
    notes: str | None = None
    tags: list[str] | None = None
    # Zona del árbol elegida a mano. None = no elegida (se decide por grupo).
    tree_zone: Literal["copa", "ramas", "suelo", "agua", "fondo"] | None = None


class SpeciesCreate(SpeciesBase):
    scientific_name: str = Field(min_length=2, max_length=200)
    name_es: str | None = None
    discovery: DiscoveryIn | None = None
    rarity_manual: RarityManualIn | None = None


class SpeciesUpdate(SpeciesBase):
    """Actualización. Solo los campos enviados se consideran editados a mano."""


class TreeZoneIn(BaseModel):
    """Zona del árbol elegida a mano. `None` = automática (por grupo)."""

    tree_zone: Literal["copa", "ramas", "suelo", "agua", "fondo"] | None = None


class SpeciesSummary(ORMModel):
    id: int
    tree_zone: str | None = None
    uuid: str
    scientific_name: str
    canonical_name: str | None = None
    name_es: str | None = None
    name_en: str | None = None
    group_id: int | None = None
    family_name: str | None = None
    order_name: str | None = None
    conservation_status: str | None = None
    rarity_category: str | None = None
    rarity_status: str | None = None
    rarity_is_manual: bool = False
    discovered: bool = False
    first_discovery_date: date | None = None
    is_custom: bool = False
    primary_image_url: str | None = None
    primary_thumb_url: str | None = None
    # "illustration" o "photo": la Pokédex no recorta nunca una ilustración.
    primary_image_kind: str | None = None


class SpeciesDetail(SpeciesSummary):
    description: str | None = None
    physical_traits: str | None = None
    habitat: str | None = None
    feeding: str | None = None
    behavior: str | None = None
    reproduction: str | None = None
    migration: str | None = None
    distribution_text: str | None = None
    length_cm: float | None = None
    weight_g: float | None = None
    wingspan_cm: float | None = None
    quirks: str | None = None
    notes: str | None = None
    tags: list[str] | None = None
    rank: str | None = None
    genus: str | None = None
    class_name: str | None = None
    phylum_name: str | None = None
    kingdom_name: str | None = None
    family_id: int | None = None
    group_slug: str | None = None
    group_name: str | None = None
    conservation_trend: str | None = None
    conservation_source: str | None = None
    conservation_updated_at: datetime | None = None
    images: list[ImageOut] = []
    discoveries: list[DiscoveryOut] = []
    rarity: RarityOut | None = None
    external_ids: list[ExternalIdOut] = []
    field_sources: list[FieldSourceOut] = []
    distributions: list[DistributionOut] = []
    conservation_records: list[ConservationOut] = []
    completeness: int = 0

    @field_validator("images", "discoveries", "external_ids", "field_sources",
                     "distributions", "conservation_records", mode="before")
    @classmethod
    def _none_to_list(cls, v):
        return v or []


class SpeciesPage(BaseModel):
    items: list[SpeciesSummary]
    total: int
    page: int
    page_size: int


# ---------------------------------------------------------------- búsqueda externa
class ExternalCandidate(BaseModel):
    source: str
    external_id: str
    scientific_name: str | None = None
    name_es: str | None = None
    name_en: str | None = None
    rank: str | None = None
    family: str | None = None
    order: str | None = None
    group_hint: str | None = None
    url: str | None = None
    already_in_collection: bool = False
    license: str | None = None


class ExternalSearchResult(BaseModel):
    query: str
    candidates: list[ExternalCandidate]
    sources: list[str]
    errors: list[dict[str, str]] = []
    from_cache: bool = False
    ebird_enabled: bool = False


class ImportPreview(BaseModel):
    source: str
    external_id: str
    fields: dict[str, Any]
    field_sources: list[FieldSourceOut] = []
    warnings: list[str] = []
    missing: list[str] = []
    scientific_name: str | None = None
    external_ids: list[ExternalIdOut] = []


# ---------------------------------------------------------------- objetivos
class TargetListCreate(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    description: str | None = None
    color: str | None = None


class TargetListUpdate(BaseModel):
    name: str | None = None
    description: str | None = None
    color: str | None = None
    is_archived: bool | None = None


class TargetItemIn(BaseModel):
    species_id: int | None = None
    scientific_name: str | None = None
    note: str | None = None


class TargetItemOut(ORMModel):
    id: int
    species_id: int
    completed_on: date | None = None
    note: str | None = None
    species: SpeciesSummary | None = None


class TargetListOut(ORMModel):
    id: int
    name: str
    description: str | None = None
    color: str | None = None
    is_archived: bool = False
    items: list[TargetItemOut] = []
    total: int = 0
    completed: int = 0
    progress: float = 0


# ---------------------------------------------------------------- logros
class AchievementOut(ORMModel):
    id: int
    slug: str
    title: str
    description: str
    icon: str | None = None
    rule: dict
    current: float = 0
    target: float = 1
    unlocked: bool = False
    unlocked_at: datetime | None = None
    progress: float = 0


# ---------------------------------------------------------------- dashboard
class DashboardOut(BaseModel):
    totals: dict[str, Any]
    by_group: list[dict[str, Any]]
    rarity_breakdown: dict[str, int]
    collection_progress: dict[str, Any]
    countries: list[str]
    regions: list[str]
    recent_discoveries: list[dict[str, Any]]
    achievements_recent: list[AchievementOut]
    upcoming_targets: list[dict[str, Any]]
    pending_rarity: int


class StatsOut(BaseModel):
    totals: dict[str, Any]
    by_group: list[dict[str, Any]]
    by_family: list[dict[str, Any]]
    by_year: list[dict[str, Any]]
    by_month: list[dict[str, Any]]
    rarity_breakdown: dict[str, int]
    top_countries: list[dict[str, Any]]
    top_regions: list[dict[str, Any]]
    conservation_breakdown: dict[str, int]
    first_discoveries: list[dict[str, Any]]
    streak_months: int


class MapPoint(BaseModel):
    discovery_id: int
    species_id: int
    name_es: str | None = None
    scientific_name: str
    discovered_on: date
    latitude: float | None = None
    longitude: float | None = None
    country: str | None = None
    region: str | None = None
    locality: str | None = None
    rarity: str | None = None
    group_slug: str | None = None
    thumb_url: str | None = None


# ---------------------------------------------------------------- sync
class SyncOperation(BaseModel):
    operation_id: str = Field(min_length=6, max_length=64)
    entity: Literal["discovery", "species", "target_list", "settings"]
    action: Literal["create", "update", "delete"]
    payload: dict[str, Any]
    client_timestamp: datetime | None = None


class SyncRequest(BaseModel):
    operations: list[SyncOperation] = Field(default_factory=list, max_length=500)


class SyncOperationResult(BaseModel):
    operation_id: str
    status: Literal["applied", "duplicate", "failed"]
    entity_id: int | None = None
    error: str | None = None


class SyncResponse(BaseModel):
    results: list[SyncOperationResult]
    server_time: datetime


class ExportPayload(BaseModel):
    exported_at: datetime
    version: str
    species: list[dict[str, Any]]
    discoveries: list[dict[str, Any]]
    target_lists: list[dict[str, Any]]
    images: list[dict[str, Any]]
