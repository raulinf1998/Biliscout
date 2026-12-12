/**
 * Caché de la app en MEMORIA (nunca en el navegador).
 *
 * Decisión del usuario: **todo vive en el servidor**. Antes esto usaba
 * IndexedDB (Dexie) y guardaba copias de fichas, fotos pendientes y una cola
 * de operaciones en el navegador; la primera visita descargaba además todo el
 * catálogo en local. La cola de cambios pendientes (si se va la red) vive
 * también solo en memoria: al recargar, se pierde, y nada queda en el disco.
 *
 * Ahora:
 *   - la caché de las respuestas GET vive solo en memoria (se pierde al cerrar
 *     o recargar la pestaña: no queda nada escrito en el disco del navegador),
 *   - no hay base de datos local ni cola de operaciones,
 *   - las imágenes se descargan siempre del servidor (y el service worker no
 *     guarda ni respuestas de la API ni fotos).
 */

interface CacheEntry {
  value: unknown;
  stored_at: number;
}

const memory = new Map<string, CacheEntry>();

/** Ficha permanente: mientras viva la pestaña, no caduca. */
const PERMANENT_PREFIXES = ["/api/species/", "/api/groups", "/api/settings"];

function isPermanent(key: string): boolean {
  return PERMANENT_PREFIXES.some((p) => key.startsWith(p)) && !key.includes("?page=");
}

export async function getCachedJson<T>(key: string): Promise<T | undefined> {
  const row = memory.get(key);
  if (!row) return undefined;
  if (!isPermanent(key)) {
    const ageDays = (Date.now() - row.stored_at) / 86_400_000;
    if (ageDays > 14) return undefined;
  }
  return row.value as T;
}

export async function setCachedJson(key: string, value: unknown): Promise<void> {
  memory.set(key, { value, stored_at: Date.now() });
}

/** Vacía la caché en memoria (Ajustes → «liberar»). */
export async function clearCache(): Promise<void> {
  memory.clear();
}

/** Tamaño aproximado de lo que hay en memoria (para mostrarlo en Ajustes). */
export function cacheSize(): number {
  return memory.size;
}

// ------------------------------------------------- cola (solo en memoria)
export interface OutboxRow {
  operation_id: string;
  entity: string;
  action: string;
  payload: Record<string, unknown>;
  client_timestamp: string;
  attempts: number;
  last_error?: string;
}

const outbox = new Map<string, OutboxRow>();

export async function enqueueOperation(op: Omit<OutboxRow, "attempts">): Promise<void> {
  outbox.set(op.operation_id, { ...op, attempts: 0 });
}

export async function pendingOperations(): Promise<OutboxRow[]> {
  return [...outbox.values()].sort((a, b) => a.client_timestamp.localeCompare(b.client_timestamp));
}

export async function pendingCount(): Promise<number> {
  return outbox.size;
}

export async function removeOperation(id: string): Promise<void> {
  outbox.delete(id);
}

export async function markAttempt(id: string, error: string): Promise<void> {
  const row = outbox.get(id);
  if (row) outbox.set(id, { ...row, attempts: row.attempts + 1, last_error: error });
}

export function newOperationId(): string {
  const rnd =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2) + Date.now().toString(36);
  return rnd;
}

/**
 * Elimina cualquier rastro que versiones anteriores dejaran en el navegador
 * (base de datos IndexedDB «biliscout» y cachés del service worker).
 *
 * Se ejecuta al arrancar, una vez, para que quien ya usaba la app se quede sin
 * datos locales: a partir de ahora todo se lee del servidor.
 */
export async function wipeBrowserStorage(): Promise<void> {
  try {
    const dbs = await indexedDB.databases?.();
    for (const db of dbs ?? []) {
      if (db.name) indexedDB.deleteDatabase(db.name);
    }
  } catch {
    /* navegador sin indexedDB.databases: nada que borrar */
  }
  try {
    if ("caches" in window) {
      const names = await caches.keys();
      await Promise.all(names.map((n) => caches.delete(n)));
    }
  } catch {
    /* sin Cache Storage */
  }
}
