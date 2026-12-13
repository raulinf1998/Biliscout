/**
 * Utilidades puras del Álbum (sin React ni Leaflet, para poder probarlas).
 */
import type { AlbumItem } from "./types";

const MONTHS = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];

/**
 * «12 de marzo de 2026» a partir de `YYYY-MM-DD`.
 *
 * Se parte la cadena a mano en vez de usar `new Date(iso)`: con una fecha sin
 * hora, JS la interpreta como UTC y en España el día se va al anterior.
 */
export function longDate(iso: string) {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return `${d} de ${MONTHS[(m || 1) - 1]} de ${y}`;
}

/** Iniciales de la especie, para cuando el recuerdo no tiene imagen. */
export function initials(name: string) {
  const w = name.trim().split(/\s+/);
  return ((w[0]?.[0] ?? "?") + (w[1]?.[0] ?? "")).toUpperCase();
}

/**
 * Imagen que representa el recuerdo: la foto si la hay, si no la ilustración.
 * `isPhoto` decide si se puede recortar (`cover`) o no (`contain`).
 */
export function itemImage(item: AlbumItem): { src: string | null; isPhoto: boolean } {
  if (item.photo_thumb_url || item.photo_url) {
    return { src: item.photo_thumb_url || item.photo_url, isPhoto: true };
  }
  if (item.illustration_thumb_url || item.illustration_url) {
    return { src: item.illustration_thumb_url || item.illustration_url, isPhoto: false };
  }
  return { src: null, isPhoto: false };
}

/** Agrupa por mes (y año) conservando el orden de entrada. */
export function groupByMonth(items: AlbumItem[]) {
  const out: { key: string; label: string; items: AlbumItem[] }[] = [];
  for (const item of items) {
    const iso = item.discovered_on.slice(0, 10);
    const key = iso.slice(0, 7);
    const label = `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
    const last = out[out.length - 1];
    if (last && last.key === key) last.items.push(item);
    else out.push({ key, label, items: [item] });
  }
  return out;
}

/** Sitios (localidad + región) con sus recuerdos, para las chinchetas del mapa. */
export function groupBySpot(items: AlbumItem[]) {
  const map = new Map<string, { key: string; name: string; items: AlbumItem[]; lat: number; lon: number }>();
  for (const item of items) {
    const loc = item.location;
    if (loc?.latitude == null || loc?.longitude == null) continue;
    const name = loc.locality || loc.name || loc.region || loc.country || "Sin nombre";
    const key = `${name}|${loc.region ?? ""}|${loc.country ?? ""}`;
    const found = map.get(key);
    if (found) found.items.push(item);
    else map.set(key, { key, name, items: [item], lat: loc.latitude, lon: loc.longitude });
  }
  return [...map.values()];
}
