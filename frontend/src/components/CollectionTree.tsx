import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { X } from "lucide-react";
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
 *
 * Dos maquetas, porque una sola no sirve para las dos pantallas:
 *  - **ancha** (escritorio/tableta): copa + ramas laterales + suelo, 1000×620.
 *  - **alta** (móvil): un árbol vertical que ocupa TODO el ancho de la pantalla,
 *    con imágenes más grandes. Antes el móvil reutilizaba el dibujo ancho y,
 *    al ser estrecho, cada ave quedaba de 30 px.
 *
 * Cada especie es un enlace a su ficha (`/pokedex/:id`): se toca y se abre.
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
// Reparto de las aves entre copa y ramas bajas (maqueta ancha).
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
type Spot = { x: number; y: number; r: number; item: LandscapeItem };
export type Layout = {
  w: number;
  h: number;
  radius: { canopy: number; branch: number; ground: number };
  canopy: { cx: number; cy: number; rx: number; ry: number };
  branchY: number;
  left: Bezier;
  right: Bezier;
  trunk: { baseX: number; baseY: number; topY: number; width: number };
  groundLine: { y: number; x0: number; x1: number; lift: number };
  canopySlots: { x: number; y: number }[];
  branchCount: number;
  groundSlots: { x: number; y: number }[];
};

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

// -------------------------------------------------------------- maqueta ancha
export const WIDE: Layout = {
  w: W,
  h: H,
  radius: { canopy: 46, branch: 42, ground: 36 },
  canopy: CANOPY,
  branchY: BRANCH_Y,
  left: LEFT_BRANCH,
  right: RIGHT_BRANCH,
  trunk: { baseX: 496, baseY: 526, topY: BRANCH_Y + 6, width: 22 },
  groundLine: { y: 532, x0: 40, x1: 960, lift: 38 },
  canopySlots: [
    { x: 500, y: 150 },
    { x: 372, y: 178 },
    { x: 628, y: 178 },
    { x: 448, y: 262 },
    { x: 552, y: 262 },
    { x: 320, y: 268 },
    { x: 680, y: 268 },
    { x: 500, y: 96 },
    { x: 500, y: 330 },
  ],
  branchCount: 4,
  groundSlots: (() => {
    const out: { x: number; y: number }[] = [];
    for (let row = 0; row < 3; row++) {
      const cols = row === 0 ? 7 : 6;
      for (let col = 0; col < cols; col++) {
        out.push({ x: 130 + ((col + 0.5) / cols) * 740, y: 496 + row * 42 });
      }
    }
    return out;
  })(),
};

// --------------------------------------------------------------- maqueta alta
// Pensada para el móvil: lienzo ESTRECHO (440 px de ancho) para que, al
// estirarlo al ancho de la pantalla, casi no queden bandas vacías y cada ave
// ocupe ~1/4 del ancho. Antes el móvil reutilizaba el lienzo ancho (1000×620):
// cabía todo, pero las imágenes quedaban minúsculas en el centro.
const TALL_H = 810;
export const TALL: Layout = {
  w: 440,
  h: TALL_H,
  radius: { canopy: 64, branch: 56, ground: 44 },
  canopy: { cx: 220, cy: 205, rx: 170, ry: 120 },
  branchY: 405,
  left: [218, 485, 186, 457, 150, 431, 78, 405],
  right: [218, 457, 254, 431, 290, 405, 362, 381],
  trunk: { baseX: 220, baseY: 672, topY: 411, width: 20 },
  groundLine: { y: 676, x0: 14, x1: 426, lift: 20 },
  // 4 huecos en la copa + 6 en las ramas = 10 aves a tamaño grande.
  canopySlots: [
    { x: 220, y: 95 },
    { x: 139, y: 205 },
    { x: 301, y: 205 },
    { x: 220, y: 315 },
  ],
  branchCount: 3,
  // Suelo: 4 + 5, de borde a borde del lienzo.
  groundSlots: (() => {
    const out: { x: number; y: number }[] = [];
    for (let row = 0; row < 2; row++) {
      const cols = row === 0 ? 4 : 5;
      for (let col = 0; col < cols; col++) {
        out.push({ x: (440 / (cols + 1)) * (col + 1), y: 680 + row * 80 });
      }
    }
    return out;
  })(),
};

/** Aves posadas sobre una rama, del tronco hacia la punta. */
function branchSlots(layout: Layout): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (const curve of [layout.left, layout.right]) {
    const n = layout.branchCount;
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 0.72 : 0.42 + (0.5 * i) / (n - 1);
      const { x, y } = bezierAt(curve, t);
      out.push({ x, y: y - layout.radius.branch * 0.92 });
    }
  }
  return out;
}

function initials(item: LandscapeItem) {
  const source = item.name_es || item.scientific_name || "";
  const words = source.trim().split(/\s+/);
  return ((words[0]?.[0] ?? "?") + (words[1]?.[0] ?? "")).toUpperCase();
}

