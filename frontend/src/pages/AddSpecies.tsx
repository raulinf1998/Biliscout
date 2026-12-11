import { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Search, Download, PenLine, Check, Globe2, Database,
  ChevronRight, ArrowLeft, Sparkles, Loader2,
} from "lucide-react";
import { api, ApiError } from "../lib/api";
import type { ExternalCandidate, GroupT, SpeciesDetail } from "../lib/types";
import { Notice, Field, LoadingButton, Spinner, Empty, Badge, Modal } from "../components/ui";
import { DiscoveryForm } from "../components/DiscoveryForm";
import { useEffect } from "react";

type Mode = "search" | "manual";

// Los nombres técnicos del backend no se enseñan nunca al usuario.
const FIELD_LABELS: Record<string, string> = {
  name_es: "nombre en español",
  name_en: "nombre en inglés",
  description: "descripción",
  family_name: "familia",
  order_name: "orden",
  class_name: "clase",
  phylum_name: "filo",
  kingdom_name: "reino",
  genus: "género",
  rank: "rango taxonómico",
  scientific_name: "nombre científico",
  canonical_name: "nombre canónico",
};

export function AddSpecies() {
  const navigate = useNavigate();
  const [mode, setMode] = useState<Mode>("search");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<ExternalCandidate[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchErrors, setSearchErrors] = useState<{ source: string; message: string }[]>([]);
  const [ebirdEnabled, setEbirdEnabled] = useState<boolean | null>(null);
  const [searchInfo, setSearchInfo] = useState<string | null>(null);
  const [selected, setSelected] = useState<ExternalCandidate | null>(null);
  const [preview, setPreview] = useState<any | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  const [imported, setImported] = useState<SpeciesDetail | null>(null);
  const [showQuickDiscovery, setShowQuickDiscovery] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [groups, setGroups] = useState<GroupT[]>([]);

  useEffect(() => {
    api.get<GroupT[]>("/api/groups").then(setGroups).catch(() => {});
  }, []);

  const search = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (query.trim().length < 2) return;
    setSearching(true);
    setError(null);
    setSelected(null);
    setPreview(null);
    try {
      const res = await api.get<{
        candidates: ExternalCandidate[];
        errors: { source: string; message: string }[];
        sources: string[];
        ebird_enabled: boolean;
      }>(`/api/external/search?q=${encodeURIComponent(query.trim())}`);
      setResults(res.candidates);
      setSearchErrors(res.errors);
      setEbirdEnabled(res.ebird_enabled);
      const nGbif = res.candidates.filter((c) => c.source === "gbif").length;
      const nEbird = res.candidates.filter((c) => c.source === "ebird").length;
      setSearchInfo(
        `Consultadas: ${res.sources.join(", ") || "ninguna"} · GBIF: ${nGbif} resultado(s) · eBird: ${
          res.ebird_enabled
            ? `${nEbird} resultado(s)${
                nEbird === 0 && nGbif > 0
                  ? " (sin coincidencias propias; las repetidas ya salen vía GBIF)"
                  : ""
              }`
            : "no activado (sin clave)"
        }.`,
      );
    } catch (err) {
      setError((err as ApiError).message);
      setResults([]);
    } finally {
      setSearching(false);
    }
  };

  const loadPreview = async (cand: ExternalCandidate) => {
    setSelected(cand);
    setPreviewLoading(true);
    setError(null);
    setPreviewError(null);
    try {
      const p = await api.get<any>(`/api/external/preview/${cand.source}/${cand.external_id}`);
      setPreview(p);
    } catch (err) {
      setPreviewError((err as ApiError).message);
      setPreview(null);
    } finally {
      setPreviewLoading(false);
    }
  };

  const doImport = async () => {
    if (!selected) return;
    setImporting(true);
    setError(null);
    try {
      const species = await api.post<SpeciesDetail>(
        `/api/external/import/${selected.source}/${selected.external_id}`,
      );
      setImported(species);
    } catch (err) {
      setError((err as ApiError).message);
    } finally {
      setImporting(false);
    }
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow" style={{ marginBottom: 8 }}>Incorporar</div>
          <h1 className="page-title">
            Añadir una <em>especie</em>
          </h1>
          <p className="page-sub">
            Busca en fuentes científicas para rellenar la ficha automáticamente, o créala a mano si
            la especie no aparece.
          </p>
        </div>
      </div>

      <div className="toolbar" style={{ marginBottom: 22 }}>
        <button className={`chip ${mode === "search" ? "active" : ""}`} onClick={() => setMode("search")}>
          <Globe2 size={13} /> Búsqueda automática
        </button>
        <button className={`chip ${mode === "manual" ? "active" : ""}`} onClick={() => setMode("manual")}>
          <PenLine size={13} /> Creación manual
        </button>
      </div>

      {error && <div style={{ marginBottom: 16 }}><Notice tone="warn">{error}</Notice></div>}

      {mode === "search" ? (
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1.1fr)", gap: 20, alignItems: "start" }} className="add-split">
          {/* --- búsqueda --- */}
          <section className="card card-pad">
            <form onSubmit={search} className="row gap-8">
              <input
                className="input"
                placeholder="Ej.: pito real, Picus viridis, águila imperial…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                autoFocus
              />
              <button className="btn btn-primary" disabled={searching || query.trim().length < 2} type="submit">
                {searching ? <Loader2 size={15} style={{ animation: "spin 1s linear infinite" }} /> : <Search size={15} />}
              </button>
            </form>

            <p className="muted" style={{ fontSize: 11.5, marginTop: 10 }}>
              Consulta la taxonomía de <strong>GBIF</strong>
              {ebirdEnabled ? " y la de eBird" : ""}. También puedes pegar un identificador numérico
              de GBIF.
            </p>

            {searchInfo && (
              <div className="tiny" style={{ marginTop: 8, opacity: 0.85 }}>
                {searchInfo}
              </div>
            )}

            {searchErrors.length > 0 && (
              <div style={{ marginTop: 14 }} className="stack gap-6">
                {searchErrors.map((e) => (
                  <Notice key={e.source} tone="warn">
                    <strong>{e.source}:</strong> {e.message}
                  </Notice>
                ))}
              </div>
            )}

            <div style={{ marginTop: 20 }}>
              {searching ? (
                <Spinner label="Buscando en las fuentes…" />
              ) : results.length === 0 ? (
                <Empty icon={<Search size={22} />} title="Sin resultados todavía">
                  Escribe el nombre común o científico de una especie y pulsa buscar.
                </Empty>
              ) : (
                <div className="stack gap-8">
                  {results.map((c) => (
                    <button
                      key={`${c.source}-${c.external_id}`}
                      onClick={() => loadPreview(c)}
                      className="card"
                      style={{
                        padding: "12px 14px",
                        textAlign: "left",
                        cursor: "pointer",
                        display: "block",
                        width: "100%",
                        borderColor: selected?.external_id === c.external_id ? "var(--accent)" : "var(--line)",
                        background: selected?.external_id === c.external_id ? "var(--accent-soft)" : "var(--card)",
                      }}
                    >
                      <div className="row-between gap-10" style={{ flexWrap: "wrap" }}>
                        <div style={{ minWidth: 0 }}>
                          <div className="row gap-8" style={{ flexWrap: "wrap" }}>
                            <span style={{ fontWeight: 600, fontSize: 14 }}>
                              {c.name_es || c.scientific_name}
                            </span>
                            <Badge tone="outline">{c.source}</Badge>
                            {c.already_in_collection && <Badge tone="accent">ya en tu Pokédex</Badge>}
                          </div>
                          <div className="sci" style={{ fontSize: 12, marginTop: 2 }}>{c.scientific_name}</div>
                          <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>
                            {[c.family, c.order, c.name_en].filter(Boolean).join(" · ")}
                          </div>
                        </div>
                        <ChevronRight size={16} style={{ color: "var(--ink-4)", flex: "none" }} />
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* --- preview / import --- */}
          <section className="card" style={{ position: "sticky", top: 76 }}>
            {!selected ? (
              <div className="empty" style={{ padding: "70px 30px" }}>
                <div className="empty-icon"><Database size={22} /></div>
                <h3 style={{ fontSize: 18 }}>Vista previa de importación</h3>
                <p style={{ maxWidth: 320, fontSize: 13 }}>
                  Selecciona un resultado para ver exactamente qué datos se van a importar y de dónde
                  proceden. Nada se guarda sin tu confirmación.
                </p>
              </div>
            ) : previewLoading ? (
              <Spinner label="Consultando la ficha completa…" />
            ) : !preview ? (
              <div style={{ padding: 22 }}>
                <Notice tone="warn">
                  No se ha podido obtener la ficha de esta especie
                  {previewError ? `: ${previewError}` : "."} Puedes crearla manualmente.
                </Notice>
                <button className="btn btn-outline" style={{ marginTop: 12 }} onClick={() => setMode("manual")}>
                  <PenLine size={14} /> Crear a mano
                </button>
              </div>
            ) : (
              <>
                <div style={{ padding: "20px 22px 14px", borderBottom: "1px solid var(--line)" }}>
                  <div className="row-between">
                    <div>
                      <div className="serif" style={{ fontSize: 21 }}>
                        {preview.fields.name_es || preview.scientific_name}
                      </div>
                      <div className="sci" style={{ fontSize: 13 }}>{preview.scientific_name}</div>
                    </div>
                    <Badge tone="accent">{preview.source}</Badge>
                  </div>
                </div>

                <div style={{ padding: 22, maxHeight: "50vh", overflowY: "auto" }}>
                  <span className="label">Campos que se importarán</span>
                  <div className="stack gap-6" style={{ marginTop: 10 }}>
                    {Object.entries(preview.fields).map(([k, v]) => (
                      <div key={k} className="row-between" style={{ fontSize: 12, alignItems: "flex-start", gap: 12 }}>
                        <span className="muted" style={{ flex: "none", minWidth: 100 }}>
                          {FIELD_LABELS[k] ?? k}
                        </span>
                        <span style={{ textAlign: "right", color: "var(--ink-2)", maxWidth: "60%" }} className="clamp-2">
                          {String(v).slice(0, 160)}
                        </span>
                      </div>
                    ))}
                  </div>

                  {preview.warnings?.length > 0 && (
                    <div className="stack gap-6" style={{ marginTop: 16 }}>
                      {preview.warnings.map((w: string, i: number) => (
                        <Notice key={i}>{w}</Notice>
                      ))}
                    </div>
                  )}

                  {preview.missing?.length > 0 && (
                    <Notice tone="warn">
                      La fuente no aporta{" "}
                      <strong>
                        {preview.missing.map((k: string) => FIELD_LABELS[k] ?? k).join(", ")}
                      </strong>
                      . Podrás completarlo a mano tras importar y no se sobrescribirá después.
                    </Notice>
                  )}
                </div>

                <div className="modal-foot" style={{ borderTop: "1px solid var(--line)" }}>
                  <button className="btn btn-ghost" onClick={() => { setSelected(null); setPreview(null); }}>
                    <ArrowLeft size={14} /> Volver
                  </button>
                  <LoadingButton className="btn btn-primary" loading={importing} onClick={doImport}>
                    <Download size={15} /> Importar a la Pokédex
                  </LoadingButton>
                </div>
              </>
            )}
          </section>
        </div>
      ) : (
        <ManualForm groups={groups} onCreated={(id) => navigate(`/pokedex/${id}`)} />
      )}

      <Modal
        open={!!imported && !showQuickDiscovery}
        onClose={() => setImported(null)}
        title="Importación completada"
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setImported(null)}>Seguir buscando</button>
            <button className="btn btn-outline" onClick={() => setShowQuickDiscovery(true)}>
              <Sparkles size={14} /> Ya la he visto
            </button>
            <button className="btn btn-primary" onClick={() => imported && navigate(`/pokedex/${imported.id}`)}>
              Ver ficha <ChevronRight size={15} />
            </button>
          </>
        }
      >
        {imported && (
          <div className="stack gap-12" style={{ alignItems: "center", textAlign: "center", padding: "12px 0" }}>
            <div style={{ width: 56, height: 56, borderRadius: "50%", background: "var(--accent-soft)", color: "var(--accent)", display: "grid", placeItems: "center" }}>
              <Check size={26} />
            </div>
            <h3 className="serif" style={{ fontSize: 23 }}>
              {imported.name_es || imported.scientific_name} añadida
            </h3>
            <p className="muted" style={{ fontSize: 13 }}>
              La ficha se ha importado con datos de {preview?.source?.toUpperCase()}. Puedes
              completarla a mano y subir su ilustración desde su ficha.
            </p>
          </div>
        )}
      </Modal>

      {imported && (
        <DiscoveryForm
          open={showQuickDiscovery}
          onClose={() => { setShowQuickDiscovery(false); setImported(null); }}
          speciesId={imported.id}
          speciesName={imported.name_es || imported.scientific_name}
          onSaved={() => { setShowQuickDiscovery(false); navigate(`/pokedex/${imported.id}`); }}
        />
      )}

      <style>{`@media (max-width: 980px) { .add-split { grid-template-columns: 1fr !important; } }`}</style>
    </div>
  );
}

