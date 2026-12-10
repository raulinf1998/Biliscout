import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Target, Plus, Trash2, Check, Search, X, ChevronRight, ListChecks } from "lucide-react";
import { api, ApiError } from "../lib/api";
import type { SpeciesSummary, TargetListT } from "../lib/types";
import { Spinner, Empty, ProgressBar, Modal, Field, LoadingButton, RarityBadge } from "../components/ui";

export function Targets() {
  const [lists, setLists] = useState<TargetListT[]>([]);
  const [loading, setLoading] = useState(true);
  const [active, setActive] = useState<number | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [deleteId, setDeleteId] = useState<number | null>(null);

  const load = () => {
    api
      .get<TargetListT[]>("/api/target-lists")
      .then((l) => {
        setLists(l);
        if (l.length && active === null) setActive(l[0].id);
      })
      .catch(() => setLists([]))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const removeList = async (id: number) => {
    await api.del(`/api/target-lists/${id}`);
    if (active === id) setActive(null);
    load();
  };

  if (loading) return <Spinner label="Cargando objetivos…" />;

  const current = lists.find((l) => l.id === active) ?? lists[0] ?? null;
  const totalPending = lists.reduce((acc, l) => acc + (l.total - l.completed), 0);

  return (
    <div className="page page-wide">
      <div className="page-head">
        <div>
          <div className="eyebrow" style={{ marginBottom: 8 }}>Planificación</div>
          <h1 className="page-title">
            Listas de <em>objetivos</em>
          </h1>
          <p className="page-sub">
            Las especies que quieres encontrar. Se marcan como completadas automáticamente cuando las
            descubres.{" "}
            {totalPending > 0 && <strong>{totalPending} especies pendientes en total.</strong>}
          </p>
        </div>
        <button className="btn btn-primary" onClick={() => setShowCreate(true)}>
          <Plus size={15} /> Nueva lista
        </button>
      </div>

      {lists.length === 0 ? (
        <div className="card">
          <Empty
            icon={<Target size={22} />}
            title="Aún no tienes listas"
            action={<button className="btn btn-primary btn-sm" onClick={() => setShowCreate(true)}><Plus size={14} /> Crear la primera</button>}
          >
            Ejemplos: «Aves que quiero ver en Asturias», «Especies raras de Europa», «Animales que
            quiero fotografiar».
          </Empty>
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "300px minmax(0, 1fr)", gap: 20, alignItems: "start" }} className="targets-split">
          <aside className="stack gap-10">
            {lists.map((l) => (
              <button
                key={l.id}
                onClick={() => setActive(l.id)}
                className="card"
                style={{
                  padding: "14px 15px",
                  textAlign: "left",
                  cursor: "pointer",
                  borderColor: current?.id === l.id ? "var(--accent)" : "var(--line)",
                  background: current?.id === l.id ? "var(--accent-soft)" : "var(--card)",
                  width: "100%",
                }}
              >
                <div className="row-between">
                  <span style={{ fontWeight: 600, fontSize: 13.5 }}>{l.name}</span>
                  <span className="mono muted" style={{ fontSize: 11 }}>{l.completed}/{l.total}</span>
                </div>
                <div style={{ marginTop: 9 }}><ProgressBar value={l.progress} /></div>
                {l.description && (
                  <div className="muted clamp-1" style={{ fontSize: 11, marginTop: 7 }}>{l.description}</div>
                )}
              </button>
            ))}
          </aside>

          {current && (
            <section className="card">
              <div style={{ padding: "18px 20px", borderBottom: "1px solid var(--line)" }}>
                <div className="row-between gap-10" style={{ flexWrap: "wrap" }}>
                  <div>
                    <div className="serif" style={{ fontSize: 23 }}>{current.name}</div>
                    {current.description && (
                      <p className="muted" style={{ fontSize: 12.5, marginTop: 3 }}>{current.description}</p>
                    )}
                  </div>
                  <div className="row gap-8">
                    <span className="badge badge-accent">
                      {current.progress.toFixed(0)}% completada
                    </span>
                    <button className="btn btn-sm btn-ghost" onClick={() => setDeleteId(current.id)}>
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
                <div style={{ marginTop: 13 }}><ProgressBar value={current.progress} large /></div>
              </div>

              <AddSpeciesToList listId={current.id} onAdded={load} existing={current.items.map((i) => i.species_id)} />

              {current.items.length === 0 ? (
                <Empty icon={<ListChecks size={22} />} title="Lista vacía">
                  Añade especies desde el buscador de arriba.
                </Empty>
              ) : (
                <div style={{ padding: "6px 12px 14px" }}>
                  {current.items.map((item) => (
                    <div
                      key={item.id}
                      className="row gap-10"
                      style={{ padding: "9px 8px", borderBottom: "1px solid var(--line)" }}
                    >
                      <div
                        style={{
                          width: 22, height: 22, borderRadius: "50%", flex: "none",
                          display: "grid", placeItems: "center",
                          border: item.completed_on ? "none" : "1.5px solid var(--line-strong)",
                          background: item.completed_on ? "var(--accent)" : "transparent",
                          color: item.completed_on ? "var(--accent-ink)" : "transparent",
                        }}
                      >
                        <Check size={12} />
                      </div>
                      <Link to={`/pokedex/${item.species_id}`} style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontSize: 13.5, fontWeight: 500, textDecoration: item.completed_on ? "line-through" : "none", opacity: item.completed_on ? 0.6 : 1 }}>
                          {item.species?.name_es || item.species?.scientific_name}
                        </div>
                        <div className="sci" style={{ fontSize: 11.5 }}>
                          {item.species?.scientific_name}
                          {item.completed_on && ` · descubierta el ${new Date(item.completed_on).toLocaleDateString("es-ES")}`}
                        </div>
                      </Link>
                      <RarityBadge rarity={item.species?.rarity_category} size="sm" />
                      <button
                        className="btn btn-icon"
                        style={{ width: 26, height: 26 }}
                        onClick={async () => {
                          await api.del(`/api/target-lists/${current.id}/items/${item.id}`);
                          load();
                        }}
                      >
                        <X size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      <CreateListModal open={showCreate} onClose={() => setShowCreate(false)} onCreated={() => { setShowCreate(false); load(); }} />

      <Modal
        open={deleteId !== null}
        onClose={() => setDeleteId(null)}
        title="Eliminar lista"
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setDeleteId(null)}>Cancelar</button>
            <button className="btn btn-danger" onClick={() => { if (deleteId) removeList(deleteId); setDeleteId(null); }}>
              Eliminar
            </button>
          </>
        }
      >
        <p style={{ fontSize: 13.5 }}>
          ¿Seguro que quieres eliminar esta lista? Las especies seguirán en tu Pokédex; solo se
          borra la lista de objetivos.
        </p>
      </Modal>

      <style>{`@media (max-width: 900px) { .targets-split { grid-template-columns: 1fr !important; } }`}</style>
    </div>
  );
}

function AddSpeciesToList({
  listId, onAdded, existing,
}: { listId: number; onAdded: () => void; existing: number[] }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SpeciesSummary[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [manualName, setManualName] = useState("");

  // `existing` llega como array nuevo en cada render del padre: se estabiliza
  // con una clave derivada para que el efecto no se dispare en bucle.
  const existingKey = existing.join(",");

  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) {
      setResults((prev) => (prev.length === 0 ? prev : []));
      return;
    }
    setLoading(true);
    const ids = existingKey ? existingKey.split(",").map(Number) : [];
    const t = setTimeout(() => {
      api
        .get<{ items: SpeciesSummary[] }>(`/api/species?q=${encodeURIComponent(term)}&page_size=8`)
        .then((r) => setResults(r.items.filter((s) => !ids.includes(s.id))))
        .catch(() => setResults([]))
        .finally(() => setLoading(false));
    }, 220);
    return () => clearTimeout(t);
  }, [query, existingKey]);

  const add = async (speciesId?: number, scientificName?: string) => {
    try {
      await api.post(`/api/target-lists/${listId}/items`, {
        species_id: speciesId ?? null,
        scientific_name: scientificName ?? null,
      });
      setQuery("");
      setManualName("");
      setResults([]);
      setOpen(false);
      onAdded();
    } catch (e) {
      alert((e as ApiError).message);
    }
  };

  return (
    <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--line)", position: "relative" }}>
      <div className="row gap-8">
        <div className="row gap-8" style={{ flex: 1, background: "var(--surface-2)", borderRadius: 999, padding: "7px 14px", border: "1px solid var(--line)" }}>
          <Search size={14} style={{ color: "var(--ink-4)" }} />
          <input
            value={query}
            onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
            onFocus={() => setOpen(true)}
            placeholder="Añadir especie de tu catálogo…"
            style={{ border: "none", background: "none", outline: "none", flex: 1, fontSize: 13, color: "var(--ink)", fontFamily: "inherit" }}
          />
        </div>
        <button className="btn btn-sm btn-outline" onClick={() => add(undefined, manualName || query)} disabled={!query.trim() && !manualName.trim()} title="Añadir por nombre científico (la crea si no existe)">
          <Plus size={13} /> Crear
        </button>
      </div>

      {open && query.trim().length >= 2 && (
        <div className="card" style={{ position: "absolute", zIndex: 20, left: 20, right: 20, top: 62, maxHeight: 280, overflow: "auto", boxShadow: "var(--shadow)" }}>
          {loading ? (
            <div style={{ padding: 14 }}><Spinner /></div>
          ) : results.length === 0 ? (
            <div style={{ padding: 14, fontSize: 12.5, color: "var(--ink-3)" }}>
              No está en tu catálogo. Pulsa <strong>Crear</strong> para añadirla como objetivo pendiente
              con el nombre «{query}».
            </div>
          ) : (
            results.map((s) => (
              <button
                key={s.id}
                onClick={() => add(s.id)}
                className="row-between"
                style={{ width: "100%", padding: "10px 14px", borderBottom: "1px solid var(--line)", background: "none", border: "none", cursor: "pointer", textAlign: "left" }}
              >
                <div>
                  <div style={{ fontSize: 13, fontWeight: 500 }}>{s.name_es || s.scientific_name}</div>
                  <div className="sci" style={{ fontSize: 11 }}>{s.scientific_name}</div>
                </div>
                <ChevronRight size={14} style={{ color: "var(--ink-4)" }} />
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}

function CreateListModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: () => void }) {
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    if (!name.trim()) return;
    setSaving(true);
    try {
      await api.post("/api/target-lists", { name: name.trim(), description: desc || null });
      setName("");
      setDesc("");
      onCreated();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Nueva lista de objetivos"
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose}>Cancelar</button>
          <LoadingButton className="btn btn-primary" loading={saving} onClick={save}>Crear lista</LoadingButton>
        </>
      }
    >
      <Field label="Nombre de la lista">
        <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Aves que quiero ver en Asturias" autoFocus />
      </Field>
      <Field label="Descripción (opcional)">
        <textarea className="textarea" value={desc} onChange={(e) => setDesc(e.target.value)} />
      </Field>
    </Modal>
  );
}