function fullName(item: LandscapeItem) {
  return item.name_es || item.scientific_name;
}

/**
 * Una especie en el árbol: solo su imagen, limpia.
 *
 * - Sin aro, sin borde, sin fondo y SIN recorte circular: la ilustración se ve
 *   entera (y su transparencia se respeta), «posada» sobre la rama.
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
        <title>{fullName(item)}</title>
      </g>
    );
  }

  return (
    <g>
      <title>{`${fullName(item)}${item.rarity ? ` · ${item.rarity}` : ""}`}</title>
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
          r={size * 0.075}
          fill={RARITY_RING[item.rarity] ?? "var(--ink-4)"}
          stroke="var(--card)"
          strokeWidth={size * 0.028}
        />
      )}
    </g>
  );
}

/**
 * Coloca todas las especies sin solaparlas y sin salirse del lienzo.
 *
 * Se coloca en orden de descubrimiento; si un hueco queda demasiado cerca de
 * otro, se salta (mejor dejar un hueco que montar una imagen encima de otra).
 */
export function placeAll(layout: Layout, birds: LandscapeItem[], ground: LandscapeItem[]) {
  const placed: Spot[] = [];
  const free = (x: number, y: number, r: number) =>
    placed.every((p) => Math.hypot(p.x - x, p.y - y) >= p.r + r + 1);

  const tryPlace = (cands: { x: number; y: number }[], r: number, item: LandscapeItem) => {
    for (const c of cands) {
      // Se compara con el radio VISIBLE (la imagen ocupa un poco menos que el
      // hueco), así caben más y no se pisan.
      const rr = r * 0.88;
      const inside =
        c.x - rr > 6 && c.x + rr < layout.w - 6 && c.y - rr > 6 && c.y + rr < layout.h - 8;
      if (inside && free(c.x, c.y, rr)) {
        placed.push({ ...c, r: rr, item });
        return true;
      }
    }
    return false;
  };

  // Aves: copa primero (huecos grandes), luego las ramas.
  const canopy = layout.canopySlots;
  const branches = branchSlots(layout);
  let birdsPlaced = 0;
  for (const item of birds) {
    if (
      birdsPlaced < canopy.length &&
      tryPlace([canopy[birdsPlaced]], layout.radius.canopy, item)
    ) {
      birdsPlaced++;
      continue;
    }
    if (tryPlace(branches, layout.radius.branch, item)) {
      birdsPlaced++;
      continue;
    }
    if (tryPlace(canopy, layout.radius.canopy, item)) birdsPlaced++;
  }

  for (const item of ground) tryPlace(layout.groundSlots, layout.radius.ground, item);

  const onTree = placed.filter((p) => birds.includes(p.item));
  const onGround = placed.filter((p) => !birds.includes(p.item));
  return { birds: onTree, ground: onGround, hidden: birds.length + ground.length - placed.length };
}

