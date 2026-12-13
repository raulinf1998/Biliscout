import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Camera,
  Calendar,
  MapPin,
  ArrowDownUp,
  X,
  Images,
  Plus,
  Map as MapIcon,
  LayoutGrid,
} from "lucide-react";
import clsx from "clsx";
import { api } from "../lib/api";
import type { AlbumItem, GroupT } from "../lib/types";
import { Spinner, Empty, Notice, Lightbox } from "../components/ui";
import { albumPinIcon } from "../components/albumPins";
import { groupByMonth, groupBySpot, initials, itemImage, longDate } from "../lib/album";
import { MapContainer, TileLayer, Marker, Popup, useMap } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

type View = "mapa" | "hoja";

function FitAlbum({ items, active }: { items: AlbumItem[]; active: boolean }) {
  const map = useMap();
  useEffect(() => {
    if (!active) return;
    const pts = items
      .filter((i) => i.location?.latitude != null && i.location?.longitude != null)
      .map((i) => [i.location!.latitude!, i.location!.longitude!] as [number, number]);
    if (pts.length === 0) return;
    const bounds = L.latLngBounds(pts);
    if (bounds.isValid()) map.fitBounds(bounds, { padding: [56, 56], maxZoom: 12 });
  }, [items, active, map]);
  return null;
}

