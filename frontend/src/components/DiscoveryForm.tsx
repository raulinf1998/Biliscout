import { useEffect, useState } from "react";
import { MapPin, Crosshair, Check, Camera, Loader2 } from "lucide-react";
import { MapContainer, TileLayer, Marker, useMapEvents } from "react-leaflet";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { api, ApiError, mutateOrQueue } from "../lib/api";
import { newOperationId } from "../lib/offline";
import { Modal, Field, Notice, LoadingButton } from "./ui";

/** Datos que el servidor devuelve al tocar el mapa (`/api/maps/geocode/reverse`). */
interface PlaceInfo {
  ok: boolean;
  error?: string;
  country?: string | null;
  country_code?: string | null;
  region?: string | null;
  province?: string | null;
  locality?: string | null;
  postcode?: string | null;
  road?: string | null;
  display_name?: string | null;
  name?: string | null;
  lat?: number;
  lon?: number;
}

const markerIcon = L.divIcon({
  className: "",
  html: '<div style="width:18px;height:18px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:#3f5a3c;border:2.5px solid #fff;box-shadow:0 2px 6px rgba(0,0,0,.35)"></div>',
  iconSize: [18, 18],
  iconAnchor: [9, 18],
});

function LocationPicker({
  value,
  onChange,
}: {
  value: [number, number] | null;
  onChange: (v: [number, number]) => void;
}) {
  /** Si las coordenadas cambian desde fuera (GPS), el mapa va hasta el punto. */
  function Follower({ coords }: { coords: [number, number] | null }) {
    const map = useMapEvents({});
    useEffect(() => {
      if (coords) map.flyTo(coords, Math.max(map.getZoom(), 13));
    }, [coords, map]);
    return null;
  }

  function Clicker() {
    useMapEvents({
      click(e) {
        onChange([e.latlng.lat, e.latlng.lng]);
      },
    });
    return null;
  }
  return (
    <div style={{ height: 210, borderRadius: 12, overflow: "hidden", border: "1px solid var(--line)" }}>
      <MapContainer center={value ?? [43.36, -5.84]} zoom={value ? 12 : 8} style={{ height: "100%", width: "100%" }} scrollWheelZoom>
        <TileLayer
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          attribution='&copy; OpenStreetMap'
        />
        <Clicker />
        <Follower coords={value} />
        {value && <Marker position={value} icon={markerIcon} />}
      </MapContainer>
    </div>
  );
}

