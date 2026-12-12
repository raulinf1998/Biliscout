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
const H = 560;
// Reparto de las aves entre copa y ramas bajas.
const CANOPY = { cx: 500, cy: 196, rx: 232, ry: 132 };
const BRANCH_Y = 258;

const RARITY_RING: Record<string, string> = {
  "común": "#7d9a6a",
  "poco común": "#94a55f",
  "raro": "#c89b3c",
  "muy raro": "#c4713a",
  excepcional: "#b0503f",
};

// Curvas de las dos ramas laterales (las mismas del dibujo).
const LEFT_BRANCH: Bezier = [494, 380, 430, 356, 372, BRANCH_Y + 34, 306, BRANCH_Y + 18];
const RIGHT_BRANCH: Bezier = [494, 342, 570, 318, 636, BRANCH_Y + 30, 700, BRANCH_Y + 14];
type Bezier = [number, number, number, number, number, number, number, number];

/** Punto de un tramo de Bézier cúbico. */
function bezierAt([x0, y0, x1, y1, x2, y2, x3, y3]: Bezier, t: number) {
  const u = 1 - t;
  return {
    x: u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3,
    y: u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3,
  };
}

/** Aves apoyadas sobre una rama, del tronco hacia la punta. */
function onBranch(curve: Bezier, count: number) {
  if (count <= 0) return [];
  const out = [];
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.72 : 0.42 + (0.5 * i) / (count - 1);
    const { x, y } = bezierAt(curve, t);
    out.push({ x, y: y - 24 }); // el medallón se posa justo encima del trazo
  }
  return out;
}

/** Posiciones repartidas en elipse, con un pequeño desorden natural fijo. */
function ellipseSlots(count: number, cx: number, cy: number, rx: number, ry: number) {
  if (count === 0) return [];
  if (count === 1) return [{ x: cx, y: cy }];
  const slots = [];
  for (let i = 0; i < count; i++) {
    // Espiral de puntos de Fermat: reparto uniforme y orgánico a la vez.
    const t = (i + 0.5) / count;
    const angle = i * 2.399963;
    const r = Math.sqrt(t);
    slots.push({
      x: cx + Math.cos(angle) * rx * r,
      y: cy + Math.sin(angle) * ry * r * 0.95,
    });
  }
  return slots;
}

function initials(item: LandscapeItem) {
  const source = item.name_es || item.scientific_name || "";
  const words = source.trim().split(/\s+/);
  return ((words[0]?.[0] ?? "?") + (words[1]?.[0] ?? "")).toUpperCase();
}

/**
 * Una especie en el árbol: solo su imagen, recortada y limpia.
 *
 * - Sin aro, sin borde y sin fondo: si la ilustración es PNG transparente se ve
 *   tal cual, «posada» sobre la rama.
 * - Se recorta a un círculo que llena el hueco: antes la imagen se veía cortada
 *   porque el medallón era pequeño y llevaba un aro grueso encima.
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
      {/* Sombra suave bajo la imagen: da profundidad sin dibujar un aro. */}
      <ellipse cy={size / 2 - 2} rx={size * 0.32} ry={3} fill="var(--ink-4)" opacity={0.12} />
      {item.rarity && (
        <circle
          cx={size * 0.34}
          cy={size * 0.34}
          r={3.2}
          fill={RARITY_RING[item.rarity] ?? "var(--ink-4)"}
          stroke="var(--card)"
          strokeWidth={1.2}
        />
      )}
      <image
        href={src as string}
        x={-size / 2}
        y={-size / 2}
        width={size}
        height={size}
        preserveAspectRatio="xMidYMid meet"
        clipPath="circle(48%)"
        onError={() => setFailed(true)}
      />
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
      placed.every((p) => Math.hypot(p.x - x, p.y - y) >= (p.r + r) * 0.95);

    const tryPlace = (cands: { x: number; y: number }[], r: number, item: (typeof all)[number]) => {
      for (const c of cands) {
        const inside = c.x - r > 6 && c.x + r < W - 6 && c.y - r > 6 && c.y + r < H - 8;
        if (inside && free(c.x, c.y, r)) {
          placed.push({ ...c, r, item });
          return true;
        }
      }
      return false;
    };

    // Aves: copa primero (huecos grandes), luego las ramas.
    const canopySlots = ellipseSlots(11, CANOPY.cx, CANOPY.cy, CANOPY.rx, CANOPY.ry);
    const branches = [...onBranch(LEFT_BRANCH, 4), ...onBranch(RIGHT_BRANCH, 4)];
    let birdsPlaced = 0;
    for (const item of data.birds) {
      if (birdsPlaced < 11) {
        const r = 24;
        const idx = birdsPlaced;
        if (tryPlace([canopySlots[idx]], r, item)) {
          birdsPlaced++;
          continue;
        }
      }
      if (tryPlace(branches, 20, item)) {
        birdsPlaced++;
        continue;
      }
      if (tryPlace(canopySlots, 20, item)) {
        birdsPlaced++;
      }
    }

    // Suelo: rejilla de hasta tres hileras, de izquierda a derecha.
    const grid: { x: number; y: number }[] = [];
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 8; col++) {
        grid.push({ x: 118 + ((col + 0.5) / 8) * 764, y: 452 + row * 40 });
      }
    }
    for (const item of data.ground) tryPlace(grid, 18, item);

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
        style={{ width: "100%", height: compact ? 380 : "auto", display: "block" }}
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
          d={`M 40 470 Q 500 430 960 470`}
          fill="none"
          stroke="var(--line-strong)"
          strokeWidth={3}
          strokeLinecap="round"
        />
        <ellipse cx="500" cy="474" rx="470" ry="46" fill="url(#canopyGlow)" opacity="0.5" />

        {/* tronco y ramas: trazo orgánico, sin copiar ninguna ilustración */}
        <path
          d={`M 493 470 C 489 400, 486 320, 492 ${BRANCH_Y + 6}`}
          fill="none"
          stroke="url(#trunk)"
          strokeWidth={34}
          strokeLinecap="round"
          opacity={0.35}
        />
        <path
          d={`M 496 468 C 491 400, 487 320, 492 ${BRANCH_Y + 6}`}
          fill="none"
          stroke="url(#trunk)"
          strokeWidth={20}
          strokeLinecap="round"
        />
        <path
          d={`M 494 380 C 430 356, 372 ${BRANCH_Y + 34}, 306 ${BRANCH_Y + 18}`}
          fill="none"
          stroke="url(#trunk)"
          strokeWidth={14}
          strokeLinecap="round"
        />
        <path
          d={`M 494 342 C 570 318, 636 ${BRANCH_Y + 30}, 700 ${BRANCH_Y + 14}`}
          fill="none"
          stroke="url(#trunk)"
          strokeWidth={13}
          strokeLinecap="round"
        />
        <path
          d={`M 493 300 C 470 268, 448 ${BRANCH_Y - 8}, 424 ${BRANCH_Y - 26}`}
          fill="none"
          stroke="url(#trunk)"
          strokeWidth={9}
          strokeLinecap="round"
        />
        <path
          d={`M 493 300 C 520 266, 546 ${BRANCH_Y - 10}, 574 ${BRANCH_Y - 28}`}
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
        <ellipse
          cx={CANOPY.cx}
          cy={CANOPY.cy}
          rx={CANOPY.rx + 8}
          ry={CANOPY.ry + 8}
          fill="none"
          stroke="var(--line)"
          strokeDasharray="2 10"
          opacity={0.7}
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
