import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { keys } from "../../app/query";
import { Button } from "../../components/ui/actions";
import { Alert } from "../../components/feedback/states";
import { ConfirmationDialog } from "../../components/feedback/dialog";
import { ApiError } from "../../lib/api/client";
import { useAuth } from "../auth/context";
import { isAmbiguous } from "../families/hooks";
import { WriteError } from "../families/ui";
import { careApi } from "../admin/api";
import type { Dose, DoseAction } from "../admin/api";
import { useCare } from "../admin/context";
import { responseHint } from "./response-window";

type Intent = { action: DoseAction; expectedVersion: number; idempotencyKey: string };
const labels = { TAKEN: "Taken", SKIPPED: "Skipped" };
const statuses = { TAKEN: "TAKEN_REPORTED", SKIPPED: "SKIPPED_REPORTED" };

export function DoseResponse({
  dose,
  refresh,
  readUnavailable,
}: {
  dose: Dose;
  refresh: () => Promise<Dose | null>;
  readUnavailable: boolean;
}) {
  const { parent } = useCare();
  const auth = useAuth();
  const client = useQueryClient();
  const submitting = useRef(false);
  const mounted = useRef(true);
  const pendingController = useRef<AbortController | null>(null);
  const [choice, setChoice] = useState<Intent | null>(null);
  const [pending, setPending] = useState<Intent | null>(null);
  const [busy, setBusy] = useState(false);
  const [online, setOnline] = useState(navigator.onLine);
  const [error, setError] = useState<unknown>(null);
  const [feedback, setFeedback] = useState("");
  useEffect(() => {
    mounted.current = true;
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      mounted.current = false;
      pendingController.current?.abort();
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  async function revalidate() {
    await Promise.all([
      client.invalidateQueries({ queryKey: keys.workspace(parent.userId, parent.workspaceId) }),
      client.invalidateQueries({
        queryKey: keys.user(parent.userId),
        predicate: (query) => query.queryKey[2] === "personal-notifications",
      }),
    ]);
  }

  async function submit(intent: Intent, retry: boolean) {
    if (submitting.current) return;
    submitting.current = true;
    const controller = new AbortController();
    pendingController.current = controller;
    setBusy(true);
    setError(null);
    setFeedback("");
    setPending(intent);
    try {
      if (!navigator.onLine) return;
      if (retry) {
        const latest = await refresh();
        if (!latest || controller.signal.aborted) return;
        if (latest.status === statuses[intent.action]) {
          setPending(null);
          setFeedback("CareCircle confirmed the recorded response.");
          await revalidate();
          return;
        }
        if (latest.version !== intent.expectedVersion || !responseHint(latest)) {
          setPending(null);
          setFeedback("The dose changed. Review its current status before choosing a response.");
          return;
        }
      }
      await auth.sessionMutation((csrfProof, signal) =>
        careApi.respond(
          dose.id,
          { action: intent.action, expectedVersion: intent.expectedVersion },
          {
            csrfProof,
            signal: AbortSignal.any([signal, controller.signal]),
            idempotencyKey: intent.idempotencyKey,
          },
        ),
      );
      if (!mounted.current) return;
      setPending(null);
      setFeedback("CareCircle confirmed your response.");
      await revalidate();
    } catch (problem) {
      if (!mounted.current || controller.signal.aborted) return;
      if (isAmbiguous(problem)) {
        try {
          const latest = await refresh();
          if (!mounted.current) return;
          if (latest?.status === statuses[intent.action]) {
            setPending(null);
            setFeedback("CareCircle confirmed the recorded response.");
            await revalidate();
          } else if (latest && latest.version !== intent.expectedVersion) {
            setPending(null);
            setFeedback("The dose changed. Review its current status before choosing a response.");
          }
        } catch {
          /* Keep the original operation available for an explicit retry. */
        }
      } else if (problem instanceof ApiError) {
        setPending(null);
        if (problem.code === "VERSION_CONFLICT") {
          setFeedback(
            "Another response changed this dose. Review its current status before choosing again.",
          );
          await revalidate();
        } else if (problem.code === "OUTSIDE_RESPONSE_WINDOW") {
          setFeedback("This dose is outside the allowed response window.");
          await revalidate();
        } else {
          setError(problem);
          if (problem.status === 403 || problem.status === 404) await revalidate();
        }
      } else if (problem instanceof DOMException && problem.name === "AbortError") {
        setPending(null);
        setFeedback(
          "Another account action is in progress. Choose your response again when it finishes.",
        );
      }
    } finally {
      submitting.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  function choose(action: DoseAction) {
    if (!dose.version || submitting.current || pending) return;
    setChoice({ action, expectedVersion: dose.version, idempotencyKey: crypto.randomUUID() });
  }
  const correcting = ["TAKEN_REPORTED", "SKIPPED_REPORTED"].includes(dose.status);
  return (
    <div className="stack">
      {!online && !pending && (
        <Alert tone="warning" title="You are offline">
          Reconnect before sending a response.
        </Alert>
      )}
      {pending && (
        <Alert tone="warning" title="Response not yet confirmed">
          <p>
            CareCircle will check the recorded dose before trying again. This response stays on this
            screen until you leave or reload.
          </p>
          <div className="cluster">
            <Button
              variant="secondary"
              loading={busy}
              disabled={!online}
              onClick={() => void submit(pending, true)}
            >
              Check and retry {labels[pending.action]}
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => setPending(null)}>
              Discard pending response
            </Button>
          </div>
        </Alert>
      )}
      {feedback && <p role="status">{feedback}</p>}
      <WriteError error={error} />
      {!pending && responseHint(dose) && (
        <div className="dose-actions">
          {dose.status !== "TAKEN_REPORTED" && (
            <Button disabled={busy || readUnavailable} onClick={() => choose("TAKEN")}>
              {correcting ? "Correct to Taken" : "Report Taken"}
            </Button>
          )}
          {dose.status !== "SKIPPED_REPORTED" && (
            <Button
              variant="secondary"
              disabled={busy || readUnavailable}
              onClick={() => choose("SKIPPED")}
            >
              {correcting ? "Correct to Skipped" : "Report Skipped"}
            </Button>
          )}
        </div>
      )}
      <ConfirmationDialog
        open={choice !== null}
        title={
          choice
            ? (correcting ? "Correct response to " : "Report ") + labels[choice.action] + "?"
            : "Confirm dose response"
        }
        description={
          correcting
            ? "CareCircle keeps the original response in history. This change cannot recall a notification already sent."
            : "Confirm the response you want CareCircle to record for this dose."
        }
        confirmLabel={choice ? "Confirm " + labels[choice.action] : "Confirm"}
        onClose={() => setChoice(null)}
        onConfirm={() => {
          if (choice) {
            setChoice(null);
            void submit(choice, false);
          }
        }}
      />
    </div>
  );
}
