const workspace =
  /^\/workspaces\/[a-zA-Z0-9_-]+(?:\/(?:admin|caregiver|family(?:\/(?:members\/[a-zA-Z0-9_-]+|invitations(?:\/[a-zA-Z0-9_-]+)?))?|schedules|today|history|alerts|my-parent|access-requests|parents(?:\/[a-zA-Z0-9_-]+(?:\/access)?)?))?$/;
const routes = new Set([
  "/onboarding/family",
  "/onboarding/family/create",
  "/onboarding/family/join",
  "/invitations/accept",
  "/settings",
  "/settings/sessions",
  "/parent/today",
  "/alerts",
]);

export function safeReturnTo(value: unknown) {
  if (typeof value !== "string" || value.length > 200) return "/onboarding/family";
  return routes.has(value) || workspace.test(value) ? value : "/onboarding/family";
}
