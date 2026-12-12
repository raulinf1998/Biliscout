import { type ReactNode, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { X, AlertTriangle, Info, Loader2, ChevronLeft, ChevronRight } from "lucide-react";
import clsx from "clsx";
import type { Rarity } from "../lib/types";

export const RARITY_LIST: Rarity[] = ["común", "poco común", "raro", "muy raro", "excepcional"];

const RARITY_KEY: Record<string, string> = {
  "común": "comun",
  "poco común": "poco-comun",
  "raro": "raro",
  "muy raro": "muy-raro",
  "excepcional": "excepcional",
};

export function RarityBadge({
  rarity,
  manual,
  provisional,
  size = "md",
}: {
  rarity?: Rarity | string | null;
  manual?: boolean;
  provisional?: boolean;
  size?: "sm" | "md";
}) {
  if (!rarity) {
    return (
      <span className={clsx("badge badge-outline", size === "sm" && "text-[9.5px]")}>
        <span className="dot" /> sin rareza
      </span>
    );
  }
  return (
    <span
      className={clsx("badge rarity", `rarity-${RARITY_KEY[rarity] ?? "none"}`, size === "sm" && "!text-[9.5px] !px-2")}
      title={
        manual
          ? "Rareza ajustada manualmente (se conserva el cálculo automático)"
          : provisional
            ? "Cálculo provisional: faltan datos"
            : "Cálculo automático con datos de GBIF"
      }
    >
      <span className="dot" />
      {rarity}
      {manual && " ✎"}
      {!manual && provisional && " ~"}
    </span>
  );
}

export function Badge({ children, tone = "default" }: { children: ReactNode; tone?: "default" | "accent" | "outline" }) {
  return <span className={clsx("badge", tone === "accent" && "badge-accent", tone === "outline" && "badge-outline")}>{children}</span>;
}

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;
  return createPortal(
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={clsx("modal", wide && "modal-lg")} role="dialog" aria-modal="true">
        <div className="modal-head">
          <div className="panel-title">{title}</div>
          <button className="btn btn-icon" onClick={onClose} aria-label="Cerrar">
            <X size={17} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

/**
 * Visor a pantalla completa con navegación.
 *
 * Antes solo mostraba una imagen: si una especie tenía varias fotos no había
 * forma de pasar de una a otra. Ahora:
 *  - flechas ← → del teclado y botones laterales,
 *  - gesto de deslizar en el móvil,
 *  - «1 de 3» abajo, y la tira de miniaturas.
 */
export function Lightbox({
  src,
  alt,
  onClose,
}: {
  src: string | null;
  alt?: string;
  onClose: () => void;
}) {
  return (
    <LightboxGallery
      images={src ? [{ url: src, label: alt }] : []}
      index={0}
      onIndex={() => {}}
      onClose={onClose}
    />
  );
}

export interface GalleryImage {
  url: string;
  label?: string | null;
  thumb?: string | null;
}

export function LightboxGallery({
  images,
  index,
  onIndex,
  onClose,
  open = true,
}: {
  images: GalleryImage[];
  index: number;
  onIndex: (i: number) => void;
  onClose: () => void;
  /** false = cerrado. Sin esto, el componente siempre pintaba el visor. */
  open?: boolean;
}) {
  const count = images.length;
  const current = images[Math.min(Math.max(index, 0), Math.max(count - 1, 0))];
  const go = (delta: number) => {
    if (count < 2) return;
    onIndex((index + delta + count) % count);
  };

  useEffect(() => {
    if (!open || !count) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
      if (e.key === "ArrowRight") go(1);
      if (e.key === "ArrowLeft") go(-1);
    };
    document.addEventListener("keydown", onKey);
    // Con el visor abierto, la página de detrás no debe moverse.
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  });

  const touch = useRef<{ x: number; y: number } | null>(null);
  // Cerrado o vacío: NADA que pintar (antes se abría solo al entrar en la ficha).
  if (!open || !current) return null;

  return createPortal(
    <div
      className="lightbox"
      onClick={onClose}
      onTouchStart={(e) => {
        const t = e.touches[0];
        touch.current = { x: t.clientX, y: t.clientY };
      }}
      onTouchEnd={(e) => {
        if (!touch.current) return;
        const t = e.changedTouches[0];
        const dx = t.clientX - touch.current.x;
        const dy = t.clientY - touch.current.y;
        if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) go(dx < 0 ? 1 : -1);
        touch.current = null;
      }}
    >
      <button className="btn btn-icon lightbox-close" onClick={onClose} aria-label="Cerrar">
        <X size={20} />
      </button>

      {count > 1 && (
        <button
          className="btn btn-icon lightbox-nav lightbox-prev"
          onClick={(e) => {
            e.stopPropagation();
            go(-1);
          }}
          aria-label="Imagen anterior"
        >
          <ChevronLeft size={24} />
        </button>
      )}

      <figure onClick={(e) => e.stopPropagation()} style={{ margin: 0, display: "grid", placeItems: "center", gap: 10 }}>
        <img src={current.url} alt={current.label || ""} />
        <figcaption className="lightbox-caption">
          {current.label ? `${current.label} · ` : ""}
          {count > 1 ? `${Math.min(Math.max(index, 0), count - 1) + 1} de ${count}` : ""}
        </figcaption>
      </figure>

      {count > 1 && (
        <>
          <button
            className="btn btn-icon lightbox-nav lightbox-next"
            onClick={(e) => {
              e.stopPropagation();
              go(1);
            }}
            aria-label="Imagen siguiente"
          >
            <ChevronRight size={24} />
          </button>
          <div className="lightbox-thumbs" onClick={(e) => e.stopPropagation()}>
            {images.map((im, i) => (
              <button
                key={`${im.url}-${i}`}
                className={clsx("lightbox-thumb", i === index && "active")}
                onClick={() => onIndex(i)}
                aria-label={`Ver imagen ${i + 1}`}
              >
                <img src={im.thumb || im.url} alt="" />
              </button>
            ))}
          </div>
        </>
      )}
    </div>,
    document.body,
  );
}

