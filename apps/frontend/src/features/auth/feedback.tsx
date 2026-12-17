import { Alert } from "../../components/feedback/states";
import { ApiError } from "../../lib/api/client";

import { description } from "./errors";

export function AuthFeedback({ error, fallback }: { error: unknown; fallback: string }) {
  return (
    <Alert tone="error" title={description(error, fallback)}>
      {error instanceof ApiError &&
        error.requestId &&
        /^[a-zA-Z0-9-]{1,80}$/.test(error.requestId) && <small>Request ID {error.requestId}</small>}
    </Alert>
  );
}
