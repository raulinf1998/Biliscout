import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { X } from "lucide-react";
import { api } from "../lib/api";
import { Spinner } from "./ui";

/**
 * «El árbol de tu colección».
 *
 * Cada especie descubierta se dibuja donde el usuario ha elegido:
 * **copa del árbol, ramas, suelo, superficie del agua o debajo del agua**.
 * Antes se decidía solo por el grupo (aves al árbol, resto al suelo); ahora
 * manda `tree_zone` de la especie y, si está sin elegir, se usa el grupo como
 * valor por defecto.
 *
 * El dibujo es SVG hecho a mano (nada de imágenes generadas): las imágenes que
 * se ven son las ilustraciones o fotos que el usuario ha subido. Si una especie
 * no tiene imagen, se dibuja una hoja con sus iniciales: nunca se simula una foto.
 *
 * Dos maquetas, medidas en píxeles CSS, porque una sola no sirve para las dos
 * pantallas: una ancha (escritorio) y otra alta y estrecha (móvil) que ocupa
 * todo el ancho del teléfono.
 */

export type Zone = "copa" | "ramas" | "suelo" | "agua" | "fondo";

export const ZONES: { value: Zone; label: string; hint: string }[] = [
  { value: "copa", label: "Copa del árbol", hint: "Las aves, en lo alto" },
  { value: "ramas", label: "Ramas", hint: "Posadas en las ramas bajas" },
  { value: "suelo", label: "Suelo", hint: "Al pie del árbol" },
  { value: "agua", label: "Superficie del agua", hint: "Sobre el estanque" },
  { value: "fondo", label: "Debajo del agua", hint: "Sumergida" },
];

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
  /** Zona elegida a mano. Si falta, se decide por grupo. */
  tree_zone?: Zone | string | null;
}

interface Landscape {
  birds: LandscapeItem[];
  ground: LandscapeItem[];
  total: number;
}

const RARITY_RING: Record<string, string> = {
  "común": "#7d9a6a",
  "poco común": "#94a55f",
  raro: "#c89b3c",
  "muy raro": "#c4713a",
  excepcional: "#b0503f",
};

type Bezier = [number, number, number, number, number, number, number, number];

export interface Layout {
  w: number;
  h: number;
  radius: { canopy: number; branch: number; ground: number; water: number; under: number };
  canopy: { cx: number; cy: number; rx: number; ry: number };
  branchY: number;
  left: Bezier;
  right: Bezier;
  branchCount: number;
  trunk: { baseX: number; baseY: number; topY: number; width: number };
  groundLine: { y: number; x0: number; x1: number; lift: number };
  pond: { cx: number; cy: number; rx: number; ry: number };
  slots: {
    copa: { x: number; y: number }[];
    ramas: { x: number; y: number }[];
    suelo: { x: number; y: number }[];
    agua: { x: number; y: number }[];
    fondo: { x: number; y: number }[];
  };
}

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

/**
 * Especies posadas en las ramas: se reparten por longitud de curva para que
 * queden a la misma distancia unas de otras (si no, se pisarían en la punta).
 */
function branchSlots(layout: Layout, t0: number, t1: number, n: number): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (const curve of [layout.left, layout.right]) {
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? (t0 + t1) / 2 : t0 + ((t1 - t0) * i) / (n - 1);
      const { x, y } = bezierAt(curve, t);
      out.push({ x, y: y - layout.radius.branch * 0.92 });
    }
  }
  return out;
}

