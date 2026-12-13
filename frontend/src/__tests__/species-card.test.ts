/**
 * La Pokédex no puede volver a recortar las ilustraciones.
 *
 * La tarjeta «Vitrina» pinta la imagen entera (`object-fit: contain`), sin aro,
 * marco ni `clipPath`. Solo las fotos (que no son ilustraciones) van a sangre.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { speciesAccent } from "../lib/accent";

const raw = readFileSync(join(__dirname, "..", "components", "SpeciesCard.tsx"), "utf8");
// Sin comentarios: el propio fichero explica por qué NO usa clipPath.
const src = raw.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");
const css = readFileSync(join(__dirname, "..", "styles.css"), "utf8");

describe("Pokédex · tarjeta Vitrina", () => {
  it("no recorta ni enmarca la ilustración", () => {
    expect(src).not.toContain("clipPath");
    expect(src).not.toMatch(/objectFit:\s*"cover"[\s\S]{0,40}illustration/i);
    // El contenedor de la ilustración usa contain y un límite de tamaño.
    expect(css).toMatch(/\.species-plinth-img\s*\{[^}]*object-fit:\s*contain/);
    expect(css).toMatch(/\.species-plinth-img\s*\{[^}]*max-width:\s*88%/);
    // Nada de círculos recortando la imagen.
    expect(css).not.toMatch(/\.species-plinth-img\s*\{[^}]*border-radius:\s*50%/);
  });

  it("solo las fotos pueden ir a sangre", () => {
    expect(src).toContain("primary_image_kind");
    expect(src).toMatch(/isIllustration\s*\?\s*"contain"\s*:\s*"cover"/);
  });

  it("lleva el nombre y el nombre científico siempre", () => {
    expect(src).toContain("species-plinth-name");
    expect(src).toContain("species-plinth-sci");
    expect(src).toContain("scientific_name");
  });

  it("las especies sin imagen muestran iniciales, no una imagen inventada", () => {
    expect(src).toMatch(/function initials/);
    expect(src).toContain("onError");
    expect(src).not.toMatch(/generate_image|unsplash|placeholder\.com/i);
  });

  it("el color del plinto es estable y de la paleta naturalista", () => {
    const a = speciesAccent({ scientific_name: "Luscinia megarhynchos" });
    const b = speciesAccent({ scientific_name: "Luscinia megarhynchos" });
    expect(a).toBe(b);
    expect(a).toMatch(/^hsl\(\d+ \d+% \d+%\)$/);
    expect(a).not.toBe(speciesAccent({ scientific_name: "Parus major" }));
    // Saturación baja: tonos naturales, nada de neón.
    const sat = Number(a.split(" ")[1].replace("%", ""));
    expect(sat).toBeGreaterThan(0);
    expect(sat).toBeLessThanOrEqual(34);
  });
});
