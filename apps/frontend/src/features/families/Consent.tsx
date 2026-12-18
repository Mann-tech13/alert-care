import { useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { Button } from "../../components/ui/actions";
import { Avatar, PageHeader } from "../../components/ui/display";
import { Select } from "../../components/ui/forms";
import { Skeleton } from "../../components/feedback/states";
import { ConfirmationDialog } from "../../components/feedback/dialog";
import { ApiError } from "../../lib/api/client";
import { allowedScopes, familyApi, formatDate, permissionLabels, validScopes } from "./api";
import type { AccessRequest, Grant, Parent, Scope } from "./api";
import { useWorkspace } from "./context";
import { useFamilyList, useFamilyQuery, useFamilyWrite } from "./hooks";
import { Choices, More, ReadError, Roles, ScopeDetails, Section, WriteError } from "./ui";

export function ParentRoster() {
  const { key, workspace, href } = useWorkspace();
  const parents = useFamilyList([...key, "parents"], (cursor, signal) =>
    familyApi.parents(workspace.id, cursor, signal),
  );
  return (
    <div className="stack">
      <PageHeader
        title="Parent profiles"
        description="Choose a Parent to see the information they have shared with you."
      />
      {parents.isPending && <Skeleton label="Loading Parent profiles" />}
      {parents.isError && <ReadError error={parents.error} retry={() => void parents.refetch()} />}
      {parents.isSuccess && !parents.rows.length && (
        <p>No active Parent profiles in this family.</p>
      )}
      <ul className="family-grid">
        {parents.rows.map((parent) => (
          <li className="family-card" key={parent.id}>
            <Link to={href("/parents/" + parent.id)}>{parent.displayName ?? "Parent profile"}</Link>
          </li>
        ))}
      </ul>
      <More
        shown={parents.hasNextPage}
        busy={parents.isFetchingNextPage}
        onClick={() => void parents.fetchNextPage()}
      />
    </div>
  );
}

export function MyParent() {
  const { profile, href, workspace } = useWorkspace();
  return profile.activeParentId &&
    profile.memberships.some(
      (member) => member.workspaceId === workspace.id && member.roles.includes("PARENT"),
    ) ? (
    <Navigate replace to={href("/parents/" + profile.activeParentId)} />
  ) : (
    <PageHeader
      title="My Parent profile"
      description="There is no active Parent profile for your account in this family."
    />
  );
}

function useParentDetail(parentId: string, enabled = true) {
  const { key, workspace } = useWorkspace();
  return useFamilyQuery(
    [...key, "parent", parentId],
    async (signal) => {
      try {
        const parent = await familyApi.parent(parentId, signal);
        return parent.workspaceId === workspace.id ? { parent } : {};
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return {};
        if (!(error instanceof ApiError) || error.status !== 403) throw error;
        const cursors = new Set<string>();
        let cursor: string | undefined;
        do {
          const page = await familyApi.parents(workspace.id, cursor, signal);
          if (page.data.some((parent) => parent.id === parentId)) return { denied: true };
          cursor = page.page.nextCursor ?? undefined;
          if (cursor && cursors.has(cursor)) break;
          if (cursor) cursors.add(cursor);
        } while (cursor);
        return {};
      }
    },
    Boolean(parentId) && enabled,
  );
}

function ScopeForm({
  legend,
  options,
  initial = [],
  busy,
  label,
  submit,
}: {
  legend: string;
  options: Scope[];
  initial?: Scope[];
  busy: boolean;
  label: string;
  submit: (scopes: Scope[]) => void;
}) {
  const [scopes, setScopes] = useState(initial);
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        if (validScopes(scopes, options)) submit(scopes);
      }}
    >
      <Choices
        legend={legend}
        options={options}
        value={scopes}
        onChange={setScopes}
        labels={permissionLabels}
        disabled={busy}
      />
      <p className="muted">View permission is required for every grant or request.</p>
      <Button type="submit" loading={busy} disabled={!validScopes(scopes, options)}>
        {label}
      </Button>
    </form>
  );
}

function RequestAccess({ parentId }: { parentId: string }) {
  const { key, workspace, href } = useWorkspace();
  const requests = useFamilyList([...key, "requests", parentId], (cursor, signal) =>
    familyApi.requests(parentId, cursor, signal),
  );
  const write = useFamilyWrite(workspace.id);
  const pending = requests.rows.some((row) => row.status === "PENDING");
  return (
    <Section title="Request access">
      {requests.isPending && <Skeleton label="Checking existing requests" />}
      {requests.isError && (
        <ReadError error={requests.error} retry={() => void requests.refetch()} />
      )}
      {pending && <p>A request is already awaiting the Parent’s decision.</p>}
      {requests.isSuccess && !pending && (
        <ScopeForm
          legend="Requested permissions"
          options={allowedScopes(["ADMIN"])}
          busy={write.busy}
          label="Send access request"
          submit={(scopes) => void write.run((proof) => familyApi.request(parentId, scopes, proof))}
        />
      )}
      <WriteError error={write.error} />
      <Link to={href("/access-requests")}>View outgoing requests</Link>
    </Section>
  );
}

