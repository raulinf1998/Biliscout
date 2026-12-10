/**
 * Cliente de la API Biliscout.
 *
 * - En desarrollo, Vite reenvía /api y /media al backend (ver vite.config.ts).
 * - En producción, nginx hace de proxy inverso (mismo origen, sin CORS).
 * - Si no hay red, se sirve la copia local de IndexedDB cuando existe.
 */
import { getCachedJson, setCachedJson, enqueueOperation } from "./offline";

const BASE = "";

export class ApiError extends Error {
  status: number;
  detail: unknown;
  offline: boolean;
  constructor(message: string, status: number, detail?: unknown, offline = false) {
    super(message);
    this.status = status;
    this.detail = detail;
    this.offline = offline;
  }
}

function authHeaders(): Record<string, string> {
  const token = localStorage.getItem("biliscout.apiToken");
  return token ? { Authorization: `Bearer ${token}` } : {};
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  formData?: FormData;
  cache?: boolean;
  signal?: AbortSignal;
  offlineFallback?: boolean;
}

export async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
  const { method = "GET", body, formData, cache = method === "GET", signal } = opts;
  const url = `${BASE}${path}`;
  try {
    const res = await fetch(url, {
      method,
      signal,
      headers: formData
        ? authHeaders()
        : { "Content-Type": "application/json", ...authHeaders() },
      body: formData ? formData : body !== undefined ? JSON.stringify(body) : undefined,
    });

    if (!res.ok) {
      let detail: unknown = null;
      try {
        detail = await res.json();
      } catch {
        detail = await res.text().catch(() => null);
      }
      const msg =
        (detail as any)?.detail ||
        (typeof detail === "string" ? detail : null) ||
        `Error ${res.status}`;
      throw new ApiError(String(msg), res.status, detail);
    }
    if (res.status === 204) return undefined as T;
    const data = (await res.json()) as T;
    if (cache) await setCachedJson(path, data);
    return data;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if ((err as Error).name === "AbortError") throw err;
    if (cache) {
      const cached = await getCachedJson<T>(path);
      if (cached !== undefined) return cached;
    }
    throw new ApiError(
      "Sin conexión con el servidor. Los datos guardados siguen disponibles offline.",
      0,
      null,
      true,
    );
  }
}

export const api = {
  get: <T>(path: string, signal?: AbortSignal) => request<T>(path, { signal }),
  post: <T>(path: string, body?: unknown) => request<T>(path, { method: "POST", body }),
  patch: <T>(path: string, body?: unknown) => request<T>(path, { method: "PATCH", body }),
  put: <T>(path: string, body?: unknown) => request<T>(path, { method: "PUT", body }),
  del: <T>(path: string) => request<T>(path, { method: "DELETE" }),

  upload: <T>(path: string, formData: FormData) =>
    request<T>(path, { method: "POST", formData }),

  /** Descarga un blob autenticado (exportaciones, backups). */
  download: async (path: string, filename: string) => {
    const res = await fetch(`${BASE}${path}`, { headers: authHeaders() });
    if (!res.ok) throw new ApiError(`No se pudo descargar (${res.status})`, res.status);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  },
};

/** Envía una operación offline-first: si falla la red, se encola para sincronizar. */
export async function mutateOrQueue(
  operationId: string,
  entity: "discovery" | "species" | "target_list" | "settings",
  action: "create" | "update" | "delete",
  payload: Record<string, unknown>,
  immediate: () => Promise<unknown>,
): Promise<{ queued: boolean; result?: unknown }> {
  try {
    const result = await immediate();
    return { queued: false, result };
  } catch (err) {
    if (err instanceof ApiError && (err.offline || err.status === 0)) {
      await enqueueOperation({
        operation_id: operationId,
        entity,
        action,
        payload,
        client_timestamp: new Date().toISOString(),
      });
      return { queued: true };
    }
    throw err;
  }
}
