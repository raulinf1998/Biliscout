import { Link } from "react-router-dom";
import { Lock, Check } from "lucide-react";
import type { SpeciesSummary } from "../lib/types";
import { RarityBadge } from "./ui";

export function SpeciesCard({ species, compact }: { species: SpeciesSummary; compact?: boolean }) {
  return (
    <Link
      to={`/pokedex/${species.id}`}
      className="card species-card"
      style={{
        display: "flex",
        flexDirection: "column",
        overflow: "hidden",
        transition: "transform .22s var(--ease), box-shadow .22s var(--ease), border-color .22s",
        position: "relative",
      }}
    >
      <div
        style={{
          aspectRatio: compact ? "1 / 1" : "4 / 3",
          background: species.discovered
            ? "linear-gradient(160deg, var(--surface-2), var(--surface-3))"
            : "var(--surface-2)",
          position: "relative",
          display: "grid",
          placeItems: "center",
          overflow: "hidden",
        }}
      >
        {species.primary_thumb_url || species.primary_image_url ? (
          <img
            src={species.primary_thumb_url || species.primary_image_url || ""}
            alt={species.name_es || species.scientific_name}
            loading="lazy"
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
              filter: species.discovered ? "none" : "grayscale(1) blur(5px)",
              opacity: species.discovered ? 1 : 0.35,
              transition: "filter .3s",
            }}
          />
        ) : (
          <div className="stack gap-6" style={{ alignItems: "center", color: "var(--ink-4)", padding: 16, textAlign: "center" }}>
            <SilhouetteMark />
            <span style={{ fontSize: 11, letterSpacing: ".08em", textTransform: "uppercase", fontWeight: 600 }}>
              sin ilustración
            </span>
          </div>
        )}

        <div style={{ position: "absolute", top: 10, left: 10 }}>
          {species.discovered ? (
            <span className="badge badge-accent" style={{ backdropFilter: "blur(6px)" }}>
              <Check size={10} /> descubierta
            </span>
          ) : (
            <span className="badge" style={{ background: "var(--glass)", backdropFilter: "blur(6px)", color: "var(--ink-3)" }}>
              <Lock size={10} /> no descubierta
            </span>
          )}
        </div>
        <div style={{ position: "absolute", top: 10, right: 10 }}>
          <RarityBadge rarity={species.rarity_category} manual={species.rarity_is_manual} size="sm" />
        </div>
      </div>

      <div className="stack gap-4" style={{ padding: "14px 15px 16px" }}>
        <div style={{ fontSize: 15.5, fontWeight: 600, lineHeight: 1.25 }} className="clamp-2">
          {species.name_es || species.scientific_name}
        </div>
        <div className="sci" style={{ fontSize: 12 }}>{species.scientific_name}</div>
        <div className="row gap-8" style={{ marginTop: 2, flexWrap: "wrap" }}>
          {species.family_name && (
            <span style={{ fontSize: 11, color: "var(--ink-4)", letterSpacing: ".04em" }}>{species.family_name}</span>
          )}
          {species.first_discovery_date && (
            <span style={{ fontSize: 11, color: "var(--ink-4)", marginLeft: "auto" }}>
              {new Date(species.first_discovery_date).toLocaleDateString("es-ES", { year: "numeric", month: "short" })}
            </span>
          )}
        </div>
      </div>

      <style>{`
        .species-card:hover { transform: translateY(-3px); box-shadow: var(--shadow); border-color: var(--line-strong); }
        .species-card:hover img { transform: scale(1.03); }
      `}</style>
    </Link>
  );
}

export function SilhouetteMark({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden>
      <path
        d="M7 22c0-6 4-11 9-11 2 0 3 1 4 2l5-2-3 4c1 1 1 2 1 4 0 5-4 8-8 8H8l-1-5z"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinejoin="round"
        fill="currentColor"
        fillOpacity="0.08"
      />
      <circle cx="21.5" cy="13.5" r="0.9" fill="currentColor" />
    </svg>
  );
}
