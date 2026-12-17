import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import type { QueryKey } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { keys } from "../../app/query";
import type { ApiPage } from "../../lib/api/client";
import { ApiError, TransportError } from "../../lib/api/client";
import { useAuth } from "../auth/context";
import { statusIs } from "../auth/api";
import type { Proof } from "./api";

export function useFamilyQuery<T>(
  queryKey: QueryKey,
  load: (signal: AbortSignal) => Promise<T>,
  enabled = true,
) {
  const { invalidated } = useAuth();
  return useQuery({
    queryKey,
    enabled,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
    queryFn: async ({ signal }) => {
      try {
        return await load(signal);
      } catch (error) {
        if (statusIs(error, 401)) void invalidated();
        throw error;
      }
    },
  });
}
export function useFamilyList<T>(
  queryKey: QueryKey,
  load: (cursor?: string, signal?: AbortSignal) => Promise<ApiPage<T>>,
  enabled = true,
) {
  const { invalidated } = useAuth();
  const result = useInfiniteQuery({
    queryKey,
    enabled,
    staleTime: 0,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, signal }) => {
      try {
        return await load(pageParam, signal);
      } catch (error) {
        if (statusIs(error, 401)) void invalidated();
        throw error;
      }
    },
    getNextPageParam: (page, _pages, _param, params) =>
      page.page.hasMore && page.page.nextCursor && !params.includes(page.page.nextCursor)
        ? page.page.nextCursor
        : undefined,
  });
  return {
    ...result,
    rows: result.isError ? [] : (result.data?.pages.flatMap((p) => p.data) ?? []),
  };
}
export const isAmbiguous = (error: unknown) =>
  error instanceof TransportError || (error instanceof ApiError && error.status >= 500);

export function useFamilyWrite(workspaceId?: string) {
  const auth = useAuth();
  const client = useQueryClient();
  const pending = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const operation = useRef<{ intent: string; key: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const userId = auth.state.status === "authenticated" ? auth.state.profile.user.id : null;
  async function refresh() {
    if (!userId) return;
    if (workspaceId)
      await client.invalidateQueries({ queryKey: keys.workspace(userId, workspaceId) });
    await client.invalidateQueries({
      queryKey: keys.user(userId),
      predicate: (query) => query.queryKey[2] !== "workspace",
    });
  }
  async function run<T>(
    action: (proof: Proof) => Promise<T>,
    options: {
      intent?: string;
      reconcile?: () => Promise<T | undefined>;
      after?: (value: T) => void | Promise<void>;
      handled?: boolean;
    } = {},
  ) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    if (options.intent && operation.current?.intent !== options.intent)
      operation.current = { intent: options.intent, key: crypto.randomUUID() };
    try {
      let value: T;
      try {
        value = await auth.sessionMutation((csrfProof, signal) =>
          action({
            csrfProof,
            signal,
            idempotencyKey: options.intent ? operation.current?.key : undefined,
          }),
        );
      } catch (error) {
        if (isAmbiguous(error)) {
          await refresh();
          const confirmed = await options.reconcile?.().catch(() => undefined);
          if (confirmed === undefined) throw error;
          value = confirmed;
        } else {
          if (statusIs(error, 403) || statusIs(error, 404) || statusIs(error, 409)) await refresh();
          throw error;
        }
      }
      operation.current = null;
      if (mounted.current) await options.after?.(value);
      if (!options.handled) await refresh();
      return value;
    } catch (error) {
      if (!(error instanceof DOMException && error.name === "AbortError")) setError(error);
      return undefined;
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  return { run, busy, error, refresh };
}
