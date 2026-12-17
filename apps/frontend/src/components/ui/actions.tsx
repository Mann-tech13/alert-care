import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Spinner } from "../feedback/states";

type Variant = "primary" | "secondary" | "soft" | "danger" | "ghost";
type Props = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; loading?: boolean };
export function Button({
  variant = "primary",
  loading = false,
  disabled,
  className = "",
  children,
  type = "button",
  ...props
}: Props) {
  return (
    <button
      {...props}
      type={type}
      className={`button button-${variant} ${className}`}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
    >
      {loading && <Spinner label="Working" />} {children}
    </button>
  );
}
export function IconButton({
  label,
  children,
  ...props
}: Omit<Props, "children" | "aria-label"> & { label: string; children: ReactNode }) {
  return (
    <Button {...props} aria-label={label} className={`icon-button ${props.className ?? ""}`}>
      <span aria-hidden="true">{children}</span>
    </Button>
  );
}
