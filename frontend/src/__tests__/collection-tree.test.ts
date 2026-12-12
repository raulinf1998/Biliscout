/**
 * El árbol de la colección debe repartir las especies SIN solaparlas ni
 * sacarlas del lienzo, y hacerlo **donde el usuario ha elegido**: copa, ramas,
 * suelo, superficie del agua o debajo del agua.
 *
 * Hay dos maquetas: ancha (escritorio) y alta (móvil). Las dos se comprueban.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  TALL,
  WIDE,
  ZONES,
  placeAll,
  zoneOf,
  type LandscapeItem,
  type Layout,
  type Zone,
} from "../components/CollectionTree";

const src = readFileSync(join(__dirname, "..", "components", "CollectionTree.tsx"), "utf8");

const spec = (i: number, zone?: Zone | null, group = "aves"): LandscapeItem => ({
  id: i,
  name_es: `Especie ${i}`,
  scientific_name: `Species ${i}`,
  group_slug: group,
  group_name: group,
  rarity: null,
  image_url: `https://ejemplo.test/${i}.png`,
  thumb_url: null,
  is_illustration: true,
  first_date: null,
  tree_zone: zone ?? null,
});

const LAYOUTS: { name: string; layout: Layout }[] = [
  { name: "ancha (escritorio)", layout: WIDE },
  { name: "alta (móvil)", layout: TALL },
];

describe("árbol de la colección", () => {
  for (const { name, layout } of LAYOUTS) {
    describe(name, () => {
      it("tiene las cinco zonas y un estanque", () => {
        for (const z of ["copa", "ramas", "suelo", "agua", "fondo"] as Zone[]) {
          expect(layout.slots[z].length).toBeGreaterThan(0);
        }
        expect(layout.pond.rx).toBeGreaterThan(100);
      });

      it("nunca solapa especies ni las saca del lienzo", () => {
        const zones: (Zone | null)[] = [null, "copa", "ramas", "suelo", "agua", "fondo"];
        for (let n = 0; n <= 24; n += 4) {
          for (const zone of zones) {
            const { placed } = placeAll(
              layout,
              Array.from({ length: n }, (_, i) => spec(i, zone, i % 2 ? "aves" : "mamiferos")),
            );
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

      it("las posiciones de las cinco zonas no se pisan entre sí", () => {
        // Si dos huecos se solapan, la especie de uno tapa a la de otro.
        const radius: Record<Zone, number> = {
          copa: layout.radius.canopy,
          ramas: layout.radius.branch,
          suelo: layout.radius.ground,
          agua: layout.radius.water,
          fondo: layout.radius.under,
        };
        const all: { x: number; y: number; r: number }[] = [];
        for (const z of ["copa", "ramas", "suelo", "agua", "fondo"] as Zone[]) {
          for (const s of layout.slots[z]) all.push({ ...s, r: radius[z] * 0.88 });
        }
        for (let i = 0; i < all.length; i++) {
          for (let j = i + 1; j < all.length; j++) {
            const d = Math.hypot(all[i].x - all[j].x, all[i].y - all[j].y);
            expect(d).toBeGreaterThanOrEqual(all[i].r + all[j].r);
          }
        }
      });

      it("las especies del agua caen dentro del estanque", () => {
        for (const zone of ["agua", "fondo"] as Zone[]) {
          const { placed } = placeAll(layout, [spec(1, zone)]);
          expect(placed).toHaveLength(1);
          const p = placed[0];
          expect(Math.abs(p.x - layout.pond.cx)).toBeLessThan(layout.pond.rx);
          expect(p.y).toBeGreaterThan(layout.pond.cy - layout.pond.ry);
          expect(p.y + p.r).toBeLessThanOrEqual(layout.pond.cy + layout.pond.ry);
        }
      });

      it("cada especie cae en la zona elegida a mano", () => {
        for (const zone of ["copa", "ramas", "suelo", "agua", "fondo"] as Zone[]) {
          const { placed } = placeAll(layout, [spec(1, zone)]);
          expect(placed).toHaveLength(1);
          expect(placed[0].zone).toBe(zone);
        }
      });

      it("sin zona elegida, se decide por grupo (aves al árbol, resto al suelo)", () => {
        expect(zoneOf(spec(1, null, "aves"))).toBe("copa");
        expect(zoneOf(spec(2, null, "mamiferos"))).toBe("suelo");
        // Y si el usuario lo cambia, manda el usuario.
        expect(zoneOf(spec(3, "fondo", "aves"))).toBe("fondo");
      });

      it("las imágenes son grandes de verdad", () => {
        const pct = (layout.radius.canopy * 2 * 0.88) / layout.w;
        expect(pct).toBeGreaterThan(name.startsWith("alta") ? 0.13 : 0.07);
      });
    });
  }

  it("caben al menos 15 animales a la vez en la maqueta ancha", () => {
    const { placed } = placeAll(
      WIDE,
      Array.from({ length: 30 }, (_, i) => spec(i, (["copa", "suelo", "agua"] as Zone[])[i % 3])),
    );
    expect(placed.length).toBeGreaterThanOrEqual(15);
  });

  it("la maqueta del móvil es estrecha y alta", () => {
    expect(TALL.w).toBeLessThanOrEqual(700);
    expect(TALL.h / TALL.w).toBeGreaterThan(1.1);
  });

  it("ofrece las cinco opciones con nombre en español", () => {
    expect(ZONES.map((z) => z.value)).toEqual(["copa", "ramas", "suelo", "agua", "fondo"]);
    expect(ZONES.find((z) => z.value === "agua")?.label).toContain("Superficie");
  });

  it("no se generan imágenes: se usan las del usuario o iniciales", () => {
    expect(src).not.toMatch(/generate_image|AI_IMAGE|unsplash|placeholder\.com/i);
    expect(src).toContain("onError");
    expect(src).toMatch(/function initials/);
  });

  it("las imágenes no se recortan: sin clipPath circular", () => {
    expect(src).not.toContain("clipPath");
  });

  it("cada especie es un enlace a su ficha y se puede tocar", () => {
    expect(src).toContain('role="link"');
    expect(src).toContain("tabIndex={0}");
    expect(src).toMatch(/\/pokedex\/\$\{picked\.id\}/);
    expect(src).toContain("tree-sheet");
  });
});
