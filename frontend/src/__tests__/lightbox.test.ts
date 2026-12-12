/**
 * Regresión: al abrir la ficha de una especie se abría el visor a pantalla
 * completa con las fotos y no había forma de cerrarlo.
 *
 * Causa: el visor se pinta con un portal en `document.body` y se pintaba
 * SIEMPRE (el índice `null` de «cerrado» se leía como 0), así que la ficha
 * quedaba tapada. Reglas que se vigilan aquí:
 *   1. `LightboxGallery` acepta `open` y, si no está abierto, no pinta nada.
 *   2. La ficha le pasa `open={lightboxIndex !== null}`.
 *   3. Cerrar (botón, fondo y Escape) llama a `onClose`.
 *
 * Se revisa el fuente porque el visor usa createPortal y las pruebas del
 * proyecto se ejecutan sin DOM.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const SRC = join(__dirname, "..");
const ui = readFileSync(join(SRC, "components", "ui.tsx"), "utf8");
const detail = readFileSync(join(SRC, "pages", "SpeciesDetail.tsx"), "utf8");

describe("visor de imágenes", () => {
  it("solo se pinta cuando está abierto", () => {
    expect(ui).toMatch(/open\?:\s*boolean/);
    expect(ui).toMatch(/if\s*\(!open\s*\|\|\s*!current\)\s*return null;/);
    // El valor por defecto es «abierto», para el visor de una sola imagen.
    expect(ui).toMatch(/open = true/);
  });

  it("la ficha lo abre solo al pulsar una foto", () => {
    expect(detail).toMatch(/open=\{lightboxIndex !== null\}/);
    expect(detail).toMatch(/onClose=\{\(\) => setLightboxIndex\(null\)\}/);
  });

  it("se puede cerrar con el botón, el fondo y Escape", () => {
    expect(ui).toContain('aria-label="Cerrar"');
    expect(ui).toMatch(/className="lightbox"\s+onClick=\{onClose\}/);
    expect(ui).toMatch(/e\.key === "Escape"[^}]*onClose\(\)/);
    // Y con el visor abierto la página de detrás no se desplaza.
    expect(ui).toContain('document.body.style.overflow = "hidden"');
  });
});

describe("nada se guarda en el navegador", () => {
  const offline = readFileSync(join(SRC, "lib", "offline.ts"), "utf8");
  const vite = readFileSync(join(SRC, "..", "vite.config.ts"), "utf8");
  const settings = readFileSync(join(SRC, "pages", "SettingsPage.tsx"), "utf8");

  it("la caché vive en memoria, no en IndexedDB", () => {
    expect(offline).not.toMatch(/new Dexie|indexedDB\.open|db\.cache\.put/);
    expect(offline).toMatch(/const memory = new Map/);
    // Y se borra lo que dejaran versiones anteriores.
    expect(offline).toContain("wipeBrowserStorage");
    expect(offline).toContain("deleteDatabase");
  });

  it("el service worker no cachea la API ni las fotos", () => {
    expect(vite).toContain('handler: "NetworkOnly"');
    expect(vite).not.toContain("biliscout-media");
    expect(vite).not.toContain("NetworkFirst\",\n            options: {\n              cacheName: \"biliscout-api\"");
  });

  it("Ajustes lo explica y permite limpiar el navegador", () => {
    expect(settings).toContain("Todo se guarda en tu servidor");
    expect(settings).toContain("Limpiar este navegador");
  });
});

describe("ficha: sin texto de más junto a la ilustración", () => {
  const detail = readFileSync(join(SRC, "pages", "SpeciesDetail.tsx"), "utf8");

  it("no aparece «principal» ni «en árbol y Pokédex»", () => {
    expect(detail).not.toContain(">principal<");
    expect(detail).not.toContain("en árbol y Pokédex");
    expect(detail).not.toContain("Usar esta<");
  });
});

describe("avistamiento: los datos del lugar se rellenan solos", () => {
  const form = readFileSync(join(SRC, "components", "DiscoveryForm.tsx"), "utf8");

  it("al tocar el mapa se pregunta al servidor por el punto", () => {
    expect(form).toContain("/api/maps/geocode/reverse?lat=");
    // El clic del mapa y el GPS pasan por la misma función.
    expect(form).toMatch(/onChange=\{locate\}/);
    expect(form).toMatch(/locate\(\[pos\.coords\.latitude/);
    expect(form).toMatch(/setCountry\(info\.country\)/);
    expect(form).toMatch(/setRegion\(info\.region\)/);
    expect(form).toMatch(/setLocality\(info\.locality\)/);
  });

  it("si falla lo avisa y no inventa el lugar", () => {
    expect(form).toMatch(/!info\.ok/);
    expect(form).toContain("se quedan como estaban");
  });

  it("el mapa se mueve al punto del GPS", () => {
    expect(form).toContain("flyTo");
  });
});
