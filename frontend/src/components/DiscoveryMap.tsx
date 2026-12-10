import { useEffect, useMemo, useState } from "react";
import { MapContainer, TileLayer, Marker, Popup, useMap, GeoJSON } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import type { MapPointT } from "../lib/types";
import { RarityBadge, Spinner, Notice } from "./ui";

const RARITY_COLOR: Record<string, string> = {
  "común": "#7d8f6a",
  "poco común": "#9c9a5f",
  "raro": "#b5863f",
  "muy raro": "#a35f42",
  "excepcional": "#8e3d4f",
};

function pinIcon(color: string) {
  return L.divIcon({
    className: "",
    html: `<div class="map-pin" style="background:${color}"></div>`,
    iconSize: [14, 14],
    iconAnchor: [7, 7],
  });
}

function FitBounds({ points, enabled }: { points: MapPointT[]; enabled: boolean }) {
  const map = useMap();
  useEffect(() => {
    if (!enabled || points.length === 0) return;
    const bounds = L.latLngBounds(
      points.filter((p) => p.latitude != null && p.longitude != null).map((p) => [p.latitude!, p.longitude!] as [number, number]),
    );
    if (bounds.isValid()) map.fitBounds(bounds, { padding: [46, 46], maxZoom: 11 });
  }, [points, enabled, map]);
  return null;
}

interface Filters {
  group?: string;
  country?: string;
  region?: string;
  year?: number;
  rarity?: string;
}

export function DiscoveryMap({
  compact,
  filters,
  height,
}: {
  compact?: boolean;
  filters?: Filters;
  height?: number | string;
}) {
  const [points, setPoints] = useState<MapPointT[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const qs = useMemo(() => {
    const p = new URLSearchParams();
    if (filters?.group) p.set("group", filters.group);
    if (filters?.country) p.set("country", filters.country);
    if (filters?.region) p.set("region", filters.region);
    if (filters?.year) p.set("year", String(filters.year));
    if (filters?.rarity) p.set("rarity", filters.rarity);
    const s = p.toString();
    return s ? `?${s}` : "";
  }, [filters]);

  useEffect(() => {
    setLoading(true);
    api
      .get<MapPointT[]>(`/api/maps/discoveries${qs}`)
      .then((d) => {
        setPoints(d);
        setError(null);
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [qs]);

  if (loading) return <Spinner label="Cargando mapa…" />;
  if (error) return <div style={{ padding: 16 }}><Notice tone="warn">{error}</Notice></div>;

  const center: [number, number] = points.length
    ? [points[0].latitude!, points[0].longitude!]
    : [43.36, -5.84];

  return (
    <div style={{ position: "relative", height: height ?? "100%", minHeight: compact ? 300 : 420 }}>
      <MapContainer
        center={center}
        zoom={points.length ? 8 : 7}
        style={{ height: "100%", width: "100%", borderRadius: "inherit" }}
        scrollWheelZoom={!compact}
        attributionControl
      >
        <TileLayer
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
        />
        <FitBounds points={points} enabled={!compact} />
        {points.map((p) => (
          <Marker
            key={p.discovery_id}
            position={[p.latitude!, p.longitude!]}
            icon={pinIcon(RARITY_COLOR[p.rarity ?? ""] ?? "#6d8b62")}
          >
            <Popup>
              <div style={{ minWidth: 168 }}>
                <div style={{ fontWeight: 700, fontSize: 13.5, marginBottom: 1 }}>
                  {p.name_es || p.scientific_name}
                </div>
                <div style={{ fontStyle: "italic", color: "#79816f", fontSize: 11.5, marginBottom: 6 }}>
                  {p.scientific_name}
                </div>
                <div style={{ fontSize: 11.5, color: "#4a5347" }}>
                  {new Date(p.discovered_on).toLocaleDateString("es-ES", {
                    day: "numeric", month: "long", year: "numeric",
                  })}
                </div>
                {(p.locality || p.region) && (
                  <div style={{ fontSize: 11.5, color: "#79816f" }}>
                    {[p.locality, p.region, p.country].filter(Boolean).join(" · ")}
                  </div>
                )}
                <div style={{ marginTop: 6 }}><RarityBadge rarity={p.rarity} size="sm" /></div>
                <Link
                  to={`/pokedex/${p.species_id}`}
                  style={{ display: "inline-block", marginTop: 8, fontSize: 11.5, color: "#3f5a3c", fontWeight: 700 }}
                >
                  Ver ficha →
                </Link>
              </div>
            </Popup>
          </Marker>
        ))}
      </MapContainer>

      {points.length === 0 && (
        <div
          style={{
            position: "absolute", inset: 0, display: "grid", placeItems: "center",
            background: "var(--glass)", backdropFilter: "blur(3px)", zIndex: 500,
            borderRadius: "inherit", padding: 24, textAlign: "center",
          }}
        >
          <div className="stack gap-8" style={{ alignItems: "center", maxWidth: 320 }}>
            <div className="serif" style={{ fontSize: 19 }}>Todavía no hay puntos en el mapa</div>
            <p className="muted" style={{ fontSize: 12.5 }}>
              Los descubrimientos aparecerán aquí cuando registres sus coordenadas GPS.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

export function DistributionLayerView({
  data,
  visibleKinds,
}: {
  data: { id: number; kind: string; geometry: any; is_occurrence_points: boolean; license: string | null; source: string }[];
  visibleKinds: Set<string>;
}) {
  return (
    <>
      {data
        .filter((d) => visibleKinds.has(d.kind) && d.geometry)
        .map((d) =>
          d.is_occurrence_points ? (
            <GeoJSON
              key={`${d.id}-pts`}
              data={d.geometry}
              pointToLayer={(_f, latlng) =>
                L.circleMarker(latlng, {
                  radius: 3,
                  color: "#6d8b62",
                  fillColor: "#6d8b62",
                  fillOpacity: 0.45,
                  weight: 0.6,
                })
              }
            />
          ) : (
            <GeoJSON key={d.id} data={d.geometry} style={{ color: "#3f5a3c", weight: 1.6, fillOpacity: 0.18 }} />
          ),
        )}
    </>
  );
}
