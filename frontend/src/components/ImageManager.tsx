import { useEffect, useMemo, useRef, useState } from "react";
import {
  UploadCloud, Trash2, Camera, Palette, Star, X, Check, AlertTriangle, Sparkles,
} from "lucide-react";
import { api, ApiError } from "../lib/api";
import type { ImageAsset } from "../lib/types";
import { Modal, Notice, Badge, Field, ProgressBar } from "./ui";

/**
 * Gestor de imágenes de una especie. TODO ocurre en este único sitio:
 *  1. Se eligen o arrastran varias imágenes a la vez (o la cámara del móvil).
 *  2. Cada imagen tiene un marcador: «es mi ilustración» o «es una foto».
 *  3. Las ilustraciones pueden marcarse como macho / hembra / ambos.
 *  4. Se sube todo en una sola petición, con barra de progreso y el resultado
 *     archivo por archivo: una foto rota no tumba al resto.
 */

type Role = "illustration" | "personal";
/** Texto libre: «macho», «hembra», «ambos» o lo que escriba el usuario. */
type Sex = string | null;

interface Draft {
  key: string;
  file: File;
  url: string;
  role: Role;
  sex: Sex;
  error?: string;
}

const SEX_SUGGESTIONS = ["macho", "hembra", "ambos"] as const;

const MAX_MB = 25;

