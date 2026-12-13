import type { OpenAPIObject } from "@nestjs/swagger";
import type {
  SchemaObject,
  ParameterObject,
} from "@nestjs/swagger/dist/interfaces/open-api-spec.interface";

const str = { type: "string" } as const;
const uuid = { ...str, format: "uuid" };
const instant = { ...str, format: "date-time" };
const int = { type: "integer" } as const;
const boolean = { type: "boolean" } as const;
const anyObject: SchemaObject = { type: "object", additionalProperties: true };
const list = (items: SchemaObject): SchemaObject => ({ type: "array", items });
function object(properties: Record<string, SchemaObject>): SchemaObject {
  return { type: "object", properties, required: Object.keys(properties) };
}
const meta = object({ requestId: uuid });
const error = object({
  error: object({ code: str, message: str, details: list(anyObject) }),
  meta,
});
const versioned = { id: uuid, status: str, version: int };
const schedule = object({
  ...versioned,
  timezone: str,
  startDate: { ...str, format: "date" },
  endDate: { ...str, format: "date", nullable: true },
  mode: str,
  localTimes: list(str),
  recurrence: object({ type: str, daysOfWeek: list(int) }),
  followupMemberIds: list(uuid),
  requiresFollowupRecipients: boolean,
});
const medication = object({
  ...versioned,
  name: str,
  doseInstructions: str,
  schedules: list(schedule),
});
const device = object({
  id: uuid,
  platform: str,
  status: str,
  permissionStatus: str,
  lastSeenAt: instant,
});
const dose = object({
  ...versioned,
  scheduledAtUtc: instant,
  timezone: str,
  medicationSnapshot: anyObject,
  policySnapshot: anyObject,
  responseRequested: boolean,
});
const alert = object({
  id: uuid,
  workspaceId: uuid,
  subjectId: uuid,
  kind: str,
  dueAt: instant,
  expiresAt: instant,
  status: str,
  readAt: { ...instant, nullable: true },
  attempts: list(anyObject),
});
const webSession = { sessionId: uuid, platform: { ...str, enum: ["WEB"] }, expiresAt: instant };
const nativeTokens = { accessToken: str, accessExpiresAt: instant, refreshToken: str };
const profile = object({
  id: uuid,
  email: str,
  displayName: { ...str, nullable: true },
  emailVerifiedAt: instant,
});
const workspace = { id: uuid, name: str, createdAt: instant, updatedAt: instant };
const member = object({
  id: uuid,
  userId: uuid,
  displayName: { ...str, nullable: true },
  roles: list(str),
  status: str,
});
const invitation = object({
  id: uuid,
  workspaceId: uuid,
  email: str,
  status: str,
  expiresAt: instant,
  createdAt: instant,
  roles: list(str),
});
const grant = object({
  id: uuid,
  workspaceId: uuid,
  parentId: uuid,
  granteeMemberId: uuid,
  status: str,
  scopes: list(str),
});
const accessRequest = object({
  id: uuid,
  workspaceId: uuid,
  parentId: uuid,
  requesterMemberId: uuid,
  status: str,
  requestedScopes: list(str),
});
const preferences = object({ soundEnabled: boolean, vibrationEnabled: boolean });

function dataShape(path: string, method: string): SchemaObject {
  if (path.endsWith("/csrf")) return object({ proof: str });
  if (path.endsWith("/otp/request")) return object({ challengeId: uuid, message: str });
  if (path.endsWith("/otp/verify"))
    return {
      oneOf: [
        object({ ...webSession, user: object({ id: uuid }) }),
        object({
          ...webSession,
          platform: { ...str, enum: ["ANDROID"] },
          user: object({ id: uuid }),
          ...nativeTokens,
        }),
      ],
    };
  if (path.endsWith("/auth/refresh"))
    return object({ ...webSession, platform: { ...str, enum: ["ANDROID"] }, ...nativeTokens });
  if (path.endsWith("/auth/sessions"))
    return object({
      id: uuid,
      platform: str,
      createdAt: instant,
      expiresAt: instant,
      lastSeenAt: instant,
      current: boolean,
    });
  if (path.endsWith("/me"))
    return method === "patch"
      ? object({ user: profile })
      : object({
          user: profile,
          memberships: list(object({ id: uuid, workspaceId: uuid, roles: list(str) })),
          activeParentId: { ...uuid, nullable: true },
        });
  if (path.endsWith("/responses"))
    return object({ doseId: uuid, status: str, version: int, eventId: uuid, occurredAt: instant });
  if (path.endsWith("/read")) return object({ id: uuid, readAt: instant });
  if (path.endsWith("/dashboard"))
    return path.includes("/workspaces/")
      ? object({ workspaceId: uuid, parents: list(anyObject) })
      : object({
          parentId: uuid,
          date: { ...str, format: "date" },
          timezone: str,
          counts: anyObject,
          needsAttention: list(dose),
          upcomingDoses: list(dose),
          doses: list(dose),
        });
  if (path.includes("/schedules")) return schedule;
  if (path.includes("/medications")) return medication;
  if (path.includes("/doses"))
    return method === "get" && path.endsWith("/{id}")
      ? object({ ...(dose.properties as Record<string, SchemaObject>), events: list(anyObject) })
      : dose;
  if (path.includes("/notification-preferences")) return preferences;
  if (path.includes("/notifications") || path.endsWith("/alerts")) return alert;
  if (path.includes("/devices")) return device;
  if (path.endsWith("/invitations/accept"))
    return object({ workspaceId: uuid, memberId: uuid, status: str });
  if (path.endsWith("/invitations/decline")) return object({ status: str });
  if (path.endsWith("/invitations/preview")) return anyObject;
  if (path.includes("/invitations")) return invitation;
  if (path.includes("/access-grants")) return grant;
  if (path.endsWith("/consent/revoke")) return object({ revokedCount: int });
  if (path.includes("/access-requests"))
    return path.endsWith("/approve")
      ? object({ request: accessRequest, grant })
      : path.endsWith("/decline") || path.endsWith("/cancel")
        ? object({ request: accessRequest })
        : accessRequest;
  if (path.includes("/members")) return member;
  if (path.endsWith("/workspaces") || path.endsWith("/workspaces/{id}"))
    return method === "patch"
      ? object(workspace)
      : object({ ...workspace, memberId: uuid, roles: list(str) });
  if (path.endsWith("/parents"))
    return object({ id: uuid, memberId: uuid, displayName: { ...str, nullable: true } });
  if (path.endsWith("/parents/{id}"))
    return object({
      id: uuid,
      workspaceId: uuid,
      memberId: uuid,
      timezone: str,
      displayName: { ...str, nullable: true },
    });
  return anyObject;
}

