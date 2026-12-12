/**
 * El árbol de la colección debe repartir los animales SIN solaparlos ni sacarlos
 * del lienzo, sea cual sea el número de descubrimientos.
 *
 * Esta prueba replica la geometría declarada en el componente (las constantes se
 * leen del fuente) para vigilar que un cambio de tamaño no rompa la maqueta.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const src = readFileSync(join(__dirname, "..", "components", "CollectionTree.tsx"), "utf8");

const num = (re: RegExp) => {
  const m = src.match(re);
  if (!m) throw new Error(`no encontrado: ${re}`);
  return Number(m[1]);
};

const W = num(/const W = (\d+);/);
const H = num(/const H = (\d+);/);
const BRANCH_Y = num(/const BRANCH_Y = (\d+);/);


type P = { x: number; y: number; r: number };

function bezier(c: number[], t: number) {
  const [x0, y0, x1, y1, x2, y2, x3, y3] = c;
  const u = 1 - t;
  return {
    x: u ** 3 * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t ** 3 * x3,
    y: u ** 3 * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t ** 3 * y3,
  };
}

const LEFT = [494, 410, 424, 384, 356, BRANCH_Y + 38, 276, BRANCH_Y + 20];
const RIGHT = [494, 368, 576, 342, 648, BRANCH_Y + 34, 726, BRANCH_Y + 16];

// Huecos de la copa, tal cual están en el componente.
const CANOPY_SLOTS = [
  { x: 500, y: 150 }, { x: 372, y: 178 }, { x: 628, y: 178 },
  { x: 448, y: 262 }, { x: 552, y: 262 }, { x: 320, y: 268 },
  { x: 680, y: 268 }, { x: 500, y: 96 }, { x: 500, y: 330 },
];

const BRANCH_R = num(/const BRANCH_R = (\d+);/);
const GROUND_R = num(/const GROUND_R = (\d+);/);
const CANOPY_R = num(/const CANOPY_R = (\d+);/);

function onBranch(curve: number[], n: number, radius: number) {
  if (n <= 0) return [] as { x: number; y: number }[];
  return Array.from({ length: n }, (_, i) => {
    const t = n === 1 ? 0.72 : 0.42 + (0.5 * i) / (n - 1);
    const p = bezier(curve, t);
    return { x: p.x, y: p.y - radius * 0.92 };
  });
}

function layout(birds: number, ground: number) {
  const placed: P[] = [];
  const free = (x: number, y: number, r: number) =>
    placed.every((p) => Math.hypot(p.x - x, p.y - y) >= p.r + r + 1);
  const tryPlace = (cands: { x: number; y: number }[], r: number) => {
    for (const c of cands) {
      const rr = r * 0.88;
      const inside = c.x - rr > 6 && c.x + rr < W - 6 && c.y - rr > 6 && c.y + rr < H - 8;
      if (inside && free(c.x, c.y, rr)) {
        placed.push({ x: c.x, y: c.y, r: rr });
        return true;
      }
    }
    return false;
  };
  const branches = [...onBranch(LEFT, 4, BRANCH_R), ...onBranch(RIGHT, 4, BRANCH_R)];
  let done = 0;
  for (let i = 0; i < birds; i++) {
    if (done < CANOPY_SLOTS.length && tryPlace([CANOPY_SLOTS[done]], CANOPY_R)) {
      done++;
      continue;
    }
    if (tryPlace(branches, BRANCH_R)) {
      done++;
      continue;
    }
    if (tryPlace(CANOPY_SLOTS, CANOPY_R)) done++;
  }
  const grid: { x: number; y: number }[] = [];
  for (let row = 0; row < 3; row++) {
    const cols = row === 0 ? 7 : 6;
    for (let col = 0; col < cols; col++) {
      grid.push({ x: 130 + ((col + 0.5) / cols) * 740, y: 496 + row * 42 });
    }
  }
  for (let i = 0; i < ground; i++) tryPlace(grid, GROUND_R);
  return placed;
}

describe("árbol de la colección", () => {
  it("las coordenadas son coherentes con el lienzo", () => {
    expect(W).toBeGreaterThan(400);
    // Lienzo alto: el árbol es el protagonista, no una miniatura.
    expect(H).toBeGreaterThanOrEqual(600);
    expect(CANOPY_SLOTS.length).toBeGreaterThanOrEqual(9);
    for (const s of CANOPY_SLOTS) {
      expect(s.x - CANOPY_R).toBeGreaterThan(0);
      expect(s.x + CANOPY_R).toBeLessThan(W);
      expect(s.y - CANOPY_R).toBeGreaterThan(0);
      expect(s.y).toBeLessThan(BRANCH_Y + 60);
    }
  });

  it("nunca solapa medallones ni los saca del lienzo", () => {
    for (let birds = 0; birds <= 24; birds += 2) {
      for (let ground = 0; ground <= 24; ground += 4) {
        const placed = layout(birds, ground);
        for (const p of placed) {
          expect(p.x - p.r).toBeGreaterThan(0);
          expect(p.x + p.r).toBeLessThan(W);
          expect(p.y + p.r).toBeLessThan(H);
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

  it("caben al menos 20 animales a la vez (imágenes grandes)", () => {
    // Cada imagen es ahora protagonista; aun así caben más de veinte.
    expect(layout(20, 20).length).toBeGreaterThanOrEqual(20);
  });

  it("las aves van al árbol y el resto al suelo", () => {
    const placed = layout(6, 6);
    const onTree = placed.filter((p) => p.y < 500);
    expect(onTree.length).toBeGreaterThanOrEqual(6);
  });

  it("las imágenes son grandes (protagonistas), no miniaturas", () => {
    // Cada ave ocupa al menos un 8 % del ancho del dibujo.
    expect((CANOPY_R * 2 * 0.88) / W).toBeGreaterThan(0.075);
    expect((BRANCH_R * 2 * 0.88) / W).toBeGreaterThan(0.07);
    expect((GROUND_R * 2 * 0.88) / W).toBeGreaterThan(0.06);
  });

  it("las imágenes no se recortan: sin clipPath circular", () => {
    expect(src).not.toContain("clipPath");
  });

  it("no se generan imágenes: se usan las del usuario o iniciales", () => {
    expect(src).not.toMatch(/generate_image|AI_IMAGE|unsplash|placeholder\.com/i);
    expect(src).toContain("onError");
    // El fallback textual existe para especies sin imagen.
    expect(src).toMatch(/function initials|const initials/);
  });
});
