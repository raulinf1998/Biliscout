import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { Spinner } from "./ui";

/**
 * «El árbol de tu colección».
 *
 * Cada especie descubierta ocupa una rama si es un ave, o el suelo si es de
 * otro grupo. El dibujo es SVG hecho a mano (nada de imágenes generadas):
 * las imágenes que se ven son las ilustraciones o fotos que tú has subido.
 *
 * Si una especie no tiene imagen, se dibuja una hoja con sus iniciales: nunca
 * se simula una foto.
 */

export interface LandscapeItem {
  id: number;
  name_es: string | null;
  scientific_name: string;
  group_slug: string | null;
  group_name: string | null;
  rarity: string | null;
  image_url: string | null;
  thumb_url: string | null;
  is_illustration: boolean;
  first_date: string | null;
}

interface Landscape {
  birds: LandscapeItem[];
  ground: LandscapeItem[];
  total: number;
}

const W = 1000;
const H = 620;
// Reparto de las aves entre copa y ramas bajas.
const CANOPY = { cx: 500, cy: 214, rx: 252, ry: 146 };
const BRANCH_Y = 286;

const RARITY_RING: Record<string, string> = {
  "común": "#7d9a6a",
  "poco común": "#94a55f",
  "raro": "#c89b3c",
  "muy raro": "#c4713a",
  excepcional: "#b0503f",
};

// Curvas de las dos ramas laterales (las mismas del dibujo).
const LEFT_BRANCH: Bezier = [494, 410, 424, 384, 356, BRANCH_Y + 38, 276, BRANCH_Y + 20];
const RIGHT_BRANCH: Bezier = [494, 368, 576, 342, 648, BRANCH_Y + 34, 726, BRANCH_Y + 16];
type Bezier = [number, number, number, number, number, number, number, number];

/** Punto de un tramo de Bézier cúbico. */
function bezierAt([x0, y0, x1, y1, x2, y2, x3, y3]: Bezier, t: number) {
  const u = 1 - t;
  return {
    x: u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3,
    y: u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3,
  };
}

/** Convierte una curva de Bézier en el `d` de un trazo SVG. */
function branchPath([x0, y0, x1, y1, x2, y2, x3, y3]: Bezier) {
  return `M ${x0} ${y0} C ${x1} ${y1}, ${x2} ${y2}, ${x3} ${y3}`;
}

/** Aves apoyadas sobre una rama, del tronco hacia la punta. */
function onBranch(curve: Bezier, count: number, radius: number) {
  if (count <= 0) return [];
  const out = [];
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.72 : 0.42 + (0.5 * i) / (count - 1);
    const { x, y } = bezierAt(curve, t);
    out.push({ x, y: y - radius * 0.92 }); // la imagen se posa sobre el trazo
  }
  return out;
}

// Radios de las imágenes: grandes, para que se vean de verdad.
const CANOPY_R = 46;
const BRANCH_R = 42;
const GROUND_R = 36;

/** Nueve huecos amplios en la copa (más grandes y menos apretados). */
function canopySlotsBig() {
  return [
    { x: 500, y: 150 },
    { x: 372, y: 178 },
    { x: 628, y: 178 },
    { x: 448, y: 262 },
    { x: 552, y: 262 },
    { x: 320, y: 268 },
    { x: 680, y: 268 },
    { x: 500, y: 96 },
    { x: 500, y: 330 },
  ];
}

function initials(item: LandscapeItem) {
  const source = item.name_es || item.scientific_name || "";
  const words = source.trim().split(/\s+/);
  return ((words[0]?.[0] ?? "?") + (words[1]?.[0] ?? "")).toUpperCase();
}

/**
 * Una especie en el árbol: solo su imagen, recortada y limpia.
 *
 * - Sin aro, sin borde, sin fondo y SIN recorte circular: la ilustración se ve
 *   entera (y su transparencia se respeta), «posada» sobre la rama.
 * - El hueco es grande para que la imagen sea protagonista.
 * - Si no hay imagen, se cae a las iniciales (nunca una imagen inventada).
 */