const descriptions: Record<string, string> = {
  "400": "Invalid input or lifecycle transition.",
  "401": "The supplied session credential or verification code is invalid or expired.",
  "403": "Transport proof, role, or consent does not permit the request.",
  "404": "The resource is absent or outside the caller's visible scope.",
  "409": "Version, idempotency, or resource state conflicts with the request.",
  "410": "The invitation has expired or has been used.",
  "422": "The recurrence or dose-response window rejects the request.",
  "429": "Rate limit exceeded. Wait for Retry-After seconds.",
  "503": "A required backend dependency is temporarily unavailable.",
};
function content(schema: SchemaObject) {
  return { "application/json": { schema } };
}
function header(name: string, description: string, required = false): ParameterObject {
  return { in: "header", name, description, required, schema: str };
}

export function describeContracts(doc: OpenAPIObject) {
  for (const [path, routes] of Object.entries(doc.paths)) {
    if (path.endsWith("/health") || path.endsWith("/health/ready")) continue;
    for (const method of ["get", "post", "patch", "delete"] as const) {
      const operation = routes[method];
      if (!operation) continue;
      const csrf = path.endsWith("/csrf");
      const otp = path.includes("/auth/otp/");
      const refresh = path.endsWith("/auth/refresh");
      const native = refresh || path.includes("/devices");
      const protectedRoute = !csrf && !otp && !refresh;
      operation.security = protectedRoute
        ? [{ androidBearer: [] }, ...(!native ? [{ webSession: [] }] : [])]
        : csrf
          ? [{}, { webSession: [] }]
          : [];
      const parameters = (operation.parameters ??= []);
      if (!csrf)
        parameters.push(
          header(
            "X-CareCircle-Transport",
            "Set to android for native requests, which must have no Origin, Cookie, or browser fetch headers.",
            native,
          ),
        );
      if (!native) {
        parameters.push(
          header("Origin", "Allowlisted origin used for WEB proof and browser mutations."),
        );
        if (method !== "get")
          parameters.push(
            header(
              "X-CSRF-Proof",
              otp
                ? "Pre-authentication proof for WEB."
                : "Current session proof for WEB mutations.",
            ),
          );
      }
      if (csrf)
        parameters.push(
          header(
            "X-CSRF-Bootstrap",
            "Use preauth before login. Omit to obtain a current WEB session proof.",
          ),
        );
      const invitationWrite =
        method === "post" &&
        (path.endsWith("/invitations") ||
          path.endsWith("/invitations/accept") ||
          path.endsWith("/resend"));
      if (invitationWrite)
        parameters.push(
          header(
            "Idempotency-Key",
            "Reuse the same key and body when retrying the same operation.",
            true,
          ),
        );

      const paginated = parameters.some(
        (parameter) => "name" in parameter && parameter.name === "limit",
      );
      const statuses = new Set(["400", "403", "503"]);
      if (!csrf) statuses.add("401");
      if (protectedRoute && path.includes("{")) statuses.add("404");
      if (method !== "get" && protectedRoute) statuses.add("409");
      if (path.includes("/invitations/")) statuses.add("410");
      if (otp || refresh) statuses.add("429");
      if (
        path.includes("/medications") ||
        path.includes("/schedules") ||
        path.endsWith("/responses")
      )
        statuses.add("422");
      for (const status of statuses)
        operation.responses[status] ??= {
          description: descriptions[status],
          content: content(error),
          ...(status === "429" ? { headers: { "Retry-After": { schema: int } } } : {}),
        };

      for (const [status, response] of Object.entries(operation.responses)) {
        if (!response || !/^2/.test(status) || status === "204" || "$ref" in response) continue;
        const data = dataShape(path, method);
        response.description ||= "Successful response.";
        response.content ??= content(
          object({
            data: paginated ? list(data) : data,
            ...(paginated
              ? { page: object({ nextCursor: { ...str, nullable: true }, hasMore: boolean }) }
              : {}),
            meta,
          }),
        );
      }
    }
  }
}
