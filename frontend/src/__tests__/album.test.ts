/**
 * El Álbum tiene dos vistas y un botón para cambiar de una a otra:
 *  · C · Mapa de recuerdos (chinchetas por sitio + tira de fotos)
 *  · D · Hoja de contactos (todo el año, agrupado por mes)
 *
 * Y en ninguna de las dos se recorta una ilustración.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { groupByMonth, groupBySpot, itemImage, longDate } from "../lib/album";
import type { AlbumItem } from "../lib/types";

const src = readFileSync(join(__dirname, "..", "pages", "Album.tsx"), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);

const item = (over: Partial<AlbumItem>): AlbumItem => ({
  id: 1,
  uuid: "u",
  species_id: 1,
  name_es: "Ruiseñor común",
  scientific_name: "Luscinia megarhynchos",
  group_id: 1,
  rarity: null,
  conservation_status: null,
  discovered_on: "2026-03-12",
  discovered_time: null,
  count_observed: null,
  notes: null,
  location: null,
  illustration_url: null,
  illustration_thumb_url: null,
  photo_url: null,
  photo_thumb_url: null,
  ...over,
});

describe("Álbum · dos vistas con conmutador", () => {
  it("tiene el botón para cambiar de vista", () => {
    expect(src).toContain("view-switch");
    expect(src).toContain('aria-pressed');
    expect(src).toMatch(/setView\("mapa"\)/);
    expect(src).toMatch(/setView\("hoja"\)/);
  });

  it("recuerda la vista elegida entre visitas", () => {
    expect(src).toContain("album.view");
    expect(src).toContain("localStorage.setItem(\"album.view\", view)");
  });

  it("la vista de mapa pone una chincheta por sitio y enseña su tira", () => {
    expect(src).toContain("albumPinIcon");
    expect(src).toContain("album-strip");
    // Los recuerdos sin coordenadas se avisan en vez de desaparecer sin más.
    expect(src).toContain("sin coordenadas");
  });

  it("la hoja de contactos agrupa por mes", () => {
    const grupos = groupByMonth([
      item({ id: 1, discovered_on: "2026-03-12" }),
      item({ id: 2, discovered_on: "2026-03-02" }),
      item({ id: 3, discovered_on: "2026-02-24" }),
    ]);
    expect(grupos.map((g) => g.label)).toEqual(["marzo 2026", "febrero 2026"]);
    expect(grupos[0].items).toHaveLength(2);
  });

  it("solo las fotos se recortan; la ilustración va entera", () => {
    expect(itemImage(item({ photo_url: "/media/a.jpg" })).isPhoto).toBe(true);
    const illus = itemImage(item({ illustration_url: "/media/b.png" }));
    expect(illus.isPhoto).toBe(false);
    expect(illus.src).toBe("/media/b.png");
    expect(itemImage(item({})).src).toBeNull();
    // Y la tarjeta aplica contain cuando no es foto.
    expect(src).toMatch(/isPhoto\s*\?\s*"cover"\s*:\s*"contain"/);
  });

  it("las chinchetas del mapa agrupan por sitio y descartan lo que no tiene coordenadas", () => {
    const spots = groupBySpot([
      item({
        id: 1,
        location: { latitude: 43.3, longitude: -5.8, locality: "Senda del Oso", region: "Asturias", country: "España" } as never,
      }),
      item({
        id: 2,
        location: { latitude: 43.31, longitude: -5.81, locality: "Senda del Oso", region: "Asturias", country: "España" } as never,
      }),
      item({
        id: 3,
        location: { latitude: 43.5, longitude: -6.1, locality: "Somiedo", region: "Asturias", country: "España" } as never,
      }),
      item({ id: 4, location: null }),
    ]);
    expect(spots).toHaveLength(2);
    expect(spots.find((s) => s.name === "Senda del Oso")?.items).toHaveLength(2);
  });

  it("la fecha se escribe en español y sin desfase de zona horaria", () => {
    expect(longDate("2026-03-12")).toBe("12 de marzo de 2026");
    expect(longDate("2026-01-01T00:00:00Z")).toBe("1 de enero de 2026");
  });
});
