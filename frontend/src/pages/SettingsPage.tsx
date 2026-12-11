import { useEffect, useState } from "react";
import {
  Moon, Sun, Download, Database, Image, ShieldCheck, Wifi, WifiOff, Trash2,
  ExternalLink, Server, RefreshCw, Info, HardDriveDownload, KeyRound, CheckCircle2, XCircle,
} from "lucide-react";
import { api, ApiError } from "../lib/api";
import { useTheme } from "../hooks/useTheme";
import { usePendingSync } from "../hooks/useSyncStatus";
import { clearCache } from "../lib/offline";
import { Notice, Modal, Field, Spinner } from "../components/ui";

interface SettingsPayload {
  app: { name: string; version: string };
  region: { region: string; country: string; lat: number; lon: number };
  integrations: {
    external_lookup: boolean; ebird_configured: boolean; ebird_key_hint: string | null;
    gbif: boolean; wikipedia: boolean; iucn: boolean;
  };
  api_protected: boolean;
  sources: {
    slug: string; name: string; homepage: string | null; license: string | null;
    attribution: string | null; terms_url: string | null; enabled: boolean; last_sync_at: string | null;
  }[];
  data_dir: string;
  backup_dir: string;
}

export function SettingsPage() {
  const { theme, setTheme } = useTheme();
  const { pending, syncing, syncNow } = usePendingSync();
  const [data, setData] = useState<SettingsPayload | null>(null);
  const [showToken, setShowToken] = useState(false);
  const [token, setToken] = useState(localStorage.getItem("biliscout.apiToken") ?? "");
  const [cleared, setCleared] = useState(false);
  const [checks, setChecks] = useState<Record<string, { ok: boolean; message: string | null; loading: boolean }>>({});
  const [detail, setDetail] = useState<Record<string, unknown> | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const ebirdDetail = async () => {
    setDetailLoading(true);
    try {
      const res = await api.post<{ detail: Record<string, unknown> }>("/api/settings/check/ebird-detalle");
      setDetail(res.detail);
    } catch (e) {
      setDetail({ error: (e as ApiError).message });
    } finally {
      setDetailLoading(false);
    }
  };

  const check = async (source: "ebird" | "gbif" | "wikipedia") => {
    setChecks((c) => ({ ...c, [source]: { ok: false, message: null, loading: true } }));
    try {
      const res = await api.post<{ ok: boolean; message: string | null }>(`/api/settings/check/${source}`);
      setChecks((c) => ({ ...c, [source]: { ok: res.ok, message: res.message, loading: false } }));
    } catch (e) {
      setChecks((c) => ({
        ...c,
        [source]: { ok: false, message: (e as ApiError).message, loading: false },
      }));
    }
  };

  useEffect(() => {
    api.get<SettingsPayload>("/api/settings").then(setData).catch(() => setData(null));
  }, []);

  if (!data) return <Spinner label="Cargando ajustes…" />;

  const saveToken = () => {
    if (token.trim()) localStorage.setItem("biliscout.apiToken", token.trim());
    else localStorage.removeItem("biliscout.apiToken");
    setShowToken(false);
    window.location.reload();
  };

  const download = async (path: string, name: string) => {
    try {
      await api.download(path, name);
    } catch (e) {
      alert((e as ApiError).message);
    }
  };

  return (
    <div className="page" style={{ maxWidth: 860 }}>
      <div className="page-head">
        <div>
          <div className="eyebrow" style={{ marginBottom: 8 }}>Sistema</div>
          <h1 className="page-title">Ajustes</h1>
          <p className="page-sub">Apariencia, sincronización, datos y fuentes científicas.</p>
        </div>
      </div>

      <div className="stack gap-18" style={{ gap: 18 }}>
        {/* apariencia */}
        <section className="card card-pad">
          <div className="panel-title" style={{ marginBottom: 16 }}>Apariencia</div>
          <div className="row-between">
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 600 }}>Tema de la interfaz</div>
              <div className="muted" style={{ fontSize: 12 }}>Elige entre modo claro y modo oscuro.</div>
            </div>
            <div className="row gap-4" style={{ background: "var(--surface-2)", borderRadius: 999, padding: 3 }}>
              <button className={`btn btn-sm ${theme === "light" ? "btn-primary" : "btn-ghost"}`} onClick={() => setTheme("light")}>
                <Sun size={13} /> Claro
              </button>
              <button className={`btn btn-sm ${theme === "dark" ? "btn-primary" : "btn-ghost"}`} onClick={() => setTheme("dark")}>
                <Moon size={13} /> Oscuro
              </button>
            </div>
          </div>
        </section>

        {/* sincronización */}
        <section className="card card-pad">
          <div className="panel-title" style={{ marginBottom: 16 }}>
            <span className="row gap-8"><Wifi size={15} style={{ color: "var(--accent)" }} /> Sincronización</span>
          </div>
          <div className="stack gap-12">
            <div className="row-between">
              <div>
                <div style={{ fontSize: 13.5, fontWeight: 600 }}>
                  {pending > 0 ? `${pending} operación${pending === 1 ? "" : "es"} pendiente${pending === 1 ? "" : "s"}` : "Todo sincronizado"}
                </div>
                <div className="muted" style={{ fontSize: 12 }}>
                  Los descubrimientos se guardan en tu dispositivo y se envían al servidor al
                  recuperar la conexión.
                </div>
              </div>
              <button className="btn btn-sm btn-outline" onClick={syncNow} disabled={syncing}>
                <RefreshCw size={13} style={syncing ? { animation: "spin 1s linear infinite" } : undefined} />
                {syncing ? "Sincronizando…" : "Sincronizar"}
              </button>
            </div>
            {pending === 0 && (
              <div className="notice">
                <CheckCircle2 size={15} style={{ color: "var(--accent)" }} />
                <div>No hay cambios pendientes. Todo está guardado en el servidor.</div>
              </div>
            )}
            <div className="row gap-8" style={{ fontSize: 12 }}>
              {navigator.onLine ? <Wifi size={13} /> : <WifiOff size={13} />}
              <span className="muted">{navigator.onLine ? "Conectado a la red" : "Sin conexión — trabajando offline"}</span>
            </div>
          </div>
        </section>

        {/* copias de seguridad */}
        <section className="card card-pad">
          <div className="panel-title" style={{ marginBottom: 6 }}>
            <span className="row gap-8"><Database size={15} style={{ color: "var(--accent)" }} /> Copias de seguridad y exportación</span>
          </div>
          <p className="muted" style={{ fontSize: 12, marginBottom: 16 }}>
            Toda tu información vive en tu servidor. Nada se envía a servicios en la nube.
          </p>
          <div className="stack gap-10">
            <BackupRow
              icon={<Download size={15} />}
              title="Exportar datos (JSON)"
              desc="Especies, descubrimientos, listas y metadatos de imágenes."
              action={<button className="btn btn-sm btn-outline" onClick={() => download("/api/export", "biliscout-datos.json")}>Descargar</button>}
            />
            <BackupRow
              icon={<Image size={15} />}
              title="Copia de imágenes (ZIP)"
              desc="Todas las ilustraciones y fotografías en un archivo."
              action={<button className="btn btn-sm btn-outline" onClick={() => download("/api/backup/images", "biliscout-imagenes.zip")}>Descargar</button>}
            />
            <BackupRow
              icon={<HardDriveDownload size={15} />}
              title="Copia de PostgreSQL"
              desc="Instrucciones para pg_dump desde tu servidor."
              action={<InstructionsButton />}
            />
          </div>
          <div style={{ marginTop: 16 }}>
            <Notice>
              Rutas en el servidor: datos en <code className="mono">{data.data_dir}</code>, imágenes en
              el volumen <code className="mono">./data/media</code>. Copia esa carpeta con rsync para
              respaldar las imágenes.
            </Notice>
          </div>
        </section>

        {/* fuentes */}
        <section className="card card-pad">
          <div className="panel-title" style={{ marginBottom: 6 }}>
            <span className="row gap-8"><Server size={15} style={{ color: "var(--accent)" }} /> Fuentes científicas</span>
          </div>
          <p className="muted" style={{ fontSize: 12, marginBottom: 16 }}>
            La información de cada fuente se cita en las fichas con su licencia y fecha de
            actualización. Si una API falla, la aplicación sigue funcionando con los datos guardados.
          </p>
          <div className="stack gap-10">
            {data.sources.map((s) => (
              <div key={s.slug} className="row-between gap-10" style={{ padding: "11px 0", borderBottom: "1px solid var(--line)" }}>
                <div style={{ minWidth: 0 }}>
                  <div className="row gap-8" style={{ flexWrap: "wrap" }}>
                    <span style={{ fontSize: 13, fontWeight: 600 }}>{s.name}</span>
                    <span className="badge badge-outline" style={{ fontSize: 9 }}>{s.slug}</span>
                    {s.enabled ? <CheckCircle2 size={13} style={{ color: "var(--accent)" }} /> : <XCircle size={13} style={{ color: "var(--ink-4)" }} />}
                  </div>
                  <div className="muted" style={{ fontSize: 11 }}>
                    {s.license}
                    {s.last_sync_at && ` · último uso ${new Date(s.last_sync_at).toLocaleDateString("es-ES")}`}
                  </div>
                </div>
                {s.homepage && (
                  <a href={s.homepage} target="_blank" rel="noopener noreferrer" className="btn btn-sm btn-ghost">
                    <ExternalLink size={12} />
                  </a>
                )}
              </div>
            ))}
          </div>

          <div className="grid-2" style={{ marginTop: 16 }}>
            <div className="notice" style={{ opacity: data.integrations.ebird_configured ? 1 : 0.8 }}>
              <KeyRound size={14} />
              <div>
                <strong>eBird:</strong>{" "}
                {data.integrations.ebird_configured
                  ? `clave configurada (${data.integrations.ebird_key_hint}).`
                  : "no configurada. Añade EBIRD_API_KEY al archivo .env y reinicia."}
                <div style={{ marginTop: 8 }}>
                  <button
                    className="btn btn-sm btn-outline"
                    disabled={checks.ebird?.loading}
                    onClick={() => check("ebird")}
                  >
                    <RefreshCw size={12} /> {checks.ebird?.loading ? "Comprobando…" : "Probar clave"}
                  </button>
                  <button
                    className="btn btn-sm btn-ghost"
                    style={{ marginLeft: 6 }}
                    disabled={detailLoading}
                    onClick={ebirdDetail}
                  >
                    {detailLoading ? "…" : "Ver detalle"}
                  </button>
                  {checks.ebird && !checks.ebird.loading && (
                    <div style={{ marginTop: 8, fontSize: 11.5 }}>
                      {checks.ebird.ok ? (
                        <span className="row gap-6" style={{ color: "var(--accent)" }}>
                          <CheckCircle2 size={12} /> La clave funciona: eBird responde.
                        </span>
                      ) : (
                        <span className="row gap-6" style={{ color: "var(--warn, #b45309)" }}>
                          <XCircle size={12} /> {checks.ebird.message}
                        </span>
                      )}
                    </div>
                  )}
                  {detail && (
                    <pre
                      className="mono"
                      style={{ marginTop: 8, fontSize: 10.5, whiteSpace: "pre-wrap", wordBreak: "break-word", background: "var(--surface-2)", padding: 10, borderRadius: 8, maxHeight: 260, overflow: "auto" }}
                    >
                      {JSON.stringify(detail, null, 2)}
                    </pre>
                  )}
                </div>
              </div>
            </div>
            <div className="notice" style={{ opacity: 0.8 }}>
              <Wifi size={14} />
              <div>
                <strong>Sin clave (GBIF / Wikipedia):</strong> comprueba si tu red las alcanza.
                <div className="row gap-6" style={{ marginTop: 8, flexWrap: "wrap" }}>
                  <button className="btn btn-sm btn-outline" disabled={checks.gbif?.loading} onClick={() => check("gbif")}>
                    <RefreshCw size={12} /> {checks.gbif?.loading ? "…" : "Probar GBIF"}
                  </button>
                  <button className="btn btn-sm btn-outline" disabled={checks.wikipedia?.loading} onClick={() => check("wikipedia")}>
                    <RefreshCw size={12} /> {checks.wikipedia?.loading ? "…" : "Probar Wikipedia"}
                  </button>
                </div>
                {(["gbif", "wikipedia"] as const).map((src) =>
                  checks[src] && !checks[src].loading ? (
                    <div key={src} style={{ marginTop: 8, fontSize: 11.5 }}>
                      {checks[src].ok ? (
                        <span className="row gap-6" style={{ color: "var(--accent)" }}>
                          <CheckCircle2 size={12} /> {src === "gbif" ? "GBIF" : "Wikipedia"} responde.
                        </span>
                      ) : (
                        <span className="row gap-6" style={{ color: "var(--warn, #b45309)" }}>
                          <XCircle size={12} /> {checks[src].message}
                        </span>
                      )}
                    </div>
                  ) : null,
                )}
              </div>
            </div>
            <div className="notice" style={{ opacity: 0.8 }}>
              <Info size={14} />
              <div>
                <strong>IUCN:</strong> requiere clave de API y no está integrada. El estado de
                conservación puede introducirse a mano.
              </div>
            </div>
          </div>
        </section>

        {/* privacidad / acceso */}
        <section className="card card-pad">
          <div className="panel-title" style={{ marginBottom: 16 }}>
            <span className="row gap-8"><ShieldCheck size={15} style={{ color: "var(--accent)" }} /> Acceso y privacidad</span>
          </div>
          <div className="stack gap-12">
            <div className="row-between">
              <div>
                <div style={{ fontSize: 13.5, fontWeight: 600 }}>Protección con token</div>
                <div className="muted" style={{ fontSize: 12 }}>
                  {data.api_protected
                    ? "El servidor exige token en las peticiones a la API."
                    : "Sin token: la app confía en tu red privada (LAN / Tailscale). Recomendado definir API_TOKEN en .env."}
                </div>
              </div>
              <button className="btn btn-sm btn-outline" onClick={() => setShowToken(true)}>
                <KeyRound size={13} /> Configurar
              </button>
            </div>
            <div className="notice">
              <Info size={14} />
              <div>
                Esta aplicación es de un único usuario y no se expone a Internet. El acceso debe
                hacerse por la IP local o la red Tailscale, sin abrir puertos en el router.
              </div>
            </div>
          </div>
        </section>

        {/* caché offline */}
        <section className="card card-pad">
          <div className="panel-title" style={{ marginBottom: 16 }}>Datos locales (offline)</div>
          <div className="row-between">
            <div>
              <div style={{ fontSize: 13.5, fontWeight: 600 }}>Caché de fichas</div>
              <div className="muted" style={{ fontSize: 12 }}>
                Guarda las fichas consultadas para leerlas sin conexión. Borrarla no elimina datos del
                servidor.
              </div>
            </div>
            <button
              className="btn btn-sm btn-outline"
              onClick={async () => {
                await clearCache();
                setCleared(true);
                setTimeout(() => setCleared(false), 2500);
              }}
            >
              <Trash2 size={13} /> {cleared ? "Borrada" : "Vaciar caché"}
            </button>
          </div>
        </section>

        <div className="row-between" style={{ padding: "10px 4px", color: "var(--ink-4)", fontSize: 11.5 }}>
          <span>{data.app.name} v{data.app.version}</span>
          <span className="mono">región base: {data.region.region}, {data.region.country}</span>
        </div>
      </div>

      <Modal
        open={showToken}
        onClose={() => setShowToken(false)}
        title="Token de API"
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setShowToken(false)}>Cancelar</button>
            <button className="btn btn-primary" onClick={saveToken}>Guardar</button>
          </>
        }
      >
        <Notice>
          Pega aquí el mismo valor que configuraste en <code className="mono">API_TOKEN</code> del
          archivo <code className="mono">.env</code> del servidor. Se guarda solo en este navegador.
        </Notice>
        <Field label="Token">
          <input className="input" value={token} onChange={(e) => setToken(e.target.value)} placeholder="(vacío = sin token)" />
        </Field>
      </Modal>
    </div>
  );
}