function Silhouette({ item, size }: { item: LandscapeItem; size: number }) {
  const [failed, setFailed] = useState(false);
  const src = item.image_url || item.thumb_url;
  const showImage = src && !failed;

  if (!showImage) {
    return (
      <g>
        <circle r={size / 2} fill="var(--surface-2)" opacity={0.85} />
        <text
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={size * 0.34}
          fontWeight={600}
          fill="var(--ink-3)"
          style={{ fontFamily: "var(--serif, Georgia, serif)" }}
        >
          {initials(item)}
        </text>
        <title>{item.name_es || item.scientific_name}</title>
      </g>
    );
  }

  return (
    <g>
      <title>{`${item.name_es || item.scientific_name}${item.rarity ? ` · ${item.rarity}` : ""}`}</title>
      {/* SIN recorte circular y sin aro: la imagen se ve entera, con su
          transparencia. La sombra es un óvalo suave bajo ella, no un marco. */}
      <ellipse cy={size * 0.44} rx={size * 0.3} ry={size * 0.05} fill="var(--ink-4)" opacity={0.12} />
      <image
        href={src as string}
        x={-size / 2}
        y={-size / 2}
        width={size}
        height={size}
        preserveAspectRatio="xMidYMid meet"
        onError={() => setFailed(true)}
      />
      {item.rarity && (
        <circle
          cx={size * 0.4}
          cy={size * 0.4}
          r={3.4}
          fill={RARITY_RING[item.rarity] ?? "var(--ink-4)"}
          stroke="var(--card)"
          strokeWidth={1.3}
        />
      )}
    </g>
  );
}