// -------------------------------------------------------------- maqueta ancha
export const WIDE: Layout = (() => {
  const BRANCH_Y = 300;
  const left: Bezier = [494, 390, 420, 362, 346, 330, 252, 302];
  const right: Bezier = [494, 352, 580, 320, 660, 298, 758, 276];
  const pond = { cx: 500, cy: 595, rx: 320, ry: 110 };
  const ground: { x: number; y: number }[] = [];
  for (let i = 0; i < 6; i++) ground.push({ x: 150 + ((i + 0.5) / 6) * 700, y: 448 });
  const layout: Layout = {
    w: 1000,
    h: 742,
    radius: { canopy: 46, branch: 40, ground: 34, water: 40, under: 32 },
    canopy: { cx: 500, cy: 195, rx: 250, ry: 145 },
    branchY: BRANCH_Y,
    left,
    right,
    branchCount: 3,
    trunk: { baseX: 496, baseY: 466, topY: BRANCH_Y + 6, width: 22 },
    groundLine: { y: 468, x0: 30, x1: 970, lift: 26 },
    pond,
    slots: { copa: [], ramas: [], suelo: ground, agua: [], fondo: [] },
  };
  layout.slots.ramas = branchSlots(layout, 0.32, 0.9, layout.branchCount);
  layout.slots.copa = [
    { x: 500, y: 105 },
    { x: 388, y: 188 },
    { x: 612, y: 188 },
    { x: 500, y: 270 },
  ];
  // Superficie del agua: una fila sobre la lámina, en la mitad alta del estanque.
  layout.slots.agua = Array.from({ length: 8 }, (_, i) => ({
    x: pond.cx - pond.rx * 0.8 + (i / 7) * pond.rx * 1.6,
    y: pond.cy - pond.ry * 0.5,
  }));
  // Debajo del agua: dos filas dentro del estanque, la de abajo más corta.
  layout.slots.fondo = [
    ...Array.from({ length: 6 }, (_, i) => ({
      x: pond.cx - pond.rx * 0.66 + ((i + 0.5) / 6) * pond.rx * 1.32,
      y: pond.cy + pond.ry * 0.22,
    })),
    ...Array.from({ length: 5 }, (_, i) => ({
      x: pond.cx - pond.rx * 0.5 + ((i + 0.5) / 5) * pond.rx * 1.0,
      y: pond.cy + pond.ry * 0.72,
    })),
  ];
  return layout;
})();

// --------------------------------------------------------------- maqueta alta
// Móvil: lienzo estrecho para que, al estirarlo, las imágenes sean grandes.
export const TALL: Layout = (() => {
  const BRANCH_Y = 400;
  const left: Bezier = [218, 450, 186, 420, 150, 394, 86, 368];
  const right: Bezier = [218, 414, 254, 384, 290, 360, 354, 336];
  const pond = { cx: 220, cy: 700, rx: 215, ry: 115 };
  const layout: Layout = {
    w: 440,
    h: 848,
    radius: { canopy: 58, branch: 42, ground: 40, water: 40, under: 32 },
    canopy: { cx: 220, cy: 192, rx: 176, ry: 120 },
    branchY: BRANCH_Y,
    left,
    right,
    branchCount: 2,
    trunk: { baseX: 220, baseY: 505, topY: BRANCH_Y + 6, width: 20 },
    groundLine: { y: 508, x0: 14, x1: 426, lift: 18 },
    pond,
    slots: { copa: [], ramas: [], suelo: [], agua: [], fondo: [] },
  };
  layout.slots.ramas = branchSlots(layout, 0.42, 0.9, layout.branchCount);
  layout.slots.copa = [
    { x: 220, y: 118 },
    { x: 141, y: 186 },
    { x: 299, y: 186 },
    { x: 220, y: 254 },
  ];
  layout.slots.suelo = [
    { x: 62, y: 500 },
    { x: 133, y: 500 },
    { x: 204, y: 500 },
    { x: 275, y: 500 },
    { x: 346, y: 500 },
    { x: 385, y: 560 },
  ];
  layout.slots.agua = Array.from({ length: 5 }, (_, i) => ({
    x: pond.cx - pond.rx * 0.8 + (i / 4) * pond.rx * 1.6,
    y: pond.cy - pond.ry * 0.5,
  }));
  layout.slots.fondo = [
    ...Array.from({ length: 4 }, (_, i) => ({
      x: pond.cx - pond.rx * 0.66 + ((i + 0.5) / 4) * pond.rx * 1.32,
      y: pond.cy + pond.ry * 0.22,
    })),
    ...Array.from({ length: 3 }, (_, i) => ({
      x: pond.cx - pond.rx * 0.5 + ((i + 0.5) / 3) * pond.rx * 1.0,
      y: pond.cy + pond.ry * 0.72,
    })),
  ];
  return layout;
})();

