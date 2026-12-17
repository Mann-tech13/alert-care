import { createBrowserRouter, Navigate, Outlet, ScrollRestoration } from "react-router-dom";
import type { RouteObject } from "react-router-dom";
import HomePage from "../pages/HomePage";
import { RouteProblem, SignIn } from "../pages/RoutePages";

export const appRoutes: RouteObject[] = [
  {
    element: (
      <>
        <Outlet />
        <ScrollRestoration />
      </>
    ),
    errorElement: <RouteProblem />,
    children: [
      { index: true, element: <HomePage /> },
      { path: "welcome", element: <HomePage /> },
      { path: "sign-in/*", element: <SignIn /> },
      {
        element: <Navigate replace to="/sign-in" />,
        children: [
          { path: "onboarding/*", element: null },
          { path: "invitations/*", element: null },
          { path: "workspaces/*", element: null },
          { path: "parent/*", element: null },
          { path: "alerts/*", element: null },
          { path: "settings/*", element: null },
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
