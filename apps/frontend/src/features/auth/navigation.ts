const workspace = /^\/workspaces\/[a-zA-Z0-9_-]+(?:\/(?:admin|caregiver|family|schedules))?$/;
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