export function CollectionTree({ compact = false }: { compact?: boolean }) {
  const [data, setData] = useState<Landscape | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    api
      .get<Landscape>("/api/collection/landscape?limit=120")
      .then(setData)
      .catch(() => setError(true));
  }, []);

  const spots = useMemo(() => {
    if (!data) return { birds: [], ground: [], hidden: 0 };
    const all = [...data.birds, ...data.ground];
    // Se colocan en orden de descubrimiento; si un hueco queda demasiado cerca
    // de otro, se salta (mejor dejar un hueco que montar un medallón encima).
    const placed: { x: number; y: number; r: number; item: (typeof all)[number] }[] = [];
    const free = (x: number, y: number, r: number) =>
      placed.every((p) => Math.hypot(p.x - x, p.y - y) >= p.r + r + 1);

    const tryPlace = (cands: { x: number; y: number }[], r: number, item: (typeof all)[number]) => {
      for (const c of cands) {
        // Se compara con el radio VISIBLE (la imagen ocupa un poco menos que el
        // hueco), así caben más y no se pisan.
        const rr = r * 0.88;
        const inside = c.x - rr > 6 && c.x + rr < W - 6 && c.y - rr > 6 && c.y + rr < H - 8;
        if (inside && free(c.x, c.y, rr)) {
          placed.push({ ...c, r, item });
          return true;
        }
      }
      return false;
    };

    // Aves: copa primero (huecos grandes), luego las ramas.
    const canopy = canopySlotsBig();
    const branches = [...onBranch(LEFT_BRANCH, 4, 46), ...onBranch(RIGHT_BRANCH, 4, 46)];
    let birdsPlaced = 0;
    for (const item of data.birds) {
      if (birdsPlaced < canopy.length && tryPlace([canopy[birdsPlaced]], CANOPY_R, item)) {
        birdsPlaced++;
        continue;
      }
      if (tryPlace(branches, BRANCH_R, item)) {
        birdsPlaced++;
        continue;
      }
      if (tryPlace(canopy, CANOPY_R, item)) birdsPlaced++;
    }

    // Suelo: rejilla de hasta tres hileras, de izquierda a derecha.
    const grid: { x: number; y: number }[] = [];
    // 7 + 6 + 6: las hileras impares van desplazadas para que quepan más.
    // Empiezan justo bajo el tronco (496) para no dejar un hueco muerto.
    for (let row = 0; row < 3; row++) {
      const cols = row === 0 ? 7 : 6;
      for (let col = 0; col < cols; col++) {
        grid.push({ x: 130 + ((col + 0.5) / cols) * 740, y: 496 + row * 42 });
      }
    }
    for (const item of data.ground) tryPlace(grid, GROUND_R, item);

    const birds = placed.filter((p) => data.birds.includes(p.item));
    const ground = placed.filter((p) => !data.birds.includes(p.item));
    return { birds, ground, hidden: all.length - placed.length };
  }, [data]);

  if (error) return null;
  if (!data) return <Spinner label="Dibujando tu colección…" />;

  if (data.total === 0) {
    return (
      <div className="empty" style={{ padding: "46px 24px" }}>
        <div className="empty-icon">🌳</div>
        <h3 style={{ fontSize: 18 }}>Tu árbol aún está vacío</h3>
        <p style={{ maxWidth: 340, fontSize: 13 }}>
          Cada especie que descubras se posará en una rama (las aves) o se sentará al pie del
          árbol (el resto). Empieza registrando tu primer avistamiento.
        </p>
        <Link to="/anadir" className="btn btn-primary" style={{ marginTop: 14 }}>
          Registrar descubrimiento
        </Link>
      </div>
    );
  }

  const hidden = spots.hidden;

  return (
    <div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Árbol con ${data.birds.length} aves y ${data.ground.length} animales en el suelo`}
        style={{ width: "100%", height: "auto", display: "block", maxHeight: compact ? 420 : "none" }}
      >
        <defs>
          <linearGradient id="trunk" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--ink-4)" stopOpacity="0.55" />
            <stop offset="100%" stopColor="var(--ink-4)" stopOpacity="0.3" />
          </linearGradient>
          <radialGradient id="canopyGlow" cx="50%" cy="40%" r="60%">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.16" />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* suelo */}
        <path
          d={`M 40 532 Q 500 494 960 532`}
          fill="none"
          stroke="var(--line-strong)"
          strokeWidth={3}
          strokeLinecap="round"
        />
        <ellipse cx="500" cy="536" rx="470" ry="46" fill="url(#canopyGlow)" opacity="0.5" />

        {/* tronco y ramas: trazo orgánico, sin copiar ninguna ilustración */}
        <path
          d={`M 493 528 C 489 452, 486 360, 492 ${BRANCH_Y + 6}`}
          fill="none"
          stroke="url(#trunk)"
          strokeWidth={38}
          strokeLinecap="round"
          opacity={0.35}
        />
        <path
          d={`M 496 526 C 491 452, 487 360, 492 ${BRANCH_Y + 6}`}
          fill="none"
          stroke="url(#trunk)"
          strokeWidth={22}
          strokeLinecap="round"
        />
        {/* las dos ramas laterales usan las MISMAS curvas que colocan las aves */}
        <path
          d={branchPath(LEFT_BRANCH)}
          fill="none"
          stroke="url(#trunk)"
          strokeWidth={15}
          strokeLinecap="round"
        />
        <path
          d={branchPath(RIGHT_BRANCH)}
          fill="none"
          stroke="url(#trunk)"
          strokeWidth={14}
          strokeLinecap="round"
        />
        <path
          d={`M 493 ${BRANCH_Y + 40} C 470 ${BRANCH_Y + 6}, 448 ${BRANCH_Y - 12}, 424 ${BRANCH_Y - 30}`}
          fill="none"
          stroke="url(#trunk)"
          strokeWidth={9}
          strokeLinecap="round"
        />
        <path
          d={`M 493 ${BRANCH_Y + 40} C 520 ${BRANCH_Y + 4}, 546 ${BRANCH_Y - 14}, 574 ${BRANCH_Y - 32}`}
          fill="none"
          stroke="url(#trunk)"
          strokeWidth={9}
          strokeLinecap="round"
        />

        {/* copa */}
        <ellipse
          cx={CANOPY.cx}
          cy={CANOPY.cy}
          rx={CANOPY.rx + 20}
          ry={CANOPY.ry + 18}
          fill="url(#canopyGlow)"
        />


        {/* aves posadas */}
        {spots.birds.map((p) => (
          <g key={p.item.id} transform={`translate(${p.x} ${p.y})`}>
            <Silhouette item={p.item} size={p.r * 2} />
          </g>
        ))}

        {/* resto de animales, en el suelo */}
        {spots.ground.map((p) => (
          <g key={p.item.id} transform={`translate(${p.x} ${p.y})`}>
            <Silhouette item={p.item} size={p.r * 2} />
          </g>
        ))}
      </svg>

      <div className="row-between gap-10" style={{ marginTop: 12, flexWrap: "wrap" }}>
        <div className="tiny" style={{ opacity: 0.85 }}>
          <strong>{data.birds.length}</strong> aves en el árbol ·{" "}
          <strong>{data.ground.length}</strong> animales en el suelo
          {hidden > 0 && <> · y {hidden} más que no caben en el dibujo</>}
        </div>
        <div className="row gap-10" style={{ flexWrap: "wrap" }}>
          <Legend label="punto = rareza" />
        </div>
      </div>
    </div>
  );
}

function Legend({ label }: { label: string }) {
  return (
    <span className="row gap-6 tiny" style={{ opacity: 0.8 }}>
      <span className="row gap-2">
        {["#7d9a6a", "#c89b3c", "#b0503f"].map((c) => (
          <span
            key={c}
            style={{ width: 7, height: 7, borderRadius: "50%", background: c, display: "inline-block" }}
          />
        ))}
      </span>
      {label}
    </span>
  );
}