export function Album() {
  const [items, setItems] = useState<AlbumItem[]>([]);
  const [groups, setGroups] = useState<GroupT[]>([]);
  const [loading, setLoading] = useState(true);
  const [group, setGroup] = useState("");
  const [country, setCountry] = useState("");
  const [order, setOrder] = useState<"desc" | "asc">("desc");
  const [lightbox, setLightbox] = useState<{ src: string; caption: string } | null>(null);
  // Vista: mapa de recuerdos (C) u hoja de contactos (D).
  const [view, setView] = useState<View>(() => (localStorage.getItem("album.view") === "hoja" ? "hoja" : "mapa"));
  // Sitio elegido en el mapa: sus recuerdos se enseñan en la tira.
  const [spot, setSpot] = useState<string | null>(null);

  useEffect(() => {
    localStorage.setItem("album.view", view);
  }, [view]);

  useEffect(() => {
    api.get<GroupT[]>("/api/groups").then(setGroups).catch(() => {});
    api
      .get<AlbumItem[]>("/api/discoveries")
      .then(setItems)
      .catch(() => setItems([]))
      .finally(() => setLoading(false));
  }, []);

  const countries = useMemo(
    () => [...new Set(items.map((i) => i.location?.country).filter(Boolean))] as string[],
    [items],
  );

  const filtered = useMemo(() => {
    let list = items;
    if (group) {
      const gid = groups.find((g) => g.slug === group)?.id;
      list = list.filter((i) => i.group_id === gid);
    }
    if (country) list = list.filter((i) => i.location?.country === country);
    return [...list].sort((a, b) =>
      order === "desc"
        ? b.discovered_on.localeCompare(a.discovered_on)
        : a.discovered_on.localeCompare(b.discovered_on),
    );
  }, [items, group, country, order, groups]);

  /** Recuerdos con coordenadas: son los que se pueden poner en el mapa. */
  const located = useMemo(
    () => filtered.filter((i) => i.location?.latitude != null && i.location?.longitude != null),
    [filtered],
  );

  /** Sitios (localidad + región) con su número de recuerdos. */
  const spots = useMemo(() => groupBySpot(located), [located]);

  const currentSpot = spots.find((s) => s.key === spot) ?? null;
  /** En el mapa manda el sitio elegido; en la hoja, el filtro normal. */
  const strip = currentSpot ? currentSpot.items : filtered;
  const withoutCoords = filtered.length - located.length;

  if (loading) return <Spinner label="Abriendo el álbum…" />;

  return (
    <div className="page page-wide">
      <div className="page-head">
        <div>
          <div className="eyebrow" style={{ marginBottom: 8 }}>Recuerdos</div>
          <h1 className="page-title">
            Álbum de <em>descubrimientos</em>
          </h1>
          <p className="page-sub">
            {items.length} recuerdo{items.length === 1 ? "" : "s"} de {new Set(items.map((i) => i.species_id)).size}{" "}
            especie{new Set(items.map((i) => i.species_id)).size === 1 ? "" : "s"}.
          </p>
        </div>
        <div className="row gap-8" style={{ alignItems: "center" }}>
          <div className="view-switch" role="group" aria-label="Cambiar de vista">
            <button
              type="button"
              className={clsx(view === "mapa" && "active")}
              aria-pressed={view === "mapa"}
              onClick={() => setView("mapa")}
              title="Mapa de recuerdos"
            >
              <MapIcon size={14} /> Mapa
            </button>
            <button
              type="button"
              className={clsx(view === "hoja" && "active")}
              aria-pressed={view === "hoja"}
              onClick={() => setView("hoja")}
              title="Hoja de contactos"
            >
              <LayoutGrid size={14} /> Hoja
            </button>
          </div>
          <Link to="/anadir" className="btn btn-primary">
            <Plus size={15} /> Nuevo recuerdo
          </Link>
        </div>
      </div>

      <div className="toolbar" style={{ marginBottom: 22 }}>
        <button className={clsx("chip", !group && "active")} onClick={() => setGroup("")}>Todos los grupos</button>
        {groups
          .filter((g) => items.some((i) => i.group_id === g.id))
          .map((g) => (
            <button key={g.slug} className={clsx("chip", group === g.slug && "active")} onClick={() => setGroup(g.slug)}>
              {g.name_es}
            </button>
          ))}
        <div style={{ width: 1, height: 20, background: "var(--line)", margin: "0 4px" }} />
        {countries.map((c) => (
          <button key={c} className={clsx("chip", country === c && "active")} onClick={() => setCountry(country === c ? "" : c)}>
            {c}
            {country === c && <X size={10} />}
          </button>
        ))}
        <button
          className="chip toolbar-end"
          onClick={() => setOrder(order === "desc" ? "asc" : "desc")}
        >
          <ArrowDownUp size={11} /> {order === "desc" ? "Más recientes" : "Más antiguos"}
        </button>
      </div>

      {filtered.length === 0 ? (
        <div className="card">
          <Empty
            icon={<Images size={22} />}
            title="El álbum está vacío"
            action={<Link to="/anadir" className="btn btn-primary btn-sm"><Plus size={14} /> Añadir descubrimiento</Link>}
          >
            Cada especie que descubras aparecerá aquí como una tarjeta con su fecha y su lugar.
          </Empty>
        </div>
      ) : view === "mapa" ? (
        <>
          <div className="album-map-wrap">
            <MapContainer
              center={[43.36, -5.84]}
              zoom={7}
              style={{ height: "100%", width: "100%" }}
              scrollWheelZoom
              attributionControl
            >
              <TileLayer
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
              />
              <FitAlbum items={located} active />
              {spots.map((s) => (
                <Marker
                  key={s.key}
                  position={[s.lat, s.lon]}
                  icon={albumPinIcon(s.name, s.items.length, s.key === spot)}
                  eventHandlers={{
                    click: () => setSpot(s.key === spot ? null : s.key),
                  }}
                >
                  <Popup>
                    <div style={{ minWidth: 180 }}>
                      <div style={{ fontWeight: 700, fontSize: 13.5 }}>{s.name}</div>
                      <div style={{ fontSize: 11.5, color: "#79816f", marginBottom: 6 }}>
                        {s.items.length} recuerdo{s.items.length === 1 ? "" : "s"}
                      </div>
                      {[...new Set(s.items.map((i) => i.name_es || i.scientific_name))].slice(0, 4).map((n) => (
                        <div key={n} style={{ fontSize: 11.5, color: "#4a5347" }}>· {n}</div>
                      ))}
                      <button
                        type="button"
                        onClick={() => setSpot(s.key)}
                        style={{ marginTop: 8, fontSize: 11.5, color: "#3f5a3c", fontWeight: 700, background: "none", border: 0, padding: 0, cursor: "pointer" }}
                      >
                        Ver la tira del sitio →
                      </button>
                    </div>
                  </Popup>
                </Marker>
              ))}
            </MapContainer>
            {located.length === 0 && (
              <div className="album-map-empty">
                <div className="stack gap-8" style={{ alignItems: "center", maxWidth: 340 }}>
                  <MapPin size={20} />
                  <div className="serif" style={{ fontSize: 18 }}>Ningún recuerdo tiene coordenadas</div>
                  <p className="muted" style={{ fontSize: 12.5 }}>
                    Los recuerdos aparecen en el mapa cuando el descubrimiento guarda latitud y longitud.
                    Aquí abajo los tienes todos, igualmente.
                  </p>
                </div>
              </div>
            )}
          </div>

          <div className="album-strip-head">
            <span className="eyebrow" style={{ fontSize: 10 }}>
              {currentSpot ? `Tira de ${currentSpot.name}` : "Tira de recuerdos"}
            </span>
            <span className="muted" style={{ fontSize: 11.5 }}>
              {strip.length} recuerdo{strip.length === 1 ? "" : "s"}
              {currentSpot && (
                <button
                  type="button"
                  onClick={() => setSpot(null)}
                  style={{ marginLeft: 8, background: "none", border: 0, padding: 0, cursor: "pointer", color: "var(--accent)", fontWeight: 700, fontSize: 11.5 }}
                >
                  ver todos
                </button>
              )}
            </span>
          </div>

          <div className="album-strip">
            {strip.slice(0, 12).map((item) => {
              const { src, isPhoto } = itemImage(item);
              const name = item.name_es || item.scientific_name;
              return (
                <button
                  type="button"
                  key={item.id}
                  className="album-strip-card"
                  onClick={() => src && setLightbox({ src, caption: name })}
                  aria-label={`${name}, ${longDate(item.discovered_on)}`}
                >
                  <span className="album-strip-media">
                    {src ? (
                      <img src={src} alt={name} loading="lazy" style={{ objectFit: isPhoto ? "cover" : "contain" }} />
                    ) : (
                      <span className="album-strip-none">{initials(name)}</span>
                    )}
                  </span>
                  <span className="album-strip-name clamp-1">{name}</span>
                  <span className="album-strip-date">{longDate(item.discovered_on)}</span>
                </button>
              );
            })}
          </div>
          {withoutCoords > 0 && located.length > 0 && (
            <p className="muted" style={{ fontSize: 11.5, marginTop: 10 }}>
              {withoutCoords} recuerdo{withoutCoords === 1 ? "" : "s"} sin coordenadas: están en la hoja, no en el mapa.
            </p>
          )}
        </>
      ) : (
        <ContactSheet items={filtered} onOpen={(src, caption) => setLightbox({ src, caption })} />
      )}

      {items.some((i) => !i.photo_url) && filtered.length > 0 && (
        <div style={{ marginTop: 20 }}>
          <Notice>
            Algunas especies aún no tienen fotografía personal: se muestra su ilustración
            científica, entera y sin recortar. Puedes añadir fotos desde la galería de cada ficha.
          </Notice>
        </div>
      )}

      <Lightbox src={lightbox?.src ?? null} alt={lightbox?.caption} onClose={() => setLightbox(null)} />
    </div>
  );
}

