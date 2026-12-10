import { useRef, useState } from "react";
import { UploadCloud, Star, Trash2, Camera, Palette } from "lucide-react";
import { api, ApiError } from "../lib/api";
import type { ImageAsset } from "../lib/types";
import { Modal, Field, Notice, LoadingButton, Badge } from "./ui";

export function ImageUploader({
  open, onClose, speciesId, hasIllustration, images, onUploaded,
}: {
  open: boolean;
  onClose: () => void;
  speciesId: number;
  hasIllustration: boolean;
  images: ImageAsset[];
  onUploaded: () => void;
}) {
  const [kind, setKind] = useState<"illustration" | "personal" | "additional">(
    hasIllustration ? "personal" : "illustration",
  );
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [caption, setCaption] = useState("");
  const [author, setAuthor] = useState("");
  const [license, setLicense] = useState("");
  const [isPrimary, setIsPrimary] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const pick = (f: File | null) => {
    if (!f) return;
    if (!f.type.startsWith("image/")) {
      setError("El archivo debe ser una imagen (JPG, PNG, WEBP…).");
      return;
    }
    setFile(f);
    setError(null);
    const url = URL.createObjectURL(f);
    setPreview(url);
  };

  const upload = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    const form = new FormData();
    form.append("file", file);
    form.append("kind", kind);
    if (caption) form.append("caption", caption);
    if (author) form.append("author", author);
    if (license) form.append("license", license);
    form.append("is_primary", String(isPrimary));
    try {
      await api.upload(`/api/species/${speciesId}/images`, form);
      onUploaded();
      setFile(null);
      setPreview(null);
      setCaption("");
      onClose();
    } catch (e) {
      const err = e as ApiError;
      setError(
        err.offline
          ? "Sin conexión: las imágenes necesitan el servidor para guardarse. Inténtalo de nuevo cuando vuelvas a estar en línea."
          : err.message,
      );
    } finally {
      setBusy(false);
    }
  };

  const setPrimary = async (id: number) => {
    await api.post(`/api/images/${id}/primary`);
    onUploaded();
  };

  const remove = async (id: number) => {
    if (!confirm("¿Eliminar esta imagen? Se borrará también del servidor.")) return;
    await api.del(`/api/images/${id}`);
    onUploaded();
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title="Imágenes de la especie"
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose}>Cerrar</button>
          <LoadingButton className="btn btn-primary" loading={busy} disabled={!file} onClick={upload}>
            <UploadCloud size={15} /> Subir imagen
          </LoadingButton>
        </>
      }
    >
      {error && <Notice tone="warn">{error}</Notice>}

      <div className="toolbar">
        {[
          { v: "illustration", label: "Ilustración científica", icon: Palette },
          { v: "personal", label: "Fotografía personal", icon: Camera },
          { v: "additional", label: "Imagen adicional", icon: UploadCloud },
        ].map((o) => (
          <button
            key={o.v}
            className={`chip ${kind === o.v ? "active" : ""}`}
            onClick={() => setKind(o.v as any)}
          >
            <o.icon size={12} /> {o.label}
          </button>
        ))}
      </div>

      {kind === "illustration" && (
        <Notice>
          La ilustración es la imagen principal de la ficha y se usa en toda la aplicación. Debe ser
          una ilustración naturalista aportada manualmente (no se generan imágenes con IA).
        </Notice>
      )}

      <div
        onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          pick(e.dataTransfer.files?.[0] ?? null);
        }}
        onClick={() => inputRef.current?.click()}
        style={{
          border: `2px dashed ${drag ? "var(--accent)" : "var(--line-strong)"}`,
          borderRadius: 14,
          padding: 22,
          textAlign: "center",
          cursor: "pointer",
          background: drag ? "var(--accent-soft)" : "var(--surface-2)",
          transition: "all .2s",
        }}
      >
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          style={{ display: "none" }}
          onChange={(e) => pick(e.target.files?.[0] ?? null)}
        />
        {preview ? (
          <img src={preview} alt="Vista previa" style={{ maxHeight: 220, maxWidth: "100%", borderRadius: 8, objectFit: "contain" }} />
        ) : (
          <div className="stack gap-8" style={{ alignItems: "center", color: "var(--ink-3)" }}>
            <UploadCloud size={26} style={{ opacity: 0.6 }} />
            <div style={{ fontSize: 13.5, fontWeight: 600, color: "var(--ink-2)" }}>
              Arrastra una imagen o toca para elegirla
            </div>
            <div style={{ fontSize: 11.5 }}>
              Desde el ordenador o directamente desde la cámara del móvil · máx. 25 MB
            </div>
          </div>
        )}
      </div>

      <div className="grid-2">
        <Field label="Pie de foto">
          <input className="input" value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="Ej.: macho adulto en primavera" />
        </Field>
        <Field label="Autoría">
          <input className="input" value={author} onChange={(e) => setAuthor(e.target.value)} placeholder="Tu nombre / autor de la ilustración" />
        </Field>
      </div>
      <Field label="Licencia (opcional)" hint="Útil si la ilustración no es tuya: indica su licencia y autoría.">
        <input className="input" value={license} onChange={(e) => setLicense(e.target.value)} placeholder="Ej.: CC BY-NC 4.0" />
      </Field>

      {kind !== "illustration" && (
        <label className="row gap-8" style={{ fontSize: 13, cursor: "pointer" }}>
          <input type="checkbox" checked={isPrimary} onChange={(e) => setIsPrimary(e.target.checked)} />
          Usar como fotografía principal de la especie
        </label>
      )}

      {images.length > 0 && (
        <div className="stack gap-10" style={{ marginTop: 8 }}>
          <span className="label">Imágenes actuales ({images.length})</span>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(96px, 1fr))", gap: 9 }}>
            {images.map((img) => (
              <div key={img.id} style={{ position: "relative", aspectRatio: "1", borderRadius: 10, overflow: "hidden", border: "1px solid var(--line)" }}>
                <img src={img.thumb_url || img.url || ""} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
                <div style={{ position: "absolute", top: 3, left: 3 }}>
                  <Badge tone={img.kind === "illustration" ? "accent" : "outline"}>
                    {img.kind === "illustration" ? "ilus." : img.kind === "personal" ? "foto" : "extra"}
                  </Badge>
                </div>
                <div style={{ position: "absolute", bottom: 3, right: 3, display: "flex", gap: 3 }}>
                  {!img.is_primary && (
                    <button
                      className="btn btn-icon"
                      style={{ width: 22, height: 22, background: "rgba(0,0,0,.55)", border: "none", color: "#fff" }}
                      onClick={() => setPrimary(img.id)}
                      title="Marcar como principal"
                    >
                      <Star size={10} />
                    </button>
                  )}
                  <button
                    className="btn btn-icon"
                    style={{ width: 22, height: 22, background: "rgba(0,0,0,.55)", border: "none", color: "#fff" }}
                    onClick={() => remove(img.id)}
                    title="Eliminar"
                  >
                    <Trash2 size={10} />
                  </button>
                </div>
                {img.is_primary && (
                  <Star size={12} style={{ position: "absolute", top: 5, right: 5, color: "#f0c95c", fill: "#f0c95c" }} />
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </Modal>
  );
}
