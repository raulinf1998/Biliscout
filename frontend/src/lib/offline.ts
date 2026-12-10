/**
 * Capa offline de Biliscout (IndexedDB vía Dexie).
 *
 * Tres almacenes:
 *   cache       → respuestas GET ya consultadas (especies, fichas, mapas)
 *   outbox      → operaciones pendientes de sincronizar (cola fiable)
 *   drafts      → borradores locales (p. ej. fotos pendientes de subir)
 *
 * Nada se pierde si se cierra el navegador: la cola vive en disco.
 */
import Dexie, { type Table } from "dexie";

export interface CacheRow {
  key: string;
  value: unknown;
  stored_at: number;
}

export interface OutboxRow {
  operation_id: string;
  entity: string;
  action: string;
  payload: Record<string, unknown>;
  client_timestamp: string;
  attempts: number;
  last_error?: string;
}

export interface DraftRow {
  id: string;
  kind: string;
  data: unknown;
  created_at: number;
}

class BiliscoutDB extends Dexie {
  cache!: Table<CacheRow, string>;
  outbox!: Table<OutboxRow, string>;
  drafts!: Table<DraftRow, string>;

  constructor() {
    super("biliscout");
    this.version(1).stores({
      cache: "key, stored_at",
      outbox: "operation_id, entity, client_timestamp",
      drafts: "id, kind, created_at",
    });
  }
}

export const db = new BiliscoutDB();

/** Ficha permanente: nunca caduca (datos científicos ya descargados). */
const PERMANENT_PREFIXES = ["/api/species/", "/api/groups", "/api/settings"];

function isPermanent(key: string): boolean {
  return PERMANENT_PREFIXES.some((p) => key.startsWith(p)) && !key.includes("?page=");
}

export async function getCachedJson<T>(key: string): Promise<T | undefined> {
  try {
    const row = await db.cache.get(key);
    if (!row) return undefined;
    if (!isPermanent(key)) {
      const ageDays = (Date.now() - row.stored_at) / 86_400_000;
      if (ageDays > 14) return undefined;
    }
    return row.value as T;
  } catch {
    return undefined;
  }
}

export async function setCachedJson(key: string, value: unknown): Promise<void> {
  try {
    await db.cache.put({ key, value, stored_at: Date.now() });
  } catch {
    /* cuota llena: no es crítico */
  }
}

export async function clearCache(): Promise<void> {
  await db.cache.clear();
}

export async function enqueueOperation(op: Omit<OutboxRow, "attempts">): Promise<void> {
  await db.outbox.put({ ...op, attempts: 0 });
}

export async function pendingOperations(): Promise<OutboxRow[]> {
  return db.outbox.orderBy("client_timestamp").toArray();
}

export async function pendingCount(): Promise<number> {
  try {
    return await db.outbox.count();
  } catch {
    return 0;
  }
}

export async function removeOperation(id: string): Promise<void> {
  await db.outbox.delete(id);
}

export async function markAttempt(id: string, error: string): Promise<void> {
  const row = await db.outbox.get(id);
  if (row) await db.outbox.put({ ...row, attempts: row.attempts + 1, last_error: error });
}

export async function saveDraft(kind: string, data: unknown): Promise<string> {
  const id = `${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  await db.drafts.put({ id, kind, data, created_at: Date.now() });
  return id;
}

export async function listDrafts(kind?: string): Promise<DraftRow[]> {
  const all = await db.drafts.toArray();
  return kind ? all.filter((d) => d.kind === kind) : all;
}

export async function removeDraft(id: string): Promise<void> {
  await db.drafts.delete(id);
}

export function newOperationId(): string {
  const rnd =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : Math.random().toString(36).slice(2) + Date.now().toString(36);
  return rnd;
}
