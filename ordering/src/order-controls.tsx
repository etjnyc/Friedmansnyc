import type { ReactNode } from "react";

export const field = "portal-field";

export function Choice({ id, label, value, onChange, options, placeholder, required, disabled }: {
  id: string; label: string; value: string; onChange: (value: string) => void;
  options: { value: string; label: string }[]; placeholder?: string; required?: boolean; disabled?: boolean;
}) {
  return (
    <div className="portal-field-group">
      <label htmlFor={id}>{label}</label>
      <select id={id} className={field} value={value} onChange={(event) => onChange(event.target.value)} required={required} disabled={disabled}>
        {placeholder ? <option value="" disabled>{placeholder}</option> : null}
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </div>
  );
}

export function CheckOption({ label, hint, checked, onChange }: {
  label: string; hint: string; checked: boolean; onChange: (checked: boolean) => void;
}) {
  return (
    <label className="portal-check-option">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      <span><strong>{label}</strong><small>{hint}</small></span>
    </label>
  );
}

export function Notice({ tone, children }: { tone: "error" | "ok" | "info"; children: ReactNode }) {
  return <div role={tone === "error" ? "alert" : "status"} className={`portal-notice portal-notice-${tone}`}>{children}</div>;
}