/**
 * Hoja de contactos (opción D): el año entero de un vistazo.
 *
 * Cada mes es una fila de miniaturas con el día en la esquina; el nombre y el
 * lugar salen al pasar el ratón y al enfocar con el teclado. Las ilustraciones
 * se ven enteras (`contain`); solo las fotos se recortan a sangre.
 */
function ContactSheet({ items, onOpen }: { items: AlbumItem[]; onOpen: (src: string, caption: string) => void }) {
  const months = groupByMonth(items);
  return (
    <div className="album-sheet">
      {months.map((m) => (
        <section key={m.key} className="album-sheet-row">
          <div className="album-sheet-month">
            <span>{m.label}</span>
            <span className="album-sheet-count">{m.items.length}</span>
          </div>
          <div className="album-sheet-grid">
            {m.items.map((item) => {
              const { src, isPhoto } = itemImage(item);
              const name = item.name_es || item.scientific_name;
              const day = Number(item.discovered_on.slice(8, 10));
              const where = [item.location?.locality || item.location?.name, item.location?.region]
                .filter(Boolean)
                .join(" · ");
              return (
                <button
                  type="button"
                  key={item.id}
                  className="album-thumb"
                  data-contain={!isPhoto}
                  title={`${name} · ${longDate(item.discovered_on)}${where ? ` · ${where}` : ""}`}
                  aria-label={`${name}, ${longDate(item.discovered_on)}`}
                  onClick={() => src && onOpen(src, name)}
                >
                  {src ? (
                    <img src={src} alt="" loading="lazy" style={{ objectFit: isPhoto ? "cover" : "contain" }} />
                  ) : (
                    <span className="album-strip-none">{initials(name)}</span>
                  )}
                  <span className="album-thumb-day">{day}</span>
                  <span className="album-thumb-tip">
                    <strong>{name}</strong>
                    <span>{where || longDate(item.discovered_on)}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      ))}
      <div className="album-sheet-foot">
        <Calendar size={12} /> Pasa el ratón por una miniatura para leer el nombre · haz clic para verla entera
        {items.some((i) => !itemImage(i).isPhoto) && (
          <span className="row gap-6" style={{ marginLeft: "auto" }}>
            <Camera size={12} /> las que no son foto muestran su ilustración sin recortar
          </span>
        )}
      </div>
      <style>{`
        .album-sheet { display: flex; flex-direction: column; gap: 18px; }
        .album-sheet-row { display: grid; grid-template-columns: 118px 1fr; gap: 14px; align-items: start; }
        .album-sheet-month {
          display: flex; align-items: baseline; gap: 8px;
          padding-top: 6px;
          font-size: 10.5px; font-weight: 700; letter-spacing: .1em; text-transform: uppercase;
          color: var(--ink-3);
        }
        .album-sheet-count { color: var(--ink-4); font-weight: 500; letter-spacing: 0; }
        .album-sheet-grid {
          display: grid;
          grid-template-columns: repeat(auto-fill, minmax(128px, 1fr));
          gap: 8px;
        }
        .album-thumb {
          position: relative;
          display: block;
          padding: 0;
          border: 1px solid var(--line);
          border-radius: 10px;
          overflow: hidden;
          aspect-ratio: 4 / 3;
          background: var(--surface-2);
          cursor: zoom-in;
          transition: transform .18s var(--ease), box-shadow .18s var(--ease), border-color .18s var(--ease);
        }
        .album-thumb img { width: 100%; height: 100%; display: block; padding: 0; }
        .album-thumb[data-contain="true"] img { padding: 8px; }
        .album-thumb-day {
          position: absolute; top: 5px; left: 5px; z-index: 2;
          min-width: 20px; padding: 1px 5px;
          border-radius: 6px;
          font-size: 10px; font-weight: 700; color: #fff;
          background: rgba(26, 32, 22, .58);
          backdrop-filter: blur(4px);
        }
        .album-thumb-tip {
          position: absolute; left: 0; right: 0; bottom: 0; z-index: 2;
          display: flex; flex-direction: column; gap: 1px;
          padding: 22px 8px 7px;
          font-size: 10.5px; line-height: 1.25; color: #fff; text-align: left;
          background: linear-gradient(to top, rgba(16, 20, 14, .82), rgba(16, 20, 14, 0));
          opacity: 0; transition: opacity .18s var(--ease);
        }
        .album-thumb-tip strong { font-weight: 700; font-size: 11px; }
        .album-thumb-tip span { opacity: .82; }
        .album-thumb:hover .album-thumb-tip,
        .album-thumb:focus-visible .album-thumb-tip { opacity: 1; }
        .album-thumb:hover { transform: translateY(-2px); box-shadow: var(--shadow-sm); border-color: var(--line-strong); }
        .album-thumb:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
        .album-sheet-foot {
          display: flex; align-items: center; gap: 8px; flex-wrap: wrap;
          padding-top: 12px; border-top: 1px solid var(--line);
          font-size: 11.5px; color: var(--ink-4);
        }
        @media (max-width: 720px) {
          .album-sheet-row { grid-template-columns: 1fr; gap: 8px; }
          .album-sheet-month { padding-top: 0; }
          .album-sheet-grid { grid-template-columns: repeat(auto-fill, minmax(96px, 1fr)); gap: 6px; }
          .album-thumb-tip { display: none; }
        }
      `}</style>
    </div>
  );
}
