import { Link } from "react-router-dom";
import { Lock } from "lucide-react";
import type { SpeciesSummary } from "../lib/types";
import { speciesAccent } from "../lib/accent";

/**
 * Tarjeta «Vitrina» de la Pokédex.
 *
 * La ilustración va SIEMPRE entera (`object-fit: contain`), sin aro, sin marco
 * ni `clipPath`: flota sobre un plinto muy suave y lo único que la acompaña es
 * el nombre. El color del plinto sale de la propia ilustración, así que cada
 * especie tiene su tono sin inventar nada.
 */
export function SpeciesCard({ species, compact }: { species: SpeciesSummary; compact?: boolean }) {
  const name = species.name_es || species.scientific_name;
  const img = species.primary_thumb_url || species.primary_image_url;
  const tint = speciesAccent(species, img);
  const height = compact ? 190 : 232;
  // Una foto puede ir a sangre; una ilustración, nunca (se recortaría el animal).
  const isIllustration = species.primary_image_kind !== "photo";

  return (
    <Link
      to={`/pokedex/${species.id}`}
      className="species-card species-plinth"
      style={{ ["--accent-species" as string]: tint }}
      aria-label={`${name}${species.discovered ? "" : " (no descubierta)"}`}
    >
      <div className="species-plinth-stage" style={{ height }}>
        <img
          src={img ?? ""}
          alt={name}
          loading="lazy"
          className={isIllustration ? "species-plinth-img" : "species-plinth-photo"}
          style={{
            objectFit: isIllustration ? "contain" : "cover",
            maxWidth: isIllustration ? undefined : "100%",
            maxHeight: isIllustration ? undefined : "100%",
            width: isIllustration ? undefined : "100%",
            height: isIllustration ? undefined : "100%",
            borderRadius: isIllustration ? undefined : "var(--radius-lg)",
            filter: species.discovered ? "none" : "grayscale(1) opacity(.42)",
          }}
          onError={(e) => {
            // Si la imagen no carga se oculta y quedan las iniciales.
            e.currentTarget.style.display = "none";
          }}
        />
        {!img && <span className="species-plinth-initials">{initials(name)}</span>}
        {!species.discovered && img && (
          <span className="species-plinth-lock" title="Aún no descubierta">
            <Lock size={12} />
          </span>
        )}
      </div>

      <div className="species-plinth-foot">
        <div className="species-plinth-rule" />
        <div className="species-plinth-name clamp-2">{name}</div>
        <div className="sci species-plinth-sci clamp-1">{species.scientific_name}</div>
        <div className="species-plinth-meta">
          <span className="dot" />
          {species.rarity_category ?? "sin rareza"}
        </div>
      </div>
    </Link>
  );
}

function initials(text: string) {
  const words = text.trim().split(/\s+/);
  return ((words[0]?.[0] ?? "?") + (words[1]?.[0] ?? "")).toUpperCase();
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
