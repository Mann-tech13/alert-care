import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { Button } from "../../components/ui/actions";
import { Input } from "../../components/ui/forms";
import { Badge, Card, PageHeader } from "../../components/ui/display";
import { Alert, EmptyState, Skeleton, Toast } from "../../components/feedback/states";
import { ConfirmationDialog } from "../../components/feedback/dialog";
import { useAuth } from "../auth/context";
import { emailSchema, statusIs } from "../auth/api";
import { familyApi, formatDate, roleLabels, roleSchema, tokenSchema } from "./api";
import type { FamilyRole, Invitation } from "./api";
import { useWorkspace } from "./context";
import { useFamilyList, useFamilyQuery, useFamilyWrite } from "./hooks";
import { Choices, More, ReadError, Roles, WriteError } from "./ui";

const statuses = {
  PENDING: "Pending",
  ACCEPTED: "Accepted",
  EXPIRED: "Expired",
  REVOKED: "Cancelled",
  DECLINED: "Declined",
} as const;

export function InvitationLink() {
  const auth = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const { setInvitation } = auth;
  useEffect(() => {
    const raw =
      new URLSearchParams(location.search).get("token") ??
      new URLSearchParams(location.hash.slice(1)).get("token");
    if (raw) {
      const parsed = tokenSchema.safeParse(raw);
      setInvitation(parsed.success ? parsed.data : null);
    }
    void navigate("/onboarding/family/join", { replace: true });
  }, [location.search, location.hash, navigate, setInvitation]);
  return <Skeleton label="Opening invitation" />;
}

