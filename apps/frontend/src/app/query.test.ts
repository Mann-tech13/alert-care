import { expect, it } from "vitest";
import { ApiError, TransportError } from "../lib/api/client";
import { clearProtectedQueries, createQueryClient, keys } from "./query";

it("bounds transient retries and skips auth, rate-limit, and mutation retries", () => {
  const options = createQueryClient().getDefaultOptions();
  const retry = options.queries?.retry;
  if (typeof retry !== "function") throw Error("Missing retry policy");
  expect(retry(0, new TransportError("network"))).toBe(true);
  expect(retry(1, new TransportError("network"))).toBe(false);
  for (const status of [400, 401, 403, 422, 429])
    expect(retry(0, new ApiError("Rejected", status, "ERROR"))).toBe(false);
  expect(options.mutations?.retry).toBe(false);
});
it("clears scoped protected cache without removing public data", async () => {
  const client = createQueryClient();
  const first = keys.workspace("a", "1"),
    second = keys.workspace("a", "2"),
    other = keys.workspace("b", "1"),
    publicKey = keys.public("health");
  for (const key of [first, second, other, publicKey]) client.setQueryData(key, 1);
  await clearProtectedQueries(client, "a", "1");
  expect(client.getQueryData(first)).toBeUndefined();
  expect(client.getQueryData(second)).toBe(1);
  await clearProtectedQueries(client);
  expect(client.getQueryData(other)).toBeUndefined();
  expect(client.getQueryData(publicKey)).toBe(1);
  client.clear();
});
