import type { ReactNode } from "react";
import { ApiError } from "../../lib/api/client";
import { Button } from "../../components/ui/actions";
import { Checkbox } from "../../components/ui/forms";
import { Badge } from "../../components/ui/display";
import { Alert, ErrorState } from "../../components/feedback/states";
import { description } from "../auth/errors";
import { roleLabels, permissionLabels } from "./api";
import type { FamilyRole, Scope } from "./api";
import { isAmbiguous } from "./hooks";

const messages: Record<string, string> = {
  LAST_ADMIN: "This family needs at least one active Admin.",
  PARENT_PROFILE_ALREADY_ACTIVE:
    "This person already has an active Parent profile in another family.",
  DUPLICATE_INVITATION: "A pending invitation already exists for that email address.",
  ALREADY_MEMBER: "This account already belongs to the family.",
  INVITATION_EXPIRED: "This invitation has expired. Ask the family Admin to resend it.",
  INVITATION_USED: "This invitation has already been used, declined, or cancelled.",
  IDEMPOTENCY_CONFLICT: "This request conflicts with a previous attempt. Check the latest status.",
  CONSENT_REQUIRED: "The Parent has not granted access to these details.",
  VERSION_CONFLICT: "This item changed. Review the current information before submitting again.",
  INVALID_RECURRENCE: "Review the schedule dates, reminder times, and reminder settings.",
  INVALID_TRANSITION: "This change is unavailable for the current status.",
};
function writeMessage(error: unknown) {
  if (error instanceof ApiError && messages[error.code]) return messages[error.code];
  if (error instanceof ApiError && error.status === 409)
    return "This action conflicts with the current family state. Review the latest information.";
  if (error instanceof ApiError && [403, 404].includes(error.status))
    return "This action or information is unavailable to your account.";
  if (error instanceof ApiError && error.status === 400)
    return "Check the selected roles or permissions and try again.";
  if (isAmbiguous(error))
    return "CareCircle could not confirm this change. Review the latest state before trying again.";
  return description(error, "The action could not be completed.");
}
export function WriteError({ error }: { error: unknown }) {
  if (error === null) return null;
  return (
    <Alert tone="error" title={writeMessage(error)}>
      {error instanceof ApiError &&
        error.requestId &&
        /^[a-zA-Z0-9-]{1,80}$/.test(error.requestId) && <small>Request ID {error.requestId}</small>}
    </Alert>
  );
}
export function ReadError({
  error,
  retry,
  title = "Information unavailable",
}: {
  error: unknown;
  retry: () => void;
  title?: string;
}) {
  return (
    <ErrorState
      title={title}
      description={description(
        error,
        "The information could not be loaded. Check your access or try again.",
      )}
      action={
        <Button variant="secondary" onClick={retry}>
          Retry
        </Button>
      }
    />
  );
}
export function More({
  shown,
  busy,
  onClick,
}: {
  shown: boolean;
  busy: boolean;
  onClick: () => void;
}) {
  return shown ? (
    <Button variant="secondary" loading={busy} onClick={onClick}>
      Load more
    </Button>
  ) : null;
}
export function Roles({ roles }: { roles: FamilyRole[] }) {
  return (
    <div className="cluster">
      {roles.map((role) => (
        <Badge key={role} tone="info">
          {roleLabels[role]}
        </Badge>
      ))}
    </div>
  );
}
export function Choices<T extends string>({
  legend,
  options,
  value,
  onChange,
  labels,
  disabled,
}: {
  legend: string;
  options: readonly T[];
  value: T[];
  onChange: (value: T[]) => void;
  labels: Record<T, string>;
  disabled?: boolean;
}) {
  return (
    <fieldset className="field family-options" disabled={disabled}>
      <legend>{legend}</legend>
      {options.map((option) => (
        <Checkbox
          key={option}
          label={labels[option]}
          checked={value.includes(option)}
          onChange={(event) =>
            onChange(
              event.target.checked ? [...value, option] : value.filter((item) => item !== option),
            )
          }
        />
      ))}
    </fieldset>
  );
}
export function ScopeDetails({ scopes }: { scopes: Scope[] }) {
  return (
    <ul className="scope-details">
      {scopes.map((scope) => (
        <li key={scope}>{permissionLabels[scope]}</li>
      ))}
    </ul>
  );
}
export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="stack">
      <h2>{title}</h2>
      {children}
    </section>
  );
}
