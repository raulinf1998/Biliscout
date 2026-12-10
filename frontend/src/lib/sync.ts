/**
 * Motor de sincronización.
 *
 * Separa DOS procesos distintos, como pide el proyecto:
 *   1. Sincronización de datos locales → servidor (outbox de IndexedDB).
 *   2. Actualización de datos de APIs externas (solo cuando hay red, desde el
 *      botón de refrescar de cada ficha).
 *
 * La cola es idempotente: cada operación lleva un operation_id que el servidor
 * registra, así que reintentos nunca duplican descubrimientos.
 */
import { api } from "./api";
import {
  markAttempt,
  pendingOperations,
  removeOperation,
} from "./offline";

export interface SyncReport {
  attempted: number;
  applied: number;
  failed: number;
  errors: string[];
}

export async function flushOutbox(): Promise<SyncReport> {
  const ops = await pendingOperations();
  const report: SyncReport = { attempted: ops.length, applied: 0, failed: 0, errors: [] };
  if (!ops.length) return report;

  // Envío por lotes para no saturar el servidor.
  const chunkSize = 50;
  for (let i = 0; i < ops.length; i += chunkSize) {
    const chunk = ops.slice(i, i + chunkSize);
    try {
      const res = await api.post<{
        results: { operation_id: string; status: string; error?: string | null }[];
      }>("/api/sync", {
        operations: chunk.map((o) => ({
          operation_id: o.operation_id,
          entity: o.entity,
          action: o.action,
          payload: o.payload,
          client_timestamp: o.client_timestamp,
        })),
      });
      for (const r of res.results) {
        if (r.status === "applied" || r.status === "duplicate") {
          await removeOperation(r.operation_id);
          report.applied += 1;
        } else {
          await markAttempt(r.operation_id, r.error || "error");
          report.failed += 1;
          if (r.error) report.errors.push(r.error);
        }
      }
    } catch (err) {
      // Sin red: se deja la cola intacta para el próximo intento.
      report.failed += chunk.length;
      report.errors.push((err as Error).message);
      break;
    }
  }
  return report;
}

/** Arranca la sincronización automática (online, intervalo y visibilidad). */
export function startAutoSync(onSync?: (r: SyncReport) => void): () => void {
  const run = async () => {
    if (!navigator.onLine) return;
    try {
      const report = await flushOutbox();
      if (report.attempted > 0) onSync?.(report);
    } catch {
      /* silencioso: se reintentará */
    }
  };

  const interval = window.setInterval(run, 45_000);
  const onOnline = () => void run();
  const onVisible = () => {
    if (document.visibilityState === "visible") void run();
  };
  window.addEventListener("online", onOnline);
  document.addEventListener("visibilitychange", onVisible);
  void run();

  return () => {
    window.clearInterval(interval);
    window.removeEventListener("online", onOnline);
    document.removeEventListener("visibilitychange", onVisible);
  };
}