function BackupRow({ icon, title, desc, action }: { icon: React.ReactNode; title: string; desc: string; action: React.ReactNode }) {
  return (
    <div className="row-between gap-12" style={{ padding: "10px 0", borderBottom: "1px solid var(--line)" }}>
      <div className="row gap-10" style={{ minWidth: 0 }}>
        <div style={{ width: 32, height: 32, borderRadius: 9, background: "var(--surface-2)", display: "grid", placeItems: "center", color: "var(--ink-2)", flex: "none" }}>
          {icon}
        </div>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 13, fontWeight: 600 }}>{title}</div>
          <div className="muted" style={{ fontSize: 11.5 }}>{desc}</div>
        </div>
      </div>
      {action}
    </div>
  );
}

function InstructionsButton() {
  const [open, setOpen] = useState(false);
  const [info, setInfo] = useState<any>(null);
  useEffect(() => {
    if (open && !info) api.get<any>("/api/backup/database").then(setInfo).catch(() => {});
  }, [open, info]);
  return (
    <>
      <button className="btn btn-sm btn-outline" onClick={() => setOpen(true)}>Ver comandos</button>
      <Modal open={open} onClose={() => setOpen(false)} title="Copia de seguridad de PostgreSQL">
        {!info ? (
          <Spinner />
        ) : (
          <div className="stack gap-12">
            <Field label="Crear copia">
              <code className="mono" style={{ background: "var(--surface-2)", padding: 10, borderRadius: 8, fontSize: 11.5, display: "block", whiteSpace: "pre-wrap" }}>
                {info.instructions.postgres}
              </code>
            </Field>
            <Field label="Restaurar">
              <code className="mono" style={{ background: "var(--surface-2)", padding: 10, borderRadius: 8, fontSize: 11.5, display: "block", whiteSpace: "pre-wrap" }}>
                {info.instructions.restore}
              </code>
            </Field>
            <Notice>{info.instructions.images}</Notice>
          </div>
        )}
      </Modal>
    </>
  );
}
