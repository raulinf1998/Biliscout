import { useEffect, useState } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import {
  ArrowLeft, MapPin, Calendar, Ruler, Weight, Utensils, Home as HomeIcon, Heart,
  Repeat, Bird, Info, ExternalLink, Plus, Trash2, ImagePlus, Star, Pencil,
  Sparkles, RefreshCw, Dna, Leaf, Check, ChevronLeft, ChevronRight,
} from "lucide-react";
import clsx from "clsx";
import { api, ApiError } from "../lib/api";
import type { SpeciesDetail as SpeciesDetailT } from "../lib/types";
import {
  RarityBadge, Modal, LightboxGallery, Notice, Spinner, Field, LoadingButton,
  CONSERVATION_LABELS, RARITY_LIST, ProgressBar,
} from "../components/ui";
import { MapContainer, TileLayer, GeoJSON } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { DiscoveryForm } from "../components/DiscoveryForm";
import { ImageManager } from "../components/ImageManager";
import { SpeciesEditForm } from "../components/SpeciesEditForm";
import { ZONES, type Zone } from "../components/CollectionTree";

const DIST_LABELS: Record<string, string> = {
  year_round: "Todo el año",
  breeding: "Reproducción",
  wintering: "Invernada",
  migration: "Migración",
  occasional: "Presencia ocasional",
  occurrence_points: "Puntos de observación (GBIF)",
};

const SECTION_META = [
  { key: "description", label: "Descripción", icon: Info },
  { key: "physical_traits", label: "Características físicas", icon: Ruler },
  { key: "habitat", label: "Hábitat", icon: HomeIcon },
  { key: "feeding", label: "Alimentación", icon: Utensils },
  { key: "behavior", label: "Comportamiento", icon: Heart },
  { key: "reproduction", label: "Reproducción", icon: Repeat },
  { key: "migration", label: "Migración", icon: Bird },
  { key: "distribution_text", label: "Distribución", icon: MapPin },
] as const;

