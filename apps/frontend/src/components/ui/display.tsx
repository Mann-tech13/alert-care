import type { ReactNode } from "react";
import { Circle, CircleAlert, CircleCheck, Info, OctagonAlert } from "lucide-react";

export type Tone = "neutral" | "success" | "warning" | "error" | "info";
export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`card ${className}`}>{children}</div>;
}
export function Badge({ children, tone = "neutral" }: { children: ReactNode; tone?: Tone }) {
  return <span className={`badge tone-${tone}`}>{children}</span>;
}
export function StatusIndicator({ label, tone = "neutral" }: { label: string; tone?: Tone }) {
  const Icon = {
    neutral: Circle,
    success: CircleCheck,
    warning: CircleAlert,
    error: OctagonAlert,
    info: Info,
  }[tone];
  return (
    <Badge tone={tone}>
      <Icon size={15} aria-hidden="true" />
      {label}
    </Badge>
  );
}
export function Avatar({ name }: { name: string }) {
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => Array.from(word)[0])
    .join("")
    .toLocaleUpperCase();
  return (
    <span className="avatar" aria-hidden="true">
      {initials || "?"}
    </span>
  );
}
export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="page-header">
      <div>
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="cluster">{actions}</div>}
    </header>
  );
}