function ManualForm({ groups, onCreated }: { groups: GroupT[]; onCreated: (id: number) => void }) {
  const [form, setForm] = useState({
    name_es: "",
    scientific_name: "",
    name_en: "",
    group_id: "",
    family_name: "",
    order_name: "",
    class_name: "",
    description: "",
    habitat: "",
    feeding: "",
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const save = async () => {
    if (!form.scientific_name.trim()) {
      setError("El nombre científico es obligatorio (es el identificador único de la especie).");
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const species = await api.post<SpeciesDetail>("/api/species", {
        scientific_name: form.scientific_name.trim(),
        name_es: form.name_es || null,
        name_en: form.name_en || null,
        group_id: form.group_id ? Number(form.group_id) : null,
        family_name: form.family_name || null,
        order_name: form.order_name || null,
        class_name: form.class_name || null,
        description: form.description || null,
        habitat: form.habitat || null,
        feeding: form.feeding || null,
      });
      onCreated(species.id);
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="card card-pad" style={{ maxWidth: 720 }}>
      <div className="panel-title" style={{ marginBottom: 4 }}>Nueva especie manual</div>
      <p className="muted" style={{ fontSize: 12.5, marginBottom: 20 }}>
        Útil cuando la especie no aparece en las fuentes externas o es una subespecie. Puedes dejar
        campos vacíos: no se inventará información.
      </p>

      {error && <div style={{ marginBottom: 14 }}><Notice tone="warn">{error}</Notice></div>}

      <div className="form-section">
        <div className="grid-2">
          <Field label="Nombre común (español)">
            <input className="input" value={form.name_es} onChange={(e) => set("name_es", e.target.value)} placeholder="Pito real" />
          </Field>
          <Field label="Nombre común (inglés)">
            <input className="input" value={form.name_en} onChange={(e) => set("name_en", e.target.value)} placeholder="European Green Woodpecker" />
          </Field>
        </div>
        <Field label="Nombre científico *">
          <input className="input" value={form.scientific_name} onChange={(e) => set("scientific_name", e.target.value)} placeholder="Picus viridis" />
        </Field>
        <div className="grid-3">
          <Field label="Grupo animal">
            <select className="select" value={form.group_id} onChange={(e) => set("group_id", e.target.value)}>
              <option value="">Sin asignar</option>
              {groups.map((g) => (
                <option key={g.id} value={g.id}>{g.name_es}</option>
              ))}
            </select>
          </Field>
          <Field label="Familia">
            <input className="input" value={form.family_name} onChange={(e) => set("family_name", e.target.value)} placeholder="Picidae" />
          </Field>
          <Field label="Orden">
            <input className="input" value={form.order_name} onChange={(e) => set("order_name", e.target.value)} placeholder="Piciformes" />
          </Field>
        </div>
      </div>

      <div className="form-section">
        <Field label="Descripción">
          <textarea className="textarea" value={form.description} onChange={(e) => set("description", e.target.value)} />
        </Field>
        <div className="grid-2">
          <Field label="Hábitat">
            <textarea className="textarea" value={form.habitat} onChange={(e) => set("habitat", e.target.value)} />
          </Field>
          <Field label="Alimentación">
            <textarea className="textarea" value={form.feeding} onChange={(e) => set("feeding", e.target.value)} />
          </Field>
        </div>
      </div>

      <div className="row" style={{ justifyContent: "flex-end", marginTop: 20 }}>
        <LoadingButton className="btn btn-primary" loading={saving} onClick={save}>
          <Check size={15} /> Crear especie
        </LoadingButton>
      </div>
    </section>
  );
}
