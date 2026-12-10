import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  Home, BookOpen, PlusCircle, Map as MapIcon, Camera, Target, Award,
  BarChart3, Settings as SettingsIcon, Search, Moon, Sun, Wifi, WifiOff,
  RefreshCw, Plus, Binoculars,
} from "lucide-react";
import clsx from "clsx";
import { useTheme } from "../hooks/useTheme";
import { useOnline, usePendingSync } from "../hooks/useSyncStatus";

const NAV = [
  { to: "/", label: "Inicio", icon: Home, group: "principal" },
  { to: "/pokedex", label: "Pokédex", icon: BookOpen, group: "principal" },
  { to: "/anadir", label: "Añadir especie", icon: PlusCircle, group: "principal" },
  { to: "/mapa", label: "Mapa", icon: MapIcon, group: "principal" },
  { to: "/album", label: "Álbum", icon: Camera, group: "colección" },
  { to: "/objetivos", label: "Objetivos", icon: Target, group: "colección" },
  { to: "/logros", label: "Logros", icon: Award, group: "colección" },
  { to: "/estadisticas", label: "Estadísticas", icon: BarChart3, group: "colección" },
  { to: "/ajustes", label: "Ajustes", icon: SettingsIcon, group: "sistema" },
];

const MOBILE_NAV = [
  { to: "/", label: "Inicio", icon: Home },
  { to: "/pokedex", label: "Pokédex", icon: BookOpen },
  { to: "/anadir", label: "Añadir", icon: Plus },
  { to: "/mapa", label: "Mapa", icon: MapIcon },
  { to: "/album", label: "Álbum", icon: Camera },
];

export function Shell() {
  const { theme, toggle } = useTheme();
  const online = useOnline();
  const { pending, syncing, syncNow } = usePendingSync();
  const [query, setQuery] = useState("");
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [location.pathname]);

  const submitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim()) navigate(`/pokedex?q=${encodeURIComponent(query.trim())}`);
  };

  const withLabels = NAV.map((item, i) => ({
    ...item,
    showLabel: i === 0 || NAV[i - 1].group !== item.group,
  }));

  return (
    <div className="shell">
      <aside className="sidebar">
        <NavLink to="/" className="brand">
          <div className="brand-mark"><Binoculars size={20} /></div>
          <div>
            <div className="brand-name">Biliscout</div>
            <div className="brand-sub">Pokédex natural</div>
          </div>
        </NavLink>

        <nav className="nav">
          {withLabels.map((item) => {
            const showLabel = item.showLabel && item.group !== "principal";
            return (
              <div key={item.to} className="stack gap-4">
                {showLabel && (
                  <div className="nav-group-label">
                    {item.group === "colección" ? "Colección" : "Sistema"}
                  </div>
                )}
                <NavLink
                  to={item.to}
                  end={item.to === "/"}
                  className={({ isActive }) => clsx("nav-item", isActive && "active")}
                >
                  <item.icon size={17} strokeWidth={1.8} />
                  <span>{item.label}</span>
                </NavLink>
              </div>
            );
          })}
        </nav>

        <div style={{ marginTop: "auto" }} className="stack gap-10">
          <SyncStatus online={online} pending={pending} syncing={syncing} onSync={syncNow} />
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <form className="topbar-search" onSubmit={submitSearch}>
            <Search size={15} style={{ color: "var(--ink-4)", flex: "none" }} />
            <input
              placeholder="Buscar especie, familia…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Buscar especie"
            />
          </form>

          <div className="topbar-actions">
            {!online && (
              <span className="badge" style={{ background: "var(--danger-soft)", color: "var(--danger)" }}>
                <WifiOff size={11} /> sin conexión
              </span>
            )}
            <button className="btn btn-icon" onClick={toggle} aria-label="Cambiar tema" title="Modo claro / oscuro">
              {theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}
            </button>
            <NavLink to="/anadir" className="btn btn-primary btn-sm" style={{ padding: "8px 15px" }}>
              <Plus size={14} /> Añadir
            </NavLink>
          </div>
        </header>

        <Outlet />

        <nav className="mobile-nav">
          {MOBILE_NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === "/"}
              className={({ isActive }) => clsx("mobile-nav-item", isActive && "active")}
            >
              <item.icon size={19} strokeWidth={1.9} />
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>
      </div>
    </div>
  );
}

function SyncStatus({
  online,
  pending,
  syncing,
  onSync,
}: {
  online: boolean;
  pending: number;
  syncing: boolean;
  onSync: () => void;
}) {
  return (
    <div
      className="card"
      style={{ padding: "12px 13px", background: "var(--surface-2)", borderStyle: "dashed" }}
    >
      <div className="row gap-8" style={{ fontSize: 12, fontWeight: 600 }}>
        {online ? <Wifi size={13} /> : <WifiOff size={13} />}
        <span>{online ? "En línea" : "Trabajando offline"}</span>
      </div>
      <div className="muted" style={{ fontSize: 11.5, marginTop: 4, lineHeight: 1.4 }}>
        {pending > 0
          ? `${pending} cambio${pending === 1 ? "" : "s"} pendiente${pending === 1 ? "" : "s"} de sincronizar`
          : "Todos los datos sincronizados"}
      </div>
      {pending > 0 && (
        <button className="btn btn-sm btn-outline btn-block" style={{ marginTop: 9 }} onClick={onSync} disabled={syncing || !online}>
          <RefreshCw size={12} className={syncing ? "animate-spin" : ""} style={syncing ? { animation: "spin 1s linear infinite" } : undefined} />
          {syncing ? "Sincronizando…" : "Sincronizar ahora"}
        </button>
      )}
    </div>
  );
}
