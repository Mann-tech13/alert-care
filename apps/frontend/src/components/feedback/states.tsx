import type { ReactNode } from "react";
import { CircleAlert, Inbox, X } from "lucide-react";
import { Card } from "../ui/display";
import type { Tone } from "../ui/display";

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <span role="status" className="spinner-wrap">
      <span className="spinner" aria-hidden="true" />
      <span className="sr-only">{label}</span>
    </span>
  );
}
export function Skeleton({ label = "Loading content" }: { label?: string }) {
  return (
    <div role="status" className="skeleton">
      <span className="sr-only">{label}</span>
      <span aria-hidden="true" />
      <span aria-hidden="true" />
    </div>
  );
}
export function Alert({
  title,
  children,
  tone = "info",
}: {
  title: string;
  children?: ReactNode;
  tone?: Tone;
}) {
  return (
    <div className={`alert tone-${tone}`} role={tone === "error" ? "alert" : "status"}>
      <strong>{title}</strong>
      {children && <div>{children}</div>}
    </div>
  );
}
export function Toast({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  return (
    <div className="toast">
      <span role="status">{message}</span>
      <button
        className="button button-ghost icon-button"
        type="button"
        aria-label="Dismiss message"
        onClick={onDismiss}
      >
        <X aria-hidden="true" size={18} />
      </button>
    </div>
  );
}
export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <Card className="feedback">
      <Inbox aria-hidden="true" />
      <h3>{title}</h3>
      <p>{description}</p>
      {action}
    </Card>
  );
}
export function ErrorState({
  title = "Something went wrong",
  description,
  action,
}: {
  title?: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <Card className="feedback">
      <div role="alert">
        <CircleAlert aria-hidden="true" />
        <h3>{title}</h3>
        <p>{description}</p>
      </div>
      {action}
    </Card>
  );
}
