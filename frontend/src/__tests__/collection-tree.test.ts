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
const CANOPY = {
  cx: num(/cx: (\d+), cy: \d+, rx: \d+, ry: \d+ \}/),
  cy: num(/cx: \d+, cy: (\d+), rx: \d+, ry: \d+ \}/),
  rx: num(/cx: \d+, cy: \d+, rx: (\d+), ry: \d+ \}/),
  ry: num(/cx: \d+, cy: \d+, rx: \d+, ry: (\d+) \}/),
};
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

const LEFT = [494, 380, 430, 356, 372, BRANCH_Y + 34, 306, BRANCH_Y + 18];
const RIGHT = [494, 342, 570, 318, 636, BRANCH_Y + 30, 700, BRANCH_Y + 14];

function onBranch(curve: number[], n: number) {
  if (n <= 0) return [] as { x: number; y: number }[];
  return Array.from({ length: n }, (_, i) => {
    const t = n === 1 ? 0.72 : 0.42 + (0.5 * i) / (n - 1);
    const p = bezier(curve, t);
    return { x: p.x, y: p.y - 24 };
  });
}

function canopySlots(n: number) {
  if (n === 1) return [{ x: CANOPY.cx, y: CANOPY.cy }];
  return Array.from({ length: n }, (_, i) => {
    const t = (i + 0.5) / n;
    const a = i * 2.399963;
    const r = Math.sqrt(t);
    return {
      x: CANOPY.cx + Math.cos(a) * CANOPY.rx * r,
      y: CANOPY.cy + Math.sin(a) * CANOPY.ry * r * 0.95,
    };
  });
}

function layout(birds: number, ground: number) {
  const placed: P[] = [];
  const free = (x: number, y: number, r: number) =>
    placed.every((p) => Math.hypot(p.x - x, p.y - y) >= (p.r + r) * 0.95);
  const tryPlace = (cands: { x: number; y: number }[], r: number) => {
    for (const c of cands) {
      const inside = c.x - r > 6 && c.x + r < W - 6 && c.y - r > 6 && c.y + r < H - 8;
      if (inside && free(c.x, c.y, r)) {
        placed.push({ ...c, r });
        return true;
      }
    }
    return false;
  };
  const canopy = canopySlots(11);
  const branches = [...onBranch(LEFT, 4), ...onBranch(RIGHT, 4)];
  let done = 0;
  for (let i = 0; i < birds; i++) {
    if (done < 11 && tryPlace([canopy[done]], 24)) { done++; continue; }
    if (tryPlace(branches, 20)) { done++; continue; }
    if (tryPlace(canopy, 20)) done++;
  }
  const grid = Array.from({ length: 24 }, (_, i) => ({
    x: 118 + (((i % 8) + 0.5) / 8) * 764,
    y: 452 + Math.floor(i / 8) * 40,
  }));
  for (let i = 0; i < ground; i++) tryPlace(grid, 18);
  return placed;
}

describe("árbol de la colección", () => {
  it("las coordenadas son coherentes con el lienzo", () => {
    expect(W).toBeGreaterThan(400);
    expect(H).toBeGreaterThan(300);
    expect(CANOPY.cx + CANOPY.rx + 20).toBeLessThan(W);
    expect(CANOPY.cy - CANOPY.ry).toBeGreaterThan(0);
    // La copa queda por encima de la línea del suelo (y=452) y de las ramas.
    expect(CANOPY.cy + CANOPY.ry).toBeLessThan(452);
    expect(CANOPY.cy).toBeLessThan(BRANCH_Y);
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
            expect(d).toBeGreaterThanOrEqual((placed[i].r + placed[j].r) * 0.95 - 0.5);
          }
        }
      }
    }
  });

  it("caben al menos 30 animales a la vez", () => {
    expect(layout(20, 20).length).toBeGreaterThanOrEqual(30);
  });

  it("las aves van al árbol y el resto al suelo", () => {
    const placed = layout(6, 6);
    const onTree = placed.filter((p) => p.y < BRANCH_Y + 120);
    expect(onTree.length).toBeGreaterThanOrEqual(6);
  });

  it("no se generan imágenes: se usan las del usuario o iniciales", () => {
    expect(src).not.toMatch(/generate_image|AI_IMAGE|unsplash|placeholder\.com/i);
    expect(src).toContain("onError");
    // El fallback textual existe para especies sin imagen.
    expect(src).toMatch(/function initials|const initials/);
  });
});
