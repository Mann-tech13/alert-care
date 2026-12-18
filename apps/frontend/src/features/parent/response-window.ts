import type { Dose } from "../admin/api";

const week = 7 * 24 * 60 * 60 * 1000;

export function responseHint(dose: Dose, now = Date.now()) {
  if (!dose.version || dose.status === "CANCELLED" || dose.status === "SCHEDULED") return false;
  const elapsed = now - Date.parse(dose.scheduledAtUtc);
  return elapsed >= 0 && elapsed <= week;
}
