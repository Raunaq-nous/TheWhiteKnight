"use client";
import { useEffect, useState } from "react";
import { CREDIT } from "../lib/known";

/** One text field, kept as typed and saved when it is left. */
export function Words({ label, hint, value, onSave, rows, max = 300, placeholder }: { label: string; hint?: string; value: string; onSave: (v: string) => void; rows?: number; max?: number; placeholder?: string }) {
  const [t, setT] = useState(value); useEffect(() => setT(value), [value]);
  const p = { value: t, maxLength: max, placeholder, onChange: (e: { target: { value: string } }) => setT(e.target.value), onBlur: () => { if (t.trim() !== value) onSave(t.trim()); } };
  return <label className="field"><span>{label} {hint && <small>{hint}</small>}</span>{rows ? <textarea rows={rows} {...p} /> : <input {...p} />}</label>;
}
export function Examples({ items, label = "See examples" }: { items: readonly string[]; label?: string }) {
  return <details><summary>{label}</summary><ul className="dots" style={{ marginTop: 8 }}>{items.map(x => <li key={x}>{x}</li>)}</ul><p className="fine" style={{ marginTop: 8 }}>{CREDIT}</p></details>;
}
