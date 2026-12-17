import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Users, Mail, ShieldCheck } from "lucide-react";
import { Button } from "../../components/ui/actions";
import { Input } from "../../components/ui/forms";
import { Avatar, Card, PageHeader } from "../../components/ui/display";
import { ConfirmationDialog } from "../../components/feedback/dialog";
import { EmptyState, Skeleton, Toast } from "../../components/feedback/states";
import { useAuth } from "../auth/context";
import { familyApi, nameSchema, roleLabels, roleSchema } from "./api";
import type { FamilyRole } from "./api";
import { useWorkspace } from "./context";
import { isAmbiguous, useFamilyList, useFamilyQuery, useFamilyWrite } from "./hooks";
import { Choices, More, ReadError, Roles, Section, WriteError } from "./ui";

export function FamilyNameForm({
  initial = "",
  label,
  onSave,
  busy,
  disabled = false,
}: {
  initial?: string;
  label: string;
  onSave: (name: string) => void;
  busy: boolean;
  disabled?: boolean;
}) {
  const [name, setName] = useState(initial);
  const [error, setError] = useState("");
  return (
    <form
      className="stack"
      onSubmit={(event) => {
        event.preventDefault();
        const value = nameSchema.safeParse(name);
        if (!value.success) {
          setError(value.error.issues[0].message);
          return;
        }
        setError("");
        onSave(value.data);
      }}
    >
      <Input
        label="Family name"
        value={name}
        maxLength={100}
        autoComplete="off"
        error={error}
        onChange={(e) => setName(e.currentTarget.value)}
      />
      <Button type="submit" loading={busy} disabled={disabled}>
        {label}
      </Button>
    </form>
  );
}
export function CreateFamily() {
  const write = useFamilyWrite();
  const navigate = useNavigate();
  const auth = useAuth();
  return (
    <>
      <PageHeader
        title="Create a family space"
        description="Create a workspace to connect family members."
      />
      <WriteError error={write.error} />
      <Card>
        <FamilyNameForm
          label="Create family"
          busy={write.busy}
          disabled={isAmbiguous(write.error)}
          onSave={(name) =>
            void write.run((proof) => familyApi.create(name, proof), {
              reconcile: async () => {
                await auth.refresh();
                return undefined;
              },
              after: async (workspace) => {
                await auth.refresh();
                await navigate("/workspaces/" + workspace.id, { replace: true });
              },
            })
          }
        />
      </Card>
      <Link className="button button-secondary" to="/onboarding/family">
        Back to family setup
      </Link>
    </>
  );
}

export function FamilyHome() {
  const { workspace, href, role } = useWorkspace();
  return (
    <>
      <PageHeader
        title={workspace.name}
        description="Manage your family connections and individual access."
      />
      <div className="family-grid">
        <Card>
          <Users aria-hidden="true" />
          <h3>Family members</h3>
          <p>Review members and their roles.</p>
          <Link className="button button-secondary" to={href("/family")}>
            View members
          </Link>
        </Card>
        <Card>
          <ShieldCheck aria-hidden="true" />
          <h3>Parent profiles</h3>
          <p>Open profiles according to individual consent.</p>
          <Link className="button button-secondary" to={href("/parents")}>
            View Parent profiles
          </Link>
        </Card>
        {role === "ADMIN" && (
          <Card>
            <Mail aria-hidden="true" />
            <h3>Invitations</h3>
            <p>Invite people and check invitation status.</p>
            <Link className="button button-secondary" to={href("/family/invitations")}>
              Manage invitations
            </Link>
          </Card>
        )}
      </div>
    </>
  );
}
export function FamilyMembers() {
  const { workspace, href, role, key } = useWorkspace();
  const members = useFamilyList([...key, "members"], (cursor, signal) =>
    familyApi.members(workspace.id, cursor, signal),
  );
  const write = useFamilyWrite(workspace.id);
  const [notice, setNotice] = useState("");
  return (
    <>
      <PageHeader
        title="Your family"
        description={workspace.name}
        actions={
          role === "ADMIN" ? (
            <Link className="button button-primary" to={href("/family/invitations/new")}>
              Invite member
            </Link>
          ) : undefined
        }
      />
      <WriteError error={write.error} />
      {role === "ADMIN" && (
        <Card>
          <FamilyNameForm
            key={workspace.name}
            initial={workspace.name}
            label="Save family name"
            busy={write.busy}
            onSave={(name) =>
              void write.run((proof) => familyApi.rename(workspace.id, name, proof), {
                reconcile: async () => {
                  const latest = await familyApi.workspace(workspace.id);
                  return latest.name === name ? latest : undefined;
                },
                after: () => setNotice("Family name saved."),
              })
            }
          />
        </Card>
      )}
      <Section title="Family members">
        {members.isPending ? (
          <Skeleton />
        ) : members.isError ? (
          <ReadError error={members.error} retry={() => void members.refetch()} />
        ) : members.rows.length === 0 ? (
          <EmptyState title="No active members" description="Active memberships appear here." />
        ) : (
          members.rows.map((member) => (
            <Card key={member.id} className="family-row">
              <div className="cluster">
                <Avatar name={member.displayName ?? "Family member"} />
                <div>
                  <h3>
                    {member.displayName ?? "Family member"}
                    {member.id === workspace.memberId ? " (you)" : ""}
                  </h3>
                  <Roles roles={member.roles} />
                </div>
              </div>
              <Link className="button button-secondary" to={href("/family/members/" + member.id)}>
                View member
              </Link>
            </Card>
          ))
        )}
        <More
          shown={Boolean(members.hasNextPage) && !members.isError}
          busy={members.isFetchingNextPage}
          onClick={() => void members.fetchNextPage()}
        />
      </Section>
      {role === "ADMIN" && (
        <Link className="button button-secondary" to={href("/family/invitations")}>
          Manage invitations
        </Link>
      )}
      <Link className="button button-ghost" to={href("/family/members/" + workspace.memberId)}>
        My membership and leaving the family
      </Link>
      {notice && <Toast message={notice} onDismiss={() => setNotice("")} />}
    </>
  );
}