function initials(item: LandscapeItem) {
  const source = item.name_es || item.scientific_name || "";
  const words = source.trim().split(/\s+/);
  return ((words[0]?.[0] ?? "?") + (words[1]?.[0] ?? "")).toUpperCase();
}

function fullName(item: LandscapeItem) {
  return item.name_es || item.scientific_name;
}

/** Zona de una especie: la elegida a mano o, si no hay, la del grupo. */
export function zoneOf(item: LandscapeItem): Zone {
  const chosen = item.tree_zone as Zone | null | undefined;
  if (chosen && ZONES.some((z) => z.value === chosen)) return chosen;
  return item.group_slug === "aves" ? "copa" : "suelo";
}

/**
 * Una especie en el árbol: solo su imagen, limpia.
 *
 * - Sin aro, sin borde, sin fondo y SIN recorte circular: la ilustración se ve
 *   entera (y su transparencia se respeta).
 * - Si no hay imagen, se cae a las iniciales (nunca una imagen inventada).
 */
function Silhouette({ item, size, submerged }: { item: LandscapeItem; size: number; submerged?: boolean }) {
  const [failed, setFailed] = useState(false);
  const src = item.image_url || item.thumb_url;
  const showImage = src && !failed;

  if (!showImage) {
    return (
      <g opacity={submerged ? 0.85 : 1}>
        <circle r={size / 2} fill={submerged ? "rgba(40,90,110,.35)" : "var(--surface-2)"} opacity={0.85} />
        <text
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={size * 0.34}
          fontWeight={600}
          fill={submerged ? "#dff1f6" : "var(--ink-3)"}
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
      {!submerged && (
        <ellipse cy={size * 0.44} rx={size * 0.3} ry={size * 0.05} fill="var(--ink-4)" opacity={0.12} />
      )}
      <image
        href={src as string}
        x={-size / 2}
        y={-size / 2}
        width={size}
        height={size}
        preserveAspectRatio="xMidYMid meet"
        onError={() => setFailed(true)}
        style={submerged ? { filter: "saturate(.9) brightness(1.05)" } : undefined}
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

type Spot = { x: number; y: number; r: number; item: LandscapeItem; zone: Zone };

/**
 * Coloca las especies en su zona, sin solaparlas y sin salir del lienzo.
 *
 * Si una zona se llena, se prueba la zona vecina más parecida (copa → ramas,
 * agua → fondo...) antes que dejarla fuera: así nunca desaparece una especie
 * porque su zona esté completa. Lo que no cabe se cuenta en el pie.
 */
export function placeAll(layout: Layout, items: LandscapeItem[]) {
  const placed: Spot[] = [];
  const free = (x: number, y: number, r: number) =>
    placed.every((p) => Math.hypot(p.x - x, p.y - y) >= p.r + r + 1);

  const RADIUS: Record<Zone, keyof Layout["radius"]> = {
    copa: "canopy",
    ramas: "branch",
    suelo: "ground",
    agua: "water",
    fondo: "under",
  };
  const tryZone = (zone: Zone, item: LandscapeItem): boolean => {
    const radius = layout.radius[RADIUS[zone]];
    for (const c of layout.slots[zone]) {
      const rr = radius * 0.88;
      const inside = c.x - rr > 4 && c.x + rr < layout.w - 4 && c.y - rr > 4 && c.y + rr < layout.h - 6;
      if (inside && free(c.x, c.y, rr)) {
        placed.push({ x: c.x, y: c.y, r: rr, item, zone });
        return true;
      }
    }
    return false;
  };

  const fallback: Record<Zone, Zone[]> = {
    copa: ["ramas", "suelo", "agua", "fondo"],
    ramas: ["copa", "suelo", "agua", "fondo"],
    suelo: ["ramas", "copa", "agua", "fondo"],
    agua: ["fondo", "suelo", "ramas", "copa"],
    fondo: ["agua", "suelo", "ramas", "copa"],
  };

  let hidden = 0;
  for (const item of items) {
    const zone = zoneOf(item);
    const ok = [zone, ...fallback[zone]].some((z) => tryZone(z, item));
    if (!ok) hidden += 1;
  }
  return { placed, hidden };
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

  // Se mide el hueco real: por debajo de 620 px (móvil) se usa la maqueta alta.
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

  const placed = useMemo(() => {
    if (!data) return { placed: [] as Spot[], hidden: 0 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    return placeAll(layout, [...data.birds, ...data.ground]);
  }, [data, narrow]);

  if (error) return null;
  if (!data) return <Spinner label="Dibujando tu colección…" />;

  if (data.total === 0) {
    return (
      <div className="empty" style={{ padding: "46px 24px" }}>
        <div className="empty-icon">🌳</div>
        <h3 style={{ fontSize: 18 }}>Tu árbol aún está vacío</h3>
        <p style={{ maxWidth: 340, fontSize: 13 }}>
          Cada especie que descubras se colocará donde tú elijas: la copa, las ramas, el suelo o el
          agua. Empieza registrando tu primer avistamiento.
        </p>
        <Link to="/anadir" className="btn btn-primary" style={{ marginTop: 14 }}>
          Registrar descubrimiento
        </Link>
      </div>
    );
  }

  const open = (item: LandscapeItem) => {
    // En el móvil se pregunta primero (un roce no debe cambiar de pantalla).
    if (narrow) setPicked(item);
    else navigate(`/pokedex/${item.id}`);
  };

  const { w, h } = layout;
  const trunk = layout.trunk;
  const gl = layout.groundLine;
  const pond = layout.pond;
  const counts: Record<Zone, number> = { copa: 0, ramas: 0, suelo: 0, agua: 0, fondo: 0 };
  for (const p of placed.placed) counts[p.zone] += 1;

  return (
    <div ref={holderRef} className="tree-wrap">
      <div ref={probeRef} className="tree-probe" aria-hidden="true" />
      <svg
        viewBox={`0 0 ${w} ${h}`}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={`Árbol con ${counts.copa + counts.ramas} especies en el árbol, ${counts.suelo} en el suelo y ${counts.agua + counts.fondo} en el agua. Toca una especie para abrir su ficha.`}
        style={{ width: "100%", display: "block", height: compact ? "auto" : undefined, maxHeight: compact ? 420 : undefined }}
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
          <linearGradient id="water" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#6ea9c4" stopOpacity="0.5" />
            <stop offset="55%" stopColor="#3d7f9e" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#245c77" stopOpacity="0.55" />
          </linearGradient>
        </defs>

        {/* suelo */}
        <path
          d={`M ${gl.x0} ${gl.y} Q ${w / 2} ${gl.y - gl.lift} ${gl.x1} ${gl.y}`}
          fill="none"
          stroke="var(--line-strong)"
          strokeWidth={3}
          strokeLinecap="round"
        />

        {/* estanque: superficie + fondo */}
        <ellipse cx={pond.cx} cy={pond.cy} rx={pond.rx} ry={pond.ry} fill="url(#water)" />
        <ellipse
          cx={pond.cx}
          cy={pond.cy - pond.ry * 0.28}
          rx={pond.rx * 0.99}
          ry={pond.ry * 0.68}
          fill="#8fc6da"
          opacity={0.35}
        />
        <path
          d={`M ${pond.cx - pond.rx * 0.94} ${pond.cy - pond.ry * 0.3} Q ${pond.cx} ${
            pond.cy - pond.ry * 0.62
          } ${pond.cx + pond.rx * 0.94} ${pond.cy - pond.ry * 0.3}`}
          fill="none"
          stroke="#ffffff"
          strokeOpacity={0.5}
          strokeWidth={2.5}
          strokeLinecap="round"
        />

        {/* tronco y ramas */}
        <path
          d={`M ${trunk.baseX - 3} ${trunk.baseY} C ${trunk.baseX - 7} ${trunk.baseY - 60}, ${
            trunk.baseX - 10
          } ${trunk.baseY - 140}, ${trunk.baseX - 4} ${trunk.topY}`}
          fill="none"
          stroke="url(#trunk)"
          strokeWidth={trunk.width * 1.7}
          strokeLinecap="round"
          opacity={0.35}
        />
        <path
          d={`M ${trunk.baseX} ${trunk.baseY - 2} C ${trunk.baseX - 5} ${trunk.baseY - 60}, ${
            trunk.baseX - 9
          } ${trunk.baseY - 140}, ${trunk.baseX - 4} ${trunk.topY}`}
          fill="none"
          stroke="url(#trunk)"
          strokeWidth={trunk.width}
          strokeLinecap="round"
        />
        <path d={branchPath(layout.left)} fill="none" stroke="url(#trunk)" strokeWidth={trunk.width * 0.68} strokeLinecap="round" />
        <path d={branchPath(layout.right)} fill="none" stroke="url(#trunk)" strokeWidth={trunk.width * 0.64} strokeLinecap="round" />

        {/* copa */}
        <ellipse
          cx={layout.canopy.cx}
          cy={layout.canopy.cy}
          rx={layout.canopy.rx + 20}
          ry={layout.canopy.ry + 18}
          fill="url(#canopyGlow)"
        />

        {/* especies: cada una es un enlace a su ficha (también con el dedo) */}
        {placed.placed.map((p) => (
          <g
            key={p.item.id}
            transform={`translate(${p.x} ${p.y})`}
            className="tree-node"
            role="link"
            tabIndex={0}
            aria-label={`${ZONES.find((z) => z.value === p.zone)?.label}: abrir la ficha de ${fullName(p.item)}`}
            onClick={() => open(p.item)}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                setPicked(p.item);
              }
            }}
          >
            <circle r={p.r * 1.1} fill="transparent" pointerEvents="all" />
            <Silhouette item={p.item} size={p.r * 2} submerged={p.zone === "fondo"} />
          </g>
        ))}
      </svg>

      <div className="row-between gap-10" style={{ marginTop: 12, flexWrap: "wrap" }}>
        <div className="tiny" style={{ opacity: 0.85 }}>
          <strong>{data.birds.length}</strong> aves · <strong>{data.ground.length}</strong> otros
          animales
          {placed.hidden > 0 && <> · y {placed.hidden} más que no caben en el dibujo</>}
        </div>
        <div className="row gap-10" style={{ flexWrap: "wrap" }}>
          <Legend label="punto = rareza" />
        </div>
      </div>

      {/* Ficha rápida: se abre al tocar una especie en el móvil. */}
      {picked && (
        <div className="tree-sheet-backdrop" onClick={() => setPicked(null)} role="presentation">
          <div
            className="tree-sheet"
            role="dialog"
            aria-modal="true"
            aria-label={fullName(picked)}
            onClick={(e) => e.stopPropagation()}
          >
            <button className="btn btn-icon tree-sheet-close" onClick={() => setPicked(null)} aria-label="Cerrar">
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
                {" · "}
                {ZONES.find((z) => z.value === zoneOf(picked))?.label}
              </div>
            )}
            <div className="row gap-8" style={{ marginTop: 12, flexWrap: "wrap", justifyContent: "center" }}>
              <button className="btn btn-ghost" onClick={() => setPicked(null)}>
                Volver al árbol
              </button>
              <Link to={`/pokedex/${picked.id}`} className="btn btn-primary" onClick={() => setPicked(null)}>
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
