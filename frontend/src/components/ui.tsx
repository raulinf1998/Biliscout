import { type ReactNode, useEffect } from "react";
import { createPortal } from "react-dom";
import { X, AlertTriangle, Info, Loader2 } from "lucide-react";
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

export function Lightbox({ src, alt, onClose }: { src: string | null; alt?: string; onClose: () => void }) {
  useEffect(() => {
    if (!src) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [src, onClose]);
  if (!src) return null;
  return createPortal(
    <div className="lightbox" onClick={onClose}>
      <button className="btn btn-icon lightbox-close" onClick={onClose} aria-label="Cerrar">
        <X size={20} />
      </button>
      <img src={src} alt={alt || ""} onClick={(e) => e.stopPropagation()} />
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