export function ParentDetails() {
  const { parentId = "" } = useParams();
  const { profile, role, href } = useWorkspace();
  const result = useParentDetail(parentId);
  const ownProfile = profile.activeParentId === parentId;
  const parent = result.isSuccess && !result.isFetching ? result.data.parent : undefined;
  const denied = result.isSuccess && !result.isFetching && result.data.denied;
  const canRequest =
    role === "ADMIN" &&
    !ownProfile &&
    result.isSuccess &&
    (result.data.denied || Boolean(result.data.parent));
  return (
    <div className="stack">
      <Link to={href("/parents")}>Back to Parent profiles</Link>
      <PageHeader title={ownProfile ? "My Parent profile" : "Parent profile"} />
      {result.isFetching && <Skeleton label="Checking Parent profile access" />}
      {denied && <p>The Parent must grant View permission before you can see profile details.</p>}
      {result.isError && !denied && (
        <ReadError error={result.error} retry={() => void result.refetch()} />
      )}
      {result.isSuccess && !result.isFetching && !parent && !denied && (
        <p>This Parent profile is unavailable in this family.</p>
      )}
      {parent && (
        <section className="family-card stack">
          <h2>{parent.displayName ?? "Parent profile"}</h2>
          <p>Active · Time zone {parent.timezone}</p>
          {role === "ADMIN" && (
            <Link className="button button-secondary" to={href("/parents/" + parentId + "/care")}>
              Open care overview
            </Link>
          )}
          {ownProfile && parent.userId === profile.user.id && (
            <Link className="button button-primary" to={href("/parents/" + parentId + "/access")}>
              Manage shared access
            </Link>
          )}
        </section>
      )}
      {canRequest && <RequestAccess parentId={parentId} />}
    </div>
  );
}

function RequestSummary({ request }: { request: AccessRequest }) {
  const labels = {
    PENDING: "Pending",
    APPROVED: "Approved",
    DECLINED: "Declined",
    CANCELLED: "Cancelled",
  };
  return (
    <>
      <p>
        {labels[request.status]} · {formatDate(request.createdAt)}
      </p>
      <p>Requested permissions</p>
      <ScopeDetails scopes={request.requestedScopes} />
    </>
  );
}

export function OutgoingRequests() {
  const { key, workspace, href } = useWorkspace();
  const requests = useFamilyList([...key, "outgoing"], async (cursor, signal) => {
    const page = await familyApi.outgoing(cursor, signal);
    return { ...page, data: page.data.filter((row) => row.workspaceId === workspace.id) };
  });
  const visible = requests.rows;
  const write = useFamilyWrite(workspace.id);
  return (
    <div className="stack">
      <PageHeader
        title="Outgoing access requests"
        description="Review the permissions you have requested in this family."
      />
      {requests.isPending && <Skeleton label="Loading requests" />}
      {requests.isError && (
        <ReadError error={requests.error} retry={() => void requests.refetch()} />
      )}
      {requests.isSuccess && !visible.length && (
        <p>No requests in the loaded results for this family.</p>
      )}
      <WriteError error={write.error} />
      {visible.map((request) => (
        <article key={request.id} className="family-card stack">
          <Link to={href("/parents/" + request.parentId)}>Parent profile</Link>
          <RequestSummary request={request} />
          {request.status === "PENDING" && (
            <Button
              variant="secondary"
              loading={write.busy}
              onClick={() =>
                void write.run((proof) => familyApi.decide(request.id, "cancel", proof))
              }
            >
              Cancel request
            </Button>
          )}
        </article>
      ))}
      <More
        shown={requests.hasNextPage}
        busy={requests.isFetchingNextPage}
        onClick={() => void requests.fetchNextPage()}
      />
    </div>
  );
}

export function ParentConsent() {
  const { parentId = "" } = useParams();
  const { profile, workspace, href } = useWorkspace();
  const ownsProfile =
    profile.activeParentId === parentId &&
    profile.memberships.some(
      (member) => member.workspaceId === workspace.id && member.roles.includes("PARENT"),
    );
  const parent = useParentDetail(parentId, ownsProfile);
  if (!ownsProfile)
    return (
      <PageHeader
        title="Access settings unavailable"
        description="Only the Parent can manage their shared access."
      />
    );
  if (parent.isPending) return <Skeleton label="Checking access settings" />;
  if (parent.isError) return <ReadError error={parent.error} retry={() => void parent.refetch()} />;
  if (parent.data.parent?.userId !== profile.user.id)
    return <PageHeader title="Access settings unavailable" />;
  return (
    <div className="stack">
      <Link to={href("/parents/" + parentId)}>Back to my Parent profile</Link>
      <PageHeader
        title="Manage shared access"
        description="Choose which family members can see your information and what they can do."
      />
      <ConsentSections parent={parent.data.parent} />
    </div>
  );
}

