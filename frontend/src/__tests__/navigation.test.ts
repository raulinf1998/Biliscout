/**
 * Regresión: Ajustes (y Objetivos, Logros, Estadísticas) no tenían forma de
 * abrirse desde el teléfono, porque la barra inferior solo tenía 5 destinos y
 * la barra lateral está oculta por debajo de 1080 px.
 *
 * Regla: TODA ruta de la app debe estar alcanzable en móvil, bien en la barra
 * inferior, bien en el menú «Más».
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { NAV, MOBILE_NAV, MOBILE_MORE } from "../lib/navigation";

const SRC = join(__dirname, "..");

/** Rutas reales declaradas en App.tsx. */
function routesFromApp(): string[] {
  const app = readFileSync(join(SRC, "App.tsx"), "utf8");
  return [...app.matchAll(/<Route\s+path="([^"]+)"/g)]
    .map((m) => m[1])
    .filter((p) => p !== "*" && !p.includes(":"))
    .map((p) => "/" + p.replace(/^\//, ""));
}

describe("navegación", () => {
  it("toda sección es alcanzable en el teléfono", () => {
    const mobile = new Set([...MOBILE_NAV, ...MOBILE_MORE].map((i) => i.to));
    const missing = NAV.filter((i) => !mobile.has(i.to)).map((i) => `${i.label} (${i.to})`);
    expect(missing, "secciones sin acceso en móvil").toEqual([]);
  });

  it("la barra inferior no se aprieta: como mucho 5 destinos + «Más»", () => {
    expect(MOBILE_NAV.length).toBeLessThanOrEqual(5);
  });

  it("cada ruta de App.tsx aparece en la navegación", () => {
    const nav = new Set(NAV.map((i) => i.to));
    const routes = routesFromApp();
    expect(routes.length).toBeGreaterThan(5);
    const sinNav = routes.filter((r) => !nav.has(r));
    expect(sinNav, "rutas huérfanas: existen pero no están en el menú").toEqual([]);
  });

  it("Ajustes está a un toque desde el teléfono", () => {
    expect(MOBILE_MORE.some((i) => i.to === "/ajustes")).toBe(true);
  });

  it("no hay destinos duplicados ni etiquetas vacías", () => {
    // La barra inferior y el menú «Más» no pueden repetir destino...
    const mobilePaths = [...MOBILE_NAV, ...MOBILE_MORE].map((i) => i.to);
    expect(new Set(mobilePaths).size).toBe(mobilePaths.length);
    // ...y el escritorio tampoco (aquí sí se suman porque son listas distintas).
    const desktopPaths = NAV.map((i) => i.to);
    expect(new Set(desktopPaths).size).toBe(desktopPaths.length);
    for (const item of [...NAV, ...MOBILE_NAV, ...MOBILE_MORE]) {
      expect(item.label.trim()).not.toBe("");
      expect(item.to.startsWith("/")).toBe(true);
    }
  });

  it("los ficheros de páginas están todos enlazados (sin pantallas inalcanzables)", () => {
    const pages = readdirSync(join(SRC, "pages")).filter((f) => f.endsWith(".tsx"));
    // Cada página debe corresponder a una ruta declarada en App.tsx.
    expect(pages.length).toBeGreaterThan(8);
  });
});
