import { useEffect, useState } from "react";
import {
  Award, Sparkles, Bird, PawPrint, Layers, Gem, Crown, Map, TreePine, Globe2, Compass, Lock, Check,
} from "lucide-react";
import { api } from "../lib/api";
import type { AchievementT } from "../lib/types";
import { Spinner, ProgressBar } from "../components/ui";

const ICONS: Record<string, React.ElementType> = {
  sparkles: Sparkles, bird: Bird, paw: PawPrint, layers: Layers, gem: Gem,
  crown: Crown, map: Map, tree: TreePine, globe: Globe2, compass: Compass,
};

export function Achievements() {
  const [items, setItems] = useState<AchievementT[] | null>(null);

  useEffect(() => {
    api.get<AchievementT[]>("/api/achievements").then(setItems).catch(() => setItems([]));
  }, []);

  if (!items) return <Spinner label="Cargando logros…" />;

  const unlocked = items.filter((i) => i.unlocked);
  const locked = items.filter((i) => !i.unlocked);

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <div className="eyebrow" style={{ marginBottom: 8 }}>Progreso</div>
          <h1 className="page-title">Tus <em>logros</em></h1>
          <p className="page-sub">
            {unlocked.length} de {items.length} desbloqueados. Se conceden automáticamente al cumplir
            cada hito.
          </p>
        </div>
        <div className="card" style={{ padding: "12px 18px", display: "flex", gap: 16, alignItems: "center" }}>
          <Award size={22} style={{ color: "var(--accent)" }} />
          <div>
            <div className="serif" style={{ fontSize: 24, lineHeight: 1 }}>
              {Math.round((100 * unlocked.length) / items.length)}%
            </div>
            <div className="tiny">completado</div>
          </div>
        </div>
      </div>

      <div className="stack gap-10" style={{ marginBottom: 28 }}>
        <div className="label">Desbloqueados · {unlocked.length}</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(250px, 1fr))", gap: 14 }}>
          {unlocked.map((a) => (
            <AchievementCard key={a.id} a={a} />
          ))}
          {unlocked.length === 0 && (
            <div className="card card-pad muted" style={{ fontSize: 13, gridColumn: "1 / -1" }}>
              Aún no has desbloqueado ningún logro. Registra tu primer descubrimiento para empezar.
            </div>
          )}
        </div>
      </div>

      <div className="stack gap-10">
        <div className="label">En progreso · {locked.length}</div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(250px, 1fr))", gap: 14 }}>
          {locked.map((a) => (
            <AchievementCard key={a.id} a={a} />
          ))}
        </div>
      </div>
    </div>
  );
}

function AchievementCard({ a }: { a: AchievementT }) {
  const Icon = ICONS[a.icon ?? "sparkles"] ?? Award;
  const remaining = Math.max(0, a.target - a.current);
  return (
    <div
      className="card"
      style={{
        padding: 16,
        opacity: a.unlocked ? 1 : 0.82,
        borderColor: a.unlocked ? "var(--accent-2)" : "var(--line)",
        background: a.unlocked ? "linear-gradient(155deg, var(--accent-soft), var(--card) 65%)" : "var(--card)",
        position: "relative",
        overflow: "hidden",
      }}
    >
      <div className="row gap-10" style={{ marginBottom: 10 }}>
        <div
          style={{
            width: 40, height: 40, borderRadius: 12, flex: "none",
            display: "grid", placeItems: "center",
            background: a.unlocked ? "var(--accent)" : "var(--surface-2)",
            color: a.unlocked ? "var(--accent-ink)" : "var(--ink-4)",
          }}
        >
          <Icon size={19} strokeWidth={1.8} />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 13.5, fontWeight: 700, lineHeight: 1.25 }}>{a.title}</div>
          <div className="muted" style={{ fontSize: 11 }}>{a.description}</div>
        </div>
        {a.unlocked ? (
          <Check size={16} style={{ color: "var(--accent)", flex: "none" }} />
        ) : (
          <Lock size={14} style={{ color: "var(--ink-4)", flex: "none" }} />
        )}
      </div>

      <ProgressBar value={a.progress} />
      <div className="row-between" style={{ marginTop: 6, fontSize: 10.5, color: "var(--ink-3)" }}>
        <span className="mono">
          {Math.min(a.current, a.target).toLocaleString("es-ES")} / {a.target.toLocaleString("es-ES")}
        </span>
        <span>
          {a.unlocked
            ? a.unlocked_at && new Date(a.unlocked_at).toLocaleDateString("es-ES")
            : remaining > 0
              ? `faltan ${remaining.toLocaleString("es-ES")}`
              : ""}
        </span>
      </div>
    </div>
  );
}
