import { createBrowserRouter, Outlet, ScrollRestoration } from "react-router-dom";
import type { RouteObject } from "react-router-dom";
import HomePage from "../pages/HomePage";
import { RouteProblem } from "../pages/RoutePages";
import { AuthProvider } from "../features/auth/AuthProvider";
import AuthFlow from "../features/auth/AuthFlow";
import { AccountLayout, Onboarding, PendingEntry, SessionGate } from "../features/auth/Routes";

export const appRoutes: RouteObject[] = [
  {
    element: (
      <AuthProvider>
        <Outlet />
        <ScrollRestoration />
      </AuthProvider>
    ),
    errorElement: <RouteProblem />,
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
      {
        element: <SessionGate protectedRoute />,
        children: [
          {
            element: <AccountLayout />,
            children: [
              { path: "onboarding/family", element: <Onboarding /> },
              { path: "onboarding/family/create", element: <PendingEntry kind="create" /> },
              { path: "onboarding/family/join", element: <PendingEntry kind="join" /> },
              { path: "invitations/accept", element: <PendingEntry kind="join" /> },
              { path: "workspaces/:workspaceId", element: <PendingEntry kind="workspace" /> },
              { path: "workspaces/:workspaceId/:area", element: <PendingEntry kind="area" /> },
              { path: "parent/today", element: <PendingEntry kind="area" /> },
              { path: "alerts", element: <PendingEntry kind="area" /> },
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