export function MemberDetail() {
  const { workspace, href, role, key } = useWorkspace();
  const id = useParams().memberId ?? "";
  const member = useFamilyQuery([...key, "member", id], (signal) =>
    familyApi.member(workspace.id, id, signal),
  );
  if (member.isError) return <ReadError error={member.error} retry={() => void member.refetch()} />;
  if (!member.data) return <Skeleton label="Loading member" />;
  return (
    <MemberActions
      key={member.data.id + member.data.roles.join(",")}
      name={member.data.displayName ?? "Family member"}
      current={member.data.roles}
      id={id}
      workspaceId={workspace.id}
      self={workspace.memberId === id}
      admin={role === "ADMIN"}
      back={href("/family")}
    />
  );
}
function MemberActions({
  name,
  current,
  id,
  workspaceId,
  self,
  admin,
  back,
}: {
  name: string;
  current: FamilyRole[];
  id: string;
  workspaceId: string;
  self: boolean;
  admin: boolean;
  back: string;
}) {
  const auth = useAuth();
  const write = useFamilyWrite(workspaceId);
  const navigate = useNavigate();
  const [roles, setRoles] = useState(current);
  const [confirm, setConfirm] = useState(false);
  const [notice, setNotice] = useState("");
  const editable = admin;
  return (
    <>
      <PageHeader title={name} description={self ? "Your membership" : "Family membership"} />
      <Roles roles={current} />
      <WriteError error={write.error} />
      {editable && (
        <Card className="stack">
          <Choices
            legend="Workspace roles"
            options={roleSchema.options}
            value={roles}
            onChange={setRoles}
            labels={roleLabels}
            disabled={write.busy}
          />
          <Button
            disabled={
              !roles.length ||
              (roles.length === current.length && roles.every((r) => current.includes(r)))
            }
            loading={write.busy}
            onClick={() =>
              void write.run((proof) => familyApi.updateMember(workspaceId, id, roles, proof), {
                reconcile: async () => {
                  const latest = await familyApi.member(workspaceId, id);
                  return latest.roles.length === roles.length &&
                    roles.every((role) => latest.roles.includes(role))
                    ? true
                    : undefined;
                },
                after: async () => {
                  if (self) await auth.refresh();
                  setNotice("Roles updated.");
                },
              })
            }
          >
            Save roles
          </Button>
        </Card>
      )}
      {(self || admin) && (
        <Button variant="danger" disabled={write.busy} onClick={() => setConfirm(true)}>
          {self ? "Leave family" : "Remove member"}
        </Button>
      )}
      <Link className="button button-secondary" to={back}>
        Back to family
      </Link>
      <ConfirmationDialog
        open={confirm}
        title={self ? "Leave this family?" : "Remove this member?"}
        description="Leaving or removal ends access granted through this membership."
        confirmLabel={self ? "Leave family" : "Remove member"}
        onClose={() => setConfirm(false)}
        onConfirm={() => {
          setConfirm(false);
          void write.run((proof) => familyApi.removeMember(workspaceId, id, proof), {
            reconcile: async () => {
              if (self) {
                const latest = await auth.refresh();
                return latest && !latest.memberships.some((m) => m.workspaceId === workspaceId)
                  ? true
                  : undefined;
              }
              try {
                await familyApi.member(workspaceId, id);
                return undefined;
              } catch (error) {
                return error &&
                  typeof error === "object" &&
                  "status" in error &&
                  error.status === 404
                  ? true
                  : undefined;
              }
            },
            after: async () => {
              if (self) await auth.refresh();
              await navigate(self ? "/onboarding/family" : back, { replace: true });
            },
          });
        }}
      />
      {notice && <Toast message={notice} onDismiss={() => setNotice("")} />}
    </>
  );
}