export function DiscoveryForm({
  open, onClose, speciesId, speciesName, onSaved,
}: {
  open: boolean;
  onClose: () => void;
  speciesId: number;
  speciesName: string;
  onSaved: () => void;
}) {
  const today = new Date().toISOString().slice(0, 10);
  const [date, setDate] = useState(today);
  const [time, setTime] = useState("");
  const [coords, setCoords] = useState<[number, number] | null>(null);
  const [country, setCountry] = useState("España");
  const [region, setRegion] = useState("Asturias");
  const [locality, setLocality] = useState("");
  const [placeName, setPlaceName] = useState("");
  const [count, setCount] = useState("");
  const [sex, setSex] = useState("");
  const [age, setAge] = useState("");
  const [notes, setNotes] = useState("");
  const [place, setPlace] = useState<PlaceInfo | null>(null);
  // ¿El país/región/localidad los puso el mapa o los escribió el usuario?
  const [autoFilled, setAutoFilled] = useState(false);
  const [placeState, setPlaceState] = useState<"idle" | "loading" | "error">("idle");
  const [placeError, setPlaceError] = useState("");
  const [gpsState, setGpsState] = useState<"idle" | "loading" | "error">("idle");
  const [gpsError, setGpsError] = useState("");
  const [saving, setSaving] = useState(false);
  const [queued, setQueued] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const saved = localStorage.getItem("biliscout.lastRegion");
    if (saved) setRegion(saved);
  }, [open]);

  /**
   * Al tocar el mapa (o usar el GPS) se pregunta al servidor por el lugar y se
   * rellenan país, región, provincia y localidad. Si el servicio no responde,
   * se avisa y los campos se dejan como están: nunca se inventa un lugar.
   */
  const locate = (coords: [number, number]) => {
    setCoords(coords);
    setPlaceState("loading");
    setPlaceError("");
    api
      .get<PlaceInfo>(`/api/maps/geocode/reverse?lat=${coords[0]}&lon=${coords[1]}`)
      .then((info) => {
        if (!info.ok) {
          setPlaceState("error");
          setPlaceError(info.error || "No se pudo averiguar el lugar. Puedes escribirlo a mano.");
          return;
        }
        setPlace(info);
        setPlaceState("idle");
        setAutoFilled(true);
        if (info.country) setCountry(info.country);
        if (info.region) setRegion(info.region);
        if (info.locality) setLocality(info.locality);
        if (info.name) setPlaceName((current) => current || info.name || "");
      })
      .catch((e: ApiError) => {
        setPlaceState("error");
        setPlaceError(e.message);
      });
  };

  const useGps = () => {
    if (!navigator.geolocation) {
      setGpsState("error");
      setGpsError("Tu dispositivo no soporta geolocalización.");
      return;
    }
    setGpsState("loading");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        locate([pos.coords.latitude, pos.coords.longitude]);
        setGpsState("idle");
      },
      (err) => {
        setGpsState("error");
        setGpsError(
          err.code === 1
            ? "Permiso denegado. Puedes colocar el punto manualmente en el mapa."
            : "No se pudo obtener la ubicación. Selecciónala en el mapa.",
        );
      },
      { enableHighAccuracy: true, timeout: 12000 },
    );
  };

  const submit = async () => {
    if (!date) {
      setError("La fecha de descubrimiento es obligatoria.");
      return;
    }
    setSaving(true);
    setError(null);
    const payload = {
      discovered_on: date,
      discovered_time: time ? `${time}:00` : null,
      count_observed: count ? Number(count) : null,
      sex: sex || null,
      age_plumage: age || null,
      notes: notes || null,
      location:
        coords || locality || placeName || region
          ? {
              name: placeName || locality || null,
              latitude: coords?.[0] ?? null,
              longitude: coords?.[1] ?? null,
              country: country || null,
              region: region || null,
              locality: locality || null,
              source: coords ? "gps" : "manual",
            }
          : null,
    };
    try {
      const res = await mutateOrQueue(
        newOperationId(),
        "discovery",
        "create",
        { ...payload, species_id: speciesId },
        () => api.post(`/api/species/${speciesId}/discoveries`, payload),
      );
      if (res.queued) {
        setQueued(true);
        onSaved();
        setTimeout(() => {
          setQueued(false);
          onClose();
        }, 2200);
      } else {
        localStorage.setItem("biliscout.lastRegion", region);
        onSaved();
        onClose();
        resetForm();
      }
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setSaving(false);
    }
  };

  const resetForm = () => {
    setPlace(null);
    setPlaceState("idle");
    setPlaceError("");
    setAutoFilled(false);
    setCountry("España");
    setRegion("");
    setLocality("");
    setPlaceName("");
    setNotes("");
    setCount("");
    setSex("");
    setAge("");
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title={
        <span className="stack gap-2">
          <span>Registrar descubrimiento</span>
          <span className="sci" style={{ fontSize: 12, fontFamily: "inherit" }}>{speciesName}</span>
        </span>
      }
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose}>Cancelar</button>
          <LoadingButton className="btn btn-primary" loading={saving} onClick={submit}>
            <Check size={15} /> Guardar descubrimiento
          </LoadingButton>
        </>
      }
    >
      {queued && (
        <Notice tone="info">
          Guardado en tu dispositivo. Se sincronizará automáticamente cuando vuelvas a tener conexión.
        </Notice>
      )}
      {error && <Notice tone="warn">{error}</Notice>}

      <div className="grid-2">
        <Field label="Fecha de descubrimiento">
          <input className="input" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} required />
        </Field>
        <Field label="Hora (opcional)">
          <input className="input" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
        </Field>
      </div>

      <div className="stack gap-8">
        <div className="row-between">
          <span className="label">Ubicación</span>
          <button className="btn btn-sm btn-outline" onClick={useGps} disabled={gpsState === "loading"}>
            {gpsState === "loading" ? <Loader2 size={12} style={{ animation: "spin 1s linear infinite" }} /> : <Crosshair size={12} />}
            {gpsState === "loading" ? "Obteniendo GPS…" : "Usar mi GPS"}
          </button>
        </div>
        {gpsError && <Notice tone="warn">{gpsError}</Notice>}
          <LocationPicker value={coords} onChange={locate} />
        <div className="row-between gap-8" style={{ fontSize: 11.5, color: "var(--ink-3)", flexWrap: "wrap" }}>
          <span className="row gap-6">
            <MapPin size={12} />
            {coords ? (
              <span className="mono">{coords[0].toFixed(5)}, {coords[1].toFixed(5)}</span>
            ) : (
              <span>Toca el mapa y se rellenan solos el país, la región y la localidad.</span>
            )}
          </span>
          {placeState === "loading" && (
            <span className="row gap-6">
              <Loader2 size={12} style={{ animation: "spin 1s linear infinite" }} />
              Buscando el lugar…
            </span>
          )}
          {placeState === "idle" && place?.name && (
            <span className="row gap-6" style={{ color: "var(--accent)" }}>
              <Check size={12} /> {place.name}
            </span>
          )}
        </div>
        {placeState === "error" && (
          <Notice tone="warn">
            {placeError} El país, la región y la localidad se quedan como estaban para que los
            revises a mano.
          </Notice>
        )}
      </div>

      {autoFilled && (
        <div className="tiny" style={{ opacity: 0.85 }}>
          Rellenado con el mapa: país, región y localidad. Puedes corregirlo a mano.
        </div>
      )}
      <div className="grid-3">
        <Field label="País">
          <input className="input" value={country} onChange={(e) => { setAutoFilled(false); setCountry(e.target.value); }} />
        </Field>
        <Field label="Región / Comunidad">
          <input className="input" value={region} onChange={(e) => { setAutoFilled(false); setRegion(e.target.value); }} />
        </Field>
        <Field label="Localidad">
          <input className="input" value={locality} onChange={(e) => { setAutoFilled(false); setLocality(e.target.value); }} placeholder="Oviedo" />
        </Field>
      </div>

      <Field label="Nombre del lugar (opcional)">
        <input className="input" value={placeName} onChange={(e) => setPlaceName(e.target.value)} placeholder="Ej.: Senda del monte Naranco" />
      </Field>

      <div className="grid-3">
        <Field label="Nº de ejemplares">
          <input className="input" type="number" min={0} value={count} onChange={(e) => setCount(e.target.value)} placeholder="1" />
        </Field>
        <Field label="Sexo">
          <select className="select" value={sex} onChange={(e) => setSex(e.target.value)}>
            <option value="">No conocido</option>
            <option value="macho">Macho</option>
            <option value="hembra">Hembra</option>
            <option value="pareja">Pareja / grupo mixto</option>
          </select>
        </Field>
        <Field label="Edad / Plumaje">
          <select className="select" value={age} onChange={(e) => setAge(e.target.value)}>
            <option value="">No conocido</option>
            <option value="adulto">Adulto</option>
            <option value="juvenil">Juvenil</option>
            <option value="nupcial">Plumaje nupcial</option>
            <option value="invernal">Plumaje invernal</option>
          </select>
        </Field>
      </div>

      <Field label="Notas personales">
        <textarea className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="¿Qué te llamó la atención? ¿Cómo lo identificaste?" />
      </Field>

      <div className="notice">
        <Camera size={15} />
        <div>
          Tras guardar podrás adjuntar una fotografía desde la galería de la ficha. Las fotos se
          guardan en tu servidor, nunca en la nube.
        </div>
      </div>
    </Modal>
  );
}
