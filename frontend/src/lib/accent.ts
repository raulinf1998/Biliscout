/**
 * Color de apoyo de una especie (el «plinto» de la Pokédex Vitrina).
 *
 * Se saca del **nombre científico**, no de la imagen: leer los píxeles de una
 * ilustración obligaría a dibujarla en un canvas y, con imágenes de otro
 * origen, el canvas queda «tainted» y no se puede leer. Así que se usa un tono
 * estable, dentro de la paleta naturalista de Biliscout, derivado del nombre.
 *
 * No es un dato inventado: es decoración (como el color de un lomo de libro) y
 * el nombre científico siempre está escrito debajo.
 */

/** Tonos de la paleta naturalista: salvia, oliva, ocre, arcilla y vino. */
const HUES = [96, 112, 128, 38, 24, 12, 340, 268];
const SATS = [22, 26, 30, 34];
const LIGHTS = [62, 68, 74];

function hash(text: string, seed = 2166136261): number {
  let h = seed;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
    // Mezcla final por ronda: sin esto los nombres cortos acaban en el mismo
    // índice (el FNV tal cual deja `a % 8` casi constante).
    h ^= h >>> 13;
    h = Math.imul(h, 0x5bd1e995);
    h ^= h >>> 15;
  }
  return Math.abs(h);
}

/** Devuelve un `hsl()` pastel y estable para la misma especie. */
export function speciesAccent(species: { scientific_name?: string | null; name_es?: string | null }, _img?: string | null): string {
  const key = (species.scientific_name || species.name_es || "biliscout").toLowerCase().trim();
  // Dos semillas distintas: si se usa el mismo hash para tono y saturación,
  // muchas especies caen en el mismo color.
  const a = hash(key);
  const b = hash(key, 0x9e3779b1);
  const hue = HUES[a % HUES.length];
  const sat = SATS[b % SATS.length];
  const light = LIGHTS[(a >> 7) % LIGHTS.length];
  return `hsl(${hue} ${sat}% ${light}%)`;
}
