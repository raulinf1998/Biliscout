import { useState } from "react";
import { Save, PencilLine } from "lucide-react";
import { api, ApiError } from "../lib/api";
import type { SpeciesDetail } from "../lib/types";
import { Modal, Field, Notice, LoadingButton } from "./ui";

const TEXT_FIELDS = [
  { key: "description", label: "Descripción" },
  { key: "physical_traits", label: "Características físicas" },
  { key: "habitat", label: "Hábitat" },
  { key: "feeding", label: "Alimentación" },
  { key: "behavior", label: "Comportamiento" },
  { key: "reproduction", label: "Reproducción" },
  { key: "migration", label: "Migración" },
  { key: "distribution_text", label: "Distribución (texto)" },
] as const;

export function SpeciesEditForm({
  open, onClose, species, onSaved,
}: {
  open: boolean;
  onClose: () => void;
  species: SpeciesDetail;
  onSaved: () => void;
}) {
  const [form, setForm] = useState({
    name_es: species.name_es ?? "",
    name_en: species.name_en ?? "",
    scientific_name: species.scientific_name,
    family_name: species.family_name ?? "",
    order_name: species.order_name ?? "",
    class_name: species.class_name ?? "",
    genus: species.genus ?? "",
    description: species.description ?? "",
    physical_traits: species.physical_traits ?? "",
    habitat: species.habitat ?? "",
    feeding: species.feeding ?? "",
    behavior: species.behavior ?? "",
    reproduction: species.reproduction ?? "",
    migration: species.migration ?? "",
    distribution_text: species.distribution_text ?? "",
    length_cm: species.length_cm?.toString() ?? "",
    weight_g: species.weight_g?.toString() ?? "",
    wingspan_cm: species.wingspan_cm?.toString() ?? "",
    conservation_status: species.conservation_status ?? "",
    notes: species.notes ?? "",
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const payload: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(form)) {
        if (k === "length_cm" || k === "weight_g" || k === "wingspan_cm") {
          payload[k] = v === "" ? null : Number(v);
        } else {
          payload[k] = v === "" ? null : v;
        }
      }
      await api.patch(`/api/species/${species.id}`, payload);
      onSaved();
      onClose();
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      wide
      title={<span className="row gap-8"><PencilLine size={16} /> Editar ficha</span>}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose}>Cancelar</button>
          <LoadingButton className="btn btn-primary" loading={saving} onClick={save}>
            <Save size={15} /> Guardar cambios
          </LoadingButton>
        </>
      }
    >
      {error && <Notice tone="warn">{error}</Notice>}
      <Notice>
        Los campos que edites aquí se marcan como <strong>datos manuales</strong> y no se
        sobrescribirán al actualizar desde APIs externas.
      </Notice>

      <div className="form-section">
        <div className="form-section-head"><h3>Identidad</h3></div>
        <div className="grid-2">
          <Field label="Nombre común (español)">
            <input className="input" value={form.name_es} onChange={(e) => set("name_es", e.target.value)} />
          </Field>
          <Field label="Nombre común (inglés)">
            <input className="input" value={form.name_en} onChange={(e) => set("name_en", e.target.value)} />
          </Field>
        </div>
        <div className="grid-3">
          <Field label="Nombre científico">
            <input className="input" value={form.scientific_name} onChange={(e) => set("scientific_name", e.target.value)} />
          </Field>
          <Field label="Familia">
            <input className="input" value={form.family_name} onChange={(e) => set("family_name", e.target.value)} />
          </Field>
          <Field label="Orden">
            <input className="input" value={form.order_name} onChange={(e) => set("order_name", e.target.value)} />
          </Field>
        </div>
        <div className="grid-3">
          <Field label="Clase">
            <input className="input" value={form.class_name} onChange={(e) => set("class_name", e.target.value)} />
          </Field>
          <Field label="Género">
            <input className="input" value={form.genus} onChange={(e) => set("genus", e.target.value)} />
          </Field>
          <Field label="Estado de conservación (IUCN)">
            <select className="select" value={form.conservation_status} onChange={(e) => set("conservation_status", e.target.value)}>
              <option value="">Sin datos</option>
              {["LC", "NT", "VU", "EN", "CR", "EW", "EX", "DD", "NE"].map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </Field>
        </div>
      </div>

      <div className="form-section">
        <div className="form-section-head"><h3>Medidas</h3></div>
        <div className="grid-3">
          <Field label="Longitud (cm)">
            <input className="input" type="number" step="0.1" value={form.length_cm} onChange={(e) => set("length_cm", e.target.value)} />
          </Field>
          <Field label="Envergadura (cm)">
            <input className="input" type="number" step="0.1" value={form.wingspan_cm} onChange={(e) => set("wingspan_cm", e.target.value)} />
          </Field>
          <Field label="Peso (g)">
            <input className="input" type="number" step="1" value={form.weight_g} onChange={(e) => set("weight_g", e.target.value)} />
          </Field>
        </div>
      </div>

      <div className="form-section">
        <div className="form-section-head"><h3>Ficha divulgativa</h3></div>
        {TEXT_FIELDS.map((f) => (
          <Field key={f.key} label={f.label}>
            <textarea
              className="textarea"
              value={(form as any)[f.key]}
              onChange={(e) => set(f.key, e.target.value)}
              rows={f.key === "description" ? 4 : 3}
            />
          </Field>
        ))}
      </div>

      <div className="form-section">
        <div className="form-section-head"><h3>Notas personales</h3></div>
        <Field label="Tus notas">
          <textarea className="textarea" value={form.notes} onChange={(e) => set("notes", e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}
