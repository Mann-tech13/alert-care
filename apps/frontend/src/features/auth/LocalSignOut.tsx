import { useState } from "react";
import { Button } from "../../components/ui/actions";
import { Alert } from "../../components/feedback/states";
import { ConfirmationDialog } from "../../components/feedback/dialog";
import { useAuth } from "./context";

export function LocalSignOut() {
  const { localLogout } = useAuth();
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  if (!localLogout) return null;
  return (
    <div className="stack">
      <Button variant="secondary" onClick={() => setOpen(true)}>
        Sign out on this device only
      </Button>
      {failed && (
        <Alert tone="error" title="CareCircle could not confirm local credential removal" />
      )}
      <ConfirmationDialog
        open={open}
        title="Sign out on this device only?"
        description="CareCircle will remove the saved sign-in on this device. The server session may remain active. You can revoke it from another signed-in session."
        confirmLabel="Remove local sign-in"
        onClose={() => setOpen(false)}
        onConfirm={() => {
          setOpen(false);
          void localLogout().catch(() => setFailed(true));
        }}
      />
    </div>
  );
}
