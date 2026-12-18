import { useLayoutEffect } from "react";
import {
  Link,
  Navigate,
  Outlet,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { familyApi, roleLabels } from "./api";
import type { FamilyRole } from "./api";
import { useFamilyQuery, useFamilyList } from "./hooks";
import { useAuth } from "../auth/context";
import { clearProtectedQueries, keys } from "../../app/query";
import { WorkspaceContext } from "./context";
import { PublicLayout, RoleLayout } from "../../components/layout/shells";
import { Select } from "../../components/ui/forms";
import { PageHeader } from "../../components/ui/display";
import { Skeleton } from "../../components/feedback/states";
import { ReadError, More } from "./ui";
import "./family.css";

const roleFromArea = {
  admin: "ADMIN",
  caregiver: "CAREGIVER",
  today: "PARENT",
  history: "PARENT",
  "my-parent": "PARENT",
} as const;
export function WorkspaceLayout() {
  const auth = useAuth();
  const { workspaceId } = useParams();
  if (auth.state.status !== "authenticated" || !workspaceId) return null;
  return (
    <ActiveWorkspace
      key={auth.state.profile.user.id + "/" + workspaceId}
      workspaceId={workspaceId}
      profile={auth.state.profile}
    />
  );
}

function ActiveWorkspace({
  workspaceId,
  profile,
}: {
  workspaceId: string;
  profile: Extract<ReturnType<typeof useAuth>["state"], { status: "authenticated" }>["profile"];
}) {
  const client = useQueryClient();
  const location = useLocation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const userId = profile.user.id;
  const base = "/workspaces/" + workspaceId;
  const prefix = keys.workspace(userId, workspaceId);
  const current = useFamilyQuery([...prefix, "workspace"], (signal) =>
    familyApi.workspace(workspaceId, signal),
  );
  const available = useFamilyList(
    [...keys.user(userId), "workspace-switcher"],
    familyApi.workspaces,
  );
  const roles = current.isSuccess ? current.data.roles : [];
  const requested =
    params.get("role") ??
    roleFromArea[
      location.pathname.slice(base.length + 1).split("/")[0] as keyof typeof roleFromArea
    ];
  const role = roles.find((r) => r === requested) ?? roles[0];
  useLayoutEffect(
    () => () => {
      void clearProtectedQueries(client, userId, workspaceId);
    },
    [client, userId, workspaceId],
  );
  // The role key prevents a late response in one presentation context from appearing in another.
  const scopedKey = [...prefix, "role", role];
  useLayoutEffect(
    () => () => {
      const filter = { queryKey: [...keys.workspace(userId, workspaceId), "role", role] };
      void client.cancelQueries(filter);
      client.removeQueries(filter);
    },
    [client, userId, workspaceId, role],
  );
  if (current.isError)
    return (
      <PublicLayout>
        <ReadError
          title="Family membership unavailable"
          error={current.error}
          retry={() => void current.refetch()}
        />
        <Link className="button button-secondary" to="/onboarding/family">
          Back to family setup
        </Link>
      </PublicLayout>
    );
  if (!current.data)
    return (
      <PublicLayout>
        <Skeleton label="Loading family workspace" />
      </PublicLayout>
    );
  if (!role) return <Navigate replace to="/onboarding/family" />;
  const href = (part = "") => base + part + "?role=" + role;
  const switchRole = (next: string) => {
    if (roles.includes(next as FamilyRole)) void navigate(base + "?role=" + next);
  };
  const switchers = (
    <div className="family-switchers">
      <Select
        label="Active family"
        value={workspaceId}
        onChange={(e) => void navigate("/workspaces/" + e.currentTarget.value)}
      >
        {!available.rows.some((w) => w.id === workspaceId) && (
          <option value={workspaceId}>{current.data.name}</option>
        )}
        {available.rows.map((w) => (
          <option key={w.id} value={w.id}>
            {w.name}
          </option>
        ))}
      </Select>
      <Select label="Active role" value={role} onChange={(e) => switchRole(e.currentTarget.value)}>
        {roles.map((r) => (
          <option key={r} value={r}>
            {roleLabels[r]}
          </option>
        ))}
      </Select>
      <More
        shown={Boolean(available.hasNextPage)}
        busy={available.isFetchingNextPage}
        onClick={() => void available.fetchNextPage()}
      />
    </div>
  );
  const tabs: Record<string, string> = {
    home: "",
    profile: "/my-parent",
    family: "/family",
    today: "/today",
    history: "/history",
    schedule: "/schedules",
    alerts: "/alerts",
  };
  return (
    <WorkspaceContext.Provider
      value={{ workspace: current.data, role, profile, key: scopedKey, href }}
    >
      <RoleLayout
        role={roleLabels[role]}
        workspace={current.data.name}
        roles={roles.map((r) => roleLabels[r])}
        switchers={switchers}
        linkFor={(tab) => (tab === "settings" ? "/settings" : href(tabs[tab] ?? ""))}
      >
        <nav className="cluster family-links" aria-label="Family navigation">
          <Link className="button button-ghost" to={href("/family")}>
            Family
          </Link>
          <Link className="button button-ghost" to={href("/parents")}>
            Parent profiles
          </Link>
          {role !== "PARENT" && (
            <Link className="button button-ghost" to={href("/access-requests")}>
              Access requests
            </Link>
          )}
          {role === "PARENT" && (
            <Link className="button button-ghost" to={href("/my-parent")}>
              My Parent profile
            </Link>
          )}
          <Link className="button button-ghost" to="/onboarding/family">
            All families
          </Link>
        </nav>
        <Outlet key={workspaceId + "/" + role} />
      </RoleLayout>
    </WorkspaceContext.Provider>
  );
}
export function PendingFamilyArea() {
  return (
    <PageHeader
      title="This feature is coming later"
      description="Open Family or Parent profiles to continue."
    />
  );
}
