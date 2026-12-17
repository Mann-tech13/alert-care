import { createBrowserRouter, Outlet, ScrollRestoration } from "react-router-dom";
import type { RouteObject } from "react-router-dom";
import HomePage from "../pages/HomePage";
import { RouteProblem } from "../pages/RoutePages";
import { Skeleton } from "../components/feedback/states";
import { AuthProvider } from "../features/auth/AuthProvider";
import AuthFlow from "../features/auth/AuthFlow";
import { AccountLayout, Onboarding, PendingEntry, SessionGate } from "../features/auth/Routes";

function familyRoute(path: string, load: NonNullable<RouteObject["lazy"]>): RouteObject {
  return { path, lazy: load };
}

const familyHome = async () => ({
  Component: (await import("../features/families/FamilyPages")).FamilyHome,
});

export const appRoutes: RouteObject[] = [
  {
    element: (
      <AuthProvider>
        <Outlet />
        <ScrollRestoration />
      </AuthProvider>
    ),
    errorElement: <RouteProblem />,
    hydrateFallbackElement: <Skeleton label="Loading CareCircle" />,
    children: [
      { index: true, element: <HomePage /> },
      { path: "welcome", element: <HomePage /> },
      {
        element: <SessionGate />,
        children: [
          { path: "sign-in", element: <AuthFlow /> },
          { path: "sign-in/verify", element: <AuthFlow /> },
        ],
      },
      familyRoute("invitations/accept", async () => ({
        Component: (await import("../features/families/Invitations")).InvitationLink,
      })),
      {
        element: <SessionGate protectedRoute />,
        children: [
          {
            path: "workspaces/:workspaceId",
            lazy: async () => ({
              Component: (await import("../features/families/WorkspaceLayout")).WorkspaceLayout,
            }),
            children: [
              { index: true, lazy: familyHome },
              familyRoute("admin", familyHome),
              familyRoute("caregiver", familyHome),
              familyRoute("family", async () => ({
                Component: (await import("../features/families/FamilyPages")).FamilyMembers,
              })),
              familyRoute("family/members/:memberId", async () => ({
                Component: (await import("../features/families/FamilyPages")).MemberDetail,
              })),
              familyRoute("family/invitations", async () => ({
                Component: (await import("../features/families/Invitations")).InvitationList,
              })),
              familyRoute("family/invitations/new", async () => ({
                Component: (await import("../features/families/Invitations")).NewInvitation,
              })),
              familyRoute("family/invitations/:invitationId", async () => ({
                Component: (await import("../features/families/Invitations")).InvitationDetails,
              })),
              familyRoute("parents", async () => ({
                Component: (await import("../features/families/Consent")).ParentRoster,
              })),
              familyRoute("parents/:parentId", async () => ({
                Component: (await import("../features/families/Consent")).ParentDetails,
              })),
              familyRoute("parents/:parentId/access", async () => ({
                Component: (await import("../features/families/Consent")).ParentConsent,
              })),
              familyRoute("my-parent", async () => ({
                Component: (await import("../features/families/Consent")).MyParent,
              })),
              familyRoute("access-requests", async () => ({
                Component: (await import("../features/families/Consent")).OutgoingRequests,
              })),
              ...["today", "history", "schedules", "alerts"].map((path) =>
                familyRoute(path, async () => ({
                  Component: (await import("../features/families/WorkspaceLayout"))
                    .PendingFamilyArea,
                })),
              ),
            ],
          },
          {
            element: <AccountLayout />,
            children: [
              { path: "onboarding/family", element: <Onboarding /> },
              familyRoute("onboarding/family/create", async () => ({
                Component: (await import("../features/families/FamilyPages")).CreateFamily,
              })),
              familyRoute("onboarding/family/join", async () => ({
                Component: (await import("../features/families/Invitations")).JoinFamily,
              })),
              { path: "parent/today", element: <PendingEntry /> },
              { path: "alerts", element: <PendingEntry /> },
              {
                path: "settings",
                lazy: async () => ({
                  Component: (await import("../features/auth/AccountSettings")).AccountSettings,
                }),
              },
              {
                path: "settings/sessions",
                lazy: async () => ({
                  Component: (await import("../features/auth/AccountSettings")).SessionsPage,
                }),
              },
            ],
          },
        ],
      },
      ...(import.meta.env.DEV
        ? [
            {
              path: "__dev/design-system/*",
              lazy: async () => ({ Component: (await import("../dev/Showcase")).default }),
            },
          ]
        : []),
      { path: "*", element: <RouteProblem missing /> },
    ],
  },
];

export const createAppRouter = () => createBrowserRouter(appRoutes);
