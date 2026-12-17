import { QueryClient } from "@tanstack/react-query";
import { ApiError, TransportError } from "../lib/api/client";

export const keys = {
  public: (resource: string) => ["public", resource] as const,
  user: (userId: string) => ["user", userId] as const,
  workspace: (userId: string, workspaceId: string) =>
    ["user", userId, "workspace", workspaceId] as const,
};

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        retry: (attempt, error) =>
          attempt < 1 &&
          ((error instanceof TransportError && error.kind !== "invalid-response") ||
            (error instanceof ApiError && [502, 503, 504].includes(error.status))),
      },
      mutations: { retry: false },
    },
  });
}

export async function clearProtectedQueries(
  client: QueryClient,
  userId?: string,
  workspaceId?: string,
) {
  const filter = {
    queryKey:
      userId === undefined
        ? ["user"]
        : workspaceId === undefined
          ? keys.user(userId)
          : keys.workspace(userId, workspaceId),
  };
  await client.cancelQueries(filter);
  client.removeQueries(filter);
}
