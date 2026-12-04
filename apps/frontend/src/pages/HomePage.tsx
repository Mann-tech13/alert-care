import { useEffect, useState } from "react";
import { getBackendHealth } from "../services/health.service";

type ConnectionState =
  { status: "checking" } | { status: "connected" } | { status: "unavailable"; message: string };

export default function HomePage() {
  const [connection, setConnection] = useState<ConnectionState>({ status: "checking" });
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    const controller = new AbortController();

    async function checkBackend() {
      try {
        await getBackendHealth(controller.signal);
        if (!controller.signal.aborted) {
          setConnection({ status: "connected" });
        }
      } catch (error) {
        if (controller.signal.aborted) {
          return;
        }

        if (error instanceof Error && error.name === "BackendHttpError") {
          setConnection({
            status: "unavailable",
            message: error.message,
          });
        } else {
          setConnection({
            status: "unavailable",
            message: "Network connection to the backend failed",
          });
        }
      }
    }

    void checkBackend();
    return () => controller.abort();
  }, [retryCount]);

  return (
    <main className="page-shell">
      <section className="welcome-panel" aria-labelledby="welcome-title">
        <div className="brand-mark" aria-hidden="true">
          <span />
        </div>
        <h1 id="welcome-title">CareCircle</h1>
        <p>A little reminder. A lot of care.</p>
        <div className="connection-status" role="status" aria-live="polite">
          {connection.status === "checking" && (
            <span className="connection-badge checking">Checking connection</span>
          )}
          {connection.status === "connected" && (
            <span className="connection-badge connected">Backend connected</span>
          )}
          {connection.status === "unavailable" && (
            <>
              <span className="connection-badge unavailable">Backend unavailable</span>
              <span className="connection-message">{connection.message}</span>
              <button
                type="button"
                className="retry-button"
                onClick={() => {
                  setConnection({ status: "checking" });
                  setRetryCount((count) => count + 1);
                }}
              >
                Retry
              </button>
            </>
          )}
        </div>
      </section>
    </main>
  );
}
