import { useEffect, useMemo, useState } from "react";
import { useSearchParams, Link, useNavigate } from "react-router-dom";
import { Search, SlidersHorizontal, X, Lock, Check, Plus, LayoutGrid, Rows3 } from "lucide-react";
import clsx from "clsx";
import { api } from "../lib/api";
import type { GroupT, Page, SpeciesSummary } from "../lib/types";
import { SpeciesCard } from "../components/SpeciesCard";
import { RarityBadge, Spinner, Empty, RARITY_LIST } from "../components/ui";

const SORT_OPTIONS = [
  { value: "name", label: "Nombre" },
  { value: "scientific", label: "Nombre científico" },
  { value: "recent", label: "Descubrimiento reciente" },
  { value: "rarity", label: "Rareza" },
];

export function Pokedex() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [groups, setGroups] = useState<GroupT[]>([]);
  const [data, setData] = useState<Page<SpeciesSummary> | null>(null);
  const [loading, setLoading] = useState(true);
  const [showFilters, setShowFilters] = useState(false);

  const q = params.get("q") ?? "";
  const group = params.get("group") ?? "";
  const status = params.get("status") ?? "";
  const rarity = params.get("rarity") ?? "";
  const sort = params.get("sort") ?? "name";
  const view = params.get("view") ?? "grid";
  const page = Number(params.get("page") ?? 1);

  useEffect(() => {
    api.get<GroupT[]>("/api/groups").then(setGroups).catch(() => setGroups([]));
  }, []);

  const queryString = useMemo(() => {
    const p = new URLSearchParams();
    if (q) p.set("q", q);
    if (group) p.set("group", group);
    if (status) p.set("status", status);
    if (rarity) p.set("rarity", rarity);
    p.set("sort", sort);
    p.set("page", String(page));
    p.set("page_size", "24");
    return p.toString();
  }, [q, group, status, rarity, sort, page]);

  useEffect(() => {
    setLoading(true);
    api
      .get<Page<SpeciesSummary>>(`/api/species?${queryString}`)
      .then(setData)
      .catch(() => setData({ items: [], total: 0, page: 1, page_size: 24 }))
      .finally(() => setLoading(false));
  }, [queryString]);

  const [search, setSearch] = useState(q);
  useEffect(() => setSearch(q), [q]);

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== "page") next.delete("page");
    setParams(next, { replace: true });
  };

  const activeFilterCount = [group, status, rarity].filter(Boolean).length;
  const totalPages = data ? Math.ceil(data.total / data.page_size) : 0;

  return (
    <div className="page page-wide">
      <div className="page-head">
        <div>
          <div className="eyebrow" style={{ marginBottom: 8 }}>Colección</div>
          <h1 className="page-title">
            La <em>Pokédex</em>
          </h1>
          <p className="page-sub">
            {data
              ? `${data.total} especie${data.total === 1 ? "" : "s"} ${
                  status === "discovered" ? "descubiertas" : status === "undiscovered" ? "por descubrir" : "en tu catálogo"
                }${q ? ` para «${q}»` : ""}.`
              : "Cargando catálogo…"}
          </p>
        </div>
        <Link to="/anadir" className="btn btn-primary">
          <Plus size={15} /> Añadir especie
        </Link>
      </div>

      {/* buscador + filtros */}
      <div className="card card-pad" style={{ marginBottom: 20, padding: "14px 16px" }}>
        <div className="row gap-10" style={{ flexWrap: "wrap" }}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setParam("q", search.trim());
            }}
            className="topbar-search"
            style={{ flex: 1, maxWidth: "none", background: "var(--surface-2)" }}
          >
            <Search size={15} style={{ color: "var(--ink-4)" }} />
            <input
              placeholder="Buscar por nombre común, científico o familia…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search && (
              <button
                type="button"
                className="btn btn-icon"
                style={{ width: 22, height: 22, border: "none", background: "transparent" }}
                onClick={() => {
                  setSearch("");
                  setParam("q", "");
                }}
              >
                <X size={13} />
              </button>
            )}
          </form>

          <div className="toolbar">
            <button
              className={clsx("chip", status === "discovered" && "active")}
              onClick={() => setParam("status", status === "discovered" ? "" : "discovered")}
            >
              <Check size={12} /> Descubiertas
            </button>
            <button
              className={clsx("chip", status === "undiscovered" && "active")}
              onClick={() => setParam("status", status === "undiscovered" ? "" : "undiscovered")}
            >
              <Lock size={12} /> Por descubrir
            </button>
            <button
              className={clsx("chip", showFilters && "active")}
              onClick={() => setShowFilters((v) => !v)}
            >
              <SlidersHorizontal size={12} /> Filtros
              {activeFilterCount > 0 && ` (${activeFilterCount})`}
            </button>
            <div className="row gap-4" style={{ background: "var(--surface-2)", borderRadius: 999, padding: 3 }}>
              <button
                className={clsx("btn btn-icon", view === "grid" && "btn-primary")}
                style={{ width: 30, height: 30, border: "none" }}
                onClick={() => setParam("view", "grid")}
                title="Cuadrícula"
              >
                <LayoutGrid size={14} />
              </button>
              <button
                className={clsx("btn btn-icon", view === "list" && "btn-primary")}
                style={{ width: 30, height: 30, border: "none" }}
                onClick={() => setParam("view", "list")}
                title="Lista"
              >
                <Rows3 size={14} />
              </button>
            </div>
          </div>
        </div>

        {showFilters && (
          <div className="stack gap-14" style={{ marginTop: 16, paddingTop: 16, borderTop: "1px solid var(--line)" }}>
            <div className="stack gap-8">
              <span className="tiny">Grupo animal</span>
              <div className="toolbar">
                <button className={clsx("chip", !group && "active")} onClick={() => setParam("group", "")}>
                  Todos
                </button>
                {groups.map((g) => (
                  <button
                    key={g.slug}
                    className={clsx("chip", group === g.slug && "active")}
                    onClick={() => setParam("group", g.slug)}
                  >
                    {g.name_es}
                    <span style={{ opacity: 0.6, fontSize: 11 }}>{g.species_count}</span>
                  </button>
                ))}
              </div>
            </div>
            <div className="stack gap-8">
              <span className="tiny">Rareza</span>
              <div className="toolbar">
                <button className={clsx("chip", !rarity && "active")} onClick={() => setParam("rarity", "")}>
                  Cualquiera
                </button>
                {RARITY_LIST.map((r) => (
                  <button
                    key={r}
                    className={clsx("chip", rarity === r && "active")}
                    onClick={() => setParam("rarity", r)}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </div>
            <div className="stack gap-8">
              <span className="tiny">Ordenar por</span>
              <div className="toolbar">
                {SORT_OPTIONS.map((o) => (
                  <button
                    key={o.value}
                    className={clsx("chip", sort === o.value && "active")}
                    onClick={() => setParam("sort", o.value)}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </div>
            {activeFilterCount > 0 && (
              <button
                className="btn btn-sm btn-ghost"
                style={{ alignSelf: "flex-start" }}
                onClick={() => {
                  const next = new URLSearchParams();
                  if (q) next.set("q", q);
                  if (view) next.set("view", view);
                  setParams(next);
                }}
              >
                <X size={13} /> Limpiar filtros
              </button>
            )}
          </div>
        )}
      </div>

      {loading ? (
        <Spinner label="Consultando la Pokédex…" />
      ) : !data || data.items.length === 0 ? (
        <div className="card">
          <Empty
            icon={<Search size={22} />}
            title="No hay especies que coincidan"
            action={
              <Link to="/anadir" className="btn btn-primary btn-sm">
                <Plus size={14} /> Añadir especie
              </Link>
            }
          >
            {q
              ? `No encontramos «${q}» en tu catálogo. Puedes buscarla en GBIF y añadirla.`
              : "Tu Pokédex está vacía. Empieza añadiendo una especie."}
          </Empty>
        </div>
      ) : view === "list" ? (
        <div className="card" style={{ overflow: "hidden" }}>
          <table className="table">
            <thead>
              <tr>
                <th style={{ width: 52 }} />
                <th>Especie</th>
                <th>Grupo</th>
                <th>Rareza</th>
                <th>Estado</th>
                <th>Descubierta</th>
              </tr>
            </thead>
            <tbody>
              {data.items.map((s) => (
                <tr key={s.id} style={{ cursor: "pointer" }} onClick={() => navigate(`/pokedex/${s.id}`)}>
                  <td>
                    <div style={{ width: 38, height: 38, borderRadius: 9, overflow: "hidden", background: "var(--surface-2)" }}>
                      {s.primary_thumb_url && (
                        <img src={s.primary_thumb_url} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", filter: s.discovered ? "none" : "grayscale(1) opacity(.5)" }} />
                      )}
                    </div>
                  </td>
                  <td>
                    <div style={{ fontWeight: 600, color: "var(--ink)" }}>{s.name_es || s.scientific_name}</div>
                    <div className="sci" style={{ fontSize: 11.5 }}>{s.scientific_name}</div>
                  </td>
                  <td>{s.family_name || "—"}</td>
                  <td><RarityBadge rarity={s.rarity_category} manual={s.rarity_is_manual} size="sm" /></td>
                  <td>
                    {s.discovered ? (
                      <span className="badge badge-accent"><Check size={10} /> descubierta</span>
                    ) : (
                      <span className="badge badge-outline"><Lock size={10} /> oculta</span>
                    )}
                  </td>
                  <td className="mono" style={{ fontSize: 12 }}>
                    {s.first_discovery_date ? new Date(s.first_discovery_date).toLocaleDateString("es-ES") : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div
          style={{
            display: "grid",
            // Vitrina: menos columnas que antes para que la ilustración mande.
            gridTemplateColumns: "repeat(auto-fill, minmax(196px, 1fr))",
            gap: 22,
          }}
        >
          {data.items.map((s) => (
            <SpeciesCard key={s.id} species={s} />
          ))}
        </div>
      )}

      {totalPages > 1 && (
        <div className="row" style={{ justifyContent: "center", marginTop: 28, gap: 6 }}>
          <button className="btn btn-sm btn-outline" disabled={page <= 1} onClick={() => setParam("page", String(page - 1))}>
            Anterior
          </button>
          <span className="mono muted" style={{ fontSize: 12, padding: "0 10px" }}>
            {page} / {totalPages}
          </span>
          <button
            className="btn btn-sm btn-outline"
            disabled={page >= totalPages}
            onClick={() => setParam("page", String(page + 1))}
          >
            Siguiente
          </button>
        </div>
      )}
    </div>
  );
}
