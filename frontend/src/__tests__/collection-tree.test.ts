/**
 * El árbol de la colección debe repartir las especies SIN solaparlas ni
 * sacarlas del lienzo, sea cual sea el número de descubrimientos.
 *
 * Hay dos maquetas: una ancha (escritorio) y otra alta (móvil). Las dos se
 * comprueban: en el móvil el árbol tapaba media pantalla con un dibujo
 * diminuto y las imágenes quedaban de ~30 px.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { TALL, WIDE, placeAll, type LandscapeItem } from "../components/CollectionTree";

const src = readFileSync(join(__dirname, "..", "components", "CollectionTree.tsx"), "utf8");

const spec = (i: number): LandscapeItem => ({
  id: i,
  name_es: `Especie ${i}`,
  scientific_name: `Species ${i}`,
  group_slug: "aves",
  group_name: "Aves",
  rarity: null,
  image_url: `https://ejemplo.test/${i}.png`,
  thumb_url: null,
  is_illustration: true,
  first_date: null,
});

const LAYOUTS = [
  { name: "ancha (escritorio)", layout: WIDE },
  { name: "alta (móvil)", layout: TALL },
];

describe("árbol de la colección", () => {
  for (const { name, layout } of LAYOUTS) {
    describe(name, () => {
      it("nunca solapa especies ni las saca del lienzo", () => {
        for (let birds = 0; birds <= 20; birds += 2) {
          for (let ground = 0; ground <= 20; ground += 4) {
            const plaza = placeAll(
              layout,
              Array.from({ length: birds }, (_, i) => spec(i)),
              Array.from({ length: ground }, (_, i) => spec(100 + i)),
            );
            const placed = [...plaza.birds, ...plaza.ground];
            for (const p of placed) {
              expect(p.x - p.r).toBeGreaterThan(0);
              expect(p.x + p.r).toBeLessThan(layout.w);
              expect(p.y + p.r).toBeLessThan(layout.h);
            }
            for (let i = 0; i < placed.length; i++) {
              for (let j = i + 1; j < placed.length; j++) {
                const d = Math.hypot(placed[i].x - placed[j].x, placed[i].y - placed[j].y);
                expect(d).toBeGreaterThanOrEqual(placed[i].r + placed[j].r - 0.5);
              }
            }
          }
        }
      });

      it("las aves van al árbol y el resto al suelo", () => {
        const plaza = placeAll(
          layout,
          Array.from({ length: 6 }, (_, i) => spec(i)),
          Array.from({ length: 4 }, (_, i) => spec(100 + i)),
        );
        expect(plaza.birds.length).toBe(6);
        expect(plaza.ground.length).toBe(4);
      });

      it("las imágenes son grandes de verdad", () => {
        // Cada ave ocupa al menos un 13 % del ancho en el móvil y un 7 % en
        // escritorio: antes eran miniaturas.
        const pct = (layout.radius.canopy * 2 * 0.88) / layout.w;
        expect(pct).toBeGreaterThan(name.startsWith("alta") ? 0.13 : 0.07);
      });
    });
  }

  it("caben al menos 18 animales a la vez", () => {
    const plaza = placeAll(
      WIDE,
      Array.from({ length: 20 }, (_, i) => spec(i)),
      Array.from({ length: 20 }, (_, i) => spec(100 + i)),
    );
    expect(plaza.birds.length + plaza.ground.length).toBeGreaterThanOrEqual(18);
  });

  it("la maqueta del móvil es estrecha y alta (ocupa el ancho de la pantalla)", () => {
    expect(TALL.w).toBeLessThanOrEqual(700);
    expect(TALL.h / TALL.w).toBeGreaterThan(1.1);
  });

  it("no se generan imágenes: se usan las del usuario o iniciales", () => {
    expect(src).not.toMatch(/generate_image|AI_IMAGE|unsplash|placeholder\.com/i);
    expect(src).toContain("onError");
    expect(src).toMatch(/function initials|const initials/);
  });

  it("las imágenes no se recortan: sin clipPath circular", () => {
    expect(src).not.toContain("clipPath");
  });

  it("cada especie es un enlace a su ficha y se puede tocar", () => {
    expect(src).toContain("role=\"link\"");
    expect(src).toContain("tabIndex={0}");
    expect(src).toMatch(/\/pokedex\/\$\{picked\.id\}/);
    // En el móvil se abre una ficha rápida antes de navegar.
    expect(src).toContain("tree-sheet");
  });
});
