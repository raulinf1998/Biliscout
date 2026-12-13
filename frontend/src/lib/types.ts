export type Rarity = "común" | "poco común" | "raro" | "muy raro" | "excepcional";

export interface ImageAsset {
  id: number;
  uuid: string;
  species_id: number;
  kind: "illustration" | "personal" | "additional";
  /** Solo ilustraciones: macho | hembra | ambos | null */
  sex?: "macho" | "hembra" | "ambos" | null;
  filename: string;
  thumb_filename: string | null;
  mime: string;
  width: number | null;
  height: number | null;
  size_bytes: number | null;
  is_primary: boolean;
  caption: string | null;
  author: string | null;
  license: string | null;
  taken_at: string | null;
  url?: string | null;
  thumb_url?: string | null;
}

export interface LocationT {
  id: number;
  name: string | null;
  latitude: number | null;
  longitude: number | null;
  country: string | null;
  region: string | null;
  locality: string | null;
  notes: string | null;
  source: string | null;
}

export interface DiscoveryT {
  id: number;
  uuid: string;
  species_id: number;
  discovered_on: string;
  discovered_time: string | null;
  count_observed: number | null;
  sex: string | null;
  age_plumage: string | null;
  notes: string | null;
  is_first: boolean;
  rarity_at_discovery: string | null;
  location: LocationT | null;
  photo_image: ImageAsset | null;
  created_at?: string | null;
}

export interface RarityAssessment {
  id: number;
  region: string;
  country: string | null;
  regional_category: Rarity | null;
  global_category: Rarity | null;
  effective_category: Rarity | null;
  status: "calculated" | "provisional" | "not_calculable";
  regional_score: number | null;
  global_score: number | null;
  evidence: Record<string, any> | null;
  explanation: string | null;
  is_manual: boolean;
  manual_category: Rarity | null;
  manual_note: string | null;
  computed_at: string | null;
}

export interface SpeciesSummary {
  id: number;
  uuid: string;
  scientific_name: string;
  canonical_name: string | null;
  name_es: string | null;
  name_en: string | null;
  group_id: number | null;
  family_name: string | null;
  order_name: string | null;
  conservation_status: string | null;
  rarity_category: Rarity | null;
  rarity_status: string | null;
  rarity_is_manual: boolean;
  discovered: boolean;
  first_discovery_date: string | null;
  is_custom: boolean;
  /** Zona del árbol elegida a mano; null = automática por grupo. */
  tree_zone?: "copa" | "ramas" | "suelo" | "agua" | "fondo" | null;
  primary_image_url: string | null;
  primary_thumb_url: string | null;
  /** "illustration" o "photo": las ilustraciones no se recortan nunca. */
  primary_image_kind?: string | null;
}

export interface SpeciesDetail extends SpeciesSummary {
  description: string | null;
  physical_traits: string | null;
  habitat: string | null;
  feeding: string | null;
  behavior: string | null;
  reproduction: string | null;
  migration: string | null;
  distribution_text: string | null;
  length_cm: number | null;
  weight_g: number | null;
  wingspan_cm: number | null;
  quirks: string | null;
  notes: string | null;
  tags: string[];
  rank: string | null;
  genus: string | null;
  class_name: string | null;
  phylum_name: string | null;
  kingdom_name: string | null;
  family_id: number | null;
  group_slug: string | null;
  group_name: string | null;
  conservation_trend: string | null;
  conservation_source: string | null;
  conservation_updated_at: string | null;
  images: ImageAsset[];
  discoveries: DiscoveryT[];
  rarity: RarityAssessment | null;
  external_ids: { source: string; external_id: string; url: string | null }[];
  field_sources: {
    field_name: string;
    source: string;
    source_url: string | null;
    license: string | null;
    fetched_at: string | null;
    is_manual: boolean;
  }[];
  distributions: {
    id: number;
    source: string;
    kind: string;
    season: string | null;
    geometry: any;
    source_url: string | null;
    license: string | null;
    fetched_at: string;
    is_occurrence_points: boolean;
    description: string | null;
  }[];
  conservation_records: {
    id: number;
    source: string;
    category: string;
    trend: string | null;
    population_note: string | null;
    source_url: string | null;
    year: number | null;
  }[];
  completeness: number;
}

export interface GroupT {
  id: number;
  slug: string;
  name_es: string;
  name_en: string | null;
  icon: string | null;
  sort_order: number;
  species_count: number;
  discovered_count: number;
  described_species: number | null;
  family_count: number;
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  page_size: number;
}

export interface AchievementT {
  id: number;
  slug: string;
  title: string;
  description: string;
  icon: string | null;
  rule: Record<string, any>;
  current: number;
  target: number;
  unlocked: boolean;
  unlocked_at: string | null;
  progress: number;
}

export interface TargetItemT {
  id: number;
  species_id: number;
  completed_on: string | null;
  note: string | null;
  species: SpeciesSummary | null;
}

export interface TargetListT {
  id: number;
  name: string;
  description: string | null;
  color: string | null;
  is_archived: boolean;
  items: TargetItemT[];
  total: number;
  completed: number;
  progress: number;
}

export interface DashboardT {
  totals: {
    discovered: number;
    catalogue: number;
    birds: number;
    mammals: number;
    others: number;
    rare: number;
    exceptional: number;
    countries: number;
    regions: number;
    families: number;
  };
  by_group: GroupT[];
  rarity_breakdown: Record<string, number>;
  collection_progress: {
    discovered: number;
    catalogued: number;
    described_reference_total: number;
    percent_of_reference: number | null;
    note: string;
  };
  countries: string[];
  regions: string[];
  recent_discoveries: {
    discovery_id: number;
    species_id: number;
    name_es: string | null;
    scientific_name: string;
    discovered_on: string;
    rarity: Rarity | null;
    location: string | null;
    region: string | null;
    country: string | null;
    thumb_url: string | null;
  }[];
  achievements_recent: AchievementT[];
  upcoming_targets: any[];
  pending_rarity: number;
}

export interface StatsT {
  totals: Record<string, number>;
  by_group: GroupT[];
  by_family: { name: string; count: number }[];
  by_year: { year: number; count: number }[];
  by_month: { month: number; count: number }[];
  rarity_breakdown: Record<string, number>;
  top_countries: { name: string; count: number }[];
  top_regions: { name: string; count: number }[];
  conservation_breakdown: Record<string, number>;
  first_discoveries: any[];
  streak_months: number;
}

export interface AlbumItem {
  id: number;
  uuid: string;
  species_id: number;
  name_es: string | null;
  scientific_name: string;
  group_id: number | null;
  rarity: Rarity | null;
  conservation_status: string | null;
  discovered_on: string;
  discovered_time: string | null;
  count_observed: number | null;
  notes: string | null;
  location: LocationT | null;
  illustration_url: string | null;
  illustration_thumb_url: string | null;
  photo_url: string | null;
  photo_thumb_url: string | null;
}

export interface MapPointT {
  discovery_id: number;
  species_id: number;
  name_es: string | null;
  scientific_name: string;
  discovered_on: string;
  latitude: number | null;
  longitude: number | null;
  country: string | null;
  region: string | null;
  locality: string | null;
  rarity: Rarity | null;
  group_slug: string | null;
  thumb_url: string | null;
}

export interface ExternalCandidate {
  source: string;
  external_id: string;
  scientific_name: string | null;
  name_es: string | null;
  name_en: string | null;
  rank: string | null;
  family: string | null;
  order: string | null;
  group_hint: string | null;
  url: string | null;
  already_in_collection: boolean;
  license: string | null;
}
