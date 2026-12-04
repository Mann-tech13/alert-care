export type BackendHealth = {
  status: "ok";
  service: "carecircle-api";
};

export class BackendHttpError extends Error {
  constructor(public readonly status: number) {
    super(`Backend health check failed with HTTP ${status}`);
    this.name = "BackendHttpError";
  }
}

const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL ?? "/api/v1").replace(/\/$/, "");

export async function getBackendHealth(signal?: AbortSignal): Promise<BackendHealth> {
  const response = await fetch(`${apiBaseUrl}/health`, {
    signal,
    headers: {
      Accept: "application/json",
    },
  });

  if (!response.ok) {
    throw new BackendHttpError(response.status);
  }

  const health = (await response.json()) as Partial<BackendHealth>;
  if (health.status !== "ok" || health.service !== "carecircle-api") {
    throw new Error("Backend returned an invalid health response");
  }

  return health as BackendHealth;
}
