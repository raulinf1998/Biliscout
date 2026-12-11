import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import {
  Search, Moon, Sun, Wifi, WifiOff, RefreshCw, Plus, Binoculars, Menu, X,
} from "lucide-react";
import clsx from "clsx";
import { useTheme } from "../hooks/useTheme";
import { useOnline, usePendingSync } from "../hooks/useSyncStatus";
import { NAV, MOBILE_NAV, MOBILE_MORE, MORE_PATHS } from "../lib/navigation";

export function Shell() {
  const { theme, toggle } = useTheme();
  const online = useOnline();
  const { pending, syncing, syncNow } = usePendingSync();
  const [query, setQuery] = useState("");
  const [moreOpen, setMoreOpen] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [location.pathname]);

  // Al cambiar de página (o pulsar atrás) el menú se cierra solo.
  useEffect(() => {
    setMoreOpen(false);
  }, [location.pathname]);

  // Con el menú abierto, Escape lo cierra y el fondo no hace scroll.
  useEffect(() => {
    if (!moreOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMoreOpen(false);
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [moreOpen]);

  const onMorePath = MORE_PATHS.includes(location.pathname);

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

        <nav className="mobile-nav" aria-label="Navegación principal">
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
          <button
            type="button"
            className={clsx("mobile-nav-item", (moreOpen || onMorePath) && "active")}
            onClick={() => setMoreOpen((v) => !v)}
            aria-expanded={moreOpen}
            aria-controls="mobile-more"
            aria-label="Más secciones"
          >
            {moreOpen ? <X size={19} strokeWidth={1.9} /> : <Menu size={19} strokeWidth={1.9} />}
            <span>Más</span>
          </button>
        </nav>

        {moreOpen && (
          <>
            <div className="sheet-backdrop" onClick={() => setMoreOpen(false)} />
            <div
              id="mobile-more"
              className="sheet"
              role="dialog"
              aria-modal="true"
              aria-label="Más secciones"
            >
              <div className="sheet-handle" />
              <div className="sheet-title">Más secciones</div>
              <div className="stack gap-6">
                {MOBILE_MORE.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    className={({ isActive }) => clsx("sheet-item", isActive && "active")}
                  >
                    <item.icon size={18} strokeWidth={1.8} />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: 14 }}>{item.label}</div>
                      <div className="muted" style={{ fontSize: 11.5 }}>{item.desc}</div>
                    </div>
                  </NavLink>
                ))}
              </div>
              <div className="stack gap-8" style={{ marginTop: 14 }}>
                <SyncStatus online={online} pending={pending} syncing={syncing} onSync={syncNow} />
                <div className="row gap-8">
                  <button className="btn btn-outline btn-block" onClick={toggle}>
                    {theme === "dark" ? <Sun size={14} /> : <Moon size={14} />}
                    {theme === "dark" ? "Modo claro" : "Modo oscuro"}
                  </button>
                </div>
              </div>
            </div>
          </>
        )}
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
