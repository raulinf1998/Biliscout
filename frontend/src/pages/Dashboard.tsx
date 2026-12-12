import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  Plus, Award, Target, ArrowUpRight, Sparkles,
  Bird, PawPrint, Layers, Globe2, Compass, ArrowRight,
} from "lucide-react";
import { api, ApiError } from "../lib/api";
import type { DashboardT } from "../lib/types";
import { RarityBadge, Spinner, ProgressBar, Notice, Empty } from "../components/ui";
import { DiscoveryMap } from "../components/DiscoveryMap";
import { CollectionTree } from "../components/CollectionTree";

export function Dashboard() {
  const [data, setData] = useState<DashboardT | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<DashboardT>("/api/dashboard")
      .then(setData)
      .catch((e: ApiError) => setError(e.message));
  }, []);

  if (!data) {
    return error ? (
      <div className="page">
        <Notice tone="warn">{error}</Notice>
      </div>
    ) : (
      <Spinner label="Cargando tu colección…" />
    );
  }

  const { totals } = data;
  const isEmpty = totals.discovered === 0;
  const pct = data.collection_progress.percent_of_reference ?? 0;

  return (
    <div className="page page-wide">
      {/* -------- hero -------- */}
      <section
        className="card"
        style={{
          padding: "clamp(22px, 3vw, 38px)",
          marginBottom: 22,
          background:
            "radial-gradient(120% 140% at 100% 0%, var(--accent-soft) 0%, transparent 55%), var(--card)",
          position: "relative",
          overflow: "hidden",
        }}
      >
        <div style={{ position: "relative", zIndex: 1, maxWidth: 660 }}>
          <div className="eyebrow" style={{ marginBottom: 10 }}>
            {new Date().toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" })}
          </div>
          <h1 style={{ fontSize: "clamp(32px, 4.4vw, 54px)", fontWeight: 400, lineHeight: 1.03 }}>
            {isEmpty ? (
              <>
                Tu Pokédex está <em style={{ fontStyle: "italic", color: "var(--accent)" }}>esperando</em>
              </>
            ) : (
              <>
                {totals.discovered} especies,{" "}
                <em style={{ fontStyle: "italic", color: "var(--accent)" }}>
                  {totals.regions} {totals.regions === 1 ? "región" : "regiones"}
                </em>
              </>
            )}
          </h1>
          <p className="page-sub" style={{ marginTop: 12 }}>
            {isEmpty
              ? "Empieza registrando tu primera especie. Puedes buscar en GBIF, importar la ficha completa o crearla a mano."
              : `${totals.birds} aves · ${totals.mammals} mamíferos · ${totals.others} otros grupos. ${
                  data.collection_progress.catalogued
                } especies catalogadas en tu colección.`}
          </p>

          <div className="row gap-10" style={{ marginTop: 22, flexWrap: "wrap" }}>
            <Link to="/anadir" className="btn btn-primary btn-lg">
              <Plus size={16} /> Registrar descubrimiento
            </Link>
            <Link to="/pokedex" className="btn btn-outline btn-lg">
              Explorar Pokédex <ArrowRight size={15} />
            </Link>
          </div>
        </div>

        <div
          className="hero-figure only-desktop"
          style={{
            position: "absolute",
            right: "clamp(10px, 3vw, 40px)",
            top: "50%",
            transform: "translateY(-50%)",
            opacity: 0.9,
            pointerEvents: "none",
          }}
        >
          <HeroIllustration />
        </div>
      </section>

      {data.pending_rarity > 0 && (
        <div style={{ marginBottom: 18 }}>
          <Notice tone="warn">
            <strong>{data.pending_rarity}</strong> especie{data.pending_rarity === 1 ? "" : "s"}{" "}
            descubierta{data.pending_rarity === 1 ? "" : "s"} sin rareza calculada. Puedes calcularla
            desde su ficha (requiere conexión a GBIF) o asignarla manualmente.
          </Notice>
        </div>
      )}

      {/* -------- árbol de la colección -------- */}
      <section className="card" style={{ marginBottom: 22, overflow: "hidden" }}>
        <div className="row-between" style={{ padding: "18px 20px 4px", flexWrap: "wrap", gap: 10 }}>
          <div>
            <div className="panel-title">El árbol de tu colección</div>
            <div className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>
              Cada ave se posa en una rama; los demás animales, al pie del árbol.
            </div>
          </div>
          <Link to="/pokedex" className="btn btn-sm btn-outline">
            Ver todas <ArrowUpRight size={13} />
          </Link>
        </div>
        <div style={{ padding: "4px 14px 16px" }}>
          <CollectionTree />
        </div>
      </section>

      {/* -------- stats -------- */}
      <section className="grid-3" style={{ marginBottom: 22, gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))" }}>
        <StatCard label="Descubiertas" value={totals.discovered} icon={<Layers size={16} />} hint={`de ${data.collection_progress.catalogued} catalogadas`} />
        <StatCard label="Aves" value={totals.birds} icon={<Bird size={16} />} hint="tu grupo principal" />
        <StatCard label="Mamíferos" value={totals.mammals} icon={<PawPrint size={16} />} />
        <StatCard label="Raras" value={totals.rare} icon={<Sparkles size={16} />} hint="raro o superior" />
        <StatCard label="Excepcionales" value={totals.exceptional} icon={<Award size={16} />} />
        <StatCard label="Países" value={totals.countries} icon={<Globe2 size={16} />} hint={`${totals.regions} regiones`} />
      </section>

      <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.55fr) minmax(0, 1fr)", gap: 20, alignItems: "start" }} className="dash-split">
        {/* -------- mapa -------- */}
        <section className="card" style={{ overflow: "hidden" }}>
          <div className="row-between" style={{ padding: "18px 20px 14px" }}>
            <div>
              <div className="panel-title">Mapa de descubrimientos</div>
              <div className="muted" style={{ fontSize: 12.5, marginTop: 2 }}>
                Todos los lugares donde has encontrado especies
              </div>
            </div>
            <Link to="/mapa" className="btn btn-sm btn-outline">
              Ver mapa completo <ArrowUpRight size={13} />
            </Link>
          </div>
          <div style={{ height: 330, borderTop: "1px solid var(--line)" }}>
            <DiscoveryMap compact />
          </div>
        </section>

        {/* -------- progreso + logros -------- */}
        <div className="stack gap-20">
          <section className="card card-pad">
            <div className="panel-title" style={{ marginBottom: 14 }}>
              Progreso de la colección
            </div>
            <div className="row" style={{ alignItems: "flex-end", gap: 8 }}>
              <div className="serif" style={{ fontSize: 46, lineHeight: 1, letterSpacing: "-0.04em" }}>
                {pct.toFixed(2)}
                <span style={{ fontSize: 22 }}>%</span>
              </div>
              <span className="badge badge-accent" style={{ marginBottom: 8 }}>
                {totals.discovered} / {data.collection_progress.described_reference_total.toLocaleString("es-ES")}
              </span>
            </div>
            <div style={{ marginTop: 14 }}>
              <ProgressBar value={Math.min(100, pct)} large />
            </div>
            <p className="muted" style={{ fontSize: 11.5, marginTop: 10, lineHeight: 1.45 }}>
              {data.collection_progress.note}
            </p>

            <div className="stack gap-10" style={{ marginTop: 18 }}>
              {data.by_group
                .filter((g) => g.discovered_count > 0 || ["aves", "mamiferos"].includes(g.slug))
                .slice(0, 5)
                .map((g) => (
                  <div key={g.slug} className="stack gap-4">
                    <div className="row-between" style={{ fontSize: 12.5 }}>
                      <span style={{ fontWeight: 500 }}>{g.name_es}</span>
                      <span className="muted mono" style={{ fontSize: 11 }}>
                        {g.discovered_count}
                        {g.described_species ? ` / ${(g.described_species / 1000).toFixed(1)}k` : ""}
                      </span>
                    </div>
                    <ProgressBar
                      value={g.described_species ? (100 * g.discovered_count) / g.described_species : 0}
                    />
                  </div>
                ))}
            </div>
          </section>

          {data.achievements_recent.length > 0 && (
            <section className="card card-pad">
              <div className="row-between" style={{ marginBottom: 12 }}>
                <div className="panel-title">Logros recientes</div>
                <Link to="/logros" className="tiny" style={{ color: "var(--accent)" }}>
                  ver todos
                </Link>
              </div>
              <div className="stack gap-10">
                {data.achievements_recent.map((a) => (
                  <div key={a.id} className="row gap-10">
                    <div
                      style={{
                        width: 34, height: 34, borderRadius: 10, flex: "none",
                        display: "grid", placeItems: "center",
                        background: "var(--accent-soft)", color: "var(--accent)",
                      }}
                    >
                      <Award size={16} />
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 600 }}>{a.title}</div>
                      <div className="muted" style={{ fontSize: 11.5 }}>
                        {a.unlocked_at &&
                          new Date(a.unlocked_at).toLocaleDateString("es-ES", {
                            day: "numeric", month: "short",
                          })}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>

      {/* -------- recientes + objetivos -------- */}
      <div
        style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.4fr) minmax(0, 1fr)", gap: 20, marginTop: 20, alignItems: "start" }}
        className="dash-split"
      >
        <section className="card">
          <div className="row-between" style={{ padding: "18px 20px 12px" }}>
            <div className="panel-title">Últimos descubrimientos</div>
            <Link to="/album" className="tiny" style={{ color: "var(--accent)" }}>
              ver álbum
            </Link>
          </div>
          {data.recent_discoveries.length === 0 ? (
            <Empty
              icon={<Compass size={22} />}
              title="Todavía no hay descubrimientos"
              action={
                <Link to="/anadir" className="btn btn-primary btn-sm">
                  <Plus size={14} /> Añadir el primero
                </Link>
              }
            >
              Cada especie que registres aparecerá aquí con su fecha y su lugar.
            </Empty>
          ) : (
            <div className="stack" style={{ padding: "0 20px 18px" }}>
              {data.recent_discoveries.map((d) => (
                <Link
                  key={d.discovery_id}
                  to={`/pokedex/${d.species_id}`}
                  className="row gap-12"
                  style={{ padding: "11px 0", borderTop: "1px solid var(--line)" }}
                >
                  <div
                    style={{
                      width: 46, height: 46, borderRadius: 11, overflow: "hidden", flex: "none",
                      background: "var(--surface-2)", display: "grid", placeItems: "center",
                    }}
                  >
                    {d.thumb_url ? (
                      <img src={d.thumb_url} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                    ) : (
                      <Bird size={17} style={{ color: "var(--ink-4)" }} />
                    )}
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 600 }} className="clamp-1">
                      {d.name_es || d.scientific_name}
                    </div>
                    <div className="sci clamp-1" style={{ fontSize: 11.5 }}>{d.scientific_name}</div>
                  </div>
                  <div style={{ textAlign: "right", flex: "none" }}>
                    <RarityBadge rarity={d.rarity} size="sm" />
                    <div className="muted" style={{ fontSize: 10.5, marginTop: 4 }}>
                      {new Date(d.discovered_on).toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "2-digit" })}
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>

        <section className="card card-pad">
          <div className="row-between" style={{ marginBottom: 12 }}>
            <div className="panel-title">Objetivos pendientes</div>
            <Link to="/objetivos" className="tiny" style={{ color: "var(--accent)" }}>
              gestionar
            </Link>
          </div>
          {data.upcoming_targets.length === 0 ? (
            <Empty icon={<Target size={22} />} title="Sin listas activas">
              Crea una lista de especies que quieres ver y ve marcando progreso.
            </Empty>
          ) : (
            <div className="stack gap-16">
              {data.upcoming_targets.map((t: any) => (
                <div key={t.list_id} className="stack gap-8">
                  <div className="row-between">
                    <span style={{ fontSize: 13, fontWeight: 600 }}>{t.name}</span>
                    <span className="mono muted" style={{ fontSize: 11 }}>
                      {t.total - t.pending}/{t.total}
                    </span>
                  </div>
                  <ProgressBar value={t.progress} />
                  <div className="stack gap-3">
                    {t.next.map((n: any) => (
                      <div key={n.species_id} className="row gap-6" style={{ fontSize: 11.5, color: "var(--ink-3)" }}>
                        <span style={{ width: 4, height: 4, borderRadius: "50%", background: "var(--ink-4)" }} />
                        <span className="clamp-1">{n.name_es || n.scientific_name}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <style>{`
        @media (max-width: 1080px) { .dash-split { grid-template-columns: 1fr !important; } .only-desktop { display: none; } }
      `}</style>
    </div>
  );
}

function StatCard({
  label, value, hint, icon,
}: { label: string; value: number | string; hint?: string; icon?: React.ReactNode }) {
  return (
    <div className="card" style={{ padding: "16px 17px" }}>
      <div className="row-between" style={{ marginBottom: 8 }}>
        <span className="tiny">{label}</span>
        <span style={{ color: "var(--ink-4)" }}>{icon}</span>
      </div>
      <div className="serif" style={{ fontSize: 32, lineHeight: 1, letterSpacing: "-0.03em" }}>{value}</div>
      {hint && <div className="muted" style={{ fontSize: 11, marginTop: 5 }}>{hint}</div>}
    </div>
  );
}

function HeroIllustration() {
  return (
    <svg width="300" height="240" viewBox="0 0 300 240" fill="none" aria-hidden>
      <defs>
        <linearGradient id="wing" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="var(--accent-2)" stopOpacity="0.5" />
          <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.15" />
        </linearGradient>
      </defs>
      <ellipse cx="168" cy="208" rx="86" ry="9" fill="var(--accent)" opacity="0.09" />
      <path d="M96 196c-4-30 8-58 34-70 20-9 38-4 50 8 10 10 16 22 16 34 0 16-8 30-20 40" stroke="var(--accent)" strokeOpacity="0.35" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M60 150c-18-26-14-52 6-70 24-22 62-18 82 6 14 17 18 40 10 62-6 18-18 32-34 41 6-18 8-36 4-52-6-24-26-38-46-34-16 3-24 18-22 47z" fill="url(#wing)" stroke="var(--accent)" strokeOpacity="0.34" strokeWidth="1.5" />
      <path d="M232 96c-14-12-30-16-44-12-16 5-26 20-26 38 0 18 10 33 26 38 14 4 30 0 44-12" stroke="var(--accent)" strokeOpacity="0.22" strokeWidth="1.5" strokeLinecap="round" />
      <circle cx="150" cy="96" r="3.4" fill="var(--accent)" opacity="0.55" />
      <path d="M60 214h180" stroke="var(--accent)" strokeOpacity="0.18" strokeWidth="1" strokeDasharray="2 5" />
    </svg>
  );
}