function prettySize(bytes: number) {
  return bytes > 1024 * 1024
    ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} kB`;
}

export function ImageManager({
  open,
  onClose,
  speciesId,
  images,
  onChanged,
}: {
  open: boolean;
  onClose: () => void;
  speciesId: number;
  images: ImageAsset[];
  onChanged: () => void;
}) {
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const [caption, setCaption] = useState("");
  const [author, setAuthor] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);

  const illustrations = useMemo(
    () => images.filter((i) => i.kind === "illustration"),
    [images],
  );
  const photos = useMemo(() => images.filter((i) => i.kind !== "illustration"), [images]);
  const hasIllustration = illustrations.length > 0;
  const illustrationsFull = illustrations.length >= 2;

  const defaultRole: Role = illustrationsFull ? "personal" : "illustration";

  const addFiles = (list: FileList | null) => {
    if (!list?.length) return;
    setError(null);
    const next: Draft[] = [];
    for (const file of Array.from(list)) {
      const isImage = file.type.startsWith("image/");
      const tooBig = file.size > MAX_MB * 1024 * 1024;
      next.push({
        key: `${file.name}-${file.size}-${Math.random().toString(36).slice(2, 8)}`,
        file,
        url: isImage ? URL.createObjectURL(file) : "",
        role: defaultRole,
        sex: null,
        error: !isImage
          ? "No es una imagen."
          : tooBig
            ? `Pesa ${prettySize(file.size)}; el máximo es ${MAX_MB} MB.`
            : undefined,
      });
    }
    setDrafts((d) => [...d, ...next]);
  };

  const update = (key: string, patch: Partial<Draft>) =>
    setDrafts((d) => d.map((x) => (x.key === key ? { ...x, ...patch } : x)));

  const removeDraft = (key: string) => {
    setDrafts((d) => {
      const target = d.find((x) => x.key === key);
      if (target?.url) URL.revokeObjectURL(target.url);
      return d.filter((x) => x.key !== key);
    });
  };

  const valid = drafts.filter((d) => !d.error);

  const upload = async () => {
    if (!valid.length) return;
    setError(null);
    setNotice(null);
    setProgress(0);
    const results: string[] = [];
    try {
      // Ilustraciones y fotos van en lotes distintos porque el tipo lo fija el
      // servidor; dentro de cada lote, todas las imágenes de una vez.
      for (const role of ["illustration", "personal"] as Role[]) {
        const group = valid.filter((d) => d.role === role);
        if (!group.length) continue;

        if (role === "illustration") {
          // Macho y hembra son ilustraciones con distinto sexo: dos peticiones.
          const bySex = new Map<Sex, Draft[]>();
          for (const d of group) {
            const k = d.sex;
            bySex.set(k, [...(bySex.get(k) ?? []), d]);
          }
          for (const [sex, items] of bySex) {
            await sendBatch(items, role, sex, results);
          }
        } else {
          await sendBatch(group, role, null, results);
        }
      }
      onChanged();
      setDrafts([]);
      setProgress(null);
      if (results.length) setNotice(results.join(" · "));
      else onClose();
    } catch (e) {
      const err = e as ApiError;
      setError(
        err.offline
          ? "Se perdió la conexión durante la subida. Revisa la cobertura e inténtalo otra vez; no se ha borrado nada de tu galería."
          : err.message,
      );
      setProgress(null);
    }
  };

  const sendBatch = async (items: Draft[], role: Role, sex: Sex, out: string[]) => {
    const form = new FormData();
    for (const item of items) form.append("files", item.file, item.file.name);
    form.append("kind", role);
    if (role === "illustration" && sex) form.append("sex", sex);
    if (caption) form.append("caption", caption);
    if (author) form.append("author", author);

    const res = await api.uploadWithProgress<{
      saved: number;
      failed: number;
      results: { filename: string; ok: boolean; error?: string }[];
    }>(`/api/species/${speciesId}/images/bulk`, form, setProgress);

    const okCount = res.saved;
    out.push(`${okCount} ${role === "illustration" ? "ilustración(es)" : "foto(s)"} guardada(s)`);
    const failures = res.results.filter((r) => !r.ok);
    if (failures.length) {
      setError(
        `${failures.length} archivo(s) no se pudieron guardar: ` +
          failures.map((f) => `${f.filename} (${f.error})`).join("; "),
      );
    }
  };

  const setKind = async (id: number, kind: "illustration" | "personal") => {
    // Convertir una foto en ilustración NO debe quitarle el sitio a la
    // ilustración que el usuario ya había elegido para el árbol.
    const yaElegida = illustrations.some((i) => i.is_primary && i.id !== id);
    await api.patch(`/api/images/${id}`, {
      kind,
      ...(kind === "illustration" && !yaElegida ? { is_primary: true } : {}),
    });
    onChanged();
  };

  const setSex = async (id: number, sex: Sex) => {
    await api.patch(`/api/images/${id}`, { sex });
    onChanged();
  };

  const remove = async (id: number) => {
    if (!confirm("¿Eliminar esta imagen? Se borrará también del servidor.")) return;
    await api.del(`/api/images/${id}`);
    onChanged();
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        drafts.forEach((d) => d.url && URL.revokeObjectURL(d.url));
        setDrafts([]);
        setProgress(null);
        setNotice(null);
        onClose();
      }}
      wide
      title="Imágenes de la especie"
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose}>Cerrar</button>
          <button
            className="btn btn-primary"
            disabled={!valid.length || progress !== null}
            onClick={upload}
          >
            <UploadCloud size={15} />
            {progress !== null
              ? `Subiendo… ${progress}%`
              : `Subir ${valid.length || ""} imagen(es)`}
          </button>
        </>
      }
    >
      {error && <Notice tone="warn">{error}</Notice>}
      {notice && !error && (
        <Notice>
          <Check size={13} /> {notice}
        </Notice>
      )}

      {progress !== null && (
        <div style={{ marginBottom: 12 }}>
          <ProgressBar value={progress} large />
          <div className="tiny" style={{ marginTop: 4 }}>
            Subiendo al servidor… {progress}%. No cierres esta ventana.
          </div>
        </div>
      )}

      {/* --- zona de subida --- */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          addFiles(e.dataTransfer.files);
        }}
        onClick={() => fileInput.current?.click()}
        style={{
          border: `2px dashed ${drag ? "var(--accent)" : "var(--line-strong)"}`,
          borderRadius: 14,
          padding: "20px 16px",
          textAlign: "center",
          cursor: "pointer",
          background: drag ? "var(--accent-soft)" : "var(--surface-2)",
        }}
      >
        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          multiple
          style={{ display: "none" }}
          onChange={(e) => {
            addFiles(e.target.files);
            e.target.value = "";
          }}
        />
        <div className="stack gap-8" style={{ alignItems: "center", color: "var(--ink-3)" }}>
          <UploadCloud size={24} style={{ opacity: 0.65 }} />
          <div style={{ fontSize: 13.5, fontWeight: 600, color: "var(--ink-2)" }}>
            Arrastra todas las imágenes aquí o toca para elegirlas
          </div>
          <div style={{ fontSize: 11.5 }}>
            Puedes seleccionar varias a la vez · PNG con transparencia, JPG, WebP · máx. {MAX_MB} MB
          </div>
        </div>
      </div>

      <div className="row gap-8" style={{ marginTop: 10, flexWrap: "wrap" }}>
        <button className="btn btn-sm btn-outline" onClick={() => cameraInput.current?.click()}>
          <Camera size={13} /> Hacer foto ahora
        </button>
        <input
          ref={cameraInput}
          type="file"
          accept="image/*"
          capture="environment"
          style={{ display: "none" }}
          onChange={(e) => {
            addFiles(e.target.files);
            e.target.value = "";
          }}
        />
        <span className="tiny" style={{ opacity: 0.75 }}>
          Elige el papel de cada imagen con los marcadores de abajo antes de subirlas.
        </span>
      </div>

      {/* --- borradores con marcador --- */}
      {drafts.length > 0 && (
        <div className="stack gap-10" style={{ marginTop: 16 }}>
          <span className="label">Por subir ({drafts.length})</span>
          {drafts.map((d) => (
            <div
              key={d.key}
              className="card"
              style={{ padding: 10, display: "flex", gap: 12, alignItems: "center" }}
            >
              <div
                style={{
                  width: 64,
                  height: 64,
                  flex: "none",
                  borderRadius: 10,
                  overflow: "hidden",
                  background:
                    "repeating-conic-gradient(var(--surface-2) 0% 25%, transparent 0% 50%) 50% / 12px 12px",
                  display: "grid",
                  placeItems: "center",
                }}
              >
                {d.url ? (
                  <img
                    src={d.url}
                    alt=""
                    style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }}
                  />
                ) : (
                  <AlertTriangle size={18} />
                )}
              </div>

              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="row gap-8" style={{ flexWrap: "wrap" }}>
                  <span style={{ fontSize: 12.5, fontWeight: 600 }} className="truncate">
                    {d.file.name}
                  </span>
                  <span className="tiny" style={{ opacity: 0.7 }}>{prettySize(d.file.size)}</span>
                </div>
                {d.error ? (
                  <div className="tiny" style={{ color: "var(--danger)", marginTop: 4 }}>
                    {d.error}
                  </div>
                ) : (
                  <div className="row gap-6" style={{ marginTop: 6, flexWrap: "wrap" }}>
                    <button
                      className={`chip ${d.role === "illustration" ? "active" : ""}`}
                      onClick={() => update(d.key, { role: "illustration" })}
                    >
                      <Palette size={11} /> Ilustración
                    </button>
                    <button
                      className={`chip ${d.role === "personal" ? "active" : ""}`}
                      onClick={() => update(d.key, { role: "personal", sex: null })}
                    >
                      <Camera size={11} /> Mi foto
                    </button>
                    {d.role === "illustration" && (
                      <>
                        <span className="tiny" style={{ opacity: 0.6 }}>·</span>
                        {SEX_SUGGESTIONS.map((s) => (
                          <button
                            key={s}
                            className={`chip ${(d.sex ?? "").toLowerCase() === s ? "active" : ""}`}
                            onClick={() => update(d.key, { sex: d.sex === s ? null : s })}
                            title={
                              s === "ambos"
                                ? "Una sola imagen con los dos sexos"
                                : `Ilustración del ${s}`
                            }
                          >
                            {s === "ambos" ? "los dos" : s}
                          </button>
                        ))}
                        <SexLabelInput
                          value={d.sex ?? ""}
                          onChange={(v) => update(d.key, { sex: v })}
                          placeholder="o escribe: MACHO y HEMBRA"
                        />
                      </>
                    )}
                  </div>
                )}
              </div>

              <button className="btn btn-icon" title="Quitar de la lista" onClick={() => removeDraft(d.key)}>
                <X size={15} />
              </button>
            </div>
          ))}

          <div className="grid-2">
            <Field label="Pie común (opcional)" hint="Se aplica a todas las que subas ahora.">
              <input
                className="input"
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder="Ej.: macho adulto en primavera"
              />
            </Field>
            <Field label="Autoría (opcional)">
              <input
                className="input"
                value={author}
                onChange={(e) => setAuthor(e.target.value)}
                placeholder="Tu nombre"
              />
            </Field>
          </div>
        </div>
      )}

      {/* --- ilustraciones ya guardadas --- */}
      <div className="stack gap-10" style={{ marginTop: 20 }}>
        <div className="row-between">
          <span className="label">Ilustraciones ({illustrations.length}/2)</span>
          <span className="tiny" style={{ opacity: 0.7 }}>
            {illustrations.length === 2
              ? "Se muestran una al lado de la otra"
              : illustrations.length === 1
                ? "Se muestra en grande"
                : "Aún no hay ilustración"}
          </span>
        </div>
        <div className="tiny" style={{ opacity: 0.75 }}>
          {illustrations.length === 0
            ? "Sin ilustración, la ficha usa tus fotos. Puedes añadir dos (macho y hembra) o una sola con los dos."
            : "Debajo de cada ilustración puedes escribir la etiqueta que quieras (por ejemplo «MACHO y HEMBRA» o «macho izquierda, hembra derecha»); también vale para cambiar el nombre de una que ya subiste."}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 10 }}>
          {illustrations.map((img) => (
            <div key={img.id} className="stack gap-6">
              <ImageCard
                img={img}
                sexOptions
                onSex={(s) => setSex(img.id, s)}
                onKind={(k) => setKind(img.id, k)}
                onRemove={() => remove(img.id)}
                // Con macho y hembra hay que poder elegir cuál sale fuera, pero
                // sin añadir texto: solo una estrella.
                onPrimary={
                  illustrations.length > 1 && !img.is_primary
                    ? () => api.post(`/api/images/${img.id}/primary`).then(onChanged)
                    : undefined
                }
                isChosen={illustrations.length > 1 && img.is_primary}
              />
            </div>
          ))}
        </div>
        {illustrations.length > 1 && (
          <div className="tiny" style={{ opacity: 0.8 }}>
            La principal es la que se ve en el árbol del inicio y en la Pokédex. Las dos siguen
            visibles en la ficha, una al lado de la otra.
          </div>
        )}
      </div>

      {/* --- fotos --- */}
      <div className="stack gap-10" style={{ marginTop: 20 }}>
        <span className="label">Mis fotos ({photos.length})</span>
        {photos.length === 0 ? (
          <div className="tiny" style={{ opacity: 0.75 }}>
            Sube fotos del avistamiento: se muestran en la galería de la ficha.
          </div>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(120px, 1fr))", gap: 10 }}>
            {photos.map((img) => (
              <ImageCard
                key={img.id}
                img={img}
                onKind={(k) => setKind(img.id, k)}
                onRemove={() => remove(img.id)}
                onPrimary={!img.is_primary ? () => api.post(`/api/images/${img.id}/primary`).then(onChanged) : undefined}
              />
            ))}
          </div>
        )}
      </div>

      {!hasIllustration && photos.length > 0 && (
        <Notice>
          <Sparkles size={13} /> Puedes convertir cualquiera de tus fotos en ilustración con el
          marcador «Ilustración».
        </Notice>
      )}
    </Modal>
  );
}

function ImageCard({
  img,
  sexOptions,
  onSex,
  onKind,
  onRemove,
  onPrimary,
  isChosen,
}: {
  img: ImageAsset;
  sexOptions?: boolean;
  onSex?: (s: Sex) => void;
  onKind: (k: "illustration" | "personal") => void;
  onRemove: () => void;
  onPrimary?: () => void;
  isChosen?: boolean;
}) {
  return (
    <div className="stack gap-6">
      <div
        style={{
          position: "relative",
          aspectRatio: "1",
          borderRadius: 10,
          overflow: "hidden",
          border: "1px solid var(--line)",
          background:
            "repeating-conic-gradient(var(--surface-2) 0% 25%, transparent 0% 50%) 50% / 14px 14px",
          display: "grid",
          placeItems: "center",
        }}
      >
        <img
          src={img.thumb_url || img.url || ""}
          alt=""
          style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }}
        />
        <div style={{ position: "absolute", top: 4, left: 4 }}>
          <Badge tone={img.kind === "illustration" ? "accent" : "outline"}>
            {img.kind === "illustration"
              ? (img.sex ?? "").trim().toLowerCase() === "ambos"
                ? "los dos"
                : (img.sex ?? "ilus.")
              : "foto"}
          </Badge>
        </div>
        <div style={{ position: "absolute", bottom: 4, right: 4, display: "flex", gap: 4 }}>
          {isChosen && (
            // Sin texto: la estrella rellena ya indica cuál se ve en el árbol.
            <span
              className="btn btn-icon"
              style={{ width: 24, height: 24, background: "rgba(0,0,0,.55)", border: "none", color: "#f4d58a" }}
              title="Es la que se ve en el árbol y en la Pokédex"
              aria-label="Ilustración elegida para el árbol"
            >
              <Star size={11} fill="currentColor" />
            </span>
          )}
          {onPrimary && (
            <button
              className="btn btn-icon"
              style={{ width: 24, height: 24, background: "rgba(0,0,0,.55)", border: "none", color: "#fff" }}
              onClick={onPrimary}
              title="Usar esta en el árbol y en la Pokédex"
            >
              <Star size={11} />
            </button>
          )}
          <button
            className="btn btn-icon"
            style={{ width: 24, height: 24, background: "rgba(0,0,0,.55)", border: "none", color: "#fff" }}
            onClick={onRemove}
            title="Eliminar"
          >
            <Trash2 size={11} />
          </button>
        </div>
      </div>
      <div className="row gap-4" style={{ flexWrap: "wrap" }}>
        {img.kind === "illustration" ? (
          <button className="chip" onClick={() => onKind("personal")} title="Convertir en foto">
            <Camera size={10} /> foto
          </button>
        ) : (
          <button className="chip" onClick={() => onKind("illustration")} title="Convertir en ilustración">
            <Palette size={10} /> ilustración
          </button>
        )}
      </div>
      {sexOptions && (
        <div className="stack gap-4">
          <div className="row gap-4" style={{ flexWrap: "wrap" }}>
            {SEX_SUGGESTIONS.map((s) => (
              <button
                key={s}
                className={`chip ${(img.sex ?? "").toLowerCase() === s ? "active" : ""}`}
                style={{ fontSize: 10, padding: "3px 8px" }}
                onClick={() => onSex?.(img.sex === s ? null : s)}
              >
                {s === "ambos" ? "los dos" : s}
              </button>
            ))}
          </div>
          <SexLabelInput
            value={img.sex ?? ""}
            onChange={(v) => onSex?.(v || null)}
            placeholder="o escribe: MACHO y HEMBRA"
            small
          />
        </div>
      )}
    </div>
  );
}


/**
 * Etiqueta libre de una ilustración.
 *
 * Antes solo se podía elegir «macho», «hembra» o un «AMBOS» fijo. Si la imagen
 * trae los dos sexos, el usuario necesita escribir en qué orden están
 * («MACHO izquierda, HEMBRA derecha»). Se guarda al salir del campo o con Enter
 * para no lanzar una petición por cada tecla.
 */
function SexLabelInput({
  value,
  onChange,
  placeholder,
  small,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  small?: boolean;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    const clean = draft.trim().slice(0, 60);
    if (clean !== (value ?? "")) onChange(clean);
  };
  return (
    <input
      className="input"
      value={draft}
      maxLength={60}
      placeholder={placeholder}
      aria-label="Nombre o descripción de la ilustración"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          commit();
          (e.target as HTMLInputElement).blur();
        }
      }}
      style={{
        fontSize: small ? 10.5 : 11.5,
        padding: small ? "4px 7px" : "6px 9px",
        minWidth: small ? 120 : 160,
        flex: 1,
      }}
    />
  );
}
