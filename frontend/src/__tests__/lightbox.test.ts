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