export function CollectionTree({ compact = false }: { compact?: boolean }) {
  const [data, setData] = useState<Landscape | null>(null);
  const [error, setError] = useState(false);
  const [picked, setPicked] = useState<LandscapeItem | null>(null);
  const navigate = useNavigate();
  const holderRef = useRef<HTMLDivElement>(null);
  const probeRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    api
      .get<Landscape>("/api/collection/landscape?limit=120")
      .then(setData)
      .catch(() => setError(true));
  }, []);

  // Se mide el ancho REAL disponible: por debajo de 620 px (móvil) se usa la
  // maqueta alta, que aprovecha todo el ancho de la pantalla.
  useEffect(() => {
    const el = probeRef.current ?? holderRef.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const narrow = width > 0 && width < 620;
  const layout = narrow ? TALL : WIDE;

  const spots = useMemo(
    () => (data ? placeAll(layout, data.birds, data.ground) : { birds: [], ground: [], hidden: 0 }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, narrow],
  );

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

  const open = (item: LandscapeItem) => {
    // En el móvil se pregunta primero (la tarjeta es grande y un roce no debe
    // cambiar de pantalla); en el escritorio, clic = ficha.
    if (narrow) setPicked(item);
    else navigate(`/pokedex/${item.id}`);
  };

  const { w, h } = layout;
  const trunk = layout.trunk;
  const gl = layout.groundLine;

  return (
    <div ref={holderRef} className="tree-wrap">
      {/* Se mide este hueco vacío (no el contenedor del SVG): así el ancho no
          depende del propio dibujo y no hay bucles de medida. */}
      <div ref={probeRef} className="tree-probe" aria-hidden="true" />
      <svg
        viewBox={`0 0 ${w} ${h}`}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={`Árbol con ${data.birds.length} aves y ${data.ground.length} animales en el suelo. Toca una especie para abrir su ficha.`}
        style={{
          width: "100%",
          display: "block",
          height: compact ? "auto" : undefined,
          maxHeight: compact ? 420 : undefined,
        }}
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
          d={`M ${gl.x0} ${gl.y} Q ${w / 2} ${gl.y - gl.lift} ${gl.x1} ${gl.y}`}
          fill="none"
          stroke="var(--line-strong)"
          strokeWidth={3}
          strokeLinecap="round"
        />
        <ellipse
          cx={w / 2}
          cy={gl.y + 4}
          rx={w * 0.47}
          ry={46}
          fill="url(#canopyGlow)"
          opacity="0.5"
        />

        {/* tronco y ramas: trazo orgánico, sin copiar ninguna ilustración */}
        <path
          d={`M ${trunk.baseX - 3} ${trunk.baseY} C ${trunk.baseX - 7} ${trunk.baseY - 74}, ${
            trunk.baseX - 10
          } ${trunk.baseY - 166}, ${trunk.baseX - 4} ${trunk.topY}`}
          fill="none"
          stroke="url(#trunk)"
          strokeWidth={trunk.width * 1.7}
          strokeLinecap="round"
          opacity={0.35}
        />
        <path
          d={`M ${trunk.baseX} ${trunk.baseY - 2} C ${trunk.baseX - 5} ${trunk.baseY - 74}, ${
            trunk.baseX - 9
          } ${trunk.baseY - 166}, ${trunk.baseX - 4} ${trunk.topY}`}
          fill="none"
          stroke="url(#trunk)"
          strokeWidth={trunk.width}
          strokeLinecap="round"
        />

        {/* las dos ramas laterales usan las MISMAS curvas que colocan las aves */}
        <path
          d={branchPath(layout.left)}
          fill="none"
          stroke="url(#trunk)"
          strokeWidth={trunk.width * 0.68}
          strokeLinecap="round"
        />
        <path
          d={branchPath(layout.right)}
          fill="none"
          stroke="url(#trunk)"
          strokeWidth={trunk.width * 0.64}
          strokeLinecap="round"
        />

        {/* copa */}
        <ellipse
          cx={layout.canopy.cx}
          cy={layout.canopy.cy}
          rx={layout.canopy.rx + 20}
          ry={layout.canopy.ry + 18}
          fill="url(#canopyGlow)"
        />

        {/* especies: cada una es un enlace a su ficha (también con el dedo) */}
        {[...spots.birds, ...spots.ground].map((p) => (
          <g
            key={p.item.id}
            transform={`translate(${p.x} ${p.y})`}
            className="tree-node"
            role="link"
            tabIndex={0}
            aria-label={`Abrir la ficha de ${fullName(p.item)}`}
            onClick={() => open(p.item)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setPicked(p.item);
              }
            }}
          >
            {/* Área táctil algo mayor que la imagen: con el dedo se acierta. */}
            <circle r={p.r * 1.1} fill="transparent" pointerEvents="all" />
            <Silhouette item={p.item} size={p.r * 2} />
          </g>
        ))}
      </svg>

      <div className="row-between gap-10" style={{ marginTop: 12, flexWrap: "wrap" }}>
        <div className="tiny" style={{ opacity: 0.85 }}>
          <strong>{data.birds.length}</strong> aves en el árbol ·{" "}
          <strong>{data.ground.length}</strong> animales en el suelo
          {spots.hidden > 0 && <> · y {spots.hidden} más que no caben en el dibujo</>}
        </div>
        <div className="row gap-10" style={{ flexWrap: "wrap" }}>
          <Legend label="punto = rareza" />
        </div>
      </div>

      {/* Ficha rápida: se abre al tocar una especie en el móvil. */}
      {picked && (
        <div
          className="tree-sheet-backdrop"
          onClick={() => setPicked(null)}
          role="presentation"
        >
          <div
            className="tree-sheet"
            role="dialog"
            aria-modal="true"
            aria-label={fullName(picked)}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              className="btn btn-icon tree-sheet-close"
              onClick={() => setPicked(null)}
              aria-label="Cerrar"
            >
              <X size={18} />
            </button>
            <div className="tree-sheet-figure">
              {picked.image_url || picked.thumb_url ? (
                <img src={picked.image_url || picked.thumb_url || ""} alt={fullName(picked)} />
              ) : (
                <div className="tree-sheet-initials">{initials(picked)}</div>
              )}
            </div>
            <div className="tree-sheet-name">{fullName(picked)}</div>
            <div className="tiny" style={{ fontStyle: "italic", opacity: 0.8 }}>
              {picked.scientific_name}
            </div>
            {picked.group_name && (
              <div className="tiny" style={{ opacity: 0.75 }}>
                {picked.group_name}
                {picked.rarity ? ` · ${picked.rarity}` : ""}
              </div>
            )}
            <div className="row gap-8" style={{ marginTop: 12, flexWrap: "wrap", justifyContent: "center" }}>
              <button className="btn btn-ghost" onClick={() => setPicked(null)}>
                Volver al árbol
              </button>
              <Link
                to={`/pokedex/${picked.id}`}
                className="btn btn-primary"
                onClick={() => setPicked(null)}
              >
                Abrir ficha
              </Link>
            </div>
          </div>
        </div>
      )}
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