export function SpeciesPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [species, setSpecies] = useState<SpeciesDetailT | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Índice dentro de la galería para el visor (permite pasar de una foto a otra).
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  // Foto visible en la pestaña «Fotos» (distinta de la principal).
  const [photoIndex, setPhotoIndex] = useState(0);
  const [tab, setTab] = useState<"ilustracion" | "fotos">("ilustracion");
  const [showDiscovery, setShowDiscovery] = useState(false);
  const [showEdit, setShowEdit] = useState(false);
  const [showRarity, setShowRarity] = useState(false);
  const [showUpload, setShowUpload] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshMsg, setRefreshMsg] = useState<{ tone: "ok" | "warn"; text: string } | null>(null);

  const load = () => {
    api
      .get<SpeciesDetailT>(`/api/species/${id}`)
      .then((s) => {
        setSpecies(s);
        setError(null);
      })
      .catch((e: ApiError) => setError(e.message));
  };

  useEffect(load, [id]);

  if (error)
    return (
      <div className="page">
        <Notice tone="warn">{error}</Notice>
        <Link to="/pokedex" className="btn btn-outline" style={{ marginTop: 16 }}>
          <ArrowLeft size={14} /> Volver a la Pokédex
        </Link>
      </div>
    );
  if (!species) return <Spinner label="Abriendo la ficha…" />;

  // Puede haber hasta dos ilustraciones: macho y hembra. Se muestran juntas.
  // Las fotos pueden tener un índice activo (galería de la pestaña «Fotos»).
  const illustrations = species.images.filter((i) => i.kind === "illustration");
  const photos = species.images.filter((i) => i.kind !== "illustration");
  const galleryImages = [
    ...species.images.filter((i) => i.kind === "illustration"),
    ...photos,
  ];
  const gallery = galleryImages.map((i) => ({
    url: i.url ?? "",
    thumb: i.thumb_url,
    label: i.sex?.trim() || i.caption || null,
  }));
  const openGallery = (imageId: number) => {
    const idx = galleryImages.findIndex((g) => g.id === imageId);
    setLightboxIndex(idx >= 0 ? idx : 0);
  };

  const cons = species.conservation_status ? CONSERVATION_LABELS[species.conservation_status] : null;

  const filledSections = SECTION_META.filter((s) => (species as any)[s.key]);
  const emptySections = SECTION_META.filter((s) => !(species as any)[s.key]);

  const refreshExternal = async () => {
    setRefreshing(true);
    setRefreshMsg(null);
    try {
      const res = await api.post<{
        updated_fields: string[];
        skipped_manual: string[];
        errors: { source: string; message: string }[];
      }>(`/api/species/${species.id}/refresh-external`);
      load();
      if (res.errors.length) {
        setRefreshMsg({ tone: "warn", text: `No se pudo actualizar: ${res.errors.map((e) => e.message).join(" · ")}` });
      } else if (!res.updated_fields.length) {
        setRefreshMsg({
          tone: "warn",
          text: "No había campos nuevos que aplicar; tus datos editados a mano se han conservado.",
        });
      } else {
        setRefreshMsg({
          tone: "ok",
          text:
            `Datos actualizados: ${res.updated_fields.length} campo(s).` +
            (res.skipped_manual.length
              ? ` Se conservaron ${res.skipped_manual.length} editado(s) a mano.`
              : ""),
        });
      }
    } catch (e) {
      setRefreshMsg({ tone: "warn", text: (e as ApiError).message });
    } finally {
      setRefreshing(false);
    }
  };

  const removeSpecies = async () => {
    if (!confirm(`¿Eliminar «${species.name_es || species.scientific_name}» de la Pokédex? Se borrarán también sus imágenes y descubrimientos.`)) return;
    await api.del(`/api/species/${species.id}`);
    navigate("/pokedex");
  };

  return (
    <div className="page page-wide" style={{ paddingBottom: 40 }}>
      <div className="row-between" style={{ marginBottom: 16 }}>
        <Link to="/pokedex" className="btn btn-sm btn-ghost">
          <ArrowLeft size={14} /> Pokédex
        </Link>
        <div className="row gap-6">
          <button className="btn btn-sm btn-outline" onClick={refreshExternal} disabled={refreshing}>
            <RefreshCw size={13} style={refreshing ? { animation: "spin 1s linear infinite" } : undefined} />
            {refreshing ? "Actualizando…" : "Actualizar datos"}
          </button>
          <button className="btn btn-sm btn-outline" onClick={() => setShowEdit(true)}>
            <Pencil size={13} /> Editar
          </button>
          <button className="btn btn-sm btn-ghost" onClick={removeSpecies} title="Eliminar especie">
            <Trash2 size={13} />
          </button>
        </div>
      </div>

      {/* ============ HERO ============ */}
      <div
        className="card species-hero"
        style={{
          overflow: "hidden",
          marginBottom: 20,
          position: "relative",
          background:
            "radial-gradient(90% 120% at 78% 42%, var(--surface-3) 0%, transparent 62%), var(--card)",
        }}
      >
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "minmax(0, 0.95fr) minmax(0, 1.15fr)",
            gap: 0,
            minHeight: 430,
          }}
          className="hero-grid"
        >
          {/* --- izquierda: identidad --- */}
          <div className="stack" style={{ padding: "clamp(20px, 3vw, 36px)", justifyContent: "space-between", gap: 24 }}>
            <div>
              <div className="row gap-8" style={{ marginBottom: 12, flexWrap: "wrap" }}>
                {species.group_name && (
                  <span className="badge badge-accent">{species.group_name}</span>
                )}
                <RarityBadge
                  rarity={species.rarity_category}
                  manual={species.rarity?.is_manual}
                  provisional={species.rarity?.status === "provisional"}
                />
                {cons && (
                  <span className="badge" style={{ background: cons.color, color: "#fff" }}>
                    {species.conservation_status} · {cons.label}
                  </span>
                )}
              </div>

              <h1 style={{ fontSize: "clamp(32px, 4vw, 52px)", fontWeight: 400, lineHeight: 1.02 }}>
                {species.name_es || species.scientific_name}
              </h1>
              <div className="row gap-12" style={{ marginTop: 10, flexWrap: "wrap" }}>
                <span className="serif" style={{ fontStyle: "italic", fontSize: 17, color: "var(--ink-3)" }}>
                  {species.scientific_name}
                </span>
                {species.name_en && (
                  <span className="muted" style={{ fontSize: 13 }}>· {species.name_en}</span>
                )}
              </div>
              {species.family_name && (
                <div className="tiny" style={{ marginTop: 12 }}>
                  {species.family_name}
                  {species.order_name ? ` · ${species.order_name}` : ""}
                  {species.class_name ? ` · ${species.class_name}` : ""}
                </div>
              )}
            </div>

            {/* datos rápidos estilo referencia */}
            {(species.length_cm || species.weight_g || species.wingspan_cm) && (
              <div className="row gap-10" style={{ flexWrap: "wrap" }}>
                {species.length_cm && (
                  <MiniStat label="Longitud" value={`${species.length_cm} cm`} icon={<Ruler size={12} />} />
                )}
                {species.wingspan_cm && (
                  <MiniStat label="Envergadura" value={`${species.wingspan_cm} cm`} icon={<Ruler size={12} />} />
                )}
                {species.weight_g && (
                  <MiniStat
                    label="Peso"
                    value={species.weight_g >= 1000 ? `${(species.weight_g / 1000).toFixed(2)} kg` : `${species.weight_g} g`}
                    icon={<Weight size={12} />}
                  />
                )}
              </div>
            )}

            {refreshMsg && (
              <Notice tone={refreshMsg.tone === "warn" ? "warn" : undefined}>{refreshMsg.text}</Notice>
            )}

            {!species.discovered ? (
              <div className="stack gap-10">
                <Notice>
                  Especie aún <strong>no descubierta</strong>. Regístrala cuando la observes y
                  quedará desbloqueada de forma permanente.
                </Notice>
                <button className="btn btn-primary btn-lg" onClick={() => setShowDiscovery(true)}>
                  <Check size={16} /> Marcar como descubierta
                </button>
              </div>
            ) : (
              <div className="stack gap-10">
                <div className="card" style={{ padding: "12px 14px", background: "var(--surface-2)", borderStyle: "dashed" }}>
                  <div className="row gap-10">
                    <div style={{ width: 30, height: 30, borderRadius: "50%", background: "var(--accent)", color: "var(--accent-ink)", display: "grid", placeItems: "center", flex: "none" }}>
                      <Check size={15} />
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 12.5, fontWeight: 700 }}>
                        Descubierta el{" "}
                        {species.first_discovery_date &&
                          new Date(species.first_discovery_date).toLocaleDateString("es-ES", {
                            day: "numeric", month: "long", year: "numeric",
                          })}
                      </div>
                      <div className="muted" style={{ fontSize: 11.5 }}>
                        {species.discoveries[0]?.location
                          ? [species.discoveries[0].location.locality, species.discoveries[0].location.region, species.discoveries[0].location.country].filter(Boolean).join(" · ")
                          : "Ubicación no registrada"}
                      </div>
                    </div>
                  </div>
                </div>
                <button className="btn btn-outline" onClick={() => setShowDiscovery(true)}>
                  <Plus size={14} /> Añadir otro avistamiento
                </button>
              </div>
            )}
          </div>

          {/* --- derecha: ilustración --- */}
          <div style={{ position: "relative", minHeight: 320, display: "flex", flexDirection: "column" }}>
            <div className="row gap-6" style={{ padding: "16px 18px 0", justifyContent: "flex-end" }}>
              <div className="row gap-4" style={{ background: "var(--glass)", borderRadius: 999, padding: 3, backdropFilter: "blur(8px)" }}>
                <button
                  className={clsx("btn btn-sm", tab === "ilustracion" ? "btn-primary" : "btn-ghost")}
                  onClick={() => setTab("ilustracion")}
                  style={{ padding: "5px 11px", fontSize: 11.5 }}
                >
                  Ilustración
                </button>
                <button
                  className={clsx("btn btn-sm", tab === "fotos" ? "btn-primary" : "btn-ghost")}
                  onClick={() => setTab("fotos")}
                  style={{ padding: "5px 11px", fontSize: 11.5 }}
                >
                  Fotos ({photos.length})
                </button>
              </div>
            </div>

            {tab === "ilustracion" && illustrations.length > 0 ? (
              <div
                style={{
                  flex: 1,
                  display: "grid",
                  gridTemplateColumns: illustrations.length > 1 ? "1fr 1fr" : "1fr",
                  gap: illustrations.length > 1 ? 12 : 0,
                  alignItems: "center",
                  padding: "10px 24px 18px",
                  minHeight: 280,
                }}
              >
                {illustrations.map((img) => (
                  <figure
                    key={img.id}
                    style={{ margin: 0, display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}
                  >
                    <img
                      src={img.url || ""}
                      alt={`${species.name_es || species.scientific_name}${img.sex ? ` (${img.sex})` : ""}`}
                      onClick={() => openGallery(img.id)}
                      style={{
                        maxWidth: "100%",
                        maxHeight: illustrations.length > 1 ? 300 : 370,
                        objectFit: "contain",
                        filter: "drop-shadow(0 18px 32px rgba(40,50,35,.20))",
                        cursor: "zoom-in",
                      }}
                    />
                    <figcaption
                      className="tiny"
                      style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", justifyContent: "center" }}
                    >
                      {img.sex && (
                        // Texto libre: lo escribe el usuario, así que se respeta
                        // tal cual (sin forzar mayúsculas ni «AMBOS»).
                        <span style={{ letterSpacing: "0.04em", fontWeight: 600 }}>{img.sex}</span>
                      )}

                      {illustrations.length > 1 && !img.is_primary && (
                        <button
                          className="chip"
                          style={{ fontSize: 10 }}
                          aria-label="Usar esta ilustración en el árbol y en la Pokédex"
                          title="Usar esta ilustración en el árbol y en la Pokédex"
                          onClick={async () => {
                            await api.post(`/api/images/${img.id}/primary`);
                            load();
                          }}
                        >
                          <Star size={10} />
                        </button>
                      )}
                    </figcaption>
                  </figure>
                ))}
              </div>
            ) : tab === "fotos" && photos.length > 0 ? (
              <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 280 }}>
                <div
                  style={{ flex: 1, display: "grid", placeItems: "center", padding: "10px 24px 6px", position: "relative", cursor: "zoom-in" }}
                  onClick={() => openGallery(photos[Math.min(photoIndex, photos.length - 1)].id)}
                >
                  <img
                    src={photos[Math.min(photoIndex, photos.length - 1)].url || ""}
                    alt={species.name_es || species.scientific_name}
                    style={{ maxWidth: "100%", maxHeight: 340, objectFit: "contain", borderRadius: 10 }}
                  />
                  {photos.length > 1 && (
                    <>
                      <button
                        className="btn btn-icon"
                        aria-label="Foto anterior"
                        style={{ position: "absolute", left: 6, top: "50%", transform: "translateY(-50%)", background: "var(--glass)" }}
                        onClick={(e) => {
                          e.stopPropagation();
                          setPhotoIndex((i) => (i - 1 + photos.length) % photos.length);
                        }}
                      >
                        <ChevronLeft size={16} />
                      </button>
                      <button
                        className="btn btn-icon"
                        aria-label="Foto siguiente"
                        style={{ position: "absolute", right: 6, top: "50%", transform: "translateY(-50%)", background: "var(--glass)" }}
                        onClick={(e) => {
                          e.stopPropagation();
                          setPhotoIndex((i) => (i + 1) % photos.length);
                        }}
                      >
                        <ChevronRight size={16} />
                      </button>
                      <span className="badge" style={{ position: "absolute", bottom: 4, right: 10, fontSize: 10 }}>
                        {Math.min(photoIndex, photos.length - 1) + 1} / {photos.length}
                      </span>
                    </>
                  )}
                </div>
                {photos.length > 1 && (
                  <div className="row gap-6" style={{ padding: "0 20px 16px", overflowX: "auto" }}>
                    {photos.map((p, i) => (
                      <button
                        key={p.id}
                        onClick={() => setPhotoIndex(i)}
                        aria-label={`Foto ${i + 1}`}
                        style={{
                          width: 46, height: 46, flex: "none", padding: 0, borderRadius: 8, overflow: "hidden",
                          border: `2px solid ${i === Math.min(photoIndex, photos.length - 1) ? "var(--accent)" : "var(--line)"}`,
                          background: "var(--surface-2)", cursor: "pointer",
                        }}
                      >
                        <img src={p.thumb_url || p.url || ""} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div
                style={{ flex: 1, display: "grid", placeItems: "center", padding: "10px 24px 18px", minHeight: 280 }}
              >
                <div className="stack gap-12" style={{ alignItems: "center", textAlign: "center", color: "var(--ink-4)" }}>
                  <div style={{ width: 84, height: 84, borderRadius: "50%", background: "var(--surface-2)", display: "grid", placeItems: "center" }}>
                    <ImagePlus size={30} strokeWidth={1.4} />
                  </div>
                  <div>
                    <div className="serif" style={{ fontSize: 17, color: "var(--ink-2)" }}>
                      {tab === "fotos" ? "Aún no hay fotos" : "Sin ilustración todavía"}
                    </div>
                    <p style={{ fontSize: 12, maxWidth: 250, marginTop: 4 }}>
                      {tab === "fotos"
                        ? "Sube tus fotos del avistamiento; se muestran en la galería."
                        : "Sube la ilustración científica. Puedes poner dos (macho y hembra) y se verán juntas."}
                    </p>
                  </div>
                  <button className="btn btn-primary btn-sm" onClick={(e) => { e.stopPropagation(); setShowUpload(true); }}>
                    <Plus size={14} /> Añadir imágenes
                  </button>
                </div>
              </div>
            )}

            {photos.length > 0 && tab === "ilustracion" && (
              <div className="row gap-8" style={{ padding: "0 20px 18px", flexWrap: "wrap" }}>
                {photos.slice(0, 5).map((p) => (
                  <button
                    key={p.id}
                    onClick={() => setTab("fotos")}
                    style={{
                      width: 46, height: 46, borderRadius: 10, overflow: "hidden", padding: 0,
                      border: "1px solid var(--line)", background: "var(--surface-2)", cursor: "pointer",
                    }}
                  >
                    <img src={p.thumb_url || p.url || ""} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                  </button>
                ))}
                {photos.length > 5 && (
                  <span className="badge">+{photos.length - 5}</span>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ============ CUERPO ============ */}
      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(280px, 340px)", gap: 20, alignItems: "start" }} className="detail-split">
        <div className="stack gap-20">
          {/* dónde se dibuja en el árbol: lo elige el usuario */}
          <TreeZoneCard
            speciesId={species.id}
            current={species.tree_zone ?? null}
            onSaved={load}
          />

          {/* secciones científicas */}
          <section className="card card-pad">
            <div className="row-between" style={{ marginBottom: 4 }}>
              <div className="panel-title">Ficha científica</div>
              <span className="tiny">{species.completeness}% completa</span>
            </div>
            <div style={{ marginBottom: 18 }}>
              <ProgressBar value={species.completeness} />
            </div>

            {filledSections.length === 0 ? (
              <Notice>
                Esta ficha no tiene textos científicos todavía. Puedes completarlos a mano desde
                «Editar» o importarlos con «Actualizar datos».
              </Notice>
            ) : (
              <div className="stack gap-20">
                {filledSections.map((s) => (
                  <div key={s.key} className="stack gap-6">
                    <div className="row gap-8" style={{ color: "var(--ink-2)" }}>
                      <s.icon size={14} style={{ color: "var(--accent)" }} />
                      <span style={{ fontSize: 12, fontWeight: 700, letterSpacing: ".06em", textTransform: "uppercase" }}>
                        {s.label}
                      </span>
                    </div>
                    <p style={{ fontSize: 14, lineHeight: 1.62, color: "var(--ink-2)" }}>
                      {(species as any)[s.key]}
                    </p>
                  </div>
                ))}
              </div>
            )}

            {emptySections.length > 0 && filledSections.length > 0 && (
              <div className="notice" style={{ marginTop: 20, background: "transparent", borderStyle: "dashed" }}>
                <Info size={15} />
                <div>
                  Sin datos disponibles para:{" "}
                  <strong>{emptySections.map((s) => s.label.toLowerCase()).join(", ")}</strong>. No se
                  muestra información inventada.
                </div>
              </div>
            )}
          </section>

          {/* taxonomía */}
          <section className="card card-pad">
            <div className="panel-title" style={{ marginBottom: 14 }}>
              <span className="row gap-8"><Dna size={16} style={{ color: "var(--accent)" }} /> Taxonomía</span>
            </div>
            <div className="taxo-grid">
              {[
                ["Reino", species.kingdom_name],
                ["Filo", species.phylum_name],
                ["Clase", species.class_name],
                ["Orden", species.order_name],
                ["Familia", species.family_name],
                ["Género", species.genus],
                ["Especie", species.scientific_name],
                ["Rango", species.rank],
              ].map(([label, value]) => (
                <div key={label} className="stack gap-2">
                  <span className="tiny">{label}</span>
                  <span style={{ fontSize: 13, fontWeight: value ? 500 : 400, color: value ? "var(--ink)" : "var(--ink-4)" }}>
                    {value || "— no disponible"}
                  </span>
                </div>
              ))}
            </div>

            {species.external_ids.length > 0 && (
              <div style={{ marginTop: 18, paddingTop: 16, borderTop: "1px solid var(--line)" }}>
                <span className="tiny">Identificadores externos</span>
                <div className="toolbar" style={{ marginTop: 8 }}>
                  {species.external_ids.map((e) => (
                    <a
                      key={e.source}
                      href={e.url || "#"}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="chip"
                    >
                      {e.source.toUpperCase()} · {e.external_id}
                      <ExternalLink size={11} />
                    </a>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* distribución geográfica */}
          <section className="card" style={{ overflow: "hidden" }}>
            <div style={{ padding: "18px 20px 14px" }}>
              <div className="panel-title">Distribución geográfica</div>
              <p className="muted" style={{ fontSize: 12.5, marginTop: 3 }}>
                Solo se dibuja geometría real procedente de fuentes citadas.
              </p>
            </div>
            {species.distributions.length === 0 ? (
              <div style={{ padding: "0 20px 20px" }}>
                <Notice>
                  No hay datos cartográficos fiables de distribución para esta especie en las fuentes
                  configuradas. No se generan polígonos estimados.
                </Notice>
              </div>
            ) : (
              <div style={{ height: 380, borderTop: "1px solid var(--line)" }}>
                <DistributionView data={species.distributions} />
              </div>
            )}
          </section>

          {/* descubrimientos */}
          {species.discoveries.length > 0 && (
            <section className="card card-pad">
              <div className="panel-title" style={{ marginBottom: 14 }}>
                Mis avistamientos ({species.discoveries.length})
              </div>
              <div className="stack gap-12">
                {species.discoveries.map((d) => (
                  <div key={d.id} className="row gap-12" style={{ paddingBottom: 12, borderBottom: "1px solid var(--line)" }}>
                    <div style={{ width: 34, height: 34, borderRadius: 9, background: "var(--accent-soft)", color: "var(--accent)", display: "grid", placeItems: "center", flex: "none" }}>
                      <Calendar size={15} />
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 600 }}>
                        {new Date(d.discovered_on).toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" })}
                        {d.discovered_time && <span className="muted mono" style={{ fontSize: 11, marginLeft: 8 }}>{d.discovered_time.slice(0, 5)}</span>}
                      </div>
                      <div className="muted" style={{ fontSize: 11.5 }}>
                        {[d.location?.locality, d.location?.region, d.location?.country].filter(Boolean).join(" · ") || "sin ubicación"}
                        {d.count_observed ? ` · ${d.count_observed} ejemplar${d.count_observed > 1 ? "es" : ""}` : ""}
                      </div>
                      {d.notes && <div style={{ fontSize: 12, color: "var(--ink-3)", marginTop: 3, fontStyle: "italic" }}>“{d.notes}”</div>}
                    </div>
                    {d.location?.latitude && (
                      <span className="badge badge-outline mono" style={{ fontSize: 9.5 }}>
                        <MapPin size={9} /> GPS
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        {/* ========== columna derecha ========== */}
        <div className="stack gap-20">
          {/* rareza */}
          <section className="card card-pad">
            <div className="row-between" style={{ marginBottom: 12 }}>
              <div className="panel-title" style={{ fontSize: 15 }}>Rareza</div>
              <button className="btn btn-sm btn-ghost" onClick={() => setShowRarity(true)}>
                <Pencil size={12} />
              </button>
            </div>

            {species.rarity ? (
              <>
                <div className="row gap-8" style={{ flexWrap: "wrap" }}>
                  <RarityBadge rarity={species.rarity.effective_category} manual={species.rarity.is_manual} />
                  {species.rarity.status === "provisional" && (
                    <span className="badge badge-outline"><Sparkles size={9} /> provisional</span>
                  )}
                  {species.rarity.status === "not_calculable" && (
                    <span className="badge badge-outline">no calculable</span>
                  )}
                </div>

                <div className="stack gap-8" style={{ marginTop: 16 }}>
                  <RarityRow label="Regional" value={species.rarity.regional_category} sub={species.rarity.region} />
                  <RarityRow label="Global" value={species.rarity.global_category} />
                </div>

                {species.rarity.explanation && (
                  <p className="muted" style={{ fontSize: 11.5, marginTop: 14, lineHeight: 1.5 }}>
                    {species.rarity.explanation}
                  </p>
                )}

                {species.rarity.is_manual && (
                  <div className="notice notice-info" style={{ marginTop: 12, fontSize: 11.5 }}>
                    <Info size={13} />
                    <div>
                      Rareza <strong>ajustada manualmente</strong>. El cálculo automático
                      {species.rarity.regional_category ? ` (${species.rarity.regional_category})` : ""} se
                      conserva en el historial.
                    </div>
                  </div>
                )}

                <div className="muted" style={{ fontSize: 10.5, marginTop: 12 }}>
                  Fuente: GBIF · actualizado{" "}
                  {species.rarity.computed_at && new Date(species.rarity.computed_at).toLocaleDateString("es-ES")}
                </div>
              </>
            ) : (
              <div className="stack gap-10">
                <Notice>
                  La rareza todavía no se ha calculado. Se basa en datos reales de GBIF (registros
                  regionales y globales).
                </Notice>
                <button className="btn btn-sm btn-outline" onClick={async () => {
                  try {
                    await api.post(`/api/species/${species.id}/rarity/compute`);
                    load();
                  } catch (e) {
                    alert((e as ApiError).message);
                  }
                }}>
                  <Sparkles size={13} /> Calcular ahora
                </button>
              </div>
            )}
          </section>

          {/* conservación */}
          <section className="card card-pad">
            <div className="panel-title" style={{ fontSize: 15, marginBottom: 12 }}>
              <span className="row gap-8"><Leaf size={14} style={{ color: "var(--accent)" }} /> Conservación</span>
            </div>
            {species.conservation_status ? (
              <div className="stack gap-10">
                <div className="row gap-8">
                  <span
                    className="badge"
                    style={{ background: cons?.color, color: "#fff", fontSize: 11, padding: "5px 11px" }}
                  >
                    {species.conservation_status}
                  </span>
                  <span style={{ fontSize: 13, fontWeight: 600 }}>{cons?.label}</span>
                </div>
                {species.conservation_trend && (
                  <div className="muted" style={{ fontSize: 12 }}>
                    Tendencia poblacional: <strong>{species.conservation_trend}</strong>
                  </div>
                )}
                <div className="muted" style={{ fontSize: 10.5 }}>
                  Fuente: {species.conservation_source || "—"}
                </div>
              </div>
            ) : (
              <Notice>
                Sin estado de conservación registrado. La integración con la Lista Roja de la UICN
                requiere una clave de API que no está configurada.
              </Notice>
            )}
          </section>

          {/* galería */}
          <section className="card card-pad">
            <div className="row-between" style={{ marginBottom: 12 }}>
              <div className="panel-title" style={{ fontSize: 15 }}>Galería</div>
              <button className="btn btn-sm btn-outline" onClick={() => setShowUpload(true)}>
                <ImagePlus size={12} /> Subir
              </button>
            </div>
            {species.images.length === 0 ? (
              <p className="muted" style={{ fontSize: 12.5 }}>
                Aún no hay imágenes. Sube una ilustración científica y tus fotografías personales.
              </p>
            ) : (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 7 }}>
                {species.images.map((img) => (
                  <button
                    key={img.id}
                    onClick={() => openGallery(img.id)}
                    style={{
                      aspectRatio: "1", borderRadius: 9, overflow: "hidden", padding: 0, border: "1px solid var(--line)",
                      background: "var(--surface-2)", position: "relative", cursor: "zoom-in",
                    }}
                  >
                    <img src={img.thumb_url || img.url || ""} alt={img.caption || ""} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                    {img.kind === "illustration" && (
                      <span className="badge badge-accent" style={{ position: "absolute", top: 4, left: 4, fontSize: 8, padding: "2px 6px" }}>
                        ilus.
                      </span>
                    )}
                    {img.is_primary && img.kind !== "illustration" && (
                      <Star size={11} style={{ position: "absolute", top: 5, right: 5, color: "#fff", fill: "#fff" }} />
                    )}
                  </button>
                ))}
              </div>
            )}
          </section>

          {/* fuentes */}
          {species.field_sources.length > 0 && (
            <section className="card card-pad">
              <div className="panel-title" style={{ fontSize: 15, marginBottom: 10 }}>
                <span className="row gap-8"><Info size={14} style={{ color: "var(--accent)" }} /> Procedencia de los datos</span>
              </div>
              <div className="stack gap-6" style={{ maxHeight: 210, overflow: "auto" }}>
                {Object.entries(
                  species.field_sources.reduce<Record<string, { source: string; url: string | null; license: string | null; manual: boolean; date: string | null }>>(
                    (acc, f) => {
                      const key = f.source + (f.is_manual ? "-m" : "");
                      if (!acc[key]) acc[key] = { source: f.source, url: f.source_url, license: f.license, manual: f.is_manual, date: f.fetched_at };
                      return acc;
                    },
                    {},
                  ),
                ).map(([key, v]) => (
                  <div key={key} className="row-between" style={{ fontSize: 11.5 }}>
                    <span className="row gap-6">
                      <span className="badge badge-outline" style={{ fontSize: 9 }}>
                        {v.manual ? "manual" : v.source.toUpperCase()}
                      </span>
                      {v.license && <span className="muted">{v.license.slice(0, 28)}</span>}
                    </span>
                    {v.date && (
                      <span className="muted mono" style={{ fontSize: 10 }}>
                        {new Date(v.date).toLocaleDateString("es-ES")}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>

      <LightboxGallery
        images={gallery}
        index={lightboxIndex ?? 0}
        onIndex={setLightboxIndex}
        onClose={() => setLightboxIndex(null)}
        open={lightboxIndex !== null}
      />
      <DiscoveryForm
        open={showDiscovery}
        onClose={() => setShowDiscovery(false)}
        speciesId={species.id}
        speciesName={species.name_es || species.scientific_name}
        onSaved={load}
      />
      <SpeciesEditForm
        open={showEdit}
        onClose={() => setShowEdit(false)}
        species={species}
        onSaved={load}
      />
      <ImageManager
        open={showUpload}
        onClose={() => setShowUpload(false)}
        speciesId={species.id}
        images={species.images}
        onChanged={load}
      />
      <RarityEditor
        open={showRarity}
        onClose={() => setShowRarity(false)}
        species={species}
        onSaved={load}
      />

      <style>{`
        @media (max-width: 1080px) {
          .detail-split { grid-template-columns: 1fr !important; gap: 18px !important; }
        }
        @media (max-width: 860px) {
          .hero-grid { grid-template-columns: 1fr !important; }
          .hero-grid > div:last-child { min-height: 260px !important; }
        }
        .taxo-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 16px; }
      `}</style>
    </div>
  );
}

function MiniStat({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) {
  return (
    <div className="card" style={{ padding: "9px 13px", background: "var(--surface-2)", minWidth: 96 }}>
      <div className="row gap-4 tiny" style={{ marginBottom: 3 }}>{icon}{label}</div>
      <div className="serif" style={{ fontSize: 18, lineHeight: 1.1 }}>{value}</div>
    </div>
  );
}

function RarityRow({ label, value, sub }: { label: string; value?: string | null; sub?: string }) {
  return (
    <div className="row-between" style={{ fontSize: 12 }}>
      <span className="muted">{label}{sub ? <span style={{ opacity: 0.6 }}> · {sub}</span> : null}</span>
      <RarityBadge rarity={value} size="sm" />
    </div>
  );
}

function DistributionView({ data }: { data: SpeciesDetailT["distributions"] }) {
  const [visible, setVisible] = useState<Set<string>>(new Set(data.map((d) => d.kind)));
  const kinds = [...new Set(data.map((d) => d.kind))];
  const toggle = (k: string) => {
    setVisible((prev) => {
      const next = new Set(prev);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      return next;
    });
  };
  return (
    <div style={{ height: "100%", display: "flex", flexDirection: "column" }}>
      <div className="toolbar" style={{ padding: "10px 16px", borderBottom: "1px solid var(--line)" }}>
        {kinds.map((k) => (
          <button key={k} className={clsx("chip", visible.has(k) && "active")} onClick={() => toggle(k)}>
            {DIST_LABELS[k] ?? k}
          </button>
        ))}
      </div>
      <div style={{ flex: 1, position: "relative" }}>
        <MapContainer center={[43.36, -5.84]} zoom={5} style={{ height: "100%", width: "100%", borderRadius: 0 }} scrollWheelZoom>
          <TileLayer
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          />
          {data
            .filter((d) => visible.has(d.kind) && d.geometry)
            .map((d) =>
              d.is_occurrence_points ? (
                <GeoJSON
                  key={`${d.id}-p`}
                  data={d.geometry}
                  pointToLayer={(_f: any, latlng: any) =>
                    L.circleMarker(latlng, { radius: 2.5, color: "#6d8b62", fillColor: "#6d8b62", fillOpacity: 0.45, weight: 0.5 })
                  }
                />
              ) : (
                <GeoJSON key={d.id} data={d.geometry} style={{ color: "#3f5a3c", weight: 1.6, fillOpacity: 0.18 }} />
              ),
            )}
        </MapContainer>
        <div className="badge" style={{ position: "absolute", bottom: 8, left: 8, zIndex: 500, background: "var(--glass)", backdropFilter: "blur(6px)" }}>
          <Info size={10} /> Los puntos de GBIF no son el área de distribución
        </div>
      </div>
    </div>
  );
}

function RarityEditor({
  open, onClose, species, onSaved,
}: { open: boolean; onClose: () => void; species: SpeciesDetailT; onSaved: () => void }) {
  const [category, setCategory] = useState<string>(species.rarity?.manual_category ?? "");
  const [note, setNote] = useState(species.rarity?.manual_note ?? "");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      await api.put(`/api/species/${species.id}/rarity/manual`, {
        category: category || null,
        note: note || null,
      });
      onSaved();
      onClose();
    } catch (e) {
      alert((e as ApiError).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Ajustar rareza"
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose}>Cancelar</button>
          <LoadingButton className="btn btn-primary" loading={saving} onClick={save}>Guardar ajuste</LoadingButton>
        </>
      }
    >
      <Notice>
        El ajuste manual <strong>no borra el cálculo automático</strong>: se conserva la evaluación
        original y queda marcado que la rareza es personalizada.
      </Notice>

      {species.rarity?.regional_category && (
        <div className="card" style={{ padding: "12px 14px", background: "var(--surface-2)" }}>
          <span className="tiny">Cálculo automático</span>
          <div className="row gap-8" style={{ marginTop: 6 }}>
            <RarityBadge rarity={species.rarity.regional_category} size="sm" />
            <span className="muted" style={{ fontSize: 11.5 }}>regional · {species.rarity.region}</span>
          </div>
        </div>
      )}

      <Field label="Nueva rareza" hint="Deja «Sin ajuste» para volver al cálculo automático.">
        <select className="select" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">Sin ajuste (usar cálculo automático)</option>
          {RARITY_LIST.map((r) => (
            <option key={r} value={r}>{r}</option>
          ))}
        </select>
      </Field>

      <Field label="Motivo del ajuste (opcional)">
        <textarea className="textarea" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ej.: muy escasa en Asturias pese a ser común en Europa." />
      </Field>
    </Modal>
  );
}


/**
 * «Dónde se dibuja en el árbol».
 *
 * Antes la zona se decidía sola por el grupo (aves al árbol, resto al suelo).
 * Ahora se elige a mano: copa, ramas, suelo, superficie del agua o debajo del
 * agua. Sin elegir nada, se mantiene la decisión automática por grupo.
 */
function TreeZoneCard({
  speciesId,
  current,
  onSaved,
}: {
  speciesId: number;
  current: Zone | null;
  onSaved: () => void;
}) {
  const [saving, setSaving] = useState<Zone | "auto" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const save = async (zone: Zone | null) => {
    setSaving(zone ?? "auto");
    setError(null);
    try {
      await api.post(`/api/species/${speciesId}/tree-zone`, { tree_zone: zone });
      onSaved();
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setSaving(null);
    }
  };

  return (
    <section className="card card-pad">
      <div className="panel-title" style={{ marginBottom: 6 }}>
        <span className="row gap-8">
          <Leaf size={16} style={{ color: "var(--accent)" }} /> Dónde se dibuja en tu árbol
        </span>
      </div>
      <p className="muted" style={{ fontSize: 12, marginBottom: 12 }}>
        Elige el sitio de esta especie en el árbol de la colección. Si no eliges nada, las aves se
        posan en la copa y el resto se queda en el suelo.
      </p>
      <div className="row gap-6" style={{ flexWrap: "wrap" }}>
        {ZONES.map((z) => (
          <button
            key={z.value}
            className={`chip ${current === z.value ? "active" : ""}`}
            style={{ fontSize: 11.5 }}
            title={z.hint}
            disabled={saving !== null}
            onClick={() => void save(z.value)}
          >
            {z.label}
          </button>
        ))}
        <button
          className={`chip ${current === null ? "active" : ""}`}
          style={{ fontSize: 11.5 }}
          disabled={saving !== null}
          onClick={() => void save(null)}
        >
          Automático
        </button>
      </div>
      {saving !== null && (
        <div className="tiny" style={{ marginTop: 8, opacity: 0.8 }}>Guardando…</div>
      )}
      {error && (
        <div className="tiny" style={{ marginTop: 8, color: "var(--danger)" }}>{error}</div>
      )}
    </section>
  );
}
