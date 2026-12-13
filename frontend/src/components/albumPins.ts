/**
 * Chinchetas del mapa del Álbum.
 *
 * Cada sitio es un punto con el número de recuerdos; el sitio elegido se
 * agranda y se pinta con el verde de acento. Son divIcon de Leaflet (HTML), no
 * imágenes: no se inventa ninguna foto ni ningún icono de terceros.
 */
import L from "leaflet";

export function albumPinIcon(name: string, count: number, active: boolean) {
  const label = name.length > 22 ? `${name.slice(0, 21)}…` : name;
  return L.divIcon({
    className: "album-pin-wrap",
    html:
      `<div class="album-pin${active ? " active" : ""}">` +
      `<span class="album-pin-count">${count}</span>` +
      `<span class="album-pin-name">${escapeHtml(label)}</span>` +
      `</div>`,
    iconSize: [18, 18],
    iconAnchor: [9, 9],
  });
}

function escapeHtml(text: string) {
  return text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}
