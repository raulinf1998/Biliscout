import { useEffect, useState } from "react";
import { BarChart3, TrendingUp, Globe2, Calendar, Layers, Flame } from "lucide-react";
import { api } from "../lib/api";
import type { StatsT } from "../lib/types";
import { Spinner, ProgressBar, Empty } from "../components/ui";

const MONTHS = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const RARITY_COLORS: Record<string, string> = {
  "común": "#7d8f6a", "poco común": "#9c9a5f", "raro": "#b5863f",
  "muy raro": "#a35f42", "excepcional": "#8e3d4f", "sin calcular": "#c9c4b6",
};

export function Stats() {
  const [data, setData] = useState<StatsT | null>(null);

  useEffect(() => {
    api.get<StatsT>("/api/stats").then(setData).catch(() => setData(null));
  }, []);

  if (!data) return <Spinner label="Calculando estadísticas…" />;

  const maxYear = Math.max(1, ...data.by_year.map((y) => y.count));
  const maxMonth = Math.max(1, ...data.by_month.map((m) => m.count));
  const totalRarity = Object.values(data.rarity_breakdown).reduce((a, b) => a + b, 0) || 1;

  return (
    <div className="page page-wide">
      <div className="page-head">
        <div>
          <div className="eyebrow" style={{ marginBottom: 8 }}>Análisis</div>
          <h1 className="page-title">
            Tus <em>estadísticas</em>
          </h1>
          <p className="page-sub">
            Cómo, cuándo y dónde has construido tu colección.
          </p>
        </div>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 14, marginBottom: 22 }}>
        <StatBox label="Especies" value={data.totals.discovered} icon={<BarChart3 size={15} />} />
        <StatBox label="Avistamientos" value={data.totals.discoveries} icon={<TrendingUp size={15} />} />
        <StatBox label="Familias" value={data.totals.families} icon={<Layers size={15} />} />
        <StatBox label="Racha" value={`${data.streak_months} m`} hint="meses consecutivos" icon={<Flame size={15} />} />
        <StatBox label="Países" value={data.top_countries.length} icon={<Globe2 size={15} />} />
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: 18 }}>
        {/* por año */}
        <section className="card card-pad">
          <div className="panel-title" style={{ marginBottom: 18 }}>
            <span className="row gap-8"><Calendar size={15} style={{ color: "var(--accent)" }} /> Descubrimientos por año</span>
          </div>
          {data.by_year.length === 0 ? (
            <Empty title="Sin datos" />
          ) : (
            <div className="row" style={{ alignItems: "flex-end", gap: 10, height: 150 }}>
              {data.by_year.map((y) => (
                <div key={y.year} className="stack gap-6" style={{ flex: 1, alignItems: "center", height: "100%", justifyContent: "flex-end" }}>
                  <span className="mono" style={{ fontSize: 10.5, color: "var(--ink-3)" }}>{y.count}</span>
                  <div
                    style={{
                      width: "100%", maxWidth: 44, height: `${Math.max(4, (y.count / maxYear) * 100)}%`,
                      background: "linear-gradient(180deg, var(--accent-2), var(--accent))",
                      borderRadius: "5px 5px 2px 2px", minHeight: 4,
                      transition: "height .6s var(--ease)",
                    }}
                  />
                  <span className="mono" style={{ fontSize: 10, color: "var(--ink-4)" }}>{y.year}</span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* estacionalidad */}
        <section className="card card-pad">
          <div className="panel-title" style={{ marginBottom: 18 }}>
            <span className="row gap-8"><Calendar size={15} style={{ color: "var(--accent)" }} /> Estacionalidad de tus avistamientos</span>
          </div>
          {data.by_month.length === 0 ? (
            <Empty title="Sin datos" />
          ) : (
            <div className="stack gap-6">
              {MONTHS.map((m, idx) => {
                const row = data.by_month.find((x) => x.month === idx + 1);
                const count = row?.count ?? 0;
                return (
                  <div key={m} className="row gap-8">
                    <span className="mono" style={{ fontSize: 10.5, width: 26, color: "var(--ink-4)" }}>{m}</span>
                    <div style={{ flex: 1 }}>
                      <ProgressBar value={(count / maxMonth) * 100} />
                    </div>
                    <span className="mono" style={{ fontSize: 10.5, width: 18, textAlign: "right", color: "var(--ink-3)" }}>
                      {count || ""}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
          <p className="muted" style={{ fontSize: 11, marginTop: 12 }}>
            Tus datos de observación, no la distribución de la especie.
          </p>
        </section>

        {/* rarezas */}
        <section className="card card-pad">
          <div className="panel-title" style={{ marginBottom: 16 }}>Composición por rareza</div>
          <div style={{ display: "flex", height: 14, borderRadius: 999, overflow: "hidden", marginBottom: 16 }}>
            {Object.entries(data.rarity_breakdown).map(([k, v]) => (
              <div
                key={k}
                style={{ width: `${(v / totalRarity) * 100}%`, background: RARITY_COLORS[k] ?? "#ccc" }}
                title={`${k}: ${v}`}
              />
            ))}
          </div>
          <div className="stack gap-7">
            {Object.entries(data.rarity_breakdown).map(([k, v]) => (
              <div key={k} className="row-between" style={{ fontSize: 12 }}>
                <span className="row gap-8">
                  <span style={{ width: 8, height: 8, borderRadius: "50%", background: RARITY_COLORS[k] }} />
                  <span style={{ textTransform: "capitalize" }}>{k}</span>
                </span>
                <span className="mono muted">{v}</span>
              </div>
            ))}
          </div>
        </section>

        {/* grupos */}
        <section className="card card-pad">
          <div className="panel-title" style={{ marginBottom: 16 }}>Por grupo animal</div>
          <div className="stack gap-12">
            {data.by_group.filter((g) => g.species_count > 0 || g.discovered_count > 0).map((g) => (
              <div key={g.slug} className="stack gap-5">
                <div className="row-between" style={{ fontSize: 12.5 }}>
                  <span>{g.name_es}</span>
                  <span className="mono muted" style={{ fontSize: 11 }}>
                    {g.discovered_count} / {g.species_count} catalogadas
                  </span>
                </div>
                <ProgressBar value={g.species_count ? (100 * g.discovered_count) / g.species_count : 0} />
              </div>
            ))}
            {data.by_group.every((g) => g.species_count === 0) && <Empty title="Sin especies catalogadas" />}
          </div>
        </section>

        {/* países y regiones */}
        <section className="card card-pad">
          <div className="panel-title" style={{ marginBottom: 16 }}>Lugares más explorados</div>
          {data.top_countries.length === 0 ? (
            <Empty title="Sin ubicaciones registradas" />
          ) : (
            <div className="stack gap-16">
              <div className="stack gap-8">
                <span className="tiny">Países</span>
                {data.top_countries.slice(0, 5).map((c) => (
                  <div key={c.name} className="row-between" style={{ fontSize: 12.5 }}>
                    <span>{c.name}</span>
                    <span className="mono muted">{c.count}</span>
                  </div>
                ))}
              </div>
              {data.top_regions.length > 0 && (
                <div className="stack gap-8">
                  <span className="tiny">Regiones</span>
                  {data.top_regions.slice(0, 6).map((r) => (
                    <div key={r.name} className="row-between" style={{ fontSize: 12.5 }}>
                      <span>{r.name}</span>
                      <span className="mono muted">{r.count}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>

        {/* primeras veces */}
        <section className="card card-pad">
          <div className="panel-title" style={{ marginBottom: 16 }}>Descubrimientos recientes</div>
          {data.first_discoveries.length === 0 ? (
            <Empty title="Sin descubrimientos" />
          ) : (
            <div className="stack gap-10">
              {data.first_discoveries.map((d) => (
                <div key={d.species_id} className="row gap-10">
                  <div style={{ width: 38, height: 38, borderRadius: 9, overflow: "hidden", background: "var(--surface-2)", flex: "none" }}>
                    {d.thumb_url && <img src={d.thumb_url} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12.5, fontWeight: 600 }} className="clamp-1">{d.name_es || d.scientific_name}</div>
                    <div className="muted" style={{ fontSize: 10.5 }}>{d.region}</div>
                  </div>
                  <span className="mono muted" style={{ fontSize: 10.5 }}>
                    {new Date(d.discovered_on).toLocaleDateString("es-ES", { year: "2-digit", month: "short" })}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

function StatBox({ label, value, hint, icon }: { label: string; value: React.ReactNode; hint?: string; icon?: React.ReactNode }) {
  return (
    <div className="card" style={{ padding: "14px 16px" }}>
      <div className="row-between" style={{ marginBottom: 6 }}>
        <span className="tiny">{label}</span>
        <span style={{ color: "var(--ink-4)" }}>{icon}</span>
      </div>
      <div className="serif" style={{ fontSize: 27, lineHeight: 1 }}>{value}</div>
      {hint && <div className="muted" style={{ fontSize: 10.5, marginTop: 4 }}>{hint}</div>}
    </div>
  );
}
