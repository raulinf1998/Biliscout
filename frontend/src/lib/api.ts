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
  constructor(message: string, status: number, offline = false, detail?: unknown) {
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
      throw new ApiError(String(msg), res.status, false, detail);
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

  /**
   * Subida con progreso real (fetch no informa del avance del envío).
   * Devuelve el JSON del servidor o lanza ApiError con un motivo legible.
   */
  uploadWithProgress: <T>(
    path: string,
    formData: FormData,
    onProgress?: (percent: number) => void,
  ) =>
    new Promise<T>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("POST", `${BASE}${path}`);
      const token = authHeaders().Authorization;
      if (token) xhr.setRequestHeader("Authorization", token);
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && onProgress) {
          onProgress(Math.round((e.loaded / e.total) * 100));
        }
      };
      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            resolve(JSON.parse(xhr.responseText) as T);
          } catch {
            reject(new ApiError("Respuesta inesperada del servidor", xhr.status));
          }
          return;
        }
        let message = `Error ${xhr.status}`;
        try {
          const body = JSON.parse(xhr.responseText);
          if (typeof body.detail === "string") message = body.detail;
        } catch {
          /* respuesta sin JSON: se queda el código */
        }
        if (xhr.status === 413) message = "El archivo es demasiado grande para el servidor.";
        reject(new ApiError(message, xhr.status));
      };
      xhr.onerror = () =>
        reject(new ApiError("Sin conexión con el servidor al subir la imagen.", 0, true));
      xhr.ontimeout = () => reject(new ApiError("La subida tardó demasiado.", 0, true));
      xhr.timeout = 180000;
      xhr.send(formData);
    }),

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
