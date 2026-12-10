import { useEffect, useState } from "react";
import { Filter, X, MapPin } from "lucide-react";
import clsx from "clsx";
import { api } from "../lib/api";
import { DiscoveryMap } from "../components/DiscoveryMap";
import { Notice } from "../components/ui";

interface FiltersData {
  countries: string[];
  regions: string[];
  years: number[];
  groups: { slug: string; name_es: string }[];
  rarities: string[];
}

export function MapPage() {
  const [filters, setFilters] = useState<FiltersData | null>(null);
  const [sel, setSel] = useState<{ group?: string; country?: string; region?: string; year?: number; rarity?: string }>({});
  const [showFilters, setShowFilters] = useState(true);

  useEffect(() => {
    api.get<FiltersData>("/api/discoveries/filters").then(setFilters).catch(() => {});
  }, []);

  const activeCount = Object.values(sel).filter(Boolean).length;
  const setF = (k: string, v: any) => setSel((s) => ({ ...s, [k]: s[k as keyof typeof s] === v ? undefined : v }));

  return (
    <div className="page page-wide" style={{ paddingBottom: 24 }}>
      <div className="page-head" style={{ marginBottom: 18 }}>
        <div>
          <div className="eyebrow" style={{ marginBottom: 8 }}>Geografía</div>
          <h1 className="page-title">
            Mis <em>descubrimientos</em>
          </h1>
          <p className="page-sub">
            Cada punto es un lugar donde registraste una especie. Filtra por grupo, país, región, año
            o rareza.
          </p>
        </div>
        <button className="btn btn-outline only-mobile" onClick={() => setShowFilters((v) => !v)}>
          <Filter size={14} /> Filtros {activeCount > 0 && `(${activeCount})`}
        </button>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: showFilters ? "260px minmax(0, 1fr)" : "1fr", gap: 18, alignItems: "start" }} className="map-split">
        {showFilters && filters && (
          <aside className="card card-pad stack gap-16" style={{ position: "sticky", top: 76 }}>
            <div className="row-between">
              <span className="label" style={{ margin: 0 }}>Filtros</span>
              {activeCount > 0 && (
                <button className="btn btn-sm btn-ghost" onClick={() => setSel({})}>
                  <X size={12} /> limpiar
                </button>
              )}
            </div>

            <FilterGroup label="Grupo">
              {filters.groups.map((g) => (
                <button key={g.slug} className={clsx("chip", sel.group === g.slug && "active")} onClick={() => setF("group", g.slug)}>
                  {g.name_es}
                </button>
              ))}
            </FilterGroup>

            {filters.countries.length > 0 && (
              <FilterGroup label="País">
                {filters.countries.map((c) => (
                  <button key={c} className={clsx("chip", sel.country === c && "active")} onClick={() => setF("country", c)}>
                    {c}
                  </button>
                ))}
              </FilterGroup>
            )}

            {filters.regions.length > 0 && (
              <FilterGroup label="Región">
                {filters.regions.map((r) => (
                  <button key={r} className={clsx("chip", sel.region === r && "active")} onClick={() => setF("region", r)}>
                    {r}
                  </button>
                ))}
              </FilterGroup>
            )}

            {filters.years.length > 0 && (
              <FilterGroup label="Año">
                {filters.years.map((y) => (
                  <button key={y} className={clsx("chip", sel.year === y && "active")} onClick={() => setF("year", y)}>
                    {y}
                  </button>
                ))}
              </FilterGroup>
            )}

            <FilterGroup label="Rareza">
              {filters.rarities.map((r) => (
                <button key={r} className={clsx("chip", sel.rarity === r && "active")} onClick={() => setF("rarity", r)}>
                  {r}
                </button>
              ))}
            </FilterGroup>
          </aside>
        )}

        <div className="card" style={{ overflow: "hidden" }}>
          <div className="row-between" style={{ padding: "12px 16px", borderBottom: "1px solid var(--line)" }}>
            <div className="row gap-8" style={{ fontSize: 12.5, color: "var(--ink-3)" }}>
              <MapPin size={13} />
              {activeCount > 0 ? `${activeCount} filtro${activeCount > 1 ? "s" : ""} activo${activeCount > 1 ? "s" : ""}` : "Todos los descubrimientos"}
            </div>
            <div className="row gap-6">
              {[
                ["común", "#7d8f6a"], ["poco común", "#9c9a5f"], ["raro", "#b5863f"],
                ["muy raro", "#a35f42"], ["excepcional", "#8e3d4f"],
              ].map(([label, color]) => (
                <span key={label} className="row gap-4" style={{ fontSize: 10, color: "var(--ink-3)" }}>
                  <span style={{ width: 7, height: 7, borderRadius: "50%", background: color }} />
                  <span className="only-desktop-label">{label}</span>
                </span>
              ))}
            </div>
          </div>
          <div style={{ height: "calc(100vh - 300px)", minHeight: 460 }}>
            <DiscoveryMap filters={sel} height="100%" />
          </div>
        </div>
      </div>

      <div style={{ marginTop: 16 }}>
        <Notice>
          Los mapas usan <strong>OpenStreetMap</strong> como base cartográfica. Los puntos muestran
          únicamente dónde has registrado tú cada especie, no el área de distribución natural (que
          encontrarás en cada ficha).
        </Notice>
      </div>

      <style>{`
        @media (max-width: 900px) {
          .map-split { grid-template-columns: 1fr !important; }
          .map-split aside { position: static !important; }
          .only-desktop-label { display: none; }
        }
      `}</style>
    </div>
  );
}

function FilterGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="stack gap-6">
      <span className="tiny">{label}</span>
      <div className="toolbar" style={{ gap: 5 }}>{children}</div>
    </div>
  );
}
