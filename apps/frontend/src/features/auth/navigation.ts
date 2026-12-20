const workspace =
  /^\/workspaces\/[a-zA-Z0-9_-]+(?:\/(?:admin|caregiver|family(?:\/(?:members\/[a-zA-Z0-9_-]+|invitations(?:\/[a-zA-Z0-9_-]+)?))?|schedules|today|history(?:\/[a-zA-Z0-9_-]+)?|alerts|my-parent|access-requests|parents(?:\/[a-zA-Z0-9_-]+(?:\/(?:access|care(?:\/(?:medications(?:\/[a-zA-Z0-9_-]+(?:\/(?:edit|schedules\/new))?)?|schedules\/[a-zA-Z0-9_-]+(?:\/edit)?|doses(?:\/[a-zA-Z0-9_-]+)?|alerts))?))?)?))?$/;
const routes = new Set([
  "/onboarding/family",
  "/onboarding/family/create",
  "/onboarding/family/join",
  "/invitations/accept",
  "/settings",
  "/settings/sessions",
  "/parent/today",
  "/parent/history",
  "/parent/profile",
  "/settings/notifications",
  "/settings/devices",
  "/alerts",
]);

export function safeReturnTo(value: unknown) {
  if (typeof value !== "string" || value.length > 200) return "/onboarding/family";
  return routes.has(value) ||
    workspace.test(value) ||
    /^\/parent\/doses\/[a-zA-Z0-9_-]+(?:\/correct)?$/.test(value)
    ? value
    : "/onboarding/family";
}