function ConsentSections({ parent }: { parent: Parent }) {
  const { key, workspace } = useWorkspace();
  const requests = useFamilyList([...key, "requests", parent.id], (cursor, signal) =>
    familyApi.requests(parent.id, cursor, signal),
  );
  const grants = useFamilyList([...key, "grants", parent.id], (cursor, signal) =>
    familyApi.grants(parent.id, cursor, signal),
  );
  const history = useFamilyList([...key, "history", parent.id], (cursor, signal) =>
    familyApi.consent(parent.id, cursor, signal),
  );
  const members = useFamilyList([...key, "members"], (cursor, signal) =>
    familyApi.members(workspace.id, cursor, signal),
  );
  const [recipient, setRecipient] = useState("");
  const [revokeAll, setRevokeAll] = useState(false);
  const write = useFamilyWrite(workspace.id);
  const eligible = members.rows.filter(
    (member) =>
      member.id !== parent.memberId &&
      member.status === "ACTIVE" &&
      allowedScopes(member.roles).length,
  );
  const selected = eligible.find((member) => member.id === recipient);
  const nameFor = (id: string | null) =>
    members.rows.find((member) => member.id === id)?.displayName ?? "Family member";
  const eventLabels: Record<string, string> = {
    GRANTED: "Access granted",
    MODIFIED: "Permissions changed",
    REVOKED: "Access revoked",
  };
  return (
    <>
      <Section title="Access requests">
        {requests.isPending && <Skeleton label="Loading access requests" />}
        {requests.isError && (
          <ReadError error={requests.error} retry={() => void requests.refetch()} />
        )}
        {requests.isSuccess && !requests.rows.length && <p>No access requests yet.</p>}
        {requests.rows.map((request) => (
          <IncomingRequest key={request.id} request={request} />
        ))}
        <More
          shown={requests.hasNextPage}
          busy={requests.isFetchingNextPage}
          onClick={() => void requests.fetchNextPage()}
        />
      </Section>
      <Section title="Grant access">
        {members.isPending && <Skeleton label="Loading family members" />}
        {members.isError && (
          <ReadError error={members.error} retry={() => void members.refetch()} />
        )}
        {members.isSuccess && (
          <Select
            label="Family member"
            value={selected?.id ?? ""}
            onChange={(event) => setRecipient(event.currentTarget.value)}
          >
            <option value="">Choose a family member</option>
            {eligible.map((member) => (
              <option key={member.id} value={member.id}>
                {member.displayName ?? "Family member"}
              </option>
            ))}
          </Select>
        )}
        <More
          shown={members.hasNextPage}
          busy={members.isFetchingNextPage}
          onClick={() => void members.fetchNextPage()}
        />
        {selected && (
          <ScopeForm
            key={selected.id}
            legend="Granted permissions"
            options={allowedScopes(selected.roles)}
            busy={write.busy}
            label="Grant access"
            submit={(scopes) =>
              void write.run((proof) => familyApi.grant(parent.id, selected.id, scopes, proof), {
                after: () => setRecipient(""),
              })
            }
          />
        )}
        <WriteError error={write.error} />
      </Section>
      <Section title="Active access grants">
        {grants.isPending && <Skeleton label="Loading access grants" />}
        {grants.isError && <ReadError error={grants.error} retry={() => void grants.refetch()} />}
        {grants.isSuccess && !grants.rows.length && <p>No family members have active access.</p>}
        {grants.rows.map((grant) => (
          <GrantCard key={grant.id} grant={grant} />
        ))}
        <More
          shown={grants.hasNextPage}
          busy={grants.isFetchingNextPage}
          onClick={() => void grants.fetchNextPage()}
        />
        {!!grants.rows.length && (
          <Button variant="danger" disabled={write.busy} onClick={() => setRevokeAll(true)}>
            Revoke all access
          </Button>
        )}
        <ConfirmationDialog
          open={revokeAll}
          title="Revoke all shared access?"
          description="Everyone with an active grant will lose access to your shared information."
          confirmLabel="Revoke all access"
          onClose={() => setRevokeAll(false)}
          onConfirm={() => {
            setRevokeAll(false);
            void write.run((proof) => familyApi.revokeAll(parent.id, proof));
          }}
        />
      </Section>
      <Section title="Consent history">
        {history.isPending && <Skeleton label="Loading consent history" />}
        {history.isError && (
          <ReadError error={history.error} retry={() => void history.refetch()} />
        )}
        {history.isSuccess && !history.rows.length && <p>No consent changes recorded.</p>}
        {history.rows.map((event) => (
          <article key={event.id} className="family-card stack">
            <h3>{eventLabels[event.eventType] ?? "Consent change"}</h3>
            <p>
              {nameFor(event.recipientMemberId)} · {formatDate(event.occurredAt)}
            </p>
            <ScopeDetails scopes={event.scopesSnapshot} />
          </article>
        ))}
        <More
          shown={history.hasNextPage}
          busy={history.isFetchingNextPage}
          onClick={() => void history.fetchNextPage()}
        />
      </Section>
    </>
  );
}

