import { useId } from "react";
import type {
  InputHTMLAttributes,
  TextareaHTMLAttributes,
  SelectHTMLAttributes,
  ReactNode,
} from "react";

type FieldProps = { label: string; hint?: string; error?: string };
function Field({
  label,
  hint,
  error,
  id,
  children,
}: FieldProps & { id: string; children: ReactNode }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children}
      {hint && (
        <p id={id + "-hint"} className="field-hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={id + "-error"} className="field-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

function fieldAria(id: string, hint?: string, error?: string, describedBy?: string) {
  return {
    "aria-invalid": error ? true : undefined,
    "aria-describedby":
      [describedBy, hint && id + "-hint", error && id + "-error"].filter(Boolean).join(" ") ||
      undefined,
  };
}
export function Input({
  label,
  hint,
  error,
  id,
  "aria-describedby": description,
  ...props
}: FieldProps & InputHTMLAttributes<HTMLInputElement>) {
  const generated = useId();
  const field = id ?? generated;
  return (
    <Field id={field} label={label} hint={hint} error={error}>
      <input
        {...props}
        {...fieldAria(field, hint, error, description)}
        id={field}
        className="control"
      />
    </Field>
  );
}
export function Textarea({
  label,
  hint,
  error,
  id,
  "aria-describedby": description,
  ...props
}: FieldProps & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const generated = useId();
  const field = id ?? generated;
  return (
    <Field id={field} label={label} hint={hint} error={error}>
      <textarea
        {...props}
        {...fieldAria(field, hint, error, description)}
        id={field}
        className="control"
      />
    </Field>
  );
}
export function Select({
  label,
  hint,
  error,
  id,
  "aria-describedby": description,
  children,
  ...props
}: FieldProps & SelectHTMLAttributes<HTMLSelectElement>) {
  const generated = useId();
  const field = id ?? generated;
  return (
    <Field id={field} label={label} hint={hint} error={error}>
      <select
        {...props}
        {...fieldAria(field, hint, error, description)}
        id={field}
        className="control"
      >
        {children}
      </select>
    </Field>
  );
}

type CheckProps = Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "role"> & { label: string };
export function Checkbox({ label, ...props }: CheckProps) {
  return (
    <label className="choice">
      <input {...props} type="checkbox" />
      <span>{label}</span>
    </label>
  );
}
export function Switch({ label, ...props }: CheckProps) {
  return (
    <label className="choice">
      <input {...props} type="checkbox" role="switch" className="switch" />
      <span>{label}</span>
    </label>
  );
}
export function RadioGroup({
  legend,
  name,
  options,
  value,
  onChange,
  disabled,
  error,
}: {
  legend: string;
  name: string;
  options: readonly { label: string; value: string }[];
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  error?: string;
}) {
  const id = useId();
  return (
    <fieldset
      disabled={disabled}
      className="field"
      aria-describedby={error ? id : undefined}
      aria-invalid={error ? true : undefined}
    >
      <legend>{legend}</legend>
      {options.map((option) => (
        <label key={option.value} className="choice">
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={value === option.value}
            onChange={() => onChange(option.value)}
          />
          {option.label}
        </label>
      ))}
      {error && (
        <p id={id} role="alert" className="field-error">
          {error}
        </p>
      )}
    </fieldset>
  );
}
