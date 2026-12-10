import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Camera, MapPin, Calendar, ArrowDownUp, X, Images, Plus } from "lucide-react";
import clsx from "clsx";
import { api } from "../lib/api";
import type { AlbumItem, GroupT } from "../lib/types";
import { RarityBadge, Spinner, Empty, Notice, Lightbox } from "../components/ui";

export function Album() {
  const [items, setItems] = useState<AlbumItem[]>([]);
  const [groups, setGroups] = useState<GroupT[]>([]);
  const [loading, setLoading] = useState(true);
  const [group, setGroup] = useState("");
  const [country, setCountry] = useState("");
  const [order, setOrder] = useState<"desc" | "asc">("desc");
  const [lightbox, setLightbox] = useState<string | null>(null);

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
        <Link to="/anadir" className="btn btn-primary">
          <Plus size={15} /> Nuevo recuerdo
        </Link>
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
      ) : (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(268px, 1fr))",
            gap: 18,
          }}
        >
          {filtered.map((item, idx) => (
            <article
              key={item.id}
              className="card album-card"
              style={{
                overflow: "hidden",
                animation: `fadeUp .4s var(--ease) ${Math.min(idx * 0.03, 0.4)}s both`,
              }}
            >
              <div style={{ position: "relative", aspectRatio: "4 / 3", background: "var(--surface-2)", overflow: "hidden" }}>
                {item.photo_url ? (
                  <img
                    src={item.photo_thumb_url || item.photo_url}
                    alt={item.name_es || item.scientific_name}
                    style={{ width: "100%", height: "100%", objectFit: "cover", cursor: "zoom-in" }}
                    onClick={() => setLightbox(item.photo_url)}
                  />
                ) : item.illustration_url ? (
                  <div
                    style={{
                      width: "100%", height: "100%", display: "grid", placeItems: "center",
                      background: "linear-gradient(160deg, var(--surface-2), var(--surface-3))",
                      padding: 14,
                    }}
                  >
                    <img
                      src={item.illustration_thumb_url || item.illustration_url}
                      alt={item.name_es || item.scientific_name}
                      style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain", cursor: "zoom-in" }}
                      onClick={() => setLightbox(item.illustration_url)}
                    />
                  </div>
                ) : (
                  <div className="empty" style={{ padding: 30 }}>
                    <Camera size={22} />
                    <span style={{ fontSize: 11.5 }}>sin imagen</span>
                  </div>
                )}

                <div style={{ position: "absolute", top: 10, left: 10 }}>
                  <RarityBadge rarity={item.rarity} size="sm" />
                </div>
                {item.photo_url && (
                  <span className="badge" style={{ position: "absolute", top: 10, right: 10, background: "rgba(0,0,0,.45)", color: "#fff", backdropFilter: "blur(4px)" }}>
                    <Camera size={9} /> foto
                  </span>
                )}
              </div>

              <div style={{ padding: "13px 15px 15px" }}>
                <Link to={`/pokedex/${item.species_id}`}>
                  <div style={{ fontSize: 15.5, fontWeight: 600, lineHeight: 1.25 }} className="clamp-1">
                    {item.name_es || item.scientific_name}
                  </div>
                  <div className="sci" style={{ fontSize: 12, marginTop: 1 }}>{item.scientific_name}</div>
                </Link>

                <div className="stack gap-5" style={{ marginTop: 10, fontSize: 11.5, color: "var(--ink-3)" }}>
                  <div className="row gap-6">
                    <Calendar size={11} />
                    {new Date(item.discovered_on).toLocaleDateString("es-ES", {
                      day: "numeric", month: "long", year: "numeric",
                    })}
                  </div>
                  {item.location && (
                    <div className="row gap-6">
                      <MapPin size={11} />
                      <span className="clamp-1">
                        {[item.location.locality || item.location.name, item.location.region, item.location.country]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </div>
                  )}
                  {item.notes && (
                    <p style={{ fontStyle: "italic", marginTop: 4, color: "var(--ink-2)" }} className="clamp-2">
                      “{item.notes}”
                    </p>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {items.some((i) => !i.photo_url) && filtered.length > 0 && (
        <div style={{ marginTop: 20 }}>
          <Notice>
            Algunas especies aún no tienen fotografía personal: se muestra su ilustración
            científica. Puedes añadir fotos desde la galería de cada ficha.
          </Notice>
        </div>
      )}

      <Lightbox src={lightbox} onClose={() => setLightbox(null)} />
      <style>{`
        @keyframes fadeUp { from { opacity: 0; transform: translateY(12px) } }
        .album-card:hover { transform: translateY(-3px); box-shadow: var(--shadow); }
        .album-card { transition: transform .22s var(--ease), box-shadow .22s var(--ease); }
      `}</style>
    </div>
  );
}