function useConsentMember(memberId: string) {
  const { key, workspace } = useWorkspace();
  return useFamilyQuery([...key, "member", memberId], (signal) =>
    familyApi.member(workspace.id, memberId, signal),
  );
}

function IncomingRequest({ request }: { request: AccessRequest }) {
  const { workspace } = useWorkspace();
  const member = useConsentMember(request.requesterMemberId);
  const write = useFamilyWrite(workspace.id);
  const [decline, setDecline] = useState(false);
  const options =
    member.isSuccess && member.data.status === "ACTIVE"
      ? allowedScopes(member.data.roles).filter((scope) => request.requestedScopes.includes(scope))
      : [];
  const name = member.isSuccess ? (member.data.displayName ?? "Family member") : "Family member";
  return (
    <article className="family-card stack">
      <div className="cluster">
        <Avatar name={name} />
        <h3>{name}</h3>
        {member.isSuccess && <Roles roles={member.data.roles} />}
      </div>
      <RequestSummary request={request} />
      {request.status === "PENDING" && (
        <>
          {options.includes("VIEW") && (
            <ScopeForm
              legend="Approve permissions"
              options={options}
              busy={write.busy}
              label="Approve access"
              submit={(scopes) =>
                void write.run((proof) => familyApi.decide(request.id, "approve", proof, scopes))
              }
            />
          )}
          <Button variant="secondary" disabled={write.busy} onClick={() => setDecline(true)}>
            Decline request
          </Button>
          <ConfirmationDialog
            open={decline}
            title="Decline this request?"
            description="The requested permissions will remain unshared."
            confirmLabel="Decline request"
            onClose={() => setDecline(false)}
            onConfirm={() => {
              setDecline(false);
              void write.run((proof) => familyApi.decide(request.id, "decline", proof));
            }}
          />
        </>
      )}
      <WriteError error={write.error} />
    </article>
  );
}

function GrantCard({ grant }: { grant: Grant }) {
  const { workspace } = useWorkspace();
  const member = useConsentMember(grant.granteeMemberId);
  const write = useFamilyWrite(workspace.id);
  const [edit, setEdit] = useState(false);
  const [revoke, setRevoke] = useState(false);
  const options =
    member.isSuccess && member.data.status === "ACTIVE" ? allowedScopes(member.data.roles) : [];
  const name = member.isSuccess ? (member.data.displayName ?? "Family member") : "Family member";
  return (
    <article className="family-card stack">
      <div className="cluster">
        <Avatar name={name} />
        <h3>{name}</h3>
        {member.isSuccess && <Roles roles={member.data.roles} />}
      </div>
      <ScopeDetails scopes={grant.scopes} />
      <div className="cluster">
        {options.includes("VIEW") && (
          <Button variant="secondary" disabled={write.busy} onClick={() => setEdit(!edit)}>
            {edit ? "Cancel editing" : "Edit access"}
          </Button>
        )}
        <Button variant="danger" disabled={write.busy} onClick={() => setRevoke(true)}>
          Revoke access
        </Button>
      </div>
      {edit && options.includes("VIEW") && (
        <ScopeForm
          legend="Update permissions"
          initial={grant.scopes.filter((scope) => options.includes(scope))}
          options={options}
          busy={write.busy}
          label="Save permissions"
          submit={(scopes) =>
            void write.run(
              (proof) => familyApi.updateGrant(grant.parentId, grant.id, scopes, proof),
              { after: () => setEdit(false) },
            )
          }
        />
      )}
      <ConfirmationDialog
        open={revoke}
        title="Revoke this grant?"
        description="This family member will lose access to your shared information."
        confirmLabel="Revoke access"
        onClose={() => setRevoke(false)}
        onConfirm={() => {
          setRevoke(false);
          void write.run((proof) => familyApi.revokeGrant(grant.parentId, grant.id, proof));
        }}
      />
      <WriteError error={write.error} />
    </article>
  );
}