export function Notice({
  children,
  tone = "default",
}: {
  children: ReactNode;
  tone?: "default" | "warn" | "info";
}) {
  return (
    <div className={clsx("notice", tone === "warn" && "notice-warn", tone === "info" && "notice-info")}>
      {tone === "warn" ? <AlertTriangle size={16} /> : <Info size={16} />}
      <div>{children}</div>
    </div>
  );
}

export function Empty({
  icon,
  title,
  children,
  action,
}: {
  icon?: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty-icon">{icon ?? <Info size={22} />}</div>
      <h3 style={{ fontSize: 19 }}>{title}</h3>
      {children && <p style={{ maxWidth: 420, fontSize: 13.5 }}>{children}</p>}
      {action}
    </div>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="row gap-10" style={{ padding: 28, justifyContent: "center", color: "var(--ink-3)" }}>
      <div className="spinner" /> {label ?? "Cargando…"}
    </div>
  );
}

export function ProgressBar({ value, large }: { value: number; large?: boolean }) {
  return (
    <div className={clsx("bar", large && "bar-lg")}>
      <span style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}

export function Stat({
  label,
  value,
  hint,
  icon,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="card card-pad stack gap-6" style={{ minWidth: 0 }}>
      <div className="row-between">
        <span className="tiny">{label}</span>
        {icon && <span style={{ color: "var(--ink-4)" }}>{icon}</span>}
      </div>
      <div className="serif" style={{ fontSize: 34, lineHeight: 1, letterSpacing: "-0.03em" }}>
        {value}
      </div>
      {hint && <div className="muted" style={{ fontSize: 12 }}>{hint}</div>}
    </div>
  );
}

export function Field({
  label,
  hint,
  children,
  error,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
  error?: string;
}) {
  return (
    <div className="field">
      <label>{label}</label>
      {children}
      {hint && !error && <span className="muted" style={{ fontSize: 11.5 }}>{hint}</span>}
      {error && <span style={{ fontSize: 11.5, color: "var(--danger)" }}>{error}</span>}
    </div>
  );
}

export function LoadingButton({
  loading,
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { loading?: boolean }) {
  return (
    <button {...props} disabled={loading || props.disabled}>
      {loading ? <Loader2 size={15} className="animate-spin" style={{ animation: "spin .8s linear infinite" }} /> : null}
      {children}
    </button>
  );
}

export const CONSERVATION_LABELS: Record<string, { label: string; color: string }> = {
  EX: { label: "Extinta", color: "#6b4b4b" },
  EW: { label: "Extinta en estado silvestre", color: "#7a5a52" },
  CR: { label: "En peligro crítico", color: "#a4322f" },
  EN: { label: "En peligro", color: "#b8542f" },
  VU: { label: "Vulnerable", color: "#b5863f" },
  NT: { label: "Casi amenazada", color: "#9c9a5f" },
  LC: { label: "Preocupación menor", color: "#6d8b62" },
  DD: { label: "Datos insuficientes", color: "#8a8f80" },
  NE: { label: "No evaluada", color: "#a2a897" },
};
