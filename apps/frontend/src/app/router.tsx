import { createBrowserRouter, Outlet, ScrollRestoration } from "react-router-dom";
import type { RouteObject } from "react-router-dom";
import { lazy, Suspense } from "react";
import HomePage from "../pages/HomePage";
import { RouteProblem } from "../pages/RoutePages";
import { Skeleton } from "../components/feedback/states";
import { AuthProvider } from "../features/auth/AuthProvider";
import { AccountLayout, Onboarding, SessionGate } from "../features/auth/Routes";

function familyRoute(path: string, load: NonNullable<RouteObject["lazy"]>): RouteObject {
  return { path, lazy: load };
}

const signIn = async () => ({ Component: (await import("../features/auth/AuthFlow")).default });
const adminHome = async () => ({
  Component: (await import("../features/admin/AdminDashboard")).CareWorkspaceHome,
});
const AndroidRuntime =
  import.meta.env.MODE === "android"
    ? lazy(() => import("../platform/android/AndroidRuntime"))
    : null;

export const appRoutes: RouteObject[] = [
  {
    element: (
      <AuthProvider>
        {AndroidRuntime ? (
          <Suspense fallback={<Skeleton label="Starting CareCircle" />}>
            <AndroidRuntime>
              <Outlet />
            </AndroidRuntime>
          </Suspense>
        ) : (
          <Outlet />
        )}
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
        children: [familyRoute("sign-in", signIn), familyRoute("sign-in/verify", signIn)],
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
              { index: true, lazy: adminHome },
              familyRoute("admin", adminHome),
              familyRoute("caregiver", adminHome),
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
              {
                path: "parents/:parentId/care",
                lazy: async () => ({
                  Component: (await import("../features/admin/AdminDashboard")).CareLayout,
                }),
                children: [
                  {
                    index: true,
                    lazy: async () => ({
                      Component: (await import("../features/admin/AdminDashboard")).ParentDashboard,
                    }),
                  },
                  familyRoute("medications", async () => ({
                    Component: (await import("../features/admin/MedicationPages")).MedicationList,
                  })),
                  familyRoute("medications/new", async () => ({
                    Component: (await import("../features/admin/MedicationPages")).CreateMedication,
                  })),
                  familyRoute("medications/:medicationId", async () => ({
                    Component: (await import("../features/admin/MedicationPages")).MedicationDetail,
                  })),
                  familyRoute("medications/:medicationId/edit", async () => ({
                    Component: (await import("../features/admin/MedicationPages")).EditMedication,
                  })),
                  familyRoute("medications/:medicationId/schedules/new", async () => ({
                    Component: (await import("../features/admin/MedicationPages")).CreateSchedule,
                  })),
                  familyRoute("schedules/:scheduleId", async () => ({
                    Component: (await import("../features/admin/MedicationPages")).ScheduleDetail,
                  })),
                  familyRoute("schedules/:scheduleId/edit", async () => ({
                    Component: (await import("../features/admin/MedicationPages")).EditSchedule,
                  })),
                  familyRoute("doses", async () => ({
                    Component: (await import("../features/admin/Monitoring")).Doses,
                  })),
                  familyRoute("doses/:doseId", async () => ({
                    Component: (await import("../features/admin/Monitoring")).DoseDetails,
                  })),
                  familyRoute("alerts", async () => ({
                    Component: (await import("../features/admin/Monitoring")).ParentAlerts,
                  })),
                ],
              },
              {
                lazy: async () => ({
                  Component: (await import("../features/parent/ParentPages")).ParentLayout,
                }),
                children: [
                  familyRoute("today", async () => ({
                    Component: (await import("../features/parent/ParentPages")).ParentToday,
                  })),
                  familyRoute("history", async () => ({
                    Component: (await import("../features/parent/ParentPages")).ParentHistory,
                  })),
                  familyRoute("history/:doseId", async () => ({
                    Component: (await import("../features/parent/ParentPages")).ParentDose,
                  })),
                  familyRoute("my-parent", async () => ({
                    Component: (await import("../features/parent/ParentPages")).ParentProfile,
                  })),
                ],
              },
              familyRoute("access-requests", async () => ({
                Component: (await import("../features/families/Consent")).OutgoingRequests,
              })),
              familyRoute("schedules", async () => ({
                Component: (await import("../features/admin/AdminDashboard")).FamilySchedule,
              })),
              familyRoute("alerts", async () => ({
                Component: (await import("../features/admin/Monitoring")).WorkspaceNotifications,
              })),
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
              familyRoute("parent/:area", async () => ({
                Component: (await import("../features/parent/ParentPages")).ParentAlias,
              })),
              familyRoute("parent/doses/:doseId", async () => ({
                Component: (await import("../features/parent/ParentPages")).ParentAlias,
              })),
              familyRoute("parent/doses/:doseId/correct", async () => ({
                Component: (await import("../features/parent/ParentPages")).ParentAlias,
              })),
              familyRoute("settings/notifications", async () => ({
                Component: (await import("../features/parent/NotificationPreferences"))
                  .NotificationPreferences,
              })),
              ...(import.meta.env.MODE === "android"
                ? [
                    familyRoute("settings/devices", async () => ({
                      Component: (await import("../platform/android/DeviceSettings"))
                        .DeviceSettings,
                    })),
                  ]
                : []),
              familyRoute("alerts", async () => ({
                Component: (await import("../features/admin/Monitoring")).Notifications,
              })),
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