export function JoinFamily() {
  const auth = useAuth();
  const navigate = useNavigate();
  const write = useFamilyWrite();
  const [input, setInput] = useState("");
  const [validation, setValidation] = useState("");
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof familyApi.preview>> | null>(
    null,
  );
  const [confirm, setConfirm] = useState(false);
  const [declined, setDeclined] = useState(false);
  const [unavailable, setUnavailable] = useState(false);
  const token = auth.invitation;
  const account = auth.state.status === "authenticated" ? auth.state.profile.user.email : "";
  function check(raw: string) {
    const value = tokenSchema.safeParse(raw);
    if (!value.success) {
      setValidation(value.error.issues[0].message);
      return;
    }
    setInput("");
    setValidation("");
    setUnavailable(false);
    auth.setInvitation(value.data);
    void write.run((proof) => familyApi.preview(value.data, proof), {
      handled: true,
      after: setPreview,
    });
  }
  function decide(action: "accept" | "decline") {
    if (!token || !preview) return;
    setConfirm(false);
    setUnavailable(false);
    if (action === "accept") {
      void write.run((proof) => familyApi.accept(token, proof), {
        intent: "accept:" + preview.id,
        reconcile: async () => {
          const profile = await auth.refresh();
          const membership = profile?.memberships.find(
            (row) => row.workspaceId === preview.workspace.id,
          );
          return membership
            ? {
                workspaceId: membership.workspaceId,
                memberId: membership.id,
                status: "ACCEPTED" as const,
              }
            : undefined;
        },
        after: async (result) => {
          auth.setInvitation(null);
          setPreview(null);
          await auth.refresh();
          await navigate("/workspaces/" + result.workspaceId, { replace: true });
        },
      });
    } else {
      void write.run((proof) => familyApi.decline(token, proof), {
        reconcile: async () => {
          try {
            await auth.sessionMutation((csrfProof, signal) =>
              familyApi.preview(token, { csrfProof, signal }),
            );
          } catch (error) {
            if (statusIs(error, 410) || statusIs(error, 404)) setUnavailable(true);
          }
          return undefined;
        },
        after: () => {
          auth.setInvitation(null);
          setPreview(null);
          setDeclined(true);
        },
      });
    }
  }
  return (
    <>
      <PageHeader
        title="Join an existing family"
        description="Use the invitation from your email while signed in with the address that received it."
      />
      <p>
        Signed in as <strong>{account}</strong>
      </p>
      {declined ? <Alert title="Invitation declined" tone="success" /> : null}
      {unavailable ? (
        <Alert tone="warning" title="The invitation is no longer available">
          CareCircle could not confirm the decline.
        </Alert>
      ) : null}
      {statusIs(write.error, 404) ? (
        <Alert title="Invitation unavailable" tone="error">
          Check that the email address matches the invitation, or ask the family Admin for a new
          invitation.
        </Alert>
      ) : (
        <WriteError error={write.error} />
      )}
      {!preview && !declined && !unavailable && (
        <Card>
          <form
            className="stack"
            onSubmit={(event) => {
              event.preventDefault();
              check(token ?? input);
            }}
          >
            {!token && (
              <Input
                label="Invitation token"
                autoComplete="off"
                spellCheck={false}
                value={input}
                error={validation}
                onChange={(e) => setInput(e.currentTarget.value)}
              />
            )}
            <Button type="submit" loading={write.busy}>
              Preview invitation
            </Button>
            {token && (
              <Button
                variant="ghost"
                disabled={write.busy}
                onClick={() => auth.setInvitation(null)}
              >
                Use a different invitation
              </Button>
            )}
          </form>
        </Card>
      )}
      {preview && !unavailable && (
        <Card className="stack">
          <h2>{preview.workspace.name}</h2>
          <Roles roles={preview.roles} />
          <p>
            Expires {formatDate(preview.expiresAt)}. Joining does not share private Parent
            information. Parents control consent separately.
          </p>
          <div className="cluster">
            <Button loading={write.busy} onClick={() => decide("accept")}>
              Accept invitation
            </Button>
            <Button variant="secondary" disabled={write.busy} onClick={() => setConfirm(true)}>
              Decline invitation
            </Button>
            <Button
              variant="ghost"
              disabled={write.busy}
              onClick={() => {
                auth.setInvitation(null);
                setPreview(null);
              }}
            >
              Choose another invitation
            </Button>
          </div>
        </Card>
      )}
      <Link className="button button-secondary" to="/onboarding/family">
        Back to family setup
      </Link>
      <ConfirmationDialog
        open={confirm}
        title="Decline this invitation?"
        description="The family Admin can send a new invitation later."
        confirmLabel="Decline invitation"
        onClose={() => setConfirm(false)}
        onConfirm={() => decide("decline")}
      />
    </>
  );
}
export function InvitationList() {
  const { role, workspace, key, href } = useWorkspace();
  const query = useFamilyList(
    [...key, "invitations"],
    (cursor, signal) => familyApi.invitations(workspace.id, cursor, signal),
    role === "ADMIN",
  );
  if (role !== "ADMIN")
    return (
      <PageHeader
        title="Admin role required"
        description="Select an eligible Admin role to manage invitations."
      />
    );
  return (
    <>
      <PageHeader
        title="Family invitations"
        actions={
          <Link to={href("/family/invitations/new")} className="button button-primary">
            Invite member
          </Link>
        }
      />
      {query.isPending ? (
        <Skeleton />
      ) : query.isError ? (
        <ReadError error={query.error} retry={() => void query.refetch()} />
      ) : query.rows.length ? (
        query.rows.map((item) => (
          <Card key={item.id} className="family-row">
            <div>
              <h3>{item.email}</h3>
              <Roles roles={item.roles} />
            </div>
            <Badge tone={item.status === "PENDING" ? "warning" : "neutral"}>
              {statuses[item.status]}
            </Badge>
            <Link className="button button-secondary" to={href("/family/invitations/" + item.id)}>
              View invitation
            </Link>
          </Card>
        ))
      ) : (
        <EmptyState
          title="No invitations"
          description="Invitations sent for this family will appear here."
        />
      )}
      <More
        shown={Boolean(query.hasNextPage) && !query.isError}
        busy={query.isFetchingNextPage}
        onClick={() => void query.fetchNextPage()}
      />
    </>
  );
}
export function NewInvitation() {
  const { role, workspace, href } = useWorkspace();
  const navigate = useNavigate();
  const write = useFamilyWrite(workspace.id);
  const [email, setEmail] = useState("");
  const [roles, setRoles] = useState<FamilyRole[]>([]);
  const [error, setError] = useState("");
  if (role !== "ADMIN") return <PageHeader title="Admin role required" />;
  return (
    <>
      <PageHeader
        title="Invite a family member"
        description="Choose one or more family roles. Parents share CareCircle information separately."
      />
      <WriteError error={write.error} />
      <Card>
        <form
          className="stack"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            const address = emailSchema.safeParse(email);
            if (!address.success) {
              setError("Enter a valid email address.");
              return;
            }
            if (!roles.length) {
              setError("Select at least one workspace role.");
              return;
            }
            setError("");
            void write.run((proof) => familyApi.invite(workspace.id, address.data, roles, proof), {
              intent: JSON.stringify([address.data, [...roles].sort()]),
              reconcile: async () => {
                const result = await familyApi.invitations(workspace.id);
                const invite = result.data.find(
                  (item) =>
                    item.email === address.data &&
                    item.status === "PENDING" &&
                    item.roles.length === roles.length &&
                    roles.every((role) => item.roles.includes(role)),
                );
                // The matching row can be reviewed without treating delivery as confirmed.
                return invite;
              },
              after: (result) => navigate(href("/family/invitations/" + result.id)),
            });
          }}
        >
          <Input
            label="Email address"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.currentTarget.value)}
          />
          <Choices
            legend="Workspace roles"
            options={roleSchema.options}
            value={roles}
            onChange={setRoles}
            labels={roleLabels}
            disabled={write.busy}
          />
          {error && (
            <p className="field-error" role="alert">
              {error}
            </p>
          )}
          <Button type="submit" loading={write.busy}>
            Send invitation
          </Button>
        </form>
      </Card>
      <Link className="button button-secondary" to={href("/family/invitations")}>
        Back to invitations
      </Link>
    </>
  );
}
export function InvitationDetails() {
  const { workspace, key, role, href } = useWorkspace();
  const id = useParams().invitationId ?? "";
  const read = useFamilyQuery(
    [...key, "invitation", id],
    async (signal) => {
      const invitation = await familyApi.invitation(id, signal);
      return invitation.workspaceId === workspace.id ? invitation : null;
    },
    role === "ADMIN",
  );
  if (role !== "ADMIN") return <PageHeader title="Admin role required" />;
  if (read.isError) return <ReadError error={read.error} retry={() => void read.refetch()} />;
  if (read.isPending) return <Skeleton />;
  if (!read.data) return <PageHeader title="Invitation unavailable" />;
  return (
    <InvitationActions
      item={read.data}
      workspaceId={workspace.id}
      back={href("/family/invitations")}
    />
  );
}
function InvitationActions({
  item,
  workspaceId,
  back,
}: {
  item: Invitation;
  workspaceId: string;
  back: string;
}) {
  const write = useFamilyWrite(workspaceId);
  const [confirm, setConfirm] = useState(false);
  const [notice, setNotice] = useState("");
  function run(action: "cancel" | "resend") {
    setConfirm(false);
    void write.run((proof) => familyApi.invitationAction(item.id, action, proof), {
      intent: action === "resend" ? "resend:" + item.id : undefined,
      reconcile: async () => {
        const latest = await familyApi.invitation(item.id);
        return (
          action === "cancel"
            ? latest.status === "REVOKED"
            : latest.status === "PENDING" && latest.expiresAt !== item.expiresAt
        )
          ? latest
          : undefined;
      },
      after: () =>
        setNotice(
          action === "cancel"
            ? "Invitation cancelled."
            : "Invitation renewed. Email delivery depends on the provider.",
        ),
    });
  }
  return (
    <>
      <PageHeader title="Invitation status" description={item.email} />
      <WriteError error={write.error} />
      <Card className="stack">
        <Badge tone={item.status === "PENDING" ? "warning" : "neutral"}>
          {statuses[item.status]}
        </Badge>
        <Roles roles={item.roles} />
        <p>
          Created {formatDate(item.createdAt)}. Expires {formatDate(item.expiresAt)}.
        </p>
        <p>
          The invitation is tied to this email address. Parents share CareCircle information
          separately.
        </p>
      </Card>
      <div className="cluster">
        {["PENDING", "EXPIRED"].includes(item.status) && (
          <Button disabled={write.busy} onClick={() => run("resend")}>
            Resend invitation
          </Button>
        )}
        {item.status === "PENDING" && (
          <Button variant="danger" disabled={write.busy} onClick={() => setConfirm(true)}>
            Cancel invitation
          </Button>
        )}
        <Link className="button button-secondary" to={back}>
          Back to invitations
        </Link>
      </div>
      <ConfirmationDialog
        open={confirm}
        title="Cancel this invitation?"
        description="The recipient will no longer be able to accept this invitation."
        confirmLabel="Cancel invitation"
        onClose={() => setConfirm(false)}
        onConfirm={() => run("cancel")}
      />
      {notice && <Toast message={notice} onDismiss={() => setNotice("")} />}
    </>
  );
}
