import { RequestContextStore } from "../../../common/context/request-context";
import { StructuredLogger } from "../../../common/logging/structured-logger";
import type { PrismaService } from "../../../database/prisma.service";
import { generateSessionCredential } from "./session-credentials";
import { SessionRefreshService } from "./session-refresh.service";

describe("internal session refresh boundaries", () => {
  const transaction = jest.fn();
  const logger = new StructuredLogger();
  const logged = jest.spyOn(logger, "error").mockImplementation(() => undefined);
  const context = new RequestContextStore();
  const service = new SessionRefreshService(
    { $transaction: transaction } as unknown as PrismaService,
    logger,
    context,
  );
  const refreshToken = generateSessionCredential("androidRefresh");

  beforeEach(() => {
    transaction.mockReset();
    logged.mockClear();
  });

  it.each(
    [
      undefined,
      null,
      [],
      {},
      { refreshToken: 1 },
      { refreshToken: "ccr1_" + "A".repeat(42) + "B" },
      { refreshToken: generateSessionCredential("webSession") },
      { refreshToken: generateSessionCredential("androidAccess") },
      { refreshToken, userId: "caller-user" },
      { refreshToken, sessionId: "caller-session" },
      { refreshToken, expiresAt: "2030-01-01" },
    ].map((input) => ({ input })),
  )("rejects inadmissible input before database access", async ({ input }) => {
    await expect(service.refresh(input)).rejects.toMatchObject({
      code: "UNAUTHENTICATED",
      publicMessage: "Invalid or expired refresh credential.",
    });
    expect(transaction).not.toHaveBeenCalled();
    expect(logged).not.toHaveBeenCalled();
  });

  it("returns credentials only after commit", async () => {
    const fixture = {
      sessionId: "test-session",
      accessToken: "synthetic-access",
      refreshToken: "synthetic-refresh",
    };
    let commit!: () => void;
    transaction.mockImplementation(
      () =>
        new Promise((resolve) => {
          commit = () => resolve({ refreshed: true, session: fixture });
        }),
    );
    const delivered = jest.fn();
    const result = service.refresh({ refreshToken });
    const deliveredPromise = result.then(delivered);
    expect(delivered).not.toHaveBeenCalled();
    commit();
    await expect(result).resolves.toEqual(fixture);
    await deliveredPromise;
    expect(transaction).toHaveBeenCalledTimes(1);
  });

  it("sanitizes ambiguous commit failures without retrying or logging secrets", async () => {
    const sentinel = "synthetic-digest-and-authorization-header";
    transaction.mockRejectedValue(new Error(refreshToken + " " + sentinel));
    const error = await context.run("request-fixture", () =>
      service.refresh({ refreshToken }).catch((failure: unknown) => failure),
    );
    expect(error).toMatchObject({ code: "TEMPORARILY_UNAVAILABLE", details: [] });
    expect(logged).toHaveBeenCalledWith({
      event: "auth.refresh.transaction_failed",
      category: "transaction_failure",
      requestId: "request-fixture",
    });
    const diagnostics = JSON.stringify({ error, logged: logged.mock.calls });
    expect(diagnostics).not.toContain(refreshToken);
    expect(diagnostics).not.toContain(sentinel);
    expect(transaction).toHaveBeenCalledTimes(1);
  });
});
